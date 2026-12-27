#![cfg_attr(not(test), no_std)]

#[path = "../../audio-core/src/intent.rs"]
mod intent;
mod envelope;

/// Android uses the first byte of the shared classifier's result.
///
/// # Safety
/// For positive lengths, a non-null text pointer must refer to a single
/// readable allocation of at least len bytes, unmodified during this call.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rv_intent(text: *const u8, len: i32) -> i32 {
    if len == 0 {
        return 0;
    }
    if len < 0 || text.is_null() {
        return -1;
    }
    // SAFETY: JNI keeps the fresh byte array live until return. Its positive
    // i32 byte count fits isize on every target and u8 needs only byte alignment.
    let bytes = unsafe { core::slice::from_raw_parts(text, len as usize) };
    if !bytes.is_ascii() {
        return -1;
    }
    (intent::classify(bytes, 1) & 255) as i32
}

const IDLE: i32 = 0;
const LISTENING: i32 = 1;
const FINISHING: i32 = 2;
const THINKING: i32 = 3;
const SPEAKING: i32 = 4;
const WAITING: i32 = 5;

const TAP: i32 = 10;
const RESULT: i32 = 11;
const REPLY: i32 = 12;
const DONE: i32 = 13;
const RESET: i32 = 14;
const TEXT: i32 = 15;

// The owner tags callbacks by session. A recognizer may close on its own
// before the operator taps again. WAITING keeps that text private until TAP.
#[unsafe(no_mangle)]
pub extern "C" fn rv_next(state: i32, event: i32, auto: i32) -> i32 {
    if !(IDLE..=WAITING).contains(&state) || !(0..=1).contains(&auto) {
        return IDLE;
    }
    match (state, event) {
        (_, RESET) => IDLE,
        (_, TEXT) => THINKING,
        (IDLE, TAP) => LISTENING,
        (LISTENING, TAP) => FINISHING,
        (WAITING, TAP) => THINKING,
        (_, TAP) => IDLE,
        (LISTENING, RESULT) if auto == 0 => WAITING,
        (LISTENING | FINISHING, RESULT) => THINKING,
        (THINKING, REPLY) => SPEAKING,
        (SPEAKING, DONE) if auto == 1 => LISTENING,
        (SPEAKING, DONE) => IDLE,
        _ => state,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn android_intents_use_the_low_byte_and_preserve_precedence() {
        let classify = |q: &[u8]| {
            // SAFETY: q is borrowed read-only for the call and these fixtures fit in i32.
            unsafe { rv_intent(q.as_ptr(), q.len() as i32) }
        };
        assert_eq!(classify(b""), 0);
        assert_eq!(classify(b"oi seu nome"), 1);
        assert_eq!(classify(b"horario do cep"), 2);
        assert_eq!(classify(b"robotica e projeto"), 3);
        assert_eq!(classify(b"o que e um robo"), 4);
        assert_eq!(classify(b"como usar"), 5);
        assert_eq!(classify(b"oi obrigado"), 6);
        assert_eq!(classify(b"boa noite"), 7);
        assert_eq!(classify(b"oito"), 0);
        assert_eq!(classify(b"oi2"), 0);
    }

    #[test]
    fn early_and_late_results_both_require_two_taps() {
        for (first, middle, second) in [(RESULT, WAITING, TAP), (TAP, FINISHING, RESULT)] {
            let recording = rv_next(IDLE, TAP, 0);
            assert_eq!(recording, LISTENING);
            assert_eq!(rv_next(recording, first, 0), middle);
            assert_eq!(rv_next(middle, second, 0), THINKING);
            assert_eq!(rv_next(THINKING, REPLY, 0), SPEAKING);
            assert_eq!(rv_next(SPEAKING, DONE, 0), IDLE);
        }
    }
    #[test]
    fn continuous_waits_for_speech_to_finish() {
        let mut state = rv_next(IDLE, TAP, 1);
        for _ in 0..1000 {
            state = rv_next(state, RESULT, 1);
            assert_eq!(state, THINKING);
            state = rv_next(state, REPLY, 1);
            assert_eq!(state, SPEAKING);
            assert_eq!(rv_next(state, RESULT, 1), SPEAKING);
            state = rv_next(state, DONE, 1);
            assert_eq!(state, LISTENING);
        }
    }
    #[test]
    fn interrupted_or_invalid_turns_do_not_reopen_the_mic() {
        assert_eq!(rv_next(IDLE, TEXT, 0), THINKING);
        for state in IDLE..=WAITING {
            assert_eq!(rv_next(state, RESET, 1), IDLE);
            assert_eq!(rv_next(state, -1, 0), state);
        }
        for state in [FINISHING, THINKING, SPEAKING] {
            assert_eq!(rv_next(state, TAP, 1), IDLE);
        }
        for late in [DONE, RESULT, REPLY] {
            assert_eq!(rv_next(IDLE, late, 1), IDLE);
        }
        assert_eq!(rv_next(-1, TAP, 1), IDLE);
        assert_eq!(rv_next(SPEAKING, DONE, 2), IDLE);
    }
}
