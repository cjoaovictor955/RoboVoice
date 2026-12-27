//! In-place facial projection for the three conversation renderers.
//! The host formats path coordinates (Legacy uses exactly two decimals).

#[path = "face_frame.rs"]
mod frame;

const TABLET: usize = 7;
const ARTICULATED: usize = 10;

// Keep these IDs in sync with MOODS in faceCore.ts.
const HAPPY: u8 = 1;
const CONFIDENT: u8 = 2;
const CARING: u8 = 3;
const SLEEPY: u8 = 4;
const SURPRISED: u8 = 5;
const CURIOUS: u8 = 6;
const FOCUSED: u8 = 7;
const THINKING: u8 = 8;

fn tablet([_, open, stretch, roundness, curve, teeth, level]: [f64; TABLET]) -> [f64; 4] {
    // A closed consonant must stay closed at peak volume.
    let width = (45.0 * stretch - roundness.clamp(0.0, 1.0) * 5.0).clamp(19.0, 62.0);
    let gap = open.clamp(0.0, 1.0) * (35.0 + 7.0 * level.clamp(0.0, 1.0));
    [width, gap, 8.0 + curve * 13.0, teeth.clamp(0.0, 1.0)]
}

fn articulated(input: [f64; ARTICULATED]) -> Option<[f64; ARTICULATED]> {
    let [model, mood, open, stretch, curve, level, scale, speaking, idle, _] = input;
    if !matches!(model, 1.0 | 2.0)
        || !matches!(speaking, 0.0 | 1.0)
        || !matches!(idle, 0.0 | 1.0)
        || mood != f64::from(mood as u8)
        || mood > f64::from(THINKING)
    {
        return None;
    }

    let prime = model == 2.0;
    let speaking = speaking == 1.0;
    let mood = mood as u8;
    let (smile, eyes, brow) = match mood {
        HAPPY => (9.0, 0.88, 4.0),
        CONFIDENT => (6.0, 0.9, 4.0),
        CARING => (3.0, 0.94, -3.0),
        SLEEPY => (-2.0, 0.4, 0.0),
        SURPRISED => (0.0, 1.16, -9.0),
        CURIOUS => (0.0, 1.06, 8.0),
        FOCUSED => (0.0, 0.78, -5.0),
        THINKING => (0.0, 1.0, 8.0),
        _ => (0.0, 1.0, 0.0),
    };

    // Preserve each face's native coordinate system and order of operations.
    let (smile, width, height, middle, top_offset) = if prime {
        let width = if speaking {
            (96.0 * stretch).clamp(66.0, 134.0)
        } else if matches!(mood, HAPPY | CONFIDENT) {
            104.0
        } else {
            78.0
        };
        let height = if speaking {
            7.0 + (open * 0.88 + level * 0.18).clamp(0.08, 1.0) * 43.0
        } else if mood == SURPRISED {
            31.0
        } else if smile != 0.0 {
            12.0
        } else {
            4.0
        };
        (smile, (width * scale).min(160.0), height, 39.0, 0.22)
    } else {
        let smile = if mood == HAPPY || idle == 1.0 {
            7.0
        } else {
            0.0
        };
        let width = if speaking {
            (96.0 * stretch).clamp(68.0, 144.0)
        } else {
            82.0
        };
        let height = if speaking {
            7.0 + (open * 0.88 + level * 0.12).clamp(0.08, 1.0) * 48.0
        } else if smile != 0.0 {
            13.0
        } else {
            4.5
        };
        (
            smile,
            (width * scale).clamp(54.0, 158.0),
            height,
            if speaking { 47.0 } else { 43.0 },
            0.35,
        )
    };
    let top = middle - height / 2.0 - smile * top_offset;
    let bottom = if prime {
        middle + height / 2.0 + smile * 0.68 + curve * 2.0
    } else {
        middle + height / 2.0 + curve * 3.0 + smile * 0.45
    };
    Some([
        90.0 - width / 2.0,
        90.0 + width / 2.0,
        middle,
        top - curve * 2.0 + smile,
        bottom + smile,
        top,
        height,
        width,
        eyes,
        brow,
    ])
}

/// # Safety
/// The host must supply initialized, exclusively borrowed f64s at scratch_base
/// in a single linear-memory region for the duration of this synchronous call.
#[no_mangle]
pub unsafe extern "C" fn face(data: *mut f64, len: usize) -> u32 {
    if !matches!(len, TABLET | ARTICULATED | frame::SMILE | frame::FACE)
        || data.is_null()
        || !data.is_aligned()
        || data.addr() != crate::scratch_base().addr()
        || data.addr() as u64 + (len * 8) as u64 > core::arch::wasm32::memory_size(0) as u64 * 65536
    {
        return 0;
    }
    // SAFETY: at most 256 aligned bytes, checked above. The host owns the
    // scratch area exclusively and there are no callbacks or memory growth.
    let frame = unsafe { core::slice::from_raw_parts_mut(data, len) };
    if !frame.iter().all(|value| value.is_finite()) {
        return 0;
    }
    if matches!(len, frame::SMILE | frame::FACE) {
        return u32::from(frame::project(frame).is_some());
    }
    if let Ok(input) = <[f64; TABLET]>::try_from(&*frame) {
        if input[0] != 0.0 {
            return 0;
        }
        frame[..4].copy_from_slice(&tablet(input));
    } else if let Some(output) = <[f64; ARTICULATED]>::try_from(&*frame)
        .ok()
        .and_then(articulated)
    {
        frame.copy_from_slice(&output);
    } else {
        return 0;
    }
    1
}
