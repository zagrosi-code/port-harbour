//! Servers for the unit tests and for the tests of the built program: the test
//! program that is running, started again in its own process.

use std::io::{self, BufRead, BufReader, ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::process::{self, Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::{env, fs};
#[cfg(unix)]
use std::{
    ffi::OsStr,
    os::{fd::OwnedFd, unix::process::CommandExt},
    path::Path,
};

const PORT: &str = "PORTHARBOUR_TEST_PORT";
/// The one test that a server process runs. It belongs in its arguments.
pub const SERVE: &str = "serve_until_stopped";
/// Among its arguments, this gives a server datagrams and a connection as well.
pub const BUSY: &str = "busy";
/// Among its arguments, this makes a server a client of its port. It listens nowhere.
pub const CLIENT: &str = "as-client";

/// Lets one test run at a time. While a test starts a process, that process holds
/// copies of every socket in this one, so another test would see too many owners.
pub fn turn() -> MutexGuard<'static, ()> {
    static TURN: Mutex<()> = Mutex::new(());
    TURN.lock().unwrap_or_else(PoisonError::into_inner)
}

/// This program under the name of another one, in a folder of its own.
pub struct Program {
    folder: PathBuf,
    pub path: PathBuf,
}

impl Program {
    pub fn named(name: &str) -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let number = NEXT.fetch_add(1, Ordering::Relaxed);
        let this = env::current_exe().unwrap();
        // A link has to stay on the same file system.
        let folder = this.with_file_name(format!("{name}-{}-{number}", process::id()));
        // A run that was interrupted under the same process number left its own.
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir(&folder).unwrap();
        let path = folder.join(format!("{name}{}", env::consts::EXE_SUFFIX));
        if cfg!(target_os = "linux") {
            // Linux refuses to start a copy that another test's new process still
            // holds open.
            fs::hard_link(this, &path).unwrap();
        } else {
            // macOS can report any name of a file that has several.
            fs::copy(this, &path).unwrap();
        }
        Self { folder, path }
    }
}

impl Drop for Program {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

/// A server or a client on 127.0.0.1 that stops with this value.
pub struct Server {
    pub process: Child,
    pub port: u16,
    _program: Program,
}

impl Server {
    /// Starts this program under the name of another one, on `port` or, for 0, on
    /// a free one. An absolute path among the arguments is a program that inherits
    /// the socket, where the system allows it.
    pub fn start(name: &str, port: u16, args: &[&str]) -> Self {
        let program = Program::named(name);
        let mut command = Command::new(&program.path);
        command.args(args);
        let mut server = Self::launch(program, command, port);
        server.wait_for_port();
        server
    }

    /// Runs `command`, which starts `program` now or later.
    pub fn launch(program: Program, mut command: Command, port: u16) -> Self {
        let process = command
            .env(PORT, port.to_string())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("start a server");
        Self {
            process,
            port,
            _program: program,
        }
    }

    pub fn wait_for_port(&mut self) {
        let mut output = BufReader::new(self.process.stdout.as_mut().unwrap());
        let mut said = String::new();
        self.port = loop {
            let start = said.len();
            let length = output.read_line(&mut said).unwrap();
            assert!(length > 0, "the server did not start: {said}");
            if let Some(port) = said[start..].strip_prefix("serving ") {
                break port.trim().parse().unwrap();
            }
        };
    }

    pub fn pid(&self) -> u32 {
        self.process.id()
    }

    pub fn is_running(&mut self) -> bool {
        self.process.try_wait().unwrap().is_none()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        // Waiting closes the server's input, which ends it.
        let _ = self.process.wait();
    }
}

/// The server itself. It does nothing in an ordinary test run.
#[test]
fn serve_until_stopped() {
    let Ok(port) = env::var(PORT) else { return };
    let mut input = String::new();
    let Ok(port) = port.parse::<u16>() else {
        // An heir only keeps the socket open.
        io::stdin().read_to_string(&mut input).unwrap();
        return;
    };
    if env::args().any(|arg| arg == CLIENT) {
        let client = TcpStream::connect(("127.0.0.1", port)).unwrap();
        announce(client.local_addr().unwrap());
        io::stdin().read_line(&mut input).unwrap();
        return;
    }
    let listener = listen(port);
    let _busy = env::args().any(|arg| arg == BUSY).then(|| {
        let client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let datagrams = UdpSocket::bind(("127.0.0.1", 0)).unwrap();
        (client, listener.accept().unwrap(), datagrams)
    });
    #[cfg(unix)]
    let worker = env::args_os()
        .skip(1)
        .find(|arg| Path::new(arg).is_absolute())
        .map(|program| {
            let mut worker = heir(program, &listener);
            worker.stdin(Stdio::piped()).stdout(Stdio::null());
            worker.spawn().unwrap()
        });
    announce(listener.local_addr().unwrap());
    // A line names the program that this one becomes.
    io::stdin().read_line(&mut input).unwrap();
    #[cfg(unix)]
    if let Some(program) = input.strip_suffix('\n') {
        panic!("{}", heir(program, &listener).exec());
    }
    #[cfg(unix)]
    if let Some(mut worker) = worker {
        // Waiting ends it too.
        worker.wait().unwrap();
    }
}

/// Listens on `port` or, for 0, on a free one that no other program uses for
/// datagrams either. Browsers take many of those.
fn listen(port: u16) -> TcpListener {
    loop {
        let listener = TcpListener::bind(("127.0.0.1", port)).unwrap();
        let number = listener.local_addr().unwrap().port();
        let taken = ["0.0.0.0", "::"].iter().any(|host| {
            UdpSocket::bind((*host, number)).is_err_and(|e| e.kind() == ErrorKind::AddrInUse)
        });
        if port != 0 || !taken {
            return listener;
        }
    }
}

/// Tells the test which port a server has.
fn announce(address: SocketAddr) {
    let mut out = io::stdout();
    writeln!(out, "\nserving {}", address.port()).unwrap();
    out.flush().unwrap();
}

/// This program as `program`, with the socket in place of its error output.
#[cfg(unix)]
fn heir(program: impl AsRef<OsStr>, listener: &TcpListener) -> Command {
    let mut heir = Command::new(program);
    heir.arg(SERVE)
        .env(PORT, "inherited")
        .stderr(OwnedFd::from(listener.try_clone().unwrap()));
    heir
}
