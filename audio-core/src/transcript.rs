//! Exportação das palavras do roteiro em páginas JSON de tamanho fixo.
//! Não retém a fala, nem um vetor de objetos por palavra.
use core::{char, slice};

pub const PAGE: usize = 128 * 1024;
pub const UNITS: usize = 8192;

struct Writer<'a> {
    bytes: &'a mut [u8],
    used: usize,
}

impl Writer<'_> {
    fn append(&mut self, chunk: &[u8]) {
        let next = self.used + chunk.len();
        self.bytes[self.used..next].copy_from_slice(chunk);
        self.used = next;
    }

    fn decimal(&mut self, mut value: u64) {
        let mut digits = [0u8; 20];
        let mut start = digits.len();
        loop {
            start -= 1;
            digits[start] = b'0' + (value % 10) as u8;
            value /= 10;
            if value == 0 {
                break;
            }
        }
        self.append(&digits[start..]);
    }

    fn escaped(&mut self, unit: u16) {
        const HEX: &[u8] = b"0123456789abcdef";
        self.append(b"\\u");
        for shift in [12, 8, 4, 0] {
            self.append(&[HEX[((unit >> shift) & 15) as usize]]);
        }
    }

    fn word(&mut self, units: &[u16]) {
        for decoded in char::decode_utf16(units.iter().copied()) {
            match decoded {
                Ok('"') => self.append(b"\\\""),
                Ok('\\') => self.append(b"\\\\"),
                Ok(c) if c < ' ' => self.escaped(c as u16),
                Ok(c) => self.append(c.encode_utf8(&mut [0; 4]).as_bytes()),
                Err(err) => self.escaped(err.unpaired_surrogate()),
            }
        }
    }

    fn time(&mut self, index: u32, rate: f64) {
        let millis = rounded_millis(f64::from(index) * 0.38 / rate);
        self.decimal(millis / 1000);
        let remainder = millis % 1000;
        if remainder != 0 {
            self.append(&[
                b'.',
                b'0' + (remainder / 100) as u8,
                b'0' + (remainder / 10 % 10) as u8,
                b'0' + (remainder % 10) as u8,
            ]);
        }
    }
}

// Reproduz Number(seconds.toFixed(3)) sem arredondar duas vezes quando
// seconds * 1000 cair em um meio exato após a multiplicação em f64.
fn rounded_millis(seconds: f64) -> u64 {
    let bits = seconds.to_bits();
    let exponent = bits >> 52;
    if exponent < 1012 {
        return 0;
    }
    let mantissa = (1_u64 << 52) | (bits & ((1_u64 << 52) - 1));
    let shift = 1075 - exponent;
    (mantissa * 1000 + (1_u64 << (shift - 1))) >> shift
}

fn page(
    input: &[u16],
    mut index: u32,
    rate: f64,
    last: bool,
    dest: &mut [u8],
) -> (usize, u32, usize) {
    let mut w = Writer {
        bytes: dest,
        used: 0,
    };
    let mut cursor = 0;
    while cursor < input.len() {
        if super::text::space(input[cursor]) {
            cursor += 1;
            continue;
        }
        let start = cursor;
        while cursor < input.len() && !super::text::space(input[cursor]) {
            cursor += 1;
        }
        // Não interromper uma palavra, mesmo quando o limite da página
        // fica entre as duas metades de um caractere suplementar.
        let word = &input[start..cursor];
        if (cursor == input.len() && !last) || dest_capacity(&w) < 96 + 6 * word.len() {
            cursor = start;
            break;
        }
        if index != 0 {
            w.append(b",");
        }
        w.append(br#"{"index":"#);
        w.decimal(u64::from(index));
        w.append(br#","word":""#);
        w.word(word);
        w.append(br#"","estimatedStartSec":"#);
        w.time(index, rate);
        w.append(b"}");
        index += 1;
    }
    (cursor, index, w.used)
}

fn dest_capacity(w: &Writer<'_>) -> usize {
    w.bytes.len() - w.used
}

/// # Safety
/// O bloco WASM exclusivo, alinhado a quatro bytes, contém dois u32 de
/// retorno, len u16 de texto inicializado e PAGE bytes disponíveis para saída.
#[no_mangle]
pub unsafe extern "C" fn transcript_page(
    base: *mut u32,
    len: usize,
    index: u32,
    rate: f64,
    last: u32,
) -> u32 {
    if base.is_null()
        || !base.is_aligned()
        || !(1..=UNITS).contains(&len)
        || index > u32::MAX - UNITS as u32
        || !(0.1..=10.0).contains(&rate)
    {
        return 0;
    }
    // SAFETY: o cliente reservou os três intervalos adjacentes antes de
    // iniciar a chamada síncrona. O escritor só devolve o prefixo inicializado.
    let data = unsafe { base.add(2).cast::<u16>() };
    let input = unsafe { slice::from_raw_parts(data, len) };
    let output = unsafe { slice::from_raw_parts_mut(data.add(len).cast::<u8>(), PAGE) };
    let (consumed, next, size) = page(input, index, rate, last != 0, output);
    unsafe {
        base.write(consumed as u32);
        base.add(1).write(next);
    }
    (size + 1) as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_control_characters_and_preserves_supplementary_letters() {
        let text: Vec<_> = "r\"\\\x01😀".encode_utf16().collect();
        let mut bytes = [0; 256];
        let (end, next, n) = page(&text, 0, 1., true, &mut bytes);
        assert_eq!((end, next), (text.len(), 1));
        assert_eq!(
            String::from_utf8_lossy(&bytes[..n]),
            r#"{"index":0,"word":"r\"\\\u0001😀","estimatedStartSec":0}"#
        );
    }

    #[test]
    fn resumes_without_dropping_a_word() {
        let text: Vec<_> = "um dois três".encode_utf16().collect();
        let mut bytes = [0; 512];
        let (end, next, _) = page(&text[..6], 0, 1., false, &mut bytes);
        assert_eq!((end, next), (3, 1));
        let (rest, next, _) = page(&text[end..], next, 1., true, &mut bytes);
        assert_eq!((end + rest, next), (text.len(), 3));
    }

    #[test]
    fn preserves_decimal_ties() {
        assert_eq!(rounded_millis(0.), 0);
        assert_eq!(rounded_millis(0.0625), 63);
        assert_eq!(rounded_millis(0.00049), 0);
        assert_eq!(rounded_millis(1.2345), 1234);
    }
}
