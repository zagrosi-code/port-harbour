//! What a whole screen has, wide and narrow.

use super::*;

#[test]
fn wide_screen_shows_every_panel_and_column() {
    let mut app = harbour();
    app.listening_only = false;
    app.parts[Part::Details as usize] = Show::Never;
    app.top_procs = [("node", 4), ("a-long-process-name", 1)]
        .map(|(name, count)| ProcAgg {
            name: name.into(),
            count,
        })
        .to_vec();
    let expected = "
                                                █▀█ █▀█ █▀█ ▀█▀   █ █ ▄▀▄ █▀█ █▀▄ █▀█ █ █ █▀█
                                                █▀▀ █▄█ █▀▄  █    █▀█ █▀█ █▀▄ █▄█ █▄█ █▄█ █▀▄

                                                           ░▒▓ live port radar ▓▒░

 ◢ LIVE 1000ms  scope=ALL  sort=project ▲  rows=7  scan   42ms
╔ STATS ═══════════════════════╗╔ HISTORY ═════════════════════════════════════════════════════════╗╔ TOP PROCS ═══════════════════════════╗
║TOTAL     7   PEAK 9          ║║now 7  max 9  span 4s                                             ║║node       ██████████████████   4     ║
║TCP       6   UDP  1          ║║  █                                                               ║║a-long-pr… █████                1     ║
║LISTEN    6   EST  1          ║║  █▅                                                              ║║                                      ║
║PROCS     4   IPv6 1          ║║  ██                                                              ║║                                      ║
║                              ║║ ▅██                                                              ║║                                      ║
║                              ║║ ███                                                              ║║                                      ║
║                              ║║▅███                                                              ║║                                      ║
╚══════════════════════════════╝╚══════════════════════════════════════════════════════════════════╝╚══════════════════════════════════════╝
╔ PORTS ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════╗
║    PORT  SERVICE / HINT PROJECT / PROCESS REACH       CPU  MEMORY STATE       PROTO PID     USER       LOCAL            REMOTE           ║
║▾ shop  2 listeners                                                                                                                       ║
║▶ ● 3000  Next.js        storefront · node Internet   120%   1.4GB LISTEN 2    TCP   4101    dev        127.0.0.1:3000   *:*              ║
║  ● 8000  ~HTTP-dev      node              Localhost    0%    60MB LISTEN idle TCP   4102    ?          127.0.0.1:8000   *:*              ║
║▾ No project  4 listeners, 1 connection                                                                                                   ║
║  ◆ 443   ~HTTPS         ?                 Network       ·       · LISTEN      TCP   ·       ?          *:443            *:*              ║
║  ● 1080  socks fwd      ssh               Localhost     ·     9MB LISTEN      TCP   71      ?          127.0.0.1:1080   *:*              ║
║  ● 5353  ·              name-responder-h… ·             ·       · LISTEN      UDP6  ·       _nameresp… *:5353           *:*              ║
║  ● 8080  ssh→80         ssh               Localhost     ·     9MB LISTEN      TCP   71      ?          127.0.0.1:8080   *:*              ║
║  ○ 52011 ·              node              ·             ·       · ESTABLISHED TCP   ·       ?          127.0.0.1:52011  192.0.2.7:443    ║
║                                                                                                                                          ║
║                                                                                                                                          ║
║                                                                                                                                          ║
║                                                                                                                                          ║
╚ 100% is one core ════════════════════════════════════════════════════════════════════════════════════════════════════════════ /work/shop ╝";
    let drawn = text(&screen(&mut app, 140, 32));
    for (row, line) in expected.lines().skip(1).enumerate() {
        assert_eq!(drawn[row], line, "row {row}");
    }
    assert!(drawn[expected.lines().count() - 1].starts_with(" ? help  o open"));
}

#[test]
fn narrow_tables_keep_the_owner_columns() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    for (width, header, row) in [
        (
            80,
            "║    PORT  SERVICE / HINT PROJECT / PROCESS REACH       CPU  MEMORY STATE      ║",
            "║▶ ● 3000  Next.js        storefront · node Internet   120%   1.4GB LISTEN 2   ║",
        ),
        (
            70,
            "║    PORT  SERVICE / HINT PROJECT / PROCESS   REACH       CPU  MEMORY║",
            "║▶ ● 3000  Next.js        storefront · node   Internet   120%   1.4GB║",
        ),
        (
            60,
            "║    PORT  SERVICE / HINT PROJECT / PROCESS REACH       CPU║",
            "║▶ ● 3000  Next.js        storefront · node Internet   120%║",
        ),
        (
            50,
            "║    PORT  SERVICE / HINT PROJECT       REACH    ║",
            "║▶ ● 3000  Next.js        store… · node Internet ║",
        ),
        (
            30,
            "║    PORT  SERVICE   PROJECT ║",
            "║▶ ● 3000  Next.js   storefr…║",
        ),
    ] {
        let drawn = text(&screen(&mut app, width, 14));
        assert!(drawn[0].starts_with(" ◢ LIVE 1000ms"), "{drawn:?}");
        assert!(drawn[2].starts_with(header), "{:?}", drawn[2]);
        assert!(drawn[4].starts_with(row), "{:?}", drawn[4]);
    }
}

#[test]
fn who_reaches_a_server_is_told_in_a_whole_word_or_not_at_all() {
    let mut app = harbour();
    (app.parts, app.has_colors) = ([Show::Never; 3], false);
    for width in 40..=130 {
        let drawn = text(&screen(&mut app, width, 14));
        for (row, word) in [
            (2, "REACH"),
            (4, "Internet"),
            (5, "Localhost"),
            (7, "Network"),
        ] {
            assert_eq!(
                drawn[row].contains(word),
                width >= 48,
                "{width}: {}",
                drawn[row]
            );
        }
    }
}

#[test]
fn a_project_has_one_header_and_no_row_repeats_its_name() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    let drawn = text(&screen(&mut app, 80, 24));
    let headers: Vec<_> = drawn.iter().filter(|line| line.contains('▾')).collect();
    assert_eq!(headers.len(), 2, "{drawn:#?}");
    assert!(
        headers[0].starts_with("║▾ shop  2 listeners "),
        "{headers:?}"
    );
}

#[test]
fn five_projects_and_the_details_fit_80_by_24_also_while_filtering() {
    let mut app = App::new();
    app.conns = (0..5)
        .map(|i| listener(3000 + i, Some(&format!("/work/shop{i}")), "", "Vite"))
        .collect();
    for filter in ["", "shop"] {
        app.filter = filter.into();
        app.apply_filter_and_sort();
        let drawn = text(&screen(&mut app, 80, 24)).join("\n");
        for part in ["╠ DETAILS ═", "3000", "3001", "3002", "3003", "3004"] {
            assert!(drawn.contains(part), "{part} in\n{drawn}");
        }
    }
}
