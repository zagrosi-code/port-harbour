# In the terminal

The scanner behind the harbour is a program of its own. Without a command it opens a live list of ports. With one it does a single job and ends, which is what scripts want.

With Rust 1.88 or later:

```sh
cargo install --locked --git https://github.com/zagrosi-code/port-harbour
portharbour
```

If you have the repository already, `cargo install --locked --path rust` does the same from its top folder.

![The terminal view: the expected ports that are taken or missing on top, then numbers, history and the programs with the most ports, the ports grouped by project with the taken one selected, its details and the keys](screenshots/terminal.png)

- [Read the list](#read-the-list)
- [Keys](#keys)
- [Commands](#commands)
- [JSON](#json)

## Read the list

Listening ports are grouped by project, and the selected row has its details below the list. Ports with no known project appear under **Without a project**. Ports of other users may lack their process, and on macOS they do not appear at all.

| Sign | Meaning |
| --- | --- |
| Bright `▲` | Connected. Clients were seen |
| Plain `▲` | Idle, or no client count is available |
| `■` | Taken. Another server has the expected port |
| `○` | Missing. The expected port has no server |
| `Vite` | Recognised by its process and its project files |
| `~Vite` | Only a guess: Vite usually has this port |
| `ssh→5432` | A forward and its target port |
| `LISTEN idle`, `LISTEN 2` | No clients, two clients |
| `TCP46` | One server on IPv4 and IPv6 |
| `Localhost` | This computer only, unless there is a tunnel that Port Harbour cannot see |
| `Network` | Others too, unless a firewall keeps them out |
| `Internet` | Anyone, through a tunnel |

Ports that the project expects and does not have stand above the list: who has a taken one, and **Nothing listens** for a missing one. On macOS that can also be the port of another user’s server, which only `portharbour check` notices. In the bar, `expected=3/5` means that three of five surely have their server, **1 may be** counts one more whose server nobody can tell, such as a container’s, which has a line above the list too, and a **?** warns that the setting could not be read in full.

**CPU** and **MEMORY** show what a server takes, together with everything that it started, and the details say both on the line **Running**, after the age. In lists with connections they need a wider window, unless the list is sorted by them. In the orders `cpu` and `memory` the heaviest comes first, and the cursor stays on the first line, whoever is there, until you take a row. <kbd>Home</kbd> takes it back there.

`NO_COLOR` turns the colours off.

## Keys

| Key | What it does |
| --- | --- |
| <kbd>↑</kbd> or <kbd>Shift</kbd>+<kbd>K</kbd>, <kbd>↓</kbd> or <kbd>j</kbd> | Row up, row down |
| <kbd>PgUp</kbd> <kbd>PgDn</kbd> | Ten rows |
| <kbd>Home</kbd> <kbd>End</kbd> | First, last |
| <kbd>Space</kbd> | Fold or unfold the project |
| <kbd>o</kbd> | Open the page in the browser |
| <kbd>c</kbd> | Copy the address |
| <kbd>f</kbd> | Open the project folder |
| <kbd>k</kbd> | Stop the process, after a question that only <kbd>y</kbd> confirms |
| <kbd>y</kbd> | Copy the PID. A message names its process and port |
| <kbd>/</kbd> | Filter. `idle`, `connected`, `forward` and `network` work as well as names and numbers. |
| <kbd>Enter</kbd> | Keep the filter and go back to the list |
| <kbd>Esc</kbd> | Clear the filter or close a box |
| <kbd>s</kbd> <kbd>S</kbd> | Next sort key, reverse |
| <kbd>a</kbd> | Ports only, or ports and connections |
| <kbd>e</kbd> | Only what others can reach |
| <kbd>r</kbd> <kbd>p</kbd> | Refresh now, pause or resume |
| <kbd>+</kbd> <kbd>-</kbd> | Refresh faster, slower |
| <kbd>d</kbd> <kbd>g</kbd> <kbd>b</kbd> | Show or hide details, stats, banner |
| <kbd>?</kbd> | Help |
| <kbd>q</kbd> or <kbd>Ctrl</kbd>+<kbd>C</kbd> | Quit |

A scan can move another server under the cursor, above all in the orders by load. <kbd>k</kbd> then only says why, and works again a second later. After your <kbd>y</kbd> the view looks at the system again before it stops anything. It refuses if the process has left the port or now keeps a forward or a tunnel open, or if the system does not answer within 5 seconds. Stopping sends SIGTERM, so that the process can clean up. On Windows it ends at once. Container engines, and the forwards and tunnels that Port Harbour recognises, cannot be stopped here.

Over SSH a copy goes to the terminal in front of you, by OSC 52. A terminal may ignore it, and tmux does unless its `set-clipboard` is `on`.

These options open the live list in another way:

| Option | What it does |
| --- | --- |
| `--interval <MS>` | Time between two scans, 1000 without it |
| `--all` | Includes connections |
| `--no-banner`, `--no-stats` | Starts without banner or stats |

## Commands

| Command | What it does |
| --- | --- |
| `portharbour list` | Lists the ports that something listens on |
| `portharbour find 3000` | Lists who has this one port |
| `portharbour find vite` | Looks for text in processes, users, addresses, projects, frameworks and reach |
| `portharbour check [FOLDER]` | Says of each port that the project expects whether it is up, unclear, taken or missing. Without `FOLDER` it takes the current one |
| `portharbour wait 3000` | Waits until something listens there, at most 30 seconds or `--timeout <SECONDS>` |
| `portharbour wait 3000 --free` | Waits until nobody does |
| `portharbour kill 3000` | Stops the process there, after a question |
| `portharbour kill 3000 --yes` | Does not ask, for scripts |

Every command takes `--json`. The exit code is `0` when it is done, `1` when nothing was found or the time ran out, and `2` when it was refused, failed or was used the wrong way.

`check` reads `harbour.expectedPorts` from the `.vscode/settings.json` of the folder or the nearest one above it, not from a workspace file, and so does the live list, from the folder that it was started in.

| Word from `check` | Meaning |
| --- | --- |
| `up` | The project’s server has the port |
| `unclear` | Something is there, but nobody can tell whose it is. It counts as there |
| `taken` | Somebody else has the port |
| `missing` | Nothing listens there |

`portharbour check --wait` waits until none is missing, 30 seconds or `--timeout <SECONDS>`. The exit code is `0` if every port is up or unclear, `1` if one is taken or missing, and `2` if the check could not be made, such as when the settings expect no port.

`kill` refuses a port with several owners, a process that it cannot verify, container engines, and the forwards and tunnels that it recognises. After the question it checks that the same process is still there. It does not wait for the end. `portharbour wait 3000 --free` waits until nobody listens at the port any more.

So a script can start a server, wait for it, test it and stop it again. The first line gives up if somebody else is on the port:

```sh
portharbour wait 3000 --free --timeout 0 || exit
npm run dev &
trap 'portharbour kill 3000 --yes || kill $!' EXIT
portharbour wait 3000 --timeout 60 && npm test
```

## Tunnels

The scanner recognises tunnels of cloudflared, ngrok, localtunnel, bore, zrok, Dev Tunnels, Tailscale and `ssh -R`, and reads from the arguments of the running command which port it opens and who may come in. **Internet** means that they let anybody in. Where they ask for a password, a token or an account, or nobody can tell, it says **Network**, and why. A new `devtunnel host` counts as asking for an account unless it has `--allow-anonymous`, and of one made before nobody can tell. A `cloudflared` tunnel always says `Internet`, and of `ngrok` only `--oauth`, `--oidc` and `--basic-auth` count as asking. What a tool reads from its environment, from a file, such as the `RemoteForward` in SSH’s settings, or from an earlier set-up is not seen, and neither is `tailscale funnel --bg`. On Linux a tunnel in a container counts if the container shares the network of the computer.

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
| `ipv6` | Whether the row uses IPv6 |

And these if there is something to say:

| Field | Meaning |
| --- | --- |
| `clients` | Established TCP connections matched to this port |
| `framework`, `project`, `project_root` | What was recognised, the project’s name and its folder |
| `started_at`, `memory_bytes` | Of the process |
| `load` | The server and its children together. `memory_bytes` counts shared memory for each process, `processes` counts the processes and `cpu_percent` is present when two measurements are available. 100% is one busy core |
| `forward` | `kind` is `ssh`, `socks` or `kubectl`. `target_port` is optional. |
| `relay` | The same for any other tool that forwards, such as `socat` or `AWS SSM` |
| `internet` | The tool whose tunnel lets anybody in. ngrok uses this field even when access is restricted |
| `opened_by` | The tunnel tool when access is restricted or unknown, except for ngrok |
| `opened_to` | What the tunnel asks for: `account`, `password`, `token` or `unknown`. For ngrok this stands beside `internet` |
| `tunnel` | The tool, if this row is no forward itself but its process keeps a tunnel or a forward open, which would end with it |
| `keep_local` | The setting that closes a database or a queue to the network |
| `container_engine` | The engine that the process belongs to, such as `docker` |
| `inode` | Linux inode number, only if `pid` is `null` |

The row’s own `memory_bytes` counts only its process. On Windows the load misses work by processes that start and finish between scans.

Forward data never contains destination hosts or command lines.

`wait --json` prints `port`, `open`, `timed_out` and `waited_ms`. `kill --json` prints `port`, `signalled` and `owners`, each with `pid` and `process`. If nothing was stopped, `message` says why and `reason` is one of `nothing_found`, `unknown_owner`, `several_owners`, `owner_changed`, `forward`, `container_engine`, `not_confirmed` and `failed`.

`check --json` gives the path in `settings`, the counts in `expected` and `present`, and any skipped entries as messages in `left_out`. `timed_out` says whether the wait expired and `waited_ms` gives its duration (zero without `--wait`). Each entry in `ports` has `port`, `name` and `state`. When the scanner knows who has the port, `by` holds their row in the same format as `list --json`.
