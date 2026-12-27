//! Interpolação dos visemas e amostragem dos elementos da prévia em um único quadro.
//! Os dois formatos têm comprimentos fixos, compartilhados com phonemeEngine e avatarCore.

const BLEND: usize = 13;
const HEADER: usize = 15;
const EYE: usize = 15;
const FRAME: usize = HEADER + EYE + 55;

fn blend(data: &mut [f64]) {
    let speed = data[12];
    let mut remaining = 0.0_f64;
    for i in 0..6 {
        let target = data[i + 6];
        data[i] += (target - data[i]) * speed;
        remaining = remaining.max((target - data[i]).abs());
    }
    data[12] = remaining;
}

fn matrix(index: usize, shape: f64, speaking: bool) -> bool {
    let x = (index % 11).abs_diff(5);
    let y = (index / 11).abs_diff(2);
    match shape {
        0.0 => x <= 4 && y == 0,    // REST
        1.0 => x <= 3,              // AA, SURPRISE
        2.0 => y <= 1,              // EE
        3.0 => x <= 2 && x + y > 0, // OO
        _ => x <= 4 && y <= usize::from(speaking),
    }
}

fn frame(data: &mut [f64]) -> bool {
    let (head, dots) = data.split_at_mut(HEADER);
    let (eye, mouth) = dots.split_at_mut(EYE);
    let [open, scale, curve, teeth, boost, level, speak, motion, x, y, glow, style, eye_style, blink, shape] =
        *head
    else {
        return false;
    };
    if !matches!(style, 0.0 | 1.0 | 2.0 | 3.0 | 4.0)
        || !matches!(eye_style, 0.0 | 1.0 | 2.0)
        || !matches!(shape, 0.0 | 1.0 | 2.0 | 3.0 | 4.0)
        || ![speak, motion, blink]
            .iter()
            .all(|&v| matches!(v, 0.0 | 1.0))
    {
        return false;
    }
    let speaking = speak == 1.0;
    let width = 180.0 * scale;
    let half_width = width / 2.0;
    let half_height = (70.0 * open).max(8.0) / 2.0;
    head.copy_from_slice(&[
        if speaking && motion == 1.0 {
            level * 6.0
        } else {
            0.0
        },
        x * 14.0,
        y * 10.0,
        12.0 * glow * (1.0 + level * 0.4),
        14.0 * boost * (1.0 + level * 0.5),
        150.0 - half_width,
        150.0 + half_width,
        60.0 - half_height - curve * 12.0,
        60.0 + half_height + curve * 14.0,
        150.0 - half_width * 0.7,
        150.0 + half_width * 0.7,
        (8.0 * open).max(2.0),
        teeth * 0.85,
        (width * if speaking { 0.9 } else { 0.4 }).max(24.0),
        (60.0 * open).max(6.0),
    ]);

    if eye_style == 1.0 {
        for (i, cell) in eye.iter_mut().enumerate() {
            let lit = if blink == 1.0 {
                i / 5 == 1
            } else {
                (1..=3).contains(&(i % 5))
            };
            if lit {
                *cell = if speaking {
                    1.0 + libm::sin(i as f64 + level * 10.0) * 0.2
                } else {
                    1.0
                };
            }
        }
    } else if eye_style == 2.0 {
        for (i, cell) in eye[..12].iter_mut().enumerate() {
            *cell = f64::from(blink == 0.0 || i / 4 == 1);
        }
    }

    match style {
        1.0 => {
            // Equalizador, passo de 0,8 radiano. As opacidades seguem as 15 alturas.
            for i in 0_usize..15 {
                let weight = 1.0 - i.abs_diff(7) as f64 / 7.0;
                mouth[i] = if speaking {
                    (libm::sin(i as f64 * 0.8 + level * 12.0) * 45.0 * open + 8.0).max(6.0)
                } else {
                    (weight * 12.0).max(4.0)
                };
                mouth[15 + i] = 0.4 + weight * 0.6;
            }
        }
        2.0 => {
            for (i, cell) in mouth.iter_mut().enumerate() {
                *cell = f64::from(matrix(i, shape, speaking));
            }
        }
        4.0 => {
            let factors = [0.4, 0.7, 1.0, 1.2, 1.0, 0.7, 0.4];
            for (bar, factor) in mouth.iter_mut().zip(factors) {
                *bar = (48.0 * open * factor * if speaking { 1.0 } else { 0.2 }).max(6.0);
            }
        }
        _ => {}
    }
    true
}

/// # Safety
/// AudioCore reserva o bloco inicial do scratch, inicializa todos os f64 e
/// mantém acesso exclusivo até a chamada síncrona retornar.
#[no_mangle]
pub unsafe extern "C" fn avatar(data: *mut f64, len: usize) -> u32 {
    if !matches!(len, BLEND | FRAME)
        || data.is_null()
        || !data.is_aligned()
        || data.addr() != crate::scratch_base().addr()
    {
        return 0;
    }
    let end = data.addr() as u64 + (len * size_of::<f64>()) as u64;
    if end > core::arch::wasm32::memory_size(0) as u64 * 65_536 {
        return 0;
    }
    // SAFETY: o endereço, alinhamento, tamanho fixo e limite foram conferidos.
    // O contrato acima garante inicialização e exclusividade no mesmo bloco.
    let values = unsafe { core::slice::from_raw_parts_mut(data, len) };
    if !values.iter().all(|v| v.is_finite()) {
        return 0;
    }
    if len == BLEND {
        blend(values);
    } else if !frame(values) {
        return 0;
    }
    u32::from(values.iter().all(|v| v.is_finite()))
}
