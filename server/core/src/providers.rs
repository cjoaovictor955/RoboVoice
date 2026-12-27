use serde_json::{json, Value};

use super::space;

pub(super) fn plan(request: &Value) -> Option<Value> {
    let status = || request["status"].as_u64();
    match request["operation"].as_str()? {
        "dialog" => Some(super::dialog::history(request)),
        "query" => Some(Value::String(clean(request["query"].as_str()?, 300))),
        "models" => {
            let catalog = &super::voices()["groq"];
            let available = request["models"]
                .as_array()?
                .iter()
                .filter_map(Value::as_str)
                .filter(|id| catalog[*id].is_array())
                .map(Value::from)
                .collect();
            Some(Value::Array(available))
        }
        "results" => Some(Value::Array(
            request["results"]
                .as_array()?
                .iter()
                .take(6)
                .filter_map(web_result)
                .collect(),
        )),
        "catalog" => Some(Value::Array(
            request["voices"]
                .as_array()?
                .iter()
                .take(100)
                .filter_map(voice)
                .collect(),
        )),
        "recording" => Some(Value::Bool(recording(
            request["mime"].as_str()?,
            request.get("header"),
        ))),
        "retry" => Some(json!(retry_delay(
            status()?,
            request["attempt"].as_u64()?,
            request["seconds"].as_f64(),
            request["random"].as_f64()?,
        ))),
        "search_error" => Some(search_error(status()?)),
        "error" => speech_error(request["provider"].as_str()?, status()?),
        _ => None,
    }
}

// Equivalente a retirar /<[^>]*>/, colapsar espaços e só então truncar.
// Uma abertura sem fechamento torna o restante literal. Nunca buscamos '>'
// de novo nesse sufixo, mesmo se ele contiver milhões de '<'.
fn clean(input: &str, limit: usize) -> String {
    let mut remaining = input;
    let mut output = String::with_capacity(input.len().min(limit));
    let mut pending_space = false;
    let mut allow_tags = true;
    let mut available = limit;
    while available > 0 {
        let Some(c) = remaining.chars().next() else {
            break;
        };
        remaining = &remaining[c.len_utf8()..];
        if allow_tags && c == '<' {
            if let Some((_, tail)) = remaining.split_once('>') {
                remaining = tail;
                pending_space = true;
                continue;
            }
            allow_tags = false;
        }
        if space(c) {
            pending_space = true;
            continue;
        }
        if pending_space && !output.is_empty() {
            output.push(' ');
            available -= 1;
            if available == 0 {
                break;
            }
        }
        pending_space = false;
        output.push(c);
        available -= 1;
    }
    output
}

fn web_result(row: &Value) -> Option<Value> {
    let title = clean(row["title"].as_str()?, 240);
    // A URL já passou pelo parser WHATWG do host.
    let url = row["url"].as_str()?;
    if title.is_empty() || url.is_empty() {
        return None;
    }
    let description = clean(row["description"].as_str().unwrap_or_default(), 700);
    let mut result = json!({"title":title,"url":url,"description":description});
    let age = clean(row["age"].as_str().unwrap_or_default(), 80);
    if !age.is_empty() {
        result["age"] = Value::String(age);
    }
    Some(result)
}

pub(super) fn eleven_id(id: &str) -> bool {
    (5..=100).contains(&id.len())
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

// O catálogo usa limites em unidades UTF-16. Não divida um par substituto.
fn prefix(text: &str, mut units: usize) -> &str {
    for (index, c) in text.char_indices() {
        if c.len_utf16() > units {
            return &text[..index];
        }
        units -= c.len_utf16();
    }
    text
}

fn voice(row: &Value) -> Option<Value> {
    let id = row["id"].as_str()?;
    let name = row["name"].as_str()?.trim_matches(space);
    if !eleven_id(id) || name.is_empty() {
        return None;
    }
    Some(json!({
        "id": id, "name": prefix(name, 100),
        "category": prefix(row["category"].as_str().unwrap_or("voice"), 40),
        "gender": prefix(row["gender"].as_str().unwrap_or_default(), 30),
        "accent": prefix(row["accent"].as_str().unwrap_or_default(), 60),
    }))
}

fn recording(mime: &str, header: Option<&Value>) -> bool {
    let signature: &[u8] = match mime {
        "audio/webm" => &[0x1a, 0x45, 0xdf, 0xa3],
        "audio/ogg" => b"OggS",
        "audio/wav" | "audio/x-wav" => b"RIFF",
        "audio/mp4" | "audio/m4a" | "audio/x-m4a" => b"ftyp",
        "audio/mpeg" | "audio/mp3" => b"ID3",
        _ => return false,
    };
    // O filtro multipart só conhece o MIME. A segunda etapa recebe no máximo 12 bytes.
    let Some(header) = header else { return true };
    let Some(bytes) = header.as_array() else {
        return false;
    };
    let mut data = [0u8; 12];
    if bytes.len() > data.len() {
        return false;
    }
    for (dst, src) in data.iter_mut().zip(bytes) {
        let Some(value) = src.as_u64().and_then(|n| u8::try_from(n).ok()) else {
            return false;
        };
        *dst = value;
    }
    let data = &data[..bytes.len()];
    match signature {
        b"RIFF" => data.starts_with(signature) && data.get(8..12) == Some(b"WAVE"),
        b"ftyp" => data.get(4..8) == Some(signature),
        b"ID3" => data.starts_with(signature) || matches!(data, [0xff, 0xe0..=0xff, ..]),
        _ => data.starts_with(signature),
    }
}

fn retry_delay(status: u64, attempt: u64, seconds: Option<f64>, random: f64) -> Option<u64> {
    if attempt >= 2 || !(0.0..=1.0).contains(&random) {
        return None;
    }
    match status {
        429 => seconds
            .filter(|s| *s > 0.0 && *s <= 8.0)
            .map(|s| (s * 1000.0).ceil() as u64),
        498 | 500.. => Some((450 << attempt) + (random * 120.0).round() as u64),
        _ => None,
    }
}

// Não exponha a mensagem HTTP externa, que pode repetir credenciais.
fn search_error(status: u64) -> Value {
    let (status, code, message) = match status {
        401 => (
            401,
            "brave_invalid_api_key",
            "A chave do Brave Search é inválida ou foi revogada.",
        ),
        403 => (
            403,
            "brave_access_denied",
            "A conta do Brave Search não tem acesso à pesquisa Web.",
        ),
        429 => (
            429,
            "brave_rate_limit",
            "O limite gratuito do Brave Search foi atingido.",
        ),
        _ => (
            if status >= 500 { 502 } else { 400 },
            "brave_search_error",
            "O Brave Search não conseguiu concluir a pesquisa.",
        ),
    };
    json!({"status":status,"code":code,"error":message})
}

fn speech_error(provider: &str, status: u64) -> Option<Value> {
    let article = match provider {
        "Azure" => "do Azure Speech",
        "OpenAI" => "da OpenAI",
        "ElevenLabs" => "da ElevenLabs",
        _ => return None,
    };
    let (status, code, message) = match status {
        401 => (
            401,
            "invalid_api_key",
            format!("A chave {article} é inválida ou foi revogada."),
        ),
        403 => (
            403,
            "access_denied",
            format!("A conta {article} não tem permissão para usar esta voz ou modelo."),
        ),
        429 => (
            429,
            "rate_limit",
            format!("O limite de uso {article} foi atingido. Aguarde e tente novamente."),
        ),
        400..=499 => (
            400,
            "invalid_request",
            format!(
                "A {provider} rejeitou a configuração de voz enviada. Revise o modelo e a voz."
            ),
        ),
        _ => (
            502,
            "unavailable",
            format!("O serviço da {provider} está indisponível no momento. Tente novamente."),
        ),
    };
    Some(
        json!({"status":status, "error":message, "code":format!("{}_{code}", provider.to_ascii_lowercase())}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_once_even_without_closing_tags() {
        assert_eq!(clean("a<b> b </b><incompleto", 100), "a b <incompleto");
        assert_eq!(clean("\u{feff} a📷  z", 3), "a📷 ");
        assert_eq!(clean(">  <a> b\u{85} ", 10), "> b\u{85}");
        assert_eq!(clean(&"<".repeat(2_000_000), 300), "<".repeat(300));
    }

    #[test]
    fn recording_requires_exact_bytes_and_complete_header() {
        for (mime, header) in [
            ("audio/webm", &[0x1a, 0x45, 0xdf, 0xa3][..]),
            ("audio/ogg", b"OggS"),
            ("audio/wav", b"RIFF....WAVE"),
            ("audio/x-wav", b"RIFF....WAVE"),
            ("audio/mp4", b"....ftyp"),
            ("audio/m4a", b"....ftyp"),
            ("audio/x-m4a", b"....ftyp"),
            ("audio/mpeg", b"ID3"),
            ("audio/mp3", &[0xff, 0xe0]),
        ] {
            assert!(recording(mime, None));
            assert!(recording(mime, Some(&json!(header))), "{mime}");
            assert!(
                !recording(mime, Some(&json!(&header[..header.len() - 1]))),
                "{mime}"
            );
        }
        assert!(!recording("audio/ogg", Some(&json!([207, 103, 103, 83]))));
        assert!(!recording("audio/ogg", Some(&json!([335, 103, 103, 83]))));
        assert!(!recording("video/mp4", None));
        assert!(!recording("audio/mp3", Some(&json!([255, 223]))));
    }

    #[test]
    fn retries_only_transient_failures_with_bounded_delays() {
        for status in [498, 500, 503] {
            assert_eq!(retry_delay(status, 0, None, 0.0), Some(450));
            assert_eq!(retry_delay(status, 1, None, 0.5), Some(960));
            assert_eq!(retry_delay(status, 2, None, 0.5), None);
        }
        assert_eq!(retry_delay(429, 0, Some(0.0001), 0.0), Some(1));
        assert_eq!(retry_delay(429, 1, Some(8.0), 0.0), Some(8000));
        assert_eq!(retry_delay(429, 2, Some(1.0), 0.0), None);
        for seconds in [None, Some(0.0), Some(-1.0), Some(8.001)] {
            assert_eq!(retry_delay(429, 0, seconds, 0.0), None);
        }
        assert_eq!(retry_delay(403, 0, Some(1.0), 0.0), None);
    }

    #[test]
    fn voice_catalog_filters_before_emitting_only_public_fields() {
        let mut voices = vec![json!({"id":"ok-id","name":" Ana ", "key":"discard"}); 101];
        voices[0] = json!({"id":"../abc","name":"não"});
        voices[1] = json!({"id":"voice","name":"   "});
        voices[2]["name"] = json!("a".repeat(99) + "📷");
        let result = plan(&json!({"operation":"catalog","voices":voices})).unwrap();
        assert_eq!(result.as_array().unwrap().len(), 98);
        assert_eq!(result[0]["name"], "a".repeat(99));
        assert_eq!(
            result[1],
            json!({"id":"ok-id","name":"Ana","category":"voice","gender":"","accent":""})
        );
    }

    #[test]
    fn filters_model_ids_against_the_speech_catalog() {
        let result =
            plan(&json!({"operation":"models","models":["unknown", 1, super::super::ENGLISH]}));
        assert_eq!(result, Some(json!([super::super::ENGLISH])));
    }
}
