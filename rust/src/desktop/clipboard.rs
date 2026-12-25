//! The clipboard. It has a thread of its own, because a display that does not answer holds
//! up whoever talks to it.

use std::sync::mpsc::{channel, Receiver, Sender};
use std::thread;
use std::time::Duration;

/// Why a text was not copied, if it was not.
pub type Outcome = Result<(), String>;

pub struct Clipboard {
    orders: Option<Sender<(String, Sender<Outcome>)>>,
    /// Closes when the thread has ended.
    end: Receiver<()>,
}

impl Clipboard {
    /// `copier` makes the function that copies a text.
    pub fn start<F>(copier: impl FnOnce() -> F + Send + 'static) -> Self
    where
        F: FnMut(String) -> Outcome,
    {
        let (orders, inbox) = channel::<(String, Sender<Outcome>)>();
        let (ending, end) = channel();
        let work = move || {
            let mut copy = copier();
            for (text, answer) in inbox {
                // Who asked may have given up waiting, or copy something else by now.
                let _ = answer.send(copy(text));
            }
            drop(copy);
            drop(ending);
        };
        // Without the thread there is no answer, and that is told.
        let _ = thread::Builder::new().name("clipboard".into()).spawn(work);
        Self {
            orders: Some(orders),
            end,
        }
    }

    /// Asks to copy `text`. The outcome comes later, or never.
    pub fn copy(&self, text: String) -> Receiver<Outcome> {
        let (answer, outcome) = channel();
        if let Some(orders) = &self.orders {
            // If the thread is gone, so is the answer.
            let _ = orders.send((text, answer));
        }
        outcome
    }
}

impl Drop for Clipboard {
    /// Lets the thread finish. The last text may still be on its way, and on Linux another
    /// program may take it over only now.
    fn drop(&mut self) {
        self.orders = None;
        let _ = self.end.recv_timeout(Duration::from_secs(1));
    }
}

/// Copies with the clipboard of this system.
#[cfg(all(feature = "clipboard", not(test)))]
pub fn system() -> impl FnMut(String) -> Outcome {
    // On Linux, the text is gone with the program that copied it. So this stays open as
    // long as the view.
    let mut open = None;
    move |text| {
        let clipboard = open.take().map_or_else(arboard::Clipboard::new, Ok);
        let copied = clipboard.and_then(|mut clipboard| {
            clipboard.set_text(text)?;
            Ok(clipboard)
        });
        open = Some(copied.map_err(|error| error.to_string())?);
        Ok(())
    }
}

/// Tests have none either, whatever they do: what the user copied must not get lost.
#[cfg(any(test, not(feature = "clipboard")))]
pub fn system() -> impl FnMut(String) -> Outcome {
    |_| Err("this build has none".into())
}
