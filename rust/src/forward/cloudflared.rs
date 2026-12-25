//! `cloudflared access` listens here for a server that Cloudflare guards.

use super::Forwards;
use crate::program::Program;

pub fn read(program: &Program) -> Option<Forwards> {
    let connects =
        |words: &[&str]| matches!(words, ["access" | "forward", "tcp" | "rdp" | "ssh" | "smb"]);
    (program.is_release_of("cloudflared") && program.args().windows(2).any(connects))
        .then(|| Forwards::all("cloudflared", None))
}

#[cfg(test)]
mod tests {
    use crate::forward::sample::listener;

    #[test]
    fn cloudflared_forwards_when_it_connects_to_a_server() {
        for command in [
            "cloudflared access tcp --hostname db.invalid --url localhost:8080",
            "cloudflared access rdp --hostname pc.invalid --url rdp://localhost:8080",
            "cloudflared --loglevel debug access ssh --hostname pc.invalid --url localhost:8080",
            "cloudflared-linux-amd64 access smb --hostname nas.invalid --url localhost:8080",
            "cloudflared.exe forward tcp --hostname db.invalid -L localhost:8080",
        ] {
            assert_eq!(
                listener(command, 8080),
                Some(("cloudflared", None)),
                "{command}"
            );
        }
        for command in [
            // These listen for their own pages only.
            "cloudflared tunnel --url http://localhost:3000",
            "cloudflared tunnel run --token private work",
            "cloudflared access login https://app.invalid",
            "cloudflared access token -app=https://app.invalid",
            "cloudflared access curl https://app.invalid",
            "cloudflared-operator access tcp",
            "node cloudflared access tcp",
        ] {
            assert_eq!(listener(command, 8080), None, "{command}");
        }
    }
}
