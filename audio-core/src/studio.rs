//! Leitura dos roteiros UTF-16 do Estúdio. Os índices usam unidades de código
//! iguais às do textarea. O cálculo de duração conserva a regra do sintetizador.
use super::text::space;
use core::slice;

fn pair(a: u32, b: u32) -> i32 {
    i32::from((a >> 10 == 0x36) & (b >> 10 == 0x37))
}

/// Diferença em pontos de código ao inserir uma ou duas unidades UTF-16.
/// A exclusão é a operação inversa. Zero em uma borda significa "sem vizinho".
/// Não pressupõe caracteres completos durante composição e desfazer. Passar
/// os vizinhos por valor evita reservar ou copiar o roteiro a cada tecla.
#[no_mangle]
pub extern "C" fn studio_delta(left: u32, first: u32, last: u32, right: u32, len: u32) -> i32 {
    let inner = match len {
        1 => 0,
        2 => pair(first, last),
        _ => return -1,
    };
    len as i32 + pair(left, right) - pair(left, first) - inner - pair(last, right)
}

fn visit_words(text: &[u16], mut visit: impl FnMut(usize, usize)) {
    let mut cursor = 0;
    while cursor < text.len() {
        if space(text[cursor]) {
            cursor += 1;
            continue;
        }
        let start = cursor;
        cursor += 1;
        while cursor < text.len() && !space(text[cursor]) {
            cursor += 1;
        }
        visit(start, cursor);
    }
}

/// # Safety
/// O navegador empresta um bloco alinhado e exclusivo com len u16 de entrada,
/// arredondados a 4 bytes, seguidos de ceil(len/2) u32 livres. Cada palavra
/// adicional precisa de um separador, logo esse espaço é suficiente.
#[no_mangle]
pub unsafe extern "C" fn studio_words(base: *mut u32, len: usize) -> usize {
    if base.is_null() || !base.is_aligned() || len > u16::MAX as usize {
        return usize::MAX;
    }
    let capacity = len.div_ceil(2);
    // SAFETY: as duas regiões são adjacentes e não há chamadas ao hospedeiro.
    let text = unsafe { slice::from_raw_parts(base.cast::<u16>(), len) };
    let out = unsafe { slice::from_raw_parts_mut(base.add(capacity), capacity) };
    let mut n = 0;
    visit_words(text, |start, end| {
        out[n] = start as u32 | ((end as u32) << 16);
        n += 1;
    });
    n
}

fn recording(text: &[u16], pitch: f64, rate: f64) -> [f64; 5] {
    const HZ: f64 = 44100.0;
    let mut words = 0u32;
    visit_words(text, |_, _| words += 1);
    let seconds = ((f64::from(words) * 0.38 + text.len() as f64 * 0.04) / rate.max(0.5)).max(0.6);
    // Arredondamento de len / 3 para o inteiro mais próximo. Não há empate.
    let syllables = ((text.len() + 1) / 3).max(1) as f64;
    let duration = seconds / syllables;
    [
        libm::floor(seconds * HZ),
        syllables,
        duration,
        duration * HZ,
        120.0 * pitch,
    ]
}

/// # Safety
/// O bloco exclusivo tem alinhamento de f64 e ao menos max(len*2, 40) bytes.
/// A saída sobrescreve o prefixo somente após a última leitura do texto.
#[no_mangle]
pub unsafe extern "C" fn studio_recording(
    base: *mut f64,
    len: usize,
    pitch: f64,
    rate: f64,
) -> u32 {
    if base.is_null()
        || !base.is_aligned()
        || len > 131072
        || !pitch.is_finite()
        || !rate.is_finite()
    {
        return 0;
    }
    // SAFETY: nenhuma referência à entrada escapa de recording.
    let input = unsafe { slice::from_raw_parts(base.cast::<u16>(), len) };
    let result = recording(input, pitch, rate);
    unsafe { base.cast::<[f64; 5]>().write(result) };
    1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn composing_a_pair_counts_one_character() {
        let values = [0, 0x61, 0xd7ff, 0xd800, 0xdbff, 0xdc00, 0xdfff, 0xe000];
        let count = |s: &[u16]| core::char::decode_utf16(s.iter().copied()).count() as i32;
        for a in values {
            for b in values {
                for c in values {
                    for d in values {
                        let old = count(&[a, d]);
                        assert_eq!(
                            old + studio_delta(a.into(), b.into(), b.into(), d.into(), 1),
                            count(&[a, b, d])
                        );
                        assert_eq!(
                            old + studio_delta(a.into(), b.into(), c.into(), d.into(), 2),
                            count(&[a, b, c, d])
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn dense_words_preserve_sentinels() {
        for n in [1usize, 2, 3, 256, 65535] {
            let capacity = n.div_ceil(2usize);
            let mut buf = vec![u32::MAX; capacity * 2 + 1];
            for pair in &mut buf[..capacity] {
                *pair = 97 | (32 << 16);
            }
            let count = unsafe { studio_words(buf.as_mut_ptr(), n) };
            assert_eq!(count, capacity);
            assert_eq!(buf[capacity * 2], u32::MAX);
            for (i, span) in buf[capacity..capacity * 2].iter().enumerate() {
                assert_eq!((span & 65535, span >> 16), (2 * i as u32, 2 * i as u32 + 1));
            }
        }
    }

    #[test]
    fn approximate_duration_for_silence_and_text() {
        assert_eq!(recording(&[], 1.0, 1.0), [26460., 1., 0.6, 26460., 120.]);
        let input: Vec<_> = "a b".encode_utf16().collect();
        let result = recording(&input, 1.25, 1.0);
        assert_eq!(result, [38808., 1., 0.88, 38808., 150.]);
    }
}
