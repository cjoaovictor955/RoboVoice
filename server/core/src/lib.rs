//! Planejamento local de voz e pesquisa. Sem rede, chaves, temporizadores ou estado de sessão.
use serde_json::{json, Value};
use std::{cell::RefCell, sync::OnceLock};

mod dialog;
mod providers;

const ENGLISH: &str = "canopylabs/orpheus-v1-english";
const MAX_INPUT: usize = 64 * 1024;

fn voices() -> &'static Value {
    static LIST: OnceLock<Value> = OnceLock::new();
    LIST.get_or_init(|| {
        serde_json::from_str(include_str!("../../../src/utils/voices.json")).expect("catálogo")
    })
}

fn listed(group: &Value, id: &str) -> bool {
    group
        .as_array()
        .is_some_and(|items| items.iter().any(|v| v["id"] == id))
}

fn space(c: char) -> bool {
    // Mesma classe de espaços de String.trim no JavaScript.
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

fn chunks(input: &str, english: bool) -> Vec<String> {
    let (direction, mut rest) = input
        .split_once(space)
        .filter(|(word, _)| {
            english
                && voices()["directions"].as_array().is_some_and(|items| {
                    items.iter().any(|item| {
                        item["tag"]
                            .as_str()
                            .is_some_and(|tag| tag.eq_ignore_ascii_case(word))
                    })
                })
        })
        .map_or((String::new(), input), |(tag, body)| {
            (format!("{tag} "), body.trim_start_matches(space))
        });
    let limit = 200 - direction.chars().count();
    let mut result = vec![];
    while !rest.is_empty() {
        let mut cut = rest.len();
        let mut best = None;
        let mut priority = 0;
        for (i, (pos, c)) in rest.char_indices().enumerate() {
            if i == limit {
                cut = best.unwrap_or(pos);
                break;
            }
            if i + 1 < limit * 3 / 4 {
                continue;
            }
            let rank = match c {
                '.' | '!' | '?' | '。' | '！' | '？' | '؟' | '\n' => 3,
                ',' | ';' | ':' | '،' | '؛' => 2,
                c if space(c) => 1,
                _ => 0,
            };
            if rank != 0 && rank >= priority {
                priority = rank;
                best = Some(pos + c.len_utf8());
            }
        }
        let (chunk, suffix) = rest.split_at(cut);
        result.push(format!("{direction}{}", chunk.trim_end_matches(space)));
        rest = suffix.trim_start_matches(space);
    }
    result
}

fn xml(text: &str) -> String {
    let mut s = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => s.push_str("&amp;"),
            '<' => s.push_str("&lt;"),
            '>' => s.push_str("&gt;"),
            '"' => s.push_str("&quot;"),
            '\'' => s.push_str("&apos;"),
            _ => s.push(c),
        }
    }
    s
}

fn error(message: &str, code: &str) -> Value {
    if code.is_empty() {
        json!({"error":message})
    } else {
        json!({"error":message,"code":code})
    }
}

fn plan(req: &Value) -> Value {
    let provider = req["provider"].as_str().unwrap_or("");
    let text = req["input"].as_str().unwrap_or("").trim_matches(space);
    let speed = req["speed"].as_f64().unwrap_or(f64::NAN);
    // Distinguir um campo ausente de um valor explicitamente inválido.
    let field = |name: &str, default: &'static str| {
        req.get(name).map_or(default, |v| v.as_str().unwrap_or(""))
    };
    if provider == "groq" {
        let model = field("model", ENGLISH);
        let voice = field("voice", "autumn");
        if text.is_empty() {
            return error("O texto para sintetizar está vazio.", "groq_empty_input");
        }
        let group = &voices()["groq"][model];
        if !group.is_array() {
            return error(
                "O modelo Orpheus selecionado não é suportado.",
                "groq_invalid_model",
            );
        }
        if !listed(group, voice) {
            return error(
                "A voz selecionada não pertence ao idioma do modelo Orpheus escolhido.",
                "groq_invalid_voice",
            );
        }
        if !(0.5..=5.0).contains(&speed) {
            return error(
                "A velocidade da voz do Groq deve estar entre 0,5 e 5.",
                "groq_invalid_speed",
            );
        }
        if text.chars().nth(1200).is_some() {
            return error(
                "O texto pode ter no máximo 1200 caracteres no Groq.",
                "groq_input_too_long",
            );
        }
        return json!({"model":model, "voice":voice, "speed":speed, "chunks":chunks(text,model == ENGLISH)});
    }
    if text.is_empty() {
        return error(
            if provider == "openai" {
                "Texto de entrada (input) está vazio."
            } else {
                "Texto de entrada está vazio."
            },
            "",
        );
    }
    if text.encode_utf16().count() > 4096 {
        return error("O texto pode ter no máximo 4096 caracteres.", "");
    }
    match provider {
        "openai" => {
            let model = field("model", "tts-1");
            let voice = field("voice", "alloy");
            if !matches!(model, "tts-1" | "tts-1-hd") {
                return error("O modelo de voz da OpenAI selecionado não é suportado.", "");
            }
            if !listed(&voices()["openai"], voice) {
                return error("A voz da OpenAI selecionada não é suportada.", "");
            }
            if !(0.25..=4.0).contains(&speed) {
                return error(
                    "A velocidade da voz da OpenAI deve estar entre 0,25 e 4.",
                    "",
                );
            }
            json!({"body":{"model":model,"voice":voice,"input":text,"response_format":"mp3","speed":speed}})
        }
        "elevenlabs" => {
            let voice = field("voice", "21m00Tcm4TlvDq8ikWAM");
            let model = field("model", "eleven_multilingual_v2");
            if !providers::eleven_id(voice) {
                return error("O identificador da voz ElevenLabs é inválido.", "");
            }
            if !listed(&voices()["elevenModels"], model) {
                return error("O modelo de voz ElevenLabs é inválido.", "");
            }
            json!({"voice":voice, "body":{"text":text,"model_id":model,"voice_settings":{"stability":0.5,"similarity_boost":0.75}}})
        }
        "azure" => {
            let region = field("region", "brazilsouth")
                .trim_matches(space)
                .to_lowercase();
            let voice = field("voice", "pt-BR-FranciscaNeural");
            if !(2..=32).contains(&region.len())
                || !region.as_bytes()[0].is_ascii_lowercase()
                || !region.bytes().all(|c| c.is_ascii_alphanumeric())
            {
                return error("A região do Azure Speech é inválida.", "");
            }
            if !listed(&voices()["azure"], voice) {
                return error(
                    "A voz brasileira selecionada não é compatível com o Azure Speech.",
                    "",
                );
            }
            if !(0.5..=2.0).contains(&speed) {
                return error("A velocidade do Azure Speech deve estar entre 0,5 e 2.", "");
            }
            // Math.round usa o inteiro maior quando há empate, inclusive abaixo de zero.
            let rate = (((speed - 1.0) * 100.0) + 0.5).floor() as i32;
            let ssml = format!("<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" xml:lang=\"pt-BR\"><voice name=\"{voice}\"><prosody rate=\"{rate:+}%\">{}</prosody></voice></speak>", xml(text));
            json!({"region":region,"ssml":ssml})
        }
        _ => error("Provedor de voz desconhecido.", "invalid_provider"),
    }
}

// Um pedido por vez na mesma instância, sem callbacks. O host copia a saída
// antes de executar outra chamada. Só o Rust gerencia a memória do vetor.
thread_local! {
    static BUFFER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn reserve(size: usize) -> *mut u8 {
    allocate(size, MAX_INPUT)
}

#[no_mangle]
pub extern "C" fn reserve_provider(size: usize) -> *mut u8 {
    // O limite JSON do Express, mais espaço para os metadados da operação.
    allocate(size, 2 * 1024 * 1024 + 1024)
}

fn allocate(size: usize, limit: usize) -> *mut u8 {
    if size == 0 || size > limit {
        return std::ptr::null_mut();
    }
    BUFFER.with_borrow_mut(|bytes| {
        bytes.resize(size, 0);
        bytes.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn prepare() -> usize {
    transform(|bytes| {
        if bytes.len() > MAX_INPUT {
            return None;
        }
        Some(match serde_json::from_slice::<Value>(bytes) {
            Ok(req) => plan(&req),
            Err(_) => error("Solicitação de voz inválida.", "invalid_request"),
        })
    })
}

#[no_mangle]
pub extern "C" fn prepare_provider() -> usize {
    transform(|bytes| providers::plan(&serde_json::from_slice(bytes).ok()?))
}

// Recebe apenas o corpo da resposta HTTP. Permissões vêm do servidor
// em argumentos separados e nunca de campos do JSON do provedor.
#[no_mangle]
pub extern "C" fn prepare_completion(search: u32, photo: u32) -> usize {
    transform(|bytes| dialog::completion(bytes, search == 1, photo == 1))
}

fn transform(run: impl FnOnce(&[u8]) -> Option<Value>) -> usize {
    BUFFER.with_borrow_mut(|bytes| {
        let Some(result) = run(bytes) else { return 0 };
        bytes.clear();
        if serde_json::to_writer(&mut *bytes, &result).is_err() {
            return 0;
        }
        bytes.len()
    })
}

#[no_mangle]
pub extern "C" fn output() -> *const u8 {
    BUFFER.with_borrow(|bytes| bytes.as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_requests_have_separate_limits() {
        assert!(!reserve_provider(2 * 1024 * 1024).is_null());
        assert!(reserve_provider(3 * 1024 * 1024).is_null());
        assert!(reserve_provider(0).is_null());
        assert!(reserve(65537).is_null());
    }

    #[test]
    fn limits_are_checked_before_rendering() {
        assert!(reserve(65537).is_null());
        assert!(reserve(0).is_null());
        for (provider, speed) in [("groq", 5.1), ("azure", 0.499), ("openai", 4.001)] {
            let result = plan(&json!({"provider":provider,"input":"Oi","speed":speed}));
            assert!(result["error"].is_string());
        }
        for bad in ["x", "regiao/exemplo", "exemplo.com", "a:123", "a?b"] {
            let result = plan(&json!({"provider":"azure","input":"Oi","speed":1,"region":bad}));
            assert!(result["error"].is_string());
        }
    }

    #[test]
    fn voice_and_model_must_match() {
        assert_eq!(
            plan(&json!({"provider":"groq","input":"Olá","voice":"aisha","speed":1}))["code"],
            "groq_invalid_voice"
        );
        let long = "🌎".repeat(1200);
        let result = plan(&json!({"provider":"groq","input":long,"speed":1}));
        assert_eq!(result["chunks"].as_array().unwrap().len(), 6);
        assert_eq!(result["chunks"][0], "🌎".repeat(200));
        assert_eq!(
            plan(&json!({"provider":"groq","input":long+"x","speed":1}))["code"],
            "groq_input_too_long"
        );
    }

    #[test]
    fn escapes_xml_and_keeps_direction() {
        let result = plan(&json!({"provider":"azure","input":"<x> & \"'","speed":0.875}));
        let xml = result["ssml"].as_str().unwrap();
        assert!(xml.contains("-12%") && xml.contains("&lt;x&gt; &amp; &quot;&apos;"));
        let long = "[Calm] ".to_string() + &"uma frase! ".repeat(80);
        let parts = chunks(&long, true);
        assert!(parts.len() > 1);
        assert!(parts
            .iter()
            .all(|s| s.starts_with("[Calm] ") && s.chars().count() <= 200));
    }
}
