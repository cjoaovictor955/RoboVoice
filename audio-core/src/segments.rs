//! Segmentação de fala em UTF-16. A posição é a mesma recebida em onboundary.

use core::slice;

fn split_at(part: &[u16], limit: usize) -> usize {
    let min = limit * 42 / 100;
    let mut word = None;
    let mut soft = None;
    // A última pausa forte tem prioridade. Em seguida vêm vírgulas e espaços.
    for (i, pair) in part.windows(2).enumerate().rev() {
        if pair[1] != 32 {
            continue;
        }
        word.get_or_insert(i + 1);
        if i < min {
            break;
        }
        match pair[0] {
            46 | 33 | 63 => return i + 1,
            59 | 58 | 44 if soft.is_none() => soft = Some(i + 1),
            _ => {}
        }
    }
    if let Some(at) = soft.or(word) {
        return at;
    }
    // Uma palavra muito comprida pode ultrapassar o limite da voz instalada.
    // Não separe os dois elementos de um caractere fora do plano básico.
    if limit > 1 && (0xd800..=0xdbff).contains(&part[limit - 1]) {
        limit - 1
    } else {
        limit
    }
}

fn segments(text: &[u16], limit: usize, output: &mut [u32]) -> usize {
    let mut cursor = 0;
    let mut count = 0;
    while cursor < text.len() {
        while cursor < text.len() && super::speech_space(text[cursor]) {
            cursor += 1;
        }
        if cursor == text.len() {
            break;
        }
        let mut end = (cursor + limit).min(text.len());
        if end < text.len() {
            end = cursor + split_at(&text[cursor..end], limit);
        }
        let mut stop = end;
        while stop > cursor && super::speech_space(text[stop - 1]) {
            stop -= 1;
        }
        if count == output.len() {
            return 0;
        }
        output[count] = (cursor as u32) | ((stop as u32) << 16);
        count += 1;
        cursor = end;
    }
    count
}

/// # Safety
/// A entrada contém len u16 inicializados e o destino comporta capacity u32.
/// Ambos pertencem à memória linear e são alinhados, exclusivos e disjuntos.
#[no_mangle]
pub unsafe extern "C" fn speech_segments(
    input: *const u16,
    len: usize,
    limit: usize,
    output: *mut u32,
    capacity: usize,
) -> usize {
    if len == 0 || len > 32768 || limit < 2 || limit > len || capacity == 0 || capacity > len {
        return 0;
    }
    // O adaptador reserva os dois blocos antes desta chamada síncrona.
    let units = unsafe { slice::from_raw_parts(input, len) };
    let ranges = unsafe { slice::from_raw_parts_mut(output, capacity) };
    segments(units, limit, ranges)
}

/// # Safety
/// O adaptador fornece len bytes inicializados na memória linear durante a chamada.
#[no_mangle]
pub unsafe extern "C" fn speech_context(input: *const u8, len: usize) -> u32 {
    if len == 0 || len > 65536 {
        return 0;
    }
    // O texto é somente leitura. Nenhum ponteiro persiste entre mensagens.
    super::intent::classify(unsafe { slice::from_raw_parts(input, len) }, 0)
}
