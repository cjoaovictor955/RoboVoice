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

#[cfg(test)]
mod tests {
    use super::*;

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
