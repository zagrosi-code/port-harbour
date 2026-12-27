//! The colors of the harbour, the same that its panel in VS Code has.

use ratatui::style::Color;

use crate::reach::Reach;

pub const GROUND: Color = Color::Rgb(0x06, 0x0b, 0x14);
pub const PANEL: Color = Color::Rgb(0x0b, 0x14, 0x22);
pub const LINE: Color = Color::Rgb(0x24, 0x34, 0x4c);
pub const BAR: Color = Color::Rgb(0x6f, 0x83, 0xa3);
pub const TEXT: Color = Color::Rgb(0xf7, 0xec, 0xd0);
pub const TEXT_DIM: Color = Color::Rgb(0xa9, 0xb3, 0xc4);
pub const ACCENT: Color = Color::Rgb(0xff, 0xb8, 0x4d);
pub const ON_ACCENT: Color = Color::Rgb(0x1a, 0x12, 0x06);

// For states alone.
pub const OK: Color = Color::Rgb(0x4f, 0xd9, 0x8e);
pub const CALM: Color = Color::Rgb(0x2f, 0x9c, 0x6b);
pub const WARN: Color = Color::Rgb(0xff, 0xdc, 0x6b);
pub const BAD: Color = Color::Rgb(0xff, 0x7a, 0x6b);

// What the light of a lamp does to the dark around it.
pub const OK_GLOW: Color = Color::Rgb(0x12, 0x47, 0x2f);
pub const BAD_GLOW: Color = Color::Rgb(0x5a, 0x1f, 0x1d);
pub const ACCENT_GLOW: Color = Color::Rgb(0x53, 0x37, 0x10);

/// Color for connection state.
pub fn state_color(state: &str) -> Color {
    match state {
        "LISTEN" | "ESTABLISHED" => TEXT,
        "TIME_WAIT" | "CLOSE_WAIT" => WARN,
        "CLOSED" | "FIN_WAIT_1" | "FIN_WAIT_2" | "LAST_ACK" => BAD,
        _ => TEXT_DIM,
    }
}

/// Color for who can reach a server.
pub fn reach_color(reach: Option<Reach>) -> Color {
    match reach {
        Some(Reach::Internet) => BAD,
        Some(Reach::Network) => WARN,
        Some(Reach::Localhost) | None => TEXT_DIM,
    }
}
