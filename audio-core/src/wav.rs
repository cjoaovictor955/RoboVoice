//! Streaming RIFF reader and PCM16 splice planner. The host retains the payload,
//! lending small windows for the scanner and the PCM splice.

#[repr(u32)]
enum Error {
    InvalidRiff = 1,
    Truncated,
    MissingChunks,
    InvalidFormat,
    Empty,
    Misaligned,
    TooLarge,
    InvalidCall,
}
type Result = core::result::Result<(), Error>;

// Shared with server/wav.ts. Offsets and lengths are bytes, silence is in frames.
#[repr(C)]
#[derive(Default)]
struct Wave {
    file_len: u32,
    cursor: u32,
    fmt_start: u32,
    fmt_len: u32,
    data_start: u32,
    chunk_len: u32,
    audio_len: u32,
    data_count: u32,
    channels: u32,
    rate: u32,
    align: u32,
    leading: u32,
    trailing: u32,
    written: u32,
    start: u32,
    end: u32,
    overlap: u32,
    window: u32,
    output_len: u32,
    data_offset: u32,
}
const _: () = assert!(core::mem::size_of::<Wave>() == 20 * 4);

impl Wave {
    fn begin(&mut self, bytes: &[u8]) -> Result {
        if self.file_len < 44
            || bytes.len() != 12
            || &bytes[..4] != b"RIFF"
            || &bytes[8..] != b"WAVE"
        {
            return Err(Error::InvalidRiff);
        }
        let size = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
        if size != u32::MAX && size > self.file_len - 8 {
            return Err(Error::Truncated);
        }
        *self = Self {
            file_len: self.file_len,
            cursor: 12,
            ..Self::default()
        };
        Ok(())
    }

    fn chunk(&mut self, bytes: &[u8]) -> Result {
        if bytes.len() != 8 {
            return Err(Error::Truncated);
        }
        let start = self.cursor.checked_add(8).ok_or(Error::Truncated)?;
        let remaining = self.file_len.checked_sub(start).ok_or(Error::Truncated)?;
        let size = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
        let id = &bytes[..4];
        let len = if size <= remaining {
            size
        } else if id == b"data" && matches!(size, u32::MAX | 0x7fff_ffff) && remaining != 0 {
            remaining
        } else {
            return Err(Error::Truncated);
        };
        self.data_start = 0;
        if id == b"fmt " {
            self.fmt_start = start;
            self.fmt_len = len;
        } else if id == b"data" {
            self.data_start = start;
            self.chunk_len = len;
            self.audio_len = self.audio_len.checked_add(len).ok_or(Error::TooLarge)?;
            self.data_count = self.data_count.checked_add(1).ok_or(Error::TooLarge)?;
        }
        self.cursor = (start + len).saturating_add(len % 2);
        Ok(())
    }

    // Scan jumps over payloads. Gather compacts fragmented data into the front
    // of a borrowed window, carrying an unfinished chunk across calls.
    fn scan(&mut self, bytes: &mut [u8], gather: bool) -> Result {
        let base = self.cursor;
        if base == 0 {
            self.begin(bytes.get(..12).ok_or(Error::InvalidRiff)?)?;
        }
        self.end = 0;
        loop {
            let offset = (self.cursor - base) as usize;
            if gather && self.chunk_len != 0 {
                let count = (self.chunk_len as usize).min(bytes.len() - offset);
                bytes.copy_within(offset..offset + count, self.end as usize);
                self.end += count as u32;
                self.cursor += count as u32;
                self.chunk_len -= count as u32;
                if self.chunk_len != 0 {
                    return Ok(());
                }
                // Every chunk starts at an even offset. A final odd chunk can
                // omit its pad byte when the provider uses a stream marker.
                self.cursor = self.cursor.saturating_add(self.cursor % 2);
                continue;
            }
            let Some(header) = bytes.get(offset..).and_then(|rest| rest.get(..8)) else {
                return Ok(());
            };
            self.chunk(header)?;
            if self.data_start != 0 {
                self.start = self.data_start;
                if gather {
                    self.cursor = self.data_start;
                }
            }
        }
    }

    fn format(&mut self, bytes: &[u8]) -> Result {
        if self.fmt_start == 0 || self.data_count == 0 {
            return Err(Error::MissingChunks);
        }
        if bytes.len() != 16 {
            return Err(Error::InvalidFormat);
        }
        let short = |at: usize| u32::from(u16::from_le_bytes([bytes[at], bytes[at + 1]]));
        let pcm = short(0) == 1;
        let channels = short(2);
        let rate = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
        let byte_rate = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
        let align = short(12);
        let bits = short(14);
        if !(1..=8).contains(&channels)
            || !(8_000..=192_000).contains(&rate)
            || !(8..=64).contains(&bits)
            || align == 0
            || rate.checked_mul(align) != Some(byte_rate)
            || (pcm && align != channels * bits.div_ceil(8))
        {
            return Err(Error::InvalidFormat);
        }
        if self.audio_len == 0 {
            return Err(Error::Empty);
        }
        if !self.audio_len.is_multiple_of(align) {
            return Err(Error::Misaligned);
        }
        self.channels = if pcm && bits == 16 { channels } else { 0 };
        self.rate = rate;
        self.align = align;
        Ok(())
    }

    fn plan(&mut self) -> Result {
        self.start = 0;
        self.end = self.audio_len;
        self.overlap = 0;
        self.window = 0;
        if self.channels != 0 {
            if !(2..=16).contains(&self.align) || !(8_000..=192_000).contains(&self.rate) {
                return Err(Error::InvalidCall);
            }
            let frames = self.audio_len / self.align;
            let duration = |seconds: f64| (f64::from(self.rate) * seconds + 0.5) as u32;
            // Keep 55 ms of the original pause at each internal boundary.
            let keep = duration(0.055);
            let start = self.leading.min(frames).saturating_sub(keep);
            let end = (frames.saturating_sub(self.trailing).max(start) + keep).min(frames);
            self.start = start * self.align;
            self.end = end * self.align;
            let overlap = duration(0.01) * self.align;
            if self.written >= 2 * overlap && self.end - self.start >= 2 * overlap {
                self.overlap = overlap;
            }
            if end - start >= duration(0.12) {
                self.window = duration(0.09) * self.align;
            }
        }
        self.written = (self.written - self.overlap)
            .checked_add(self.end - self.start)
            .ok_or(Error::TooLarge)?;
        Ok(())
    }

    fn header(&mut self, bytes: &mut [u8]) -> Result {
        if bytes.len() != 28 {
            return Err(Error::InvalidCall);
        }
        let padded = |size: u32| u64::from(size) + u64::from(size % 2);
        let offset = 28 + padded(self.fmt_len);
        self.output_len =
            u32::try_from(offset + padded(self.written)).map_err(|_| Error::TooLarge)?;
        self.data_offset = offset as u32;
        bytes[..4].copy_from_slice(b"RIFF");
        bytes[4..8].copy_from_slice(&(self.output_len - 8).to_le_bytes());
        bytes[8..16].copy_from_slice(b"WAVEfmt ");
        bytes[16..20].copy_from_slice(&self.fmt_len.to_le_bytes());
        bytes[20..24].copy_from_slice(b"data");
        bytes[24..28].copy_from_slice(&self.written.to_le_bytes());
        Ok(())
    }
}

fn gain(previous: f64, next: f64) -> f64 {
    let ratio = if previous > 80.0 && next > 80.0 {
        (previous / next).clamp(0.88, 1.14)
    } else {
        1.0
    };
    if (ratio - 1.0).abs() >= 0.01 {
        ratio
    } else {
        1.0
    }
}

/// Adjust the overlapping head before mixing, then return the gain to use
/// over the rest of this segment. The tail RMS never includes the overlap.
///
/// # Safety
/// The caller lends one aligned PCM16 block of overlap + head samples,
/// with the destination seam followed by the source's opening RMS window.
#[no_mangle]
pub unsafe extern "C" fn wav_join(
    input: *mut i16,
    overlap: usize,
    head: usize,
    channels: usize,
    previous: f64,
) -> f64 {
    if !(1..=8).contains(&channels)
        || !overlap.is_multiple_of(channels)
        || overlap > head
        || head > 192_000 * 8
    {
        return 0.0;
    }
    // SAFETY: both subregions are bounded by the supplied PCM block.
    let right = unsafe { input.add(overlap) };
    let ratio = if previous > 80.0 && head != 0 {
        let squared = unsafe { crate::pcm_squared_sum(right, head) };
        gain(previous, libm::sqrt(squared / head as f64))
    } else {
        1.0
    };
    if overlap != 0 {
        if ratio != 1.0 {
            unsafe { crate::pcm_gain_tail_squared_sum(right, overlap, ratio, 0) };
        }
        unsafe { crate::pcm_crossfade(input, right, overlap / channels, channels) };
    }
    ratio
}

/// # Safety
/// The adapter reserves an initialized, 8-byte aligned, exclusive 80-byte state
/// and a separate writable region of `len` bytes in the same Wasm memory.
#[no_mangle]
pub unsafe extern "C" fn wav_step(state: *mut u32, bytes: *mut u8, len: usize, op: u32) -> u32 {
    if len > 65_536 {
        return Error::InvalidCall as u32;
    }
    if op == 5 {
        // SAFETY: the gain operation uses the same 80-byte slot as ten doubles.
        let levels = unsafe { &mut *state.cast::<[f64; 10]>() };
        levels[0] = gain(levels[0], levels[1]);
        return 0;
    }
    // SAFETY: both regions are supplied by AudioCore.wavStep, without aliases.
    let wave = unsafe { &mut *state.cast::<Wave>() };
    let bytes = unsafe { core::slice::from_raw_parts_mut(bytes, len) };
    let result = match op {
        0 => wave.begin(bytes),
        1 => wave.chunk(bytes),
        2 => wave.format(bytes),
        3 => wave.plan(),
        4 => wave.header(bytes),
        6 | 7 => wave.scan(bytes, op == 7),
        _ => Err(Error::InvalidCall),
    };
    result.err().map_or(0, |error| error as u32)
}

/// Cabeçalho PCM16 da exportação do Estúdio. O mesmo planejador de RIFF
/// usado para combinar falas valida os comprimentos antes do primeiro bloco.
///
/// # Safety
/// O navegador empresta 44 bytes inicializados, exclusivos e graváveis.
#[no_mangle]
pub unsafe extern "C" fn wav_pcm_header(
    output: *mut u8,
    frames: u32,
    channels: u32,
    rate: u32,
) -> u32 {
    if output.is_null() || !(1..=32).contains(&channels) || rate == 0 {
        return 0;
    }
    let align = channels * 2;
    let (Some(written), Some(bytes_per_second)) =
        (frames.checked_mul(align), rate.checked_mul(align))
    else {
        return 0;
    };
    let mut wave = Wave {
        fmt_len: 16,
        written,
        ..Wave::default()
    };
    let mut header = [0u8; 28];
    if wave.header(&mut header).is_err() {
        return 0;
    }
    // SAFETY: os 44 bytes são preenchidos antes de o navegador retomar a arena.
    let out = unsafe { core::slice::from_raw_parts_mut(output, 44) };
    out[..20].copy_from_slice(&header[..20]);
    out[20..22].copy_from_slice(&1u16.to_le_bytes());
    out[22..24].copy_from_slice(&(channels as u16).to_le_bytes());
    out[24..28].copy_from_slice(&rate.to_le_bytes());
    out[28..32].copy_from_slice(&bytes_per_second.to_le_bytes());
    out[32..34].copy_from_slice(&(align as u16).to_le_bytes());
    out[34..36].copy_from_slice(&16u16.to_le_bytes());
    out[36..].copy_from_slice(&header[20..]);
    1
}
