//! MCP stdio adapter. Only the interactive studio can open the short-lived local bridge.
use serde_json::{Value, json};
use std::{
    env, fs,
    io::{self, BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, SocketAddrV4, TcpStream},
    path::PathBuf,
    time::Duration,
};

const MAX: u64 = 65536;
const VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

fn tool(name: &str, description: &str, properties: Value, required: &[&str], read: bool) -> Value {
    json!({"name":name,"description":description,"inputSchema":{"type":"object","properties":properties,
        "additionalProperties":false,"required":required},"annotations":{"readOnlyHint":read,"destructiveHint":false,"openWorldHint":false}})
}

fn tools() -> Value {
    let mut dsp = json!({});
    for (key, min, max) in [
        ("gainDb", -24, 24),
        ("gateDb", -90, -10),
        ("highpassHz", 0, 2000),
        ("lowpassHz", 0, 20000),
        ("limiterDb", -24, 0),
        ("gateReductionDb", 0, 80),
        ("voiceMarginDb", 1, 40),
    ] {
        dsp[key] = json!({"type":"number","minimum":min,"maximum":max});
    }
    json!([
        tool(
            "studio_status",
            "Versão, tempo ativo e memória do processo local.",
            json!({}),
            &[],
            true
        ),
        tool(
            "studio_metrics",
            "Últimas medições numéricas do painel e idade da amostra. Sem áudio.",
            json!({}),
            &[],
            true
        ),
        tool(
            "studio_benchmark",
            "Mede o processamento Rust e C++ com sinal sintético e sem microfone.",
            json!({"seconds":{"type":"integer","minimum":1,"maximum":60},"rate":{"type":"integer","minimum":8000,"maximum":96000}}),
            &[],
            true
        ),
        tool(
            "studio_probe",
            "Processa um tom sintético e devolve nível, ruído, frequência e clipping.",
            json!({"hz":{"type":"integer","minimum":80,"maximum":3000},"gainDb":{"type":"number","minimum":-24,"maximum":24}}),
            &[],
            true
        ),
        tool(
            "studio_run",
            "Agenda um teste no painel aberto. Consulte studio_metrics para observar o resultado.",
            json!({"action":{"type":"string","enum":["benchmark","latency","analyze-tone","reset-metrics","pause","resume"]}}),
            &["action"],
            false
        ),
        tool(
            "studio_configure",
            "Ajusta o DSP do laboratório aberto. Não altera credenciais nem ativa o microfone.",
            dsp,
            &[],
            false
        )
    ])
}

fn bridge(request: &Value) -> io::Result<Value> {
    let path = PathBuf::from(env::var_os("LOCALAPPDATA").ok_or(io::ErrorKind::NotFound)?)
        .join("RoboVoice")
        .join("bridge.json");
    let info: Value = serde_json::from_reader(fs::File::open(path)?.take(2048))?;
    let port = info["port"]
        .as_u64()
        .and_then(|n| u16::try_from(n).ok())
        .ok_or(io::ErrorKind::InvalidData)?;
    let token = info["token"]
        .as_str()
        .filter(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
        .ok_or(io::ErrorKind::InvalidData)?;
    let addr = SocketAddrV4::new(Ipv4Addr::LOCALHOST, port);
    let mut stream = TcpStream::connect_timeout(&addr.into(), Duration::from_secs(2))?;
    stream.set_read_timeout(Some(Duration::from_secs(15)))?;
    stream.set_write_timeout(Some(Duration::from_secs(2)))?;
    let payload = json!({"token":token,"name":request["name"],"args":request.get("arguments").cloned().unwrap_or(json!({}))});
    writeln!(stream, "{payload}")?;
    let mut line = String::new();
    BufReader::new(stream).take(MAX).read_line(&mut line)?;
    Ok(serde_json::from_str(&line)?)
}

fn error(id: &Value, code: i32, msg: &str) -> Value {
    json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":msg}})
}

fn respond(input: &Value, initialized: &mut bool) -> Option<Value> {
    let id = &input["id"];
    if input["jsonrpc"] != "2.0" || !input["method"].is_string() {
        return Some(error(id, -32600, "Invalid Request"));
    }
    input.get("id")?;
    let result = match input["method"].as_str()? {
        "initialize" => {
            let protocol = input["params"]["protocolVersion"]
                .as_str()
                .filter(|s| VERSIONS.contains(s))
                .unwrap_or(VERSIONS[0]);
            *initialized = true;
            json!({"protocolVersion":protocol,"capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"robovoice-pc","version":env!("CARGO_PKG_VERSION")}})
        }
        "ping" => json!({}),
        _ if !*initialized => return Some(error(id, -32002, "Initialize first")),
        "tools/list" => json!({"tools":tools()}),
        "tools/call" => {
            let params = &input["params"];
            if !tools()
                .as_array()?
                .iter()
                .any(|t| t["name"] == params["name"])
                || params.get("arguments").is_some_and(|x| !x.is_object())
            {
                return Some(error(id, -32602, "Invalid tool or arguments"));
            }
            let answer=bridge(params).unwrap_or_else(|_|json!({"error":"Abra o modo Teste no RoboVoice e habilite o MCP nesta sessão."}));
            json!({"content":[{"type":"text","text":answer.to_string()}],"isError":answer.get("error").is_some()})
        }
        _ => return Some(error(id, -32601, "Method not found")),
    };
    Some(json!({"jsonrpc":"2.0","id":id,"result":result}))
}

fn main() -> io::Result<()> {
    let mut stdin = io::stdin().lock();
    let mut stdout = io::stdout().lock();
    let mut initialized = false;
    loop {
        let mut buf = Vec::new();
        if stdin.by_ref().take(MAX + 1).read_until(b'\n', &mut buf)? == 0 {
            break;
        }
        if buf.len() as u64 > MAX {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let reply = match serde_json::from_slice(&buf) {
            Ok(request) => respond(&request, &mut initialized),
            Err(_) => Some(error(&Value::Null, -32700, "Parse error")),
        };
        if let Some(out) = reply {
            writeln!(stdout, "{out}")?;
            stdout.flush()?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn handshake_and_discovery() {
        let mut state = false;
        let req = |m: &str| json!({"id":9,"jsonrpc":"2.0","method":m,"params":{"protocolVersion":"2025-06-18"}});
        assert_eq!(
            respond(&req("tools/list"), &mut state).unwrap()["error"]["code"],
            -32002
        );
        assert_eq!(
            respond(&req("initialize"), &mut state).unwrap()["result"]["protocolVersion"],
            "2025-06-18"
        );
        assert!(
            respond(
                &json!({"method":"notifications/initialized","jsonrpc":"2.0"}),
                &mut state
            )
            .is_none()
        );
        assert_eq!(
            respond(&req("tools/list"), &mut state).unwrap()["result"]["tools"]
                .as_array()
                .unwrap()
                .len(),
            6
        );
        assert_eq!(
            respond(&req("tools/call"), &mut state).unwrap()["error"]["code"],
            -32602
        );
    }
}
