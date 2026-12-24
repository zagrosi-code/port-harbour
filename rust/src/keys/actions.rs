//! What the keys do with the selected line, and why some of them cannot.

#[cfg(test)]
mod tests;

use super::{stop, Action, LineAction};
use crate::app::{App, Project, SortKey};
use crate::desktop::Sight;
use crate::pages;
use crate::terminate::KillTarget;

/// An action that can work, with all that it needs.
enum Deed {
    Fold,
    Open(Sight),
    /// What the user is told that was copied, and the text itself.
    Copy(String, String),
    Stop(KillTarget),
}

pub fn act(app: &mut App, action: LineAction) {
    // Another row may have been selected before, and is out of view.
    app.choose();
    let notice = match prepare(app, action) {
        Err(reason) => reason,
        Ok(Deed::Fold) => return app.toggle_fold(),
        Ok(Deed::Stop(target)) => return stop::ask(app, target),
        Ok(Deed::Open(sight)) => app.desktop.open(sight),
        Ok(Deed::Copy(name, text)) => match app.desktop.copy(&text) {
            Ok(clipboard) => format!("{name} → {clipboard}"),
            Err(reason) => format!("{reason}. To copy by hand: {text}"),
        },
    };
    app.set_toast(notice);
}

/// Whether the bar at the bottom has `action`: only if it would work now.
pub fn is_offered(app: &App, action: Action) -> bool {
    let action = match action {
        Action::Line(action) => action,
        Action::Leave => return !app.filter.is_empty(),
        _ => return true,
    };
    let has_means = match action {
        LineAction::OpenPage | LineAction::OpenFolder => app.desktop.obstacle.is_none(),
        LineAction::CopyAddress | LineAction::CopyPid => cfg!(feature = "clipboard"),
        LineAction::Fold | LineAction::Stop => true,
    };
    has_means && prepare(app, action).is_ok()
}

/// Finds what `action` needs, or says why it cannot work, in words for the user.
fn prepare(app: &App, action: LineAction) -> Result<Deed, String> {
    if app.lines.is_empty() {
        return Err("Nothing is selected".into());
    }
    let row = || {
        app.selected_conn()
            .ok_or("Unfold the project first, with Space")
    };
    Ok(match action {
        LineAction::Fold => {
            if app.sort_key != SortKey::Project {
                return Err(
                    "Only the order by project has something to fold. s changes the order".into(),
                );
            }
            Deed::Fold
        }
        LineAction::OpenPage => {
            let c = row()?;
            if c.proto != "TCP" || c.state != "LISTEN" {
                return Err("Only a TCP listener serves pages".into());
            }
            if let Some(reason) = pages::no_page(c) {
                return Err(reason);
            }
            Deed::Open(Sight::Page(pages::url(c)))
        }
        LineAction::OpenFolder => match app.selected_project() {
            Some(Project::Folder(folder)) => Deed::Open(Sight::Folder(folder)),
            _ => return Err("The project folder of this row is not known".into()),
        },
        LineAction::CopyAddress => {
            let address = pages::address(row()?);
            Deed::Copy(address.clone(), address)
        }
        LineAction::CopyPid => {
            let pid = row()?.pid.ok_or(stop::UNKNOWN)?;
            Deed::Copy(format!("PID {pid}"), pid.to_string())
        }
        LineAction::Stop => Deed::Stop(stop::target(app, row()?)?),
    })
}
