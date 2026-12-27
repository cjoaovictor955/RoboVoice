//! Índices UTF-16 compatíveis com os campos e eventos do navegador.
use core::slice;

pub(super) fn space(c: u16) -> bool {
    matches!(c, 9..=13 | 32 | 160 | 0x1680 | 0x2000..=0x200a | 0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff)
}

fn prefix_end(text: &[u16], limit: usize) -> (usize, usize) {
    let mut end = 0;
    let mut count = 0;
    while end < text.len() && count < limit {
        let pair = matches!(text[end], 0xd800..=0xdbff)
            && matches!(text.get(end + 1), Some(0xdc00..=0xdfff));
        end += 1 + usize::from(pair);
        count += 1;
    }
    (end, count)
}

fn is_http(url: &[u16]) -> bool {
    let scheme = |prefix: &[u8]| {
        url.len() > prefix.len()
            && url.iter().zip(prefix).all(|(&unit, &ch)| {
                unit == u16::from(ch)
                    || (ch == b's' && unit == 0x017f)
                    || (ch.is_ascii_lowercase() && unit == u16::from(ch - 32))
            })
    };
    scheme(b"http://") || scheme(b"https://")
}

// A URL começa logo após "](". A tabela evita reexaminar o mesmo sufixo
// quando uma resposta contém muitos colchetes e links incompletos.
fn compact_links(text: &mut [u16], ends: &mut [u32]) -> usize {
    let mut stop = text.len();
    for i in (0..text.len()).rev() {
        if space(text[i]) || text[i] == 41 {
            stop = i;
        }
        ends[i] = stop as u32;
    }
    let mut read = 0;
    let mut written = 0;
    let mut open = None;
    let mut bang = false;
    while read < text.len() {
        let c = text[read];
        if c == 91 && open.is_none() {
            open = Some((written, bang));
        } else if c == 10 {
            open = None;
        } else if c == 93 {
            if let Some((start, image)) = open.take() {
                let url = read + 2;
                if written > start + 1 && url < text.len() && text[read + 1] == 40 {
                    let end = ends[url] as usize;
                    if text.get(end) == Some(&41) && is_http(&text[url..end]) {
                        let dest = start - usize::from(image);
                        text.copy_within(start + 1..written, dest);
                        written -= start + 1 - dest;
                        read = end + 1;
                        bang = false;
                        continue;
                    }
                }
            }
        }
        bang = c == 33;
        text[written] = c;
        written += 1;
        read += 1;
    }
    written
}

fn punctuation(code: u16) -> bool {
    matches!(code, 33 | 44 | 46 | 58 | 59 | 63)
}

// Reconhece o início de um parágrafo (duas quebras LF ou CRLF, com
// espaços horizontais opcionais). Um CR isolado só separa palavras.
fn paragraph(run: &[u16]) -> bool {
    let mut newlines = 0;
    let mut offset = 0;
    while offset < run.len() {
        match run[offset] {
            13 if run.get(offset + 1) != Some(&10) => return false,
            10 => {
                newlines += 1;
                if newlines == 2 {
                    return true;
                }
            }
            _ => {}
        }
        offset += 1;
    }
    false
}

// Compacta espaços sem retroceder a busca a cada posição de uma sequência
// longa. O ponto e o espaço de uma pausa cabem nas duas quebras consumidas.
fn pauses(text: &mut [u16]) -> usize {
    let mut written = 0;
    let mut pos = 0;
    while pos < text.len() {
        if !space(text[pos]) {
            text[written] = text[pos];
            pos += 1;
            written += 1;
            continue;
        }
        let start = pos;
        let mut line = false;
        while pos < text.len() && space(text[pos]) {
            line |= matches!(text[pos], 10 | 13);
            pos += 1;
        }
        if written == 0 {
            continue;
        }
        let pause = line && !punctuation(text[written - 1]) && paragraph(&text[start..pos]);
        if pause {
            text[written] = 46;
            written += 1;
        }
        if pos < text.len() && (!punctuation(text[pos]) || (line && !pause)) {
            text[written] = 32;
            written += 1;
        }
    }
    written
}

// O padrão de voz usa o fim da URL para conservar a pontuação. Procurar
// um sufixo em cada ponto de uma URL longa pode exigir tempo quadrático.
fn speak_urls(source: &[u16], dest: &mut [u16]) -> usize {
    const LABEL: &[u8] = b"link enviado";
    let mut read = 0;
    let mut written = 0;
    while read < source.len() {
        let c = source[read];
        if matches!(c, 72 | 104) && is_http(&source[read..]) {
            let body = read + if source[read + 4] == 58 { 7 } else { 8 };
            let mut end = body;
            while end < source.len()
                && !space(source[end])
                && !matches!(source[end], 40 | 41 | 60 | 62)
            {
                end += 1;
            }
            if end > body {
                for &byte in LABEL {
                    dest[written] = u16::from(byte);
                    written += 1;
                }
                let mut tail = end;
                while tail > body && punctuation(source[tail - 1]) {
                    tail -= 1;
                }
                let size = end - tail;
                dest[written..written + size].copy_from_slice(&source[tail..end]);
                written += size;
                read = end;
                continue;
            }
        }
        dest[written] = c;
        written += 1;
        read += 1;
    }
    written
}

fn indent(text: &[u16], mut pos: usize) -> usize {
    while matches!(text.get(pos), Some(9 | 32)) {
        pos += 1;
    }
    pos
}

// Cabeçalhos, citações e itens de lista viram a mesma pausa. Não confundir
// um hífen no meio da frase ou uma expressão matemática com uma lista.
fn marker(text: &[u16]) -> Option<usize> {
    let mut pos = indent(text, 0);
    match text.get(pos)? {
        35 => {
            let start = pos;
            while text.get(pos) == Some(&35) && pos - start < 6 {
                pos += 1;
            }
        }
        62 => {
            while text.get(pos) == Some(&62) {
                pos += 1;
            }
        }
        42 | 43 | 45 | 0x2022 | 0x25aa | 0x25e6 => pos += 1,
        48..=57 => {
            while matches!(text.get(pos), Some(48..=57)) {
                pos += 1;
            }
            if !matches!(text.get(pos), Some(41 | 46)) {
                return None;
            }
            pos += 1;
        }
        _ => return None,
    }
    let next = indent(text, pos);
    (next != pos).then_some(next)
}

fn lists(text: &mut [u16]) -> usize {
    let mut line_start = true;
    let mut read = 0;
    let mut written = 0;
    while read < text.len() {
        if line_start {
            if let Some(end) = marker(&text[read..]) {
                text[written..written + 2].fill(10);
                written += 2;
                read += end;
                line_start = false;
                continue;
            }
        }
        let c = text[read];
        text[written] = c;
        line_start = matches!(c, 10 | 13 | 0x2028 | 0x2029);
        read += 1;
        written += 1;
    }
    written
}

/// # Safety
/// O chamador reserva um bloco exclusivo alinhado a 4. Os dois u32 iniciais
/// recebem o fim e a contagem. Seguem len unidades UTF-16 inicializadas e,
/// para a operação 1, len u32 alinhados. Após remover os links esse mesmo
/// espaço recebe até 2*len u16. Trocar um esquema de sete ou oito caracteres
/// por "link enviado" (12) não dobra o tamanho. Cada marcador tem ao menos
/// dois caracteres e vira duas quebras.
#[no_mangle]
pub unsafe extern "C" fn text_scan(
    base: *mut u32,
    len: usize,
    limit: usize,
    operation: u32,
) -> u32 {
    if base.is_null() || !base.is_aligned() || len == 0 || len > 131_072 {
        return 0;
    }
    // SAFETY: a capacidade foi reservada antes da chamada. O arredondamento
    // separa e alinha as três regiões. Não há callbacks nem ponteiros retidos.
    let data = unsafe { base.add(2) };
    let text = unsafe { slice::from_raw_parts_mut(data.cast::<u16>(), len) };
    let (end, count) = if operation == 1 {
        let extra = unsafe { data.add(len.div_ceil(2)) };
        let size = if text.contains(&91) {
            let ends = unsafe { slice::from_raw_parts_mut(extra, len) };
            compact_links(text, ends)
        } else {
            len
        };
        let output = unsafe { slice::from_raw_parts_mut(extra.cast::<u16>(), len * 2) };
        let count = speak_urls(&text[..size], output);
        let formatted = lists(&mut output[..count]);
        let plain = &mut output[..formatted];
        // Sem ênfase, código em linha ou pictogramas, termine aqui. Fora
        // do Latin-1, o motor Unicode do navegador decide o que é um emoji.
        if plain
            .iter()
            .any(|c| matches!(*c, 42 | 95 | 96 | 169 | 174 | 256..))
        {
            (formatted, 0)
        } else {
            (pauses(plain), 1)
        }
    } else if operation == 2 {
        (pauses(text), 0)
    } else if operation == 0 {
        prefix_end(text, limit)
    } else {
        return 0;
    };
    unsafe {
        base.write(end as u32);
        base.add(1).write(count as u32);
    }
    1
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markers_and_urls_preserve_the_speech_boundary() {
        for (source, expected) in [
            ("  ## Título\n1. Primeiro", "\n\nTítulo\n\n\nPrimeiro"),
            ("1) um\n12. dois", "\n\num\n\n\ndois"),
            (" > teste\r\n  ◦ dois", "\n\nteste\r\n\n\ndois"),
            ("####### sete\n-3.14", "####### sete\n-3.14"),
            ("É http://s.com/abc...! Aqui", "É link enviado...! Aqui"),
            ("(HTTP://.)", "(link enviado.)"),
            ("http:// http://<a>", "http:// http://<a>"),
        ] {
            let input: Vec<_> = source.encode_utf16().collect();
            let mut out = vec![0; input.len() * 2];
            let end = speak_urls(&input, &mut out);
            let end = lists(&mut out[..end]);
            assert_eq!(String::from_utf16(&out[..end]).unwrap(), expected);
        }
    }

    #[test]
    fn preserves_breaks_before_punctuation() {
        for (source, expected) in [
            (" hi \n, \ra\t; ", "hi , a;"),
            ("A\r\n  \n B.\n\nC", "A. B. C"),
            ("a\n\n,", "a.,"),
            ("a\n\n", "a."),
            ("\r  \r\n ", ""),
        ] {
            let mut data: Vec<u16> = source.encode_utf16().collect();
            let size = pauses(&mut data);
            assert_eq!(String::from_utf16(&data[..size]).unwrap(), expected);
        }
    }

    #[test]
    fn preserves_surrogates_and_counts_orphans() {
        let s = [65, 0xd83d, 0xde03, 0xd83d, 33];
        assert_eq!(prefix_end(&s, 0), (0, 0));
        assert_eq!(prefix_end(&s, 2), (3, 2));
        assert_eq!(prefix_end(&s, 5), (5, 4));
    }

    #[test]
    fn links_omit_only_the_destination_and_image_marker() {
        for (input, expected) in [
            ("A[oi](HTTP://a)!", "Aoi!"),
            ("![figura](https://e) [😀](http://b)", "figura 😀"),
            ("[!](http://a)[b](http://b)", "!b"),
            ("[[[sem fim", "[[[sem fim"),
            ("[a](http://) [x](x)", "[a](http://) [x](x)"),
            ("[a](http://x y) [b](https://z)", "[a](http://x y) b"),
        ] {
            let mut s: Vec<u16> = input.encode_utf16().collect();
            let mut ends = vec![0; s.len()];
            let n = compact_links(&mut s, &mut ends);
            assert_eq!(String::from_utf16(&s[..n]).unwrap(), expected);
        }
    }
}
