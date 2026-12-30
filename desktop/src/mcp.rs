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

fn tools() -> &'static Value {
    static TOOLS: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    TOOLS.get_or_init(|| {
        serde_json::from_str(include_str!("../tools.json")).expect("valid MCP catalog")
    })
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
    fn catalog_describes_local_effects_and_retries() {
        let mut initialized = true;
        let list = respond(
            &json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}),
            &mut initialized,
        )
        .unwrap();
        let mut names = std::collections::HashSet::new();
        for tool in list["result"]["tools"].as_array().unwrap() {
            let name = tool["name"].as_str().unwrap();
            assert!(names.insert(name), "duplicate {name}");
            // Job completion updates the panel's last result even for diagnostics.
            let (read_only, destructive, repeatable) = match name {
                "studio_status"
                | "studio_metrics"
                | "studio_settings"
                | "studio_results"
                | "studio_timeline"
                | "studio_command"
                | "studio_tablet_status" => (true, false, true),
                "studio_cancel" => (false, true, true),
                "studio_tablet" => (false, false, true),
                "studio_run"
                | "studio_configure"
                | "studio_snapshot"
                | "studio_restore"
                | "studio_suite"
                | "studio_render"
                | "studio_tablet_close" => (false, true, false),
                "studio_benchmark"
                | "studio_probe"
                | "studio_storage"
                | "studio_system"
                | "studio_memory"
                | "studio_event_loop"
                | "studio_frequency_sweep"
                | "studio_gain"
                | "studio_noise"
                | "studio_clipping"
                | "studio_gate"
                | "studio_limiter"
                | "studio_batch_benchmark"
                | "studio_regression"
                | "studio_integrity" => (false, false, false),
                _ => panic!("Review annotations for {name}"),
            };
            let hints = &tool["annotations"];
            for (key, expected) in [
                ("readOnlyHint", read_only),
                ("destructiveHint", destructive),
                ("idempotentHint", repeatable),
                ("openWorldHint", false),
            ] {
                assert_eq!(hints[key].as_bool(), Some(expected), "{name}.{key}");
            }
        }
        assert_eq!(names.len(), 31);
    }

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
            31
        );
        assert_eq!(
            respond(&req("tools/call"), &mut state).unwrap()["error"]["code"],
            -32602
        );
    }
}
