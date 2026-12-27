//! Histórico não confiável de ferramentas. Cada resposta precisa corresponder
//! a exatamente uma chamada autorizada do mesmo turno. Nunca encaminhe campos
//! arbitrários ou mensagens de sistema fornecidas dentro do histórico.
use super::space;
use serde_json::{json, Value};

const MAX_CALLS: usize = 3;
const MAX_ROUNDS: usize = 3;
const PHOTO_NOTE: &str =
    "Esta é a foto recém-capturada pela ferramenta. Analise-a somente se isso fizer parte do pedido.";

struct Policy {
    search: bool,
    photo: bool,
    vision: bool,
}

impl Policy {
    fn arguments(&self, name: &str, args: &Value) -> Option<Value> {
        match name {
            "web_search" if self.search => {
                let query = clipped(&args["query"], 300).unwrap_or_default();
                Some(if query.is_empty() {
                    json!({})
                } else {
                    json!({"query":query})
                })
            }
            "take_photo" if self.photo => Some(if args.is_object() || args.is_array() {
                let mode = if args["facing_mode"] == "environment" {
                    "environment"
                } else {
                    "user"
                };
                json!({"facing_mode":mode})
            } else {
                json!({})
            }),
            _ => None,
        }
    }
}

fn clipped(value: &Value, limit: usize) -> Option<&str> {
    let text = value.as_str()?.trim_matches(space);
    // É suficiente localizar a fronteira do prefixo. Não aloque um vetor
    // com todos os caracteres de uma transcrição ou pesquisa.
    let end = text
        .char_indices()
        .nth(limit)
        .map_or(text.len(), |(i, _)| i);
    Some(&text[..end])
}

fn valid_id(id: &str) -> bool {
    (1..=160).contains(&id.len())
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_.:-".contains(&c))
}

fn image(value: &Value) -> Option<&str> {
    let url = value.as_str()?;
    let data = url.strip_prefix("data:image/jpeg;base64,")?;
    (url.len() <= 1_100_000
        && !data.is_empty()
        && data
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"+/=".contains(&c)))
    .then_some(url)
}

fn round(raw: &Value, policy: &Policy) -> Option<Vec<Value>> {
    let calls = raw["calls"].as_array()?;
    let results = raw["results"].as_array()?;
    let mut outgoing = Vec::with_capacity(MAX_CALLS);
    let mut pairs = Vec::with_capacity(MAX_CALLS);
    for call in calls.iter().take(MAX_CALLS) {
        let (Some(id), Some(name)) = (call["id"].as_str(), call["name"].as_str()) else {
            continue;
        };
        if !valid_id(id) {
            continue;
        }
        let Some(args) = policy.arguments(name, &call["arguments"]) else {
            continue;
        };
        if pairs.iter().any(|&(prior, _)| prior == id) {
            return None;
        }
        pairs.push((id, name));
        outgoing.push(json!({
            "id":id, "type":"function",
            "function":{"name":name, "arguments":args.to_string()}
        }));
    }

    let count = pairs.len();
    if count == 0 || results.len() < count {
        return None;
    }
    let mut messages = vec![json!({
        "role":"assistant", "content":null, "tool_calls":outgoing
    })];
    let mut images = Vec::new();
    for item in &results[..count] {
        let pair = (item["callId"].as_str()?, item["name"].as_str()?);
        let matched = pairs.iter().position(|p| *p == pair)?;
        pairs.swap_remove(matched);
        let text = clipped(&item["content"], 12_000)?;
        messages.push(json!({
            "role":"tool","tool_call_id":pair.0,"name":pair.1,"content":text
        }));
        if policy.vision && pair.1 == "take_photo" {
            if let Some(url) = image(&item["imageDataUrl"]) {
                images.push(json!({"role":"user", "content":[
                    {"type":"text","text":PHOTO_NOTE},
                    {"type":"image_url","image_url":{"url":url}}
                ]}));
            }
        }
    }
    messages.extend(images);
    Some(messages)
}

pub(super) fn history(request: &Value) -> Value {
    let policy = Policy {
        search: request["search"] == true,
        photo: request["photo"] == true,
        vision: request["vision"] == true,
    };
    let mut messages = Vec::new();
    if let Some(rounds) = request["rounds"].as_array() {
        for item in rounds.iter().take(MAX_ROUNDS) {
            if let Some(valid) = round(item, &policy) {
                messages.extend(valid);
            }
        }
    }
    Value::Array(messages)
}

// A resposta vem de fora. O provedor não define quais ferramentas estão
// autorizadas e não pode introduzir argumentos além dos campos permitidos.
pub(super) fn completion(bytes: &[u8], search: bool, photo: bool) -> Option<Value> {
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    let response: Value = serde_json::from_slice(bytes).ok()?;
    let message = &response["choices"][0]["message"];
    let parts: String;
    let content = match &message["content"] {
        Value::String(text) => text.as_str(),
        Value::Array(items) => {
            parts = items
                .iter()
                .filter_map(|part| {
                    part["text"].as_str().or_else(|| {
                        if part["type"] == "text" {
                            part["content"].as_str()
                        } else {
                            None
                        }
                    })
                })
                .collect();
            &parts
        }
        _ => "",
    };
    let policy = Policy {
        search,
        photo,
        vision: false,
    };
    let mut calls = Vec::new();
    if let Some(items) = message["tool_calls"].as_array() {
        // Conte posições antes de filtrar. Uma chamada inválida não promove a quarta.
        for (index, item) in items.iter().take(MAX_CALLS).enumerate() {
            let function = &item["function"];
            let Some(name) = function["name"].as_str() else {
                continue;
            };
            let decoded;
            let raw = match &function["arguments"] {
                Value::String(text) => {
                    decoded = serde_json::from_str::<Value>(text).unwrap_or_else(|_| json!({}));
                    &decoded
                }
                obj @ (Value::Object(_) | Value::Array(_)) => obj,
                _ => &json!({}),
            };
            let Some(arguments) = policy.arguments(name, raw) else {
                continue;
            };
            let id = item["id"]
                .as_str()
                .filter(|v| valid_id(v))
                .map(str::to_owned)
                .unwrap_or_else(|| format!("tool-call-{}", index + 1));
            calls.push(json!({"id":id, "name":name, "arguments":arguments}));
        }
    }
    Some(json!({"reply":content.trim_matches(space), "toolCalls":calls}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn completion_limits_calls_and_collects_text_only() {
        let data = json!({"choices":[{"message":{
            "content":[{"text":"  Bom "},{"type":"image","content":"extra"},{"type":"text","content":"dia!  "}],
            "tool_calls":[
                {"function":{"name":"other"}},
                {"id":"bad id","function":{"name":"web_search","arguments":"{\"query\":\"  teste \",\"extra\":1}"}},
                {"id":"pic","function":{"name":"take_photo","arguments":"{"}},
                {"function":{"name":"web_search"}}
            ]
        }}]}).to_string();
        assert_eq!(
            completion(data.as_bytes(), true, true),
            Some(json!({
                "reply":"Bom dia!", "toolCalls":[
                    {"id":"tool-call-2","name":"web_search","arguments":{"query":"teste"}},
                    {"id":"pic","name":"take_photo","arguments":{"facing_mode":"user"}}
                ]
            }))
        );
        assert_eq!(
            completion(data.as_bytes(), false, false).unwrap()["toolCalls"],
            json!([])
        );
        assert!(completion(b"{", true, true).is_none());
    }

    fn request() -> Value {
        json!({
            "search":true, "photo":true, "vision":true,
            "rounds":[{
                "calls":[
                    {"id":"a", "name":"take_photo", "arguments":{"ignored":"extra"}},
                    {"id":"b", "name":"web_search", "arguments":{"query":" teste "}}
                ],
                "results":[
                    {"name":"web_search","callId":"b","content":"  resultado  ","imageDataUrl":"data:image/jpeg;base64,BAD"},
                    {"name":"take_photo","callId":"a","content":"foto","imageDataUrl":"data:image/jpeg;base64,YWJj"}
                ]
            }]
        })
    }

    #[test]
    fn orders_tool_results_before_photos() {
        let messages = history(&request());
        assert_eq!(messages.as_array().unwrap().len(), 4);
        assert_eq!(
            messages[0]["tool_calls"][0]["function"]["arguments"],
            r#"{"facing_mode":"user"}"#
        );
        assert_eq!(messages[1]["content"], "resultado");
        assert_eq!(
            messages[3]["content"][1]["image_url"]["url"],
            "data:image/jpeg;base64,YWJj"
        );
    }

    #[test]
    fn rejects_duplicate_and_incomplete_pairs() {
        let mut req = request();
        let first = req["rounds"][0]["results"][0].clone();
        req["rounds"][0]["results"][1] = first;
        assert_eq!(history(&req), json!([]));
        let mut req = request();
        req["rounds"][0]["calls"][1]["id"] = json!("a");
        assert_eq!(history(&req), json!([]));
        let mut req = request();
        req["rounds"][0]["results"][0]["name"] = json!("take_photo");
        assert_eq!(history(&req), json!([]));
    }

    #[test]
    fn limits_by_scalar_and_validates_media() {
        let mut req = request();
        req["vision"] = json!(false);
        req["rounds"][0]["results"][0]["content"] = json!("💡".repeat(12_001));
        let messages = history(&req);
        assert_eq!(messages.as_array().unwrap().len(), 3);
        assert_eq!(
            messages[1]["content"].as_str().unwrap().chars().count(),
            12_000
        );
        for url in [
            "https://example.com/",
            "data:image/png;base64,AA",
            "data:image/jpeg;base64,A B",
        ] {
            assert!(image(&json!(url)).is_none());
        }
        assert!(image(&json!(format!(
            "data:image/jpeg;base64,{}",
            "a".repeat(1_100_000)
        )))
        .is_none());
    }

    #[test]
    fn admission_is_explicit_and_finite() {
        let mut req = request();
        req["rounds"] = json!(vec![req["rounds"][0].clone(); 4]);
        assert_eq!(history(&req).as_array().unwrap().len(), 12);
        req["photo"] = json!(false);
        req["search"] = json!("true");
        assert_eq!(history(&req), json!([]));
    }
}
