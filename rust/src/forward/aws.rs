//! AWS Session Manager forwards through a plugin that listens for nothing else.

use serde_json::Value;

use super::{port, Forwards};
use crate::program::Program;

pub fn read(program: &Program) -> Option<Forwards> {
    if !program.runs("session-manager-plugin") {
        return None;
    }
    // Its words are the response, which holds a token, the region, the operation, the
    // profile, the request and the endpoint. macOS leaves out an empty profile.
    let target = program.args().iter().find_map(|word| target(word));
    Some(Forwards::all("AWS SSM", target))
}

/// The port that a request asks for.
fn target(request: &str) -> Option<u16> {
    let request: Value = serde_json::from_str(request).ok()?;
    port(request["Parameters"]["portNumber"][0].as_str()?)
}

#[cfg(test)]
mod tests {
    use crate::forward::sample::listener;

    #[test]
    fn the_plugin_of_aws_forwards_to_the_port_of_its_request() {
        for (request, target) in [
            (
                r#"{"Target":"i-1","Parameters":{"portNumber":["3306"],"localPortNumber":["0"]}}"#,
                Some(3306),
            ),
            (
                r#"{"Target":"i-1","Parameters":{"host":["db.invalid"],"portNumber":["5432"]}}"#,
                Some(5432),
            ),
            (
                r#"{"Target":"i-1","Parameters":{"portNumber":["ssh"]}}"#,
                None,
            ),
            (r#"{"Target":"i-1"}"#, None),
            ("{", None),
        ] {
            // Without a profile there is an empty word, except on macOS.
            for profile in ["work ", " ", ""] {
                let command = format!("session-manager-plugin {{\"TokenValue\":\"private\"}} eu-west-1 StartSession {profile}{request} https://ssm.invalid");
                let expected = Some(("AWS SSM", target));
                assert_eq!(listener(&command, 8080), expected, "{command}");
            }
        }
        assert_eq!(
            listener("session-manager-plugin.exe", 8080),
            Some(("AWS SSM", None))
        );
        for command in [
            "aws ssm start-session --target i-1",
            "amazon-ssm-agent",
            "session-manager",
        ] {
            assert_eq!(listener(command, 8080), None, "{command}");
        }
    }
}
