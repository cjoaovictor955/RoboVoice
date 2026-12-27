// 300 frames per page, 3 unsigned ten-bit levels per word.
// At 4 kHz a 2048-byte block can finish at most six frames in three words.
#[unsafe(no_mangle)]
/// # Safety
/// For a valid length the caller provides that many readable PCM bytes.
/// Both aligned output arrays must be exclusive and disjoint from the input.
pub unsafe extern "C" fn rv_envelope(
    state: &mut [i32; 5],
    src: *const u8,
    bytes: i32,
    index: i32,
    output: &mut [i32; 3],
) -> i32 {
    let [frame, mut used, mut peak, mut low, mut word] = *state;
    if src.is_null()
        || !(1..=2048).contains(&bytes)
        || !(0..300).contains(&index)
        || !(400..=153600).contains(&frame)
        || frame & 1 != 0
        || !(0..frame).contains(&used)
        || !(0..=32768).contains(&peak)
        || !(0..=255).contains(&low)
        || bytes > (300 - index) * frame - used
    {
        return -1;
    }
    // SAFETY: the JNI adapter owns a stack buffer initialized through bytes.
    let mut input = unsafe { core::slice::from_raw_parts(src, bytes as usize) };
    let mut slot = index;
    while !input.is_empty() {
        let count = input.len().min((frame - used) as usize);
        let Some((mut part, rest)) = input.split_at_checked(count) else {
            return -1;
        };
        input = rest;
        if used & 1 != 0 {
            let Some((&hi, tail)) = part.split_first() else {
                return -1;
            };
            peak = peak.max(i32::from(i16::from_le_bytes([low as u8, hi])).abs());
            part = tail;
        }
        let (pairs, tail) = part.as_chunks::<2>();
        if let [byte] = tail {
            low = i32::from(*byte);
        }
        // Stop scanning loud audio once the displayed level is saturated.
        for chunk in pairs.chunks(64) {
            if peak >= 14000 {
                break;
            }
            let (mut hi, mut lo) = (0i16, 0i16);
            for &pair in chunk {
                let sample = i16::from_le_bytes(pair);
                hi = hi.max(sample);
                lo = lo.min(sample);
            }
            peak = peak.max(i32::from(hi)).max(-i32::from(lo));
        }
        used += count as i32;
        if used == frame {
            let shift = (slot % 3) * 10;
            word = (word & ((1 << shift) - 1)) | ((peak / 14).min(1000) << shift);
            let Some(dest) = output.get_mut((slot / 3 - index / 3) as usize) else {
                return -1;
            };
            *dest = word;
            slot += 1;
            used = 0;
            peak = 0;
            low = 0;
        }
    }
    *state = [frame, used, peak, low, word];
    slot - index
}

#[cfg(test)]
mod tests {
    use super::*;

    fn push(s: &mut [i32; 5], input: &[u8], i: i32, out: &mut [i32; 3]) -> i32 {
        // SAFETY: input stays live, the two mutable borrows are distinct.
        unsafe { rv_envelope(s, input.as_ptr(), input.len() as i32, i, out) }
    }

    #[test]
    fn split_samples_and_three_output_words() {
        let mut state = [400, 399, 0, 0, 1 | (2 << 10)];
        let mut input = [0; 2048];
        input[0] = 128; // -32768 split across callbacks
        for i in 1..6 {
            input[1 + (i - 1) * 400] = (14 * i) as u8;
        }
        let mut out = [0; 3];
        assert_eq!(push(&mut state, &input, 2, &mut out), 6);
        assert_eq!(
            out,
            [1 | 2 << 10 | 1000 << 20, 1 | 2 << 10 | 3 << 20, 4 | 5 << 10]
        );
        assert_eq!(state[1], 47);
        assert_eq!(push(&mut state, &[0; 353], 8, &mut out), 1);
        assert_eq!(out[0], 4 | 5 << 10);
    }

    #[test]
    fn reject_overflow_before_mutating() {
        for (frame, used, n) in [
            (399, 0, 1),
            (401, 0, 1),
            (400, 400, 1),
            (400, 399, 2),
            (8000, 0, 2049),
        ] {
            let mut state = [frame, used, 0, 0, 0];
            let mut out = [0; 3];
            assert_eq!(push(&mut state, &vec![1; n], 299, &mut out), -1);
            assert_eq!(state, [frame, used, 0, 0, 0]);
            assert_eq!(out, [0; 3]);
        }
    }
}
