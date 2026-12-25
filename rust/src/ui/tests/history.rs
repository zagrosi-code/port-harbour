//! The graph of the past beside the totals.

use super::*;

#[test]
fn the_graph_ends_at_now_and_names_the_time_that_it_shows() {
    let mut app = harbour();
    // Nothing for long, and then one more server with every scan.
    let past = (1..=240_u64).map(|at| at.saturating_sub(232));
    (app.hist_total, app.peak_total) = (past.collect(), 8);
    for width in [80, 81, 99, 100, 124, 200, 313, 314, 400] {
        let drawn = text(&screen(&mut app, width, 40));
        let top = drawn.iter().position(|line| line.contains("╔ HISTORY "));
        // The box in the middle, between its edges.
        let inside = |y: usize| drawn[top.unwrap() + y].split('║').nth(3).unwrap();
        let columns = inside(1).chars().count();
        let shown = columns.min(240);
        let lowest = inside(7).trim_end();
        assert!(lowest.ends_with(" ▆███████"), "{width}: {lowest}");
        assert_eq!(lowest.chars().count(), shown, "{width}");
        // The totals have the most as well.
        let most = if columns < 22 { "" } else { "  max 8" };
        let label = format!("now 7{most}  span {shown}s");
        assert_eq!(inside(1).trim_end(), label, "{width}");
    }
}
