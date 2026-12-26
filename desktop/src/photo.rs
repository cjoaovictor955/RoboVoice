//! One local photo. Only the GUI's explicit camera action should invoke capture().
use eframe::egui::ColorImage;

const EDGE: usize = 1280;
const BUFFER_LEN: usize = EDGE * EDGE * 4;

unsafe extern "C" {
    fn rv_photo_capture(rgba: *mut u8, capacity: u32, width: *mut u32, height: *mut u32) -> i32;
}

fn image(status: i32, width: u32, height: u32, bytes: &[u8]) -> Result<ColorImage, String> {
    let failure = match status {
        0 => None,
        1 => Some("Ative os Recursos de Mídia do Windows para usar a câmera."),
        2 => Some("Nenhuma câmera de vídeo foi encontrada neste computador."),
        3 => Some(
            "Permita o acesso à câmera para aplicativos da área de trabalho nos ajustes de privacidade do Windows.",
        ),
        4 => Some(
            "Câmera indisponível. Feche outros aplicativos que usam a câmera e tente outra vez.",
        ),
        5 => Some("A câmera demorou a enviar a foto. Verifique o dispositivo e tente de novo."),
        6 => Some("O dispositivo enviou uma imagem vazia ou em um formato incompatível."),
        _ => Some("Não foi possível tirar a foto. Verifique a câmera e as permissões."),
    };
    if let Some(message) = failure {
        return Err(message.into());
    }
    let size = [width as usize, height as usize];
    if size.iter().any(|&n| n == 0 || n > EDGE) {
        return Err("Dimensões de foto inválidas.".into());
    }
    let len = size[0] * size[1] * 4;
    let data = bytes.get(..len).ok_or("Foto incompleta.")?;
    Ok(ColorImage::from_rgba_unmultiplied(size, data))
}

pub fn capture() -> Result<ColorImage, String> {
    let mut pixels = vec![0_u8; BUFFER_LEN];
    let (mut width, mut height) = (0, 0);
    // SAFETY: C++ writes at most BUFFER_LEN initialized RGBA bytes and two disjoint
    // dimensions synchronously. Its COM callback never receives the Rust pointers.
    let status = unsafe {
        rv_photo_capture(
            pixels.as_mut_ptr(),
            BUFFER_LEN as u32,
            &mut width,
            &mut height,
        )
    };
    image(status, width, height, &pixels)
}

#[cfg(test)]
mod tests {
    use super::*;

    unsafe extern "C" {
        fn rv_photo_convert(
            source: *const u8,
            length: u32,
            top: u32,
            step: i32,
            width: u32,
            height: u32,
            rgba: *mut u8,
            capacity: u32,
            out_width: *mut u32,
            out_height: *mut u32,
        ) -> i32;
    }

    fn convert(
        src: &[u8],
        top: u32,
        stride: i32,
        width: u32,
        height: u32,
        capacity: usize,
    ) -> Result<ColorImage, String> {
        let mut rgba = vec![0xad; capacity + 8];
        let (mut x, mut y) = (0, 0);
        // SAFETY: fixed test slices are disjoint, their declared lengths are
        // bounded by the allocations, and they remain live until conversion ends.
        let status = unsafe {
            rv_photo_convert(
                src.as_ptr(),
                src.len() as u32,
                top,
                stride,
                width,
                height,
                rgba.as_mut_ptr(),
                capacity as u32,
                &mut x,
                &mut y,
            )
        };
        assert_eq!(
            &rgba[capacity..],
            &[0xad; 8],
            "destination guard was changed"
        );
        if status != 0 {
            assert_eq!((x, y), (0, 0));
            assert!(rgba.iter().all(|&v| v == 0xad));
        }
        image(status, x, y, &rgba[..capacity])
    }

    #[test]
    fn rgb32_to_rgba_handles_padding_and_both_orientations() {
        let pixels = [
            0, 0, 255, 0, 0, 255, 0, 0, 9, 9, 9, 9, 255, 0, 0, 0, 255, 255, 255, 0,
        ];
        let top_down = convert(&pixels, 0, 12, 2, 2, 16).unwrap();
        let bottom_up = convert(&pixels, 12, -12, 2, 2, 16).unwrap();
        assert_eq!(top_down.size, [2, 2]);
        assert_eq!(top_down.pixels[0].to_array(), [255, 0, 0, 255]);
        assert_eq!(top_down.pixels[1].to_array(), [0, 255, 0, 255]);
        assert_eq!(bottom_up.pixels[0].to_array(), [0, 0, 255, 255]);
        assert_eq!(bottom_up.pixels[1].to_array(), [255; 4]);
        assert_eq!(&bottom_up.pixels[2..], &top_down.pixels[..2]);
    }

    #[test]
    fn rejects_invalid_buffers_without_writing() {
        for (top, stride, width, height, capacity) in [
            (0, 0, 2, 2, 16),
            (0, 4, 2, 2, 16),
            (0, -8, 2, 2, 16),
            (0, 8, 2, 2, 15),
            (1, 8, 2, 2, 16),
            (0, 8, 2, 0, 16),
            (0, 8, 0, 2, 16),
            (0, 8, u32::MAX, 2, 16),
            (0, 8, 2, u32::MAX, 16),
            (u32::MAX, i32::MIN, 1, 2, 16),
            (0, i32::MAX, 1, 2, 16),
        ] {
            assert!(convert(&[0; 16], top, stride, width, height, capacity).is_err());
        }
        assert!(image(0, u32::MAX, 10, &[]).is_err());
        assert!(image(0, 1, 2, &[0; 7]).is_err());
    }

    #[test]
    fn high_resolution_is_bounded_and_keeps_aspect_ratio() {
        for (w, h, size) in [(1920, 1080, [1280, 720]), (1080, 1920, [720, 1280])] {
            let pixels = vec![127; w * h * 4];
            let output =
                convert(&pixels, 0, (w * 4) as i32, w as u32, h as u32, BUFFER_LEN).unwrap();
            assert_eq!(output.size, size);
            assert_eq!(output.pixels.len(), 1280 * 720);
            assert_eq!(
                output.pixels.last().unwrap().to_array(),
                [127, 127, 127, 255]
            );
        }
    }

    #[test]
    fn capture_errors_are_actionable_without_opening_a_device() {
        for (code, word) in [
            (1, "Mídia"),
            (2, "Nenhuma"),
            (3, "Permita"),
            (4, "indisponível"),
            (5, "demorou"),
            (6, "formato"),
            (-1, "permissões"),
        ] {
            assert!(image(code, 1, 1, &[0; 4]).unwrap_err().contains(word));
        }
    }
}
