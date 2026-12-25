//! Names as other programs may have them.

use std::path::Path;
use std::time::Instant;

use super::*;
use crate::expected::sample::port;
use crate::expected::State;

#[test]
fn no_name_drives_the_terminal_or_breaks_a_line_at_any_size() {
    let long = "long-".repeat(60);
    let heap = format!("z{}", "\u{335}".repeat(40));
    let names = [
        "evil\u{1b}]0;title\u{7}\u{1b}[2J\u{9b}31m\r\n\t",
        "safe\u{202e}gnp.exe\u{2066}\u{200f}",
        "a\u{200b}\u{200d}\u{feff}b",
        "日本語のとても長いフォルダーの名前",
        "👩\u{200d}💻👍\u{1f3fd}❤\u{fe0f}🇩🇪🇩",
        "שלום مرحبا नमस्ते ไทย",
        "\u{301}\u{302}",
        &heap,
        &long,
    ];
    let mut app = App::new();
    let rows = names.iter().enumerate().map(|(i, &name)| {
        let mut c = listener(3000, None, name, "");
        (c.process, c.user, c.pid) = (name.into(), name.into(), Some(i as u32));
        c.identity.project_root = Some(["/a", "/b"][i % 2]).map(|dir| Path::new(dir).join(name));
        c
    });
    app.conns = rows.collect();
    app.expected.ports = (names.iter().zip(&app.conns))
        .map(|(&name, c)| {
            let mut port = port(3000, name, State::Taken);
            port.by = Some(c.clone());
            port
        })
        .collect();
    app.top_procs = names
        .map(|name| ProcAgg {
            name: name.into(),
            count: 3,
        })
        .into();

    let widths = (1..=130).flat_map(|w| [6, 24].map(|h| (w, h)));
    let heights = (1..=45).flat_map(|h| [20, 80, 130].map(|w| (w, h)));
    for (i, (width, height)) in widths.chain(heights).enumerate() {
        let name = names[i % names.len()];
        // By turns: the list alone, a notice, a question and a filter.
        app.toast = (i % 4 == 1).then(|| (name.into(), Instant::now()));
        app.confirm_kill = (i % 4 == 2).then(|| KillTarget {
            start_time: 1,
            pid: 4101,
            name: name.into(),
            port: 3000,
        });
        app.filter_mode = i % 4 == 3;
        app.filter = if app.filter_mode { name } else { "" }.into();
        app.failure = (i % 5 == 0).then(|| name.into());
        app.parts[i % 3] = [Show::Never, Show::IfRoom, Show::Always][i / 3 % 3];
        app.apply_filter_and_sort();
        app.move_cursor(if i / 8 % 2 == 0 { 1 } else { -1 });
        let lines = text(&screen(&mut app, width, height)).concat();
        let bad = "\u{202e}\u{2066}\u{200f}\u{200b}\u{200d}\u{feff}";
        let is_bad = |c: char| c.is_control() || bad.contains(c);
        assert!(!lines.contains(is_bad), "{width}x{height}: {lines:?}");
    }
}

#[test]
fn a_box_keeps_its_edge_beside_wide_characters() {
    let mut app = App::new();
    let rows = (3000..3020).map(|port| {
        let mut c = listener(port, None, "", "");
        c.process = "港".repeat(40);
        c
    });
    app.conns = rows.collect();
    app.apply_filter_and_sort();
    app.set_toast("copied".into());
    // In one of these widths, the box begins in the middle of a character.
    for width in [60, 61] {
        let drawn = text(&screen(&mut app, width, 16));
        assert!(drawn[13].contains("│ copied │"), "{drawn:#?}");
    }
}
