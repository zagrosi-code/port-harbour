# In the terminal

The scanner behind the harbour is a program of its own. Without a command it opens a live list of ports. With one it does a single job and ends, which is what scripts want.

```sh
cd rust && cargo build --release
./target/release/portharbour
```

The rest of this page calls it `portharbour`. To do the same, put it on your `PATH` with `cargo install --locked --path rust`, run from the top folder of the repository.

![The terminal view: numbers, history and the busiest programs on top, then the ports grouped by project, the details of the selected one and the keys](screenshots/terminal.png)

- [Read the list](#read-the-list)
- [Keys](#keys)
- [Commands](#commands)
- [JSON](#json)

## Read the list

Listening ports are grouped by project, and the selected row has its details below the list. What Port Harbour does not recognise stays in the list too.

| Sign | Meaning |
| --- | --- |
| `◆` `●` `○` | A port below 1024, below 49152, above |
| `Vite` | Recognised by its process and its project files |
| `~Vite` | Only a guess: Vite usually has this port |
| `ssh→5432` | A forward and its target port |
| `LISTEN idle`, `LISTEN 2` | No clients, two clients |
| `TCP46` | One server on IPv4 and IPv6 |
| `Localhost` | This computer only |
| `Network` | Others too, unless a firewall keeps them out |
| `Internet` | Anyone, by a tunnel |

`NO_COLOR` turns the colours off.

## Keys

| Key | What it does |
| --- | --- |
| <kbd>↑</kbd> or <kbd>K</kbd>, <kbd>↓</kbd> or <kbd>j</kbd> | Row up, row down |
| <kbd>PgUp</kbd> <kbd>PgDn</kbd> | Ten rows |
| <kbd>Home</kbd> <kbd>End</kbd> | First, last |
| <kbd>Space</kbd> | Fold or unfold the project |
| <kbd>o</kbd> | Open the page in the browser |
| <kbd>c</kbd> | Copy the address |
| <kbd>f</kbd> | Open the project folder |
| <kbd>k</kbd> | Stop the process, after a question that only <kbd>y</kbd> confirms |
| <kbd>y</kbd> | Copy the PID |
| <kbd>/</kbd> | Filter. `idle`, `connected`, `forward` and `network` work as well as names and numbers. |
| <kbd>Esc</kbd> | Leave the filter or close a box |
| <kbd>s</kbd> <kbd>S</kbd> | Next sort key, reverse |
| <kbd>a</kbd> | Listening ports or all sockets |
| <kbd>e</kbd> | Only what others can reach |
| <kbd>r</kbd> <kbd>p</kbd> | Refresh now, pause or resume |
| <kbd>+</kbd> <kbd>-</kbd> | Refresh faster, slower |
| <kbd>d</kbd> <kbd>g</kbd> <kbd>b</kbd> | Show or hide details, stats, banner |
| <kbd>?</kbd> | Help |
| <kbd>q</kbd> or <kbd>Ctrl</kbd>+<kbd>C</kbd> | Quit |

Stopping sends SIGTERM, so that the process can clean up. On Windows it ends at once. Container engines and processes that keep a forward or a tunnel open cannot be stopped here.

These options open the live list in another way:

| Option | What it does |
| --- | --- |
| `--interval <MS>` | Time between two scans, 1000 without it |
| `--all` | Starts with all sockets |
| `--no-banner`, `--no-stats` | Starts without banner or stats |

## Commands

| Command | What it does |
| --- | --- |
| `portharbour list` | Lists the ports that something listens on |
| `portharbour find 3000` | Lists who has this one port |
| `portharbour find vite` | Looks for text in processes, users, addresses, projects, frameworks and reach |
| `portharbour wait 3000` | Waits until something listens there, for 30 seconds or as long as `--timeout <SECONDS>` says |
| `portharbour wait 3000 --free` | Waits until nobody does |
| `portharbour kill 3000` | Stops the process there, after a question |
| `portharbour kill 3000 --yes` | Does not ask, for scripts |

Every command takes `--json`. The exit code is `0` when it is done, `1` when nothing was found or the time ran out, and `2` when it was refused, failed or was used the wrong way.

`kill` refuses a port with several owners, a process that it cannot verify, container engines, and whatever keeps a forward or a tunnel open. After the question it looks again whether the same process is still there. It does not wait for the end, but `portharbour wait 3000 --free` does.

So a script can start a server, wait for it and stop it again:

```sh
npm run dev &
portharbour wait 3000 --timeout 60 && npm test
portharbour kill 3000 --yes
```

## JSON

`portharbour --once` prints one scan as a line of JSON and `portharbour --stream` prints one after another. `--all` and `--interval` work here too. `list --json` and `find --json` print the same format.

| Field | Meaning |
| --- | --- |
| `ts` | When the scan was made, in Unix milliseconds |
| `scan_ms` | How long it took |
| `listening_only` | `false` with `--all` |
| `conns` | The rows |

Every row has these fields:

| Field | Meaning |
| --- | --- |
| `port`, `proto`, `state` | Such as `3000`, `"TCP"` and `"LISTEN"` |
| `pid`, `process`, `user` | `pid` is `null` if the system does not tell |
| `local`, `remote` | Addresses with their ports |
| `service` | What usually has this port, or an empty text |
| `ipv6` | Whether the socket is an IPv6 one |

And these if there is something to say:

| Field | Meaning |
| --- | --- |
| `clients` | Established TCP connections to this listener |
| `framework`, `project`, `project_root` | What was recognised, the project’s name and its folder |
| `started_at`, `memory_bytes` | Of the process |
| `forward` | `kind` is `ssh`, `socks` or `kubectl`. `target_port` is optional. |
| `relay` | The same for any other tool that forwards, such as `socat` or `AWS SSM` |
| `internet` | The tool whose tunnel opens this port to the internet |
| `tunnel` | The tool, if the process keeps a tunnel or a forward open that this row does not show |
| `keep_local` | The setting that closes a database or a queue to the network |
| `container_engine` | The engine that the process belongs to, such as `docker` |
| `inode` | Number of the socket, on Linux only |

Forward data never contains destination hosts or command lines.

`wait --json` prints `port`, `open`, `timed_out` and `waited_ms`. `kill --json` prints `port`, `signalled` and `owners`, each with `pid` and `process`. If nothing was stopped, `message` says why and `reason` is one of `nothing_found`, `unknown_owner`, `several_owners`, `owner_changed`, `forward`, `container_engine`, `not_confirmed` and `failed`.
