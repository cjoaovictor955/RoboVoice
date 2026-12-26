//! Streaming RIFF reader and PCM16 splice planner. The host retains the payload,
//! passing only one header at a time, even for very large or fragmented WAVs.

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

fn gain(state: &mut [f64; 10]) {
    let [previous, next, ..] = *state;
    let ratio = if previous > 80.0 && next > 80.0 {
        (previous / next).clamp(0.88, 1.14)
    } else {
        1.0
    };
    state[0] = if (ratio - 1.0).abs() >= 0.01 {
        ratio
    } else {
        1.0
    };
}

/// # Safety
/// The adapter reserves an initialized, 8-byte aligned, exclusive 80-byte state
/// and a separate writable region of `len` bytes in the same Wasm memory.
#[no_mangle]
pub unsafe extern "C" fn wav_step(state: *mut u32, bytes: *mut u8, len: usize, op: u32) -> u32 {
    if len > 28 {
        return Error::InvalidCall as u32;
    }
    if op == 5 {
        // SAFETY: the gain operation uses the same 80-byte slot as ten doubles.
        gain(unsafe { &mut *state.cast::<[f64; 10]>() });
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
        _ => Err(Error::InvalidCall),
    };
    result.err().map_or(0, |error| error as u32)
}
