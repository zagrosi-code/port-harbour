<div align="center">

```
█▀█ █▀█ █▀█ ▀█▀   █ █ ▄▀▄ █▀█ █▀▄ █▀█ █ █ █▀█
█▀▀ █▄█ █▀▄  █    █▀█ █▀█ █▀▄ █▄█ █▄█ █▄█ █▀▄
```

**Computer *ports* on a pixel-art *harbour*. Pun + pleonasm (*port* = *harbour*). Both intended. 🚢**

⭐ Now on the VS Code Marketplace: [Port Harbour](https://marketplace.visualstudio.com/items?itemName=zagrosi-code.port-harbour).

</div>

Your dev servers get boats. Forwarded ports get long, double-deck yachts. Your Docker containers light up windows in the red palazzo on the right. The cathedral keeps real time. The lighthouse rotates. The sun rises and sets with your system clock.

<div align="center">

![Port Harbour socket inspector](docs/screenshots/sidebar-sockets.png)

<sub><i>Click a boat or select a socket to inspect its owner.</i></sub>

</div>

## Yacht Club

Open the inspector with the arrow on the right and choose **Sockets → Forwards**. Look for a striped buoy beside an idle yacht. Connect a client and the crew casts off, the DJ starts and the deck lights come on. The harbour has room for six boats. Selecting a listener brings it into the scene.

- **Connected** shows how many established TCP connections the scanner could match to that listener. **Idle** means none were observed in the latest scan. An open connection can be quiet and short connections can fall between scans. The details show when a client was last seen during this run.
- **Unknown** means the scanner could not attribute a count. UDP has no TCP client count. A total of **?** means no count was available. **3+** means at least three clients were observed and some counts were unavailable. These indicators work with the default listener-only view.
- The scanner recognises explicit SSH local forwards (`-L`), SOCKS listeners (`-D`) and common `kubectl port-forward` commands with a known local port. The arrow shows the declared target port when numeric. Forward metadata excludes destination hosts and command lines.
- In a remote window, check which host runs the extension. Only sockets visible there can appear. The stable VS Code API does not list all Ports view tunnels. To track another visible one, choose **All**, select its TCP listener and click **Mark as forward**. Both views share the label until the listener disappears or the scanner stops. **Unmark forward** removes it immediately.

To stop a forward, use the tool that created it, such as VS Code’s **Ports** view. Port Harbour protects processes with recognised or marked forwards from its kill action.

**Mute** silences both harbour views in this VS Code window and remembers the preference. Hidden views stop playing and wait for another gesture. **Close** stops the harbour and its scanners, closes the editor tab and leaves an **Open Harbour** button in the Activity Bar view. Your services keep running. The Command Palette also offers **Port Harbour: Toggle Mute** and **Port Harbour: Close Harbour**.

Thanks to [OrcaCl](https://github.com/zagrosi-code/port-harbour/discussions/1) for the yacht party idea.

## Which project owns this port?

Open **Sockets** to see the project and detected framework beside each listening port. Services in the same Git checkout or supported JavaScript workspace appear together. A React frontend running on Vite and an Express API can share one group while keeping their individual package names. Filter by either name or inspect a socket for its PID, process and project root.

The local scanner recognizes common launch patterns for Next.js, React, Vite, Angular, Express, Spring Boot, Django, Flask, PostgreSQL, MongoDB and Redis. It uses the listener’s process and nearby project files, so detection works on custom ports. When process details are unavailable, the socket still appears. A **port hint** such as Flask on 5000 is the conventional use of that port. Database daemons can be identified without assigning them to an application. Container port mappings remain available in the **Docker** tab.

The terminal starts with sockets grouped by project root. Filter for `forward`, `idle` or `connected`. A number beside LISTEN is the current client count. The scanner’s JSON adds optional `clients` and `forward` fields to TCP listeners, with `kind` and optional `target_port` on a forward. Press **s** to switch the sort order or **/** to filter. A leading **~** marks a conventional port hint. The same detection is available in the scanner’s `--once` and `--stream` JSON as optional `framework`, `project` and `project_root` fields.

## Install

Install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=zagrosi-code.port-harbour), or search for **Port Harbour** in the VS Code Extensions view.

After installing, open it from the Port Harbour Activity Bar icon, the **Port Harbour** status bar item, or the command palette command **Port Harbour: Open**.

## Run from source

1. Install Node 24 and Rust 1.88 or later, then run `npm ci` and `npm ci --prefix webview-ui` from the repository root. Open this folder in VS Code.
2. Press <kbd>F5</kbd> to build the local scanner and extension.
3. In the new window: <kbd>⌘⇧P</kbd> → **Port Harbour: Open**.

Click any audio toggle to wake up the sea, bells, and retro music (browsers gate Web Audio).

## Things to look for

- 🌅 Day/night cycle (golden hour is the prettiest)
- ⛪ Someone waving from the cathedral window
- 🐱 Two cats. One has spots.
- 🐋 A whale. Dolphins. A sea serpent. Glowing jellyfish at night.
- 🛸 UFOs at 3 AM (rare)
- 🍾 A bottle drifting past with a love note
- 🌈 Konami code → CRT mode

## No VS Code? There's a TUI

```sh
cd rust && cargo build --release
./target/release/portharbour
```

<kbd>q</kbd> quit · <kbd>/</kbd> filter · <kbd>s</kbd> sort · <kbd>k</kbd> kill PID · <kbd>?</kbd> help.

## Build

Needs Node 24 and Rust 1.88 or later.

```sh
cargo build --locked --release --manifest-path rust/Cargo.toml
npm ci
npm ci --prefix webview-ui
npm run build
npm test
```

Run `npm run package` to create a VSIX for a supported host in `dist/`. To package a cross-compiled scanner, run `npm run package:target -- <target>` after building its Rust target.

## Credits

Art inspired by [Igor Grincu](https://www.artstation.com/grigoreen) ([LinkedIn](https://www.linkedin.com/in/igor-g-3a152966/)). His harbours are hand-painted. Mine are drawn by code in a `<canvas>` at 30 FPS.

## License

MIT.
