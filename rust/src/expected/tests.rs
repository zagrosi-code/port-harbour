//! The cases that the extension's tests in `scripts/check.test.mjs` read as well.

use std::fs;
#[cfg(unix)]
use std::os::unix::fs::symlink;
#[cfg(windows)]
use std::os::windows::fs::symlink_dir as symlink;
use std::path::Path;

use serde_json::{json, Value};

use super::setting::SETTING;
use super::*;
use crate::app::plain_path;
use crate::conn::sample;
use crate::detect::fixture::Fixture;

fn table(text: &str) -> Value {
    serde_json::from_str(text).unwrap()
}

fn cases(table: &Value) -> impl Iterator<Item = (&str, &Value)> {
    let cases = table.as_array().unwrap().iter();
    cases.map(|case| (case["is"].as_str().unwrap(), case))
}

fn assert_read_as(case: &Value, text: &str, is: &str) {
    let read = setting::read(text);
    let ports = read.as_ref().map(|(ports, _)| ports);
    assert_eq!(json!(ports), case["ports"], "{is}");
    let said = case["left_out"].as_str();
    let said = said.map(|named| format!("left out of {SETTING}: {named}"));
    let told = read.and_then(|(_, faults)| left_out(&faults));
    assert_eq!(told, said, "{is}");
}

#[test]
fn a_settings_file_says_the_same_as_to_the_extension() {
    let table = table(include_str!("../../tests/settings.json"));
    for (is, case) in cases(&table["files"]) {
        assert_read_as(case, case["text"].as_str().unwrap(), is);
    }
    for (is, case) in cases(&table["values"]) {
        let text = json!({ SETTING: case["value"] }).to_string();
        assert_read_as(case, &text, is);
    }
}

#[test]
fn a_strangers_file_has_no_end_of_faults() {
    let twice = format!(r#"{{"{SETTING}": {{"80": ""}}, "{SETTING}": {{"443": ""}}}}"#);
    let (ports, _) = setting::read(&twice).unwrap();
    assert_eq!(ports, [(443, String::new())], "VS Code reads the last one");
    // Whoever follows each bracket with a call of its own runs out of memory.
    let deep = "[".repeat(200_000);
    assert!(setting::read(&deep).is_none());
    let whole = setting::read(&(deep + &"]".repeat(200_000)));
    assert_eq!(whole, Some((vec![], vec![])));

    let wrong = (0..200).map(|i| (format!("port {}", i % 100), "x"));
    let text = json!({ SETTING: Value::from_iter(wrong) }).to_string();
    let (_, faults) = setting::read(&text).unwrap();
    assert_eq!(faults.len(), 50);
    assert!(left_out(&faults).unwrap().len() < 200);
}

/// The folders of the table, in a place that belongs to no repository.
fn folders(table: &Value) -> Fixture {
    let place = Fixture::new();
    fs::remove_dir(place.0.join(".git")).unwrap();
    for name in table["folders"].as_array().unwrap() {
        fs::create_dir_all(place.0.join(name.as_str().unwrap())).unwrap();
    }
    for (name, text) in table["files"].as_object().unwrap() {
        let text = text.as_str().unwrap();
        place.file(name, &text.replace("{place}", &plain_path(&place.0)));
    }
    for (name, target) in table["links"].as_object().unwrap() {
        let target = place.0.join(target.as_str().unwrap());
        symlink(target, place.0.join(name)).unwrap();
    }
    place
}

/// Looks at port 3000 for a project in the folder `open`.
fn look_at(place: &Path, open: &Value, rows: &[Value]) -> Port {
    let row = |row| {
        let mut c = sample::row(row);
        let root = c.identity.project_root.take();
        c.identity.project_root = root.map(|root| place.join(root));
        c
    };
    let conns: Vec<_> = rows.iter().map(row).collect();
    let mut places = Places::of(place.join(open.as_str().unwrap()));
    look(&[(3000, "Web app".into())], &mut places, &conns).remove(0)
}

#[test]
fn a_server_belongs_to_the_same_project_as_for_the_extension() {
    let table = table(include_str!("../../tests/projects.json"));
    let place = folders(&table);
    for (is, case) in cases(&table["compared"]) {
        let row = json!({ "pid": 7, "project_root": case["root"] });
        let port = look_at(&place.0, &case["open"], &[row]);
        assert_eq!(json!(port.state), case["state"], "{is}");
    }
    for (is, case) in cases(&table["servers"]) {
        let rows = case["rows"].as_array().unwrap();
        let port = look_at(&place.0, &json!("work/shop"), rows);
        assert_eq!(json!(port.state), case["state"], "{is}");
        assert_eq!(json!(port.who()), case["who"], "{is}");
        assert_eq!((port.port, &*port.name), (3000, "Web app"), "{is}");
        let is_present = matches!(port.state, State::Up | State::Unclear);
        assert_eq!(count_present(&[port]), usize::from(is_present), "{is}");
    }
}
