//! Complete frames share the first inputs with the original contours in face.rs.
//! Validate before writing so a rejected call can use the same inputs locally.

use super::{articulated, tablet, ARTICULATED, TABLET};

pub(super) const SMILE: usize = 12;
pub(super) const FACE: usize = 32;

pub(super) fn project(frame: &mut [f64]) -> Option<()> {
    if frame.len() == SMILE {
        let [jaw, smile, weight, width, scale]: [f64; 5] = frame[TABLET..].try_into().ok()?;
        if frame[0] != 0.0 {
            return None;
        }
        let [half, gap, bend, _] = tablet(frame[..TABLET].try_into().ok()?);
        let opening = gap * jaw / 100.0;
        let center = 2.0 * smile - 3.0;
        let thickness = 4.5 * weight / 100.0;
        frame[..8].copy_from_slice(&[
            half,
            bend - opening * 0.64,
            bend + opening * 0.96,
            center - thickness - 0.5,
            center + thickness - 0.5,
            thickness,
            scale * width / 100.0,
            opening,
        ]);
        return Some(());
    }

    let input: [f64; ARTICULATED] = frame[..ARTICULATED].try_into().ok()?;
    let [model, _, _, _, _, level, _, speaking, _, teeth] = input;
    let glow = frame[10];
    let listening = frame[11];
    if !matches!(listening, 0.0 | 1.0) {
        return None;
    }
    let contour = articulated(input)?;
    let [_, _, _, _, _, top, height, width, _, _] = contour;
    let prime = model == 2.0;
    let speaking = speaking == 1.0;
    let active = speaking || (!prime && listening == 1.0);

    // The SVG uses its own scale, tooth cap and response curve for each model.
    let (half, offset, depth, cap, opacity, tongue, radius, tint, stroke, blur) = if prime {
        (0.31, 1.4, 0.23, 0.72_f64, 0.66, 0.76, 0.12, 0.32, 3.5, 2.5)
    } else {
        (0.34, 1.5, 0.24, 0.68, 0.62, 0.72, 0.13, 0.34, 3.2, 2.8)
    };
    frame[..ARTICULATED].copy_from_slice(&contour);
    frame[ARTICULATED..23].copy_from_slice(&[
        90.0 - width * half,
        top + offset,
        width * (2.0 * half),
        (height * depth).min(7.0),
        if speaking {
            cap.min(teeth * opacity)
        } else {
            0.0
        },
        top + height * tongue,
        width * 0.23,
        (height * radius).max(1.0),
        if speaking { tint } else { 0.0 },
        if speaking { stroke } else { 3.0 },
        (blur + level * 1.8) * glow,
        if prime && !speaking {
            0.2
        } else {
            (if prime { 0.35 } else { 0.28 }) + if active { level * 0.6 } else { 0.0 }
        },
        if speaking { 1.03 + level * 0.06 } else { 1.0 },
    ]);
    let (count, peak, falloff) = if prime {
        (9, 15.0, 1.8)
    } else {
        (7, 14.0, 2.0)
    };
    for (i, bar) in frame[23..23 + count].iter_mut().enumerate() {
        let distance = i.abs_diff(count / 2) as f64;
        *bar = 3.0
            + if active {
                level * (peak - distance * falloff)
            } else {
                0.0
            };
    }
    Some(())
}
