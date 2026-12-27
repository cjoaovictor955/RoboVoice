//! Um plano por fala, com posições UTF-16 do navegador e prazos acumulados.
//! O Estúdio e a Conversa consultam o mesmo bloco durante a reprodução.
use super::text::space;
use core::slice;

const MAX_UNITS: usize = 16_384;

// As regras trabalham sobre UTF-16 para preservar a sequência do navegador.
fn phoneme_letter(unit: u16) -> u16 {
    match unit {
        0x41..=0x5A | 0x00C0..=0x00D6 | 0x00D8..=0x00DE => unit + 32,
        0x212A => b'k' as u16,
        _ => unit,
    }
}

fn phoneme_code(unit: u16) -> u8 {
    match unit {
        97 | 224..=228 => 1, // A Á À Â Ã Ä
        101 | 105 | 121 | 233 | 234 | 237 => 2,
        111 | 117 | 119 | 243..=246 | 250 | 252 => 3,
        109 | 98 | 112 => 4,
        102 | 118 => 5,
        115 | 122 | 99 | 231 | 116 | 100 | 110 | 108 | 114 | 106 | 103 | 120 | 107 | 113 => 6,
        33 | 63 | 161 | 191 => 7,
        _ => 0,
    }
}

fn digraph_code(first: u16, second: u16) -> Option<u8> {
    match (first, second) {
        (99, 104) => Some(8),   // CH
        (115, 104) => Some(9),  // SH
        (115, 115) => Some(10), // SS
        (114, 114) => Some(11), // RR
        (108, 104) => Some(12), // LH
        (110, 104) => Some(13), // NH
        _ => None,
    }
}

fn mouth_code(code: u8) -> u8 {
    match code {
        8..=11 => 6,
        12..=13 => 2,
        _ => code,
    }
}

/// # Safety
/// O chamador reserva entradas UTF-16 alinhadas e len bytes distintos de saída.
#[no_mangle]
pub unsafe extern "C" fn phoneme_word(input: *const u16, output: *mut u8, len: usize) -> usize {
    if !valid_word(input, output, len) {
        return 0;
    }
    // SAFETY: o contrato fornece blocos de len elementos sem sobreposição.
    let word = unsafe { slice::from_raw_parts(input, len) };
    let output = unsafe { slice::from_raw_parts_mut(output, len) };
    classify(word, false, |i, code| output[i] = code).count
}

fn valid_word(input: *const u16, output: *mut u8, len: usize) -> bool {
    !input.is_null()
        && input.is_aligned()
        && !output.is_null()
        && len != 0
        && len <= (u32::MAX / 16) as usize
}

#[derive(Default)]
struct Word {
    units: usize,
    count: usize,
    weight: u32,
}

// A mesma passagem identifica o fim, elimina repetições e calcula o peso.
// Uma chamada avulsa aceita espaços internos, ao contrário do plano completo.
fn classify(text: &[u16], split: bool, mut emit: impl FnMut(usize, u8)) -> Word {
    let mut word = Word::default();
    let mut last = None;
    while let Some(&unit) = text.get(word.units) {
        if split && space(unit) {
            break;
        }
        word.units += 1;
        let first = phoneme_letter(unit);
        if first == b'h' as u16 {
            continue;
        }
        let pair = match first {
            99 | 115 | 114 | 108 | 110 => text
                .get(word.units)
                .and_then(|&next| digraph_code(first, phoneme_letter(next))),
            _ => None,
        };
        let code = if let Some(code) = pair {
            word.units += 1;
            code
        } else {
            phoneme_code(first)
        };
        let mouth = mouth_code(code);
        if last != Some(mouth) || matches!(mouth, 1 | 3) {
            emit(word.count, code);
            word.count += 1;
            word.weight += phoneme_weight(code);
            last = Some(mouth);
        }
    }
    word
}

fn phoneme_weight(code: u8) -> u32 {
    match mouth_code(code) {
        1 | 3 => 16,
        2 => 14,
        4 => 7,
        6 => 9,
        _ => 10,
    }
}

/// # Safety
/// Além do contrato de phoneme_word, durations oferece len u32 alinhados
/// sem sobreposição com a entrada ou os códigos.
#[no_mangle]
pub unsafe extern "C" fn phoneme_timing(
    input: *const u16,
    codes: *mut u8,
    durations: *mut u32,
    len: usize,
    total_ms: f64,
) -> usize {
    if !valid_word(input, codes, len) || durations.is_null() || !durations.is_aligned() {
        return 0;
    }
    // SAFETY: os três blocos são exclusivos durante esta chamada. A validação
    // de comprimento também limita len * 4 a menos de isize::MAX em WASM32.
    let input = unsafe { slice::from_raw_parts(input, len) };
    let codes = unsafe { slice::from_raw_parts_mut(codes, len) };
    let durations = unsafe { slice::from_raw_parts_mut(durations, len) };
    let word = classify(input, false, |i, code| codes[i] = code);
    for i in 0..word.count {
        durations[i] = phoneme_duration(codes[i], word.weight, total_ms);
    }
    word.count
}

fn phoneme_duration(code: u8, total_weight: u32, total_ms: f64) -> u32 {
    let time = f64::from(phoneme_weight(code)) / f64::from(total_weight) * total_ms;
    ((time + 0.5) as u32).max(30)
}

/// Um par início/fim UTF-16 por palavra. Os movimentos começam no mesmo
/// deslocamento do texto, com fim acumulado em ms nos bits altos e código no byte baixo.
///
/// # Safety
/// O adaptador fornece regiões distintas e alinhadas de memória linear:
/// len u16 de entrada, ceil(len/2) u32 para posições e len u32 para movimentos.
#[no_mangle]
pub unsafe extern "C" fn speech_plan(
    input: *const u16,
    spans: *mut u32,
    motion: *mut u32,
    len: usize,
    rate: f64,
    conversation: u32,
) -> usize {
    if input.is_null()
        || !input.is_aligned()
        || spans.is_null()
        || !spans.is_aligned()
        || motion.is_null()
        || !motion.is_aligned()
        || len == 0
        || len > MAX_UNITS
        || !rate.is_finite()
        || rate <= 0.0
    {
        return 0;
    }
    // SAFETY: os blocos reservados são distintos e têm no máximo 64 KiB.
    // No máximo uma palavra a cada duas unidades, contando o separador.
    let text = unsafe { slice::from_raw_parts(input, len) };
    let spans = unsafe { slice::from_raw_parts_mut(spans, len.div_ceil(2)) };
    let motion = unsafe { slice::from_raw_parts_mut(motion, len) };
    plan(text, spans, motion, rate, conversation != 0)
}

fn plan(
    text: &[u16],
    spans: &mut [u32],
    motion: &mut [u32],
    rate: f64,
    conversation: bool,
) -> usize {
    motion.fill(0);
    let (scale, min_ms, max_ms) = if !conversation {
        (70.0, 160.0, 800.0)
    } else {
        (66.0, 180.0, 680.0)
    };
    let mut index = 0;
    let mut words = 0;
    while index < text.len() {
        if space(text[index]) {
            index += 1;
            continue;
        }
        let start = index;
        let frames = &mut motion[start..];
        let word = classify(&text[start..], true, |i, code| frames[i] = u32::from(code));
        index += word.units;
        spans[words] = start as u32 | ((index as u32) << 16);
        words += 1;

        let total_ms = (word.units as f64 * scale / rate).clamp(min_ms, max_ms);
        // Até 16.384 movimentos × 800 ms cabem nos 24 bits superiores.
        let mut end_ms = 0;
        for frame in &mut frames[..word.count] {
            end_ms += phoneme_duration(*frame as u8, word.weight, total_ms);
            *frame |= end_ms << 8;
        }
    }
    words
}

// O prazo é estimado pelas sequências de letras e números, enquanto os
// eventos do sintetizador usam os trechos sem espaços. "oi-tudo" tem um
// único índice de fala e duas unidades para a duração.
#[derive(Default)]
struct Spoken {
    previous: bool,
    unknown: bool,
    words: u32,
}

impl Spoken {
    fn accept(&mut self, unit: u16) {
        // \p{L} e \p{N} em Latin-1. Outros alfabetos recorrem ao navegador.
        let alnum = match unit {
            48..=57
            | 65..=90
            | 97..=122
            | 170
            | 178
            | 179
            | 181
            | 185
            | 186
            | 188..=190
            | 192..=214
            | 216..=246
            | 248..=255 => true,
            0..=255 | 0x2000..=0x206f | 0xfeff => false,
            _ => {
                self.unknown = true;
                false
            }
        };
        if alnum && !self.previous {
            self.words += 1;
        }
        self.previous = alnum;
    }

    fn duration(&self, rate: f64) -> f64 {
        if self.unknown {
            return 0.0;
        }
        (f64::from(self.words) / (165.0 * rate.clamp(0.6, 1.5)) * 60_000.0).max(600.0)
    }
}

// Cada trecho pode ser cortado no meio de uma palavra. Reinicie o contador
// local, preservando o global. As posições são relativas ao texto UTF-16.
fn schedule(input: &mut [u16], rate: f64, partial: bool, chunks: &mut [f64]) -> f64 {
    let mut total = Spoken::default();
    let mut token = 0;
    let mut gap = true;
    let mut consume = |unit: &mut u16| {
        let c = *unit;
        let blank = space(c);
        if gap && !blank {
            token += 1;
        }
        gap = blank;
        *unit = token;
        total.accept(c);
    };
    let mut position = 0;
    for span in chunks {
        let bits = *span as u32;
        let start = (bits & 0xffff) as usize;
        let end = (bits >> 16) as usize;
        if f64::from(bits) != *span || start < position || start >= end || end > input.len() {
            return -1.0;
        }
        for unit in &mut input[position..start] {
            consume(unit);
        }
        let mut part = Spoken::default();
        for unit in &mut input[start..end] {
            part.accept(*unit);
            consume(unit);
        }
        *span = part.duration(rate);
        position = end;
    }
    for unit in &mut input[position..] {
        consume(unit);
    }
    let estimate = total.duration(rate);
    if estimate == 0.0 {
        return 0.0;
    }
    let deadline = (estimate * 2.0 + 5000.0).clamp(12_000.0, 120_000.0);
    if partial && deadline < 120_000.0 {
        return 0.0;
    }
    deadline
}

fn clock(input: &mut [u16], rate: f64, partial: bool) -> f64 {
    schedule(input, rate, partial, &mut [])
}

/// Reutiliza o texto já lido por speech_plan. Substitui cada par de posições
/// por sua duração em ms. Zero indica que apenas esse trecho requer o navegador.
/// Um retorno negativo invalida todo o bloco por erro nas posições.
///
/// # Safety
/// O adaptador fornece len u16 e count f64 inicializados, exclusivos,
/// alinhados e sem sobreposição. Os pares seguem a ordem do sintetizador.
#[no_mangle]
pub unsafe extern "C" fn speech_schedule(
    input: *mut u16,
    len: usize,
    rate: f64,
    chunks: *mut f64,
    count: usize,
) -> f64 {
    if input.is_null()
        || !input.is_aligned()
        || chunks.is_null()
        || !chunks.is_aligned()
        || len == 0
        || len > MAX_UNITS
        || count == 0
        || count > len
        || !rate.is_finite()
    {
        return -1.0;
    }
    // SAFETY: os limites acima impedem estouro. A arena é exclusiva na chamada.
    let text = unsafe { slice::from_raw_parts_mut(input, len) };
    let durations = unsafe { slice::from_raw_parts_mut(chunks, count) };
    schedule(text, rate, false, durations)
}

/// # Safety
/// A entrada é um bloco exclusivo, alinhado, com len unidades UTF-16.
/// Ao retornar contém os índices das palavras, a partir de 1.
#[no_mangle]
pub unsafe extern "C" fn speech_clock(input: *mut u16, len: usize, rate: f64, partial: u32) -> f64 {
    if input.is_null() || !input.is_aligned() || len == 0 || len > MAX_UNITS || !rate.is_finite() {
        return 0.0;
    }
    // SAFETY: o adaptador assegura len elementos inicializados e exclusivos.
    let text = unsafe { slice::from_raw_parts_mut(input, len) };
    clock(text, rate, partial != 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn segmented_clock_counts_split_words_and_keeps_utf16_offsets() {
        let mut text: Vec<_> = "um-dois! oi   📷 abc".encode_utf16().collect();
        let mut parts = [
            f64::from(4 << 16),
            f64::from((11 << 16) | 4),
            f64::from((20 << 16) | 14),
        ];
        assert_eq!(schedule(&mut text, 1.0, false, &mut parts), 0.0);
        assert_eq!(parts, [2.0 / 165.0 * 60_000.0, 2.0 / 165.0 * 60_000.0, 0.0]);
        assert_eq!(&text[14..], &[3, 3, 3, 4, 4, 4]);
    }

    #[test]
    fn rejects_invalid_chunk_order() {
        let mut text = [b'a' as u16; 5];
        let mut parts = [f64::from(4 << 16), f64::from((5 << 16) | 3)];
        assert_eq!(schedule(&mut text, 1.0, false, &mut parts), -1.0);
    }

    #[test]
    fn playback_clock_reuses_input_and_marks_unsupported_unicode() {
        let mut text: Vec<_> = " x-y 🏠\t z".encode_utf16().collect();
        assert_eq!(clock(&mut text, 1.0, false), 0.0);
        assert_eq!(&text, &[0, 1, 1, 1, 1, 2, 2, 2, 2, 3]);
        let mut text = vec![32; 2500];
        assert_eq!(clock(&mut text, 1.0, true), 0.0);
        let mut text: Vec<_> = "a-b ".repeat(500).encode_utf16().collect();
        assert_eq!(clock(&mut text, 1.5, true), 120_000.0);
    }

    #[test]
    fn each_word_uses_an_independent_clock_and_preserves_utf16() {
        let input: Vec<_> = "H\u{feff}CHÁ 😀! ss".encode_utf16().collect();
        let mut spans = [0; 6];
        let mut motion = [u32::MAX; 12];
        let count = plan(&input, &mut spans, &mut motion, 1.0, false);
        assert_eq!(count, 4);
        assert_eq!(
            &spans[..count],
            &[1 << 16, 5 << 16 | 2, 9 << 16 | 6, 12 << 16 | 10]
        );
        assert_eq!(&motion[..6], &[0, 0, 76 << 8 | 8, 210 << 8 | 1, 0, 0]);
        assert_eq!(
            &motion[6..],
            &[105 << 8, 210 << 8 | 7, 0, 0, 160 << 8 | 10, 0]
        );
    }

    #[test]
    fn deadline_is_monotonic_at_maximum_length() {
        let input = vec![b'a' as u16; MAX_UNITS];
        let mut motion = vec![0; MAX_UNITS];
        let mut spans = [0];
        assert_eq!(plan(&input, &mut spans, &mut motion, 1.0, true), 1);
        assert_eq!(spans[0], (MAX_UNITS as u32) << 16);
        for (i, value) in motion.into_iter().enumerate() {
            assert_eq!(value, ((i as u32 + 1) * 30) << 8 | 1);
        }
    }

    #[test]
    fn word_mode_keeps_internal_spaces() {
        let input: Vec<_> = "e nh".encode_utf16().collect();
        let mut codes = vec![];
        let word = classify(&input, false, |_, code| codes.push(code));
        assert_eq!(codes, [2, 0, 13]);
        assert_eq!(word.weight, 38);
    }
}
