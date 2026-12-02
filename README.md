<div align="center">

```
█▀█ █▀█ █▀█ ▀█▀   █ █ ▄▀▄ █▀█ █▀▄ █▀█ █ █ █▀█
█▀▀ █▄█ █▀▄  █    █▀█ █▀█ █▀▄ █▄█ █▄█ █▄█ █▀▄
```

**Computer *ports* on a pixel-art *harbour*. Pun + pleonasm (*port* = *harbour*). Both intended. 🚢**

⭐ Now on the VS Code Marketplace: [Port Harbour](https://marketplace.visualstudio.com/items?itemName=zagrosi-code.port-harbour).

</div>

Your listening sockets are fishing boats moored at the seawall. Your Docker containers light up windows in the red palazzo on the right. The cathedral keeps real time. The lighthouse rotates. The sun rises and sets with your system clock.

<div align="center">

![Sidebar: every port lined up next to its boat](docs/screenshots/sidebar-sockets.png)

<sub><i>Each LISTEN row is a boat at the seawall. Click one to inspect.</i></sub>

</div>

## Which project owns this port?

Open **Sockets** to see the project and detected framework beside each listening port. Services in the same Git checkout or supported JavaScript workspace appear together. A React frontend running on Vite and an Express API can share one group while keeping their individual package names. Filter by either name or inspect a socket for its PID, process and project root.

The local scanner recognizes common launch patterns for Next.js, React, Vite, Angular, Express, Spring Boot, Django, Flask, PostgreSQL, MongoDB and Redis. It uses the listener’s process and nearby project files, so detection works on custom ports. When process details are unavailable, the socket still appears. A **port hint** such as Flask on 5000 is the conventional use of that port. Database daemons can be identified without assigning them to an application. Container port mappings remain available in the **Docker** tab.

The terminal starts with sockets grouped by project root. Press **s** to switch the sort order or **/** to filter. A leading **~** marks a conventional port hint. The same detection is available in the scanner’s `--once` and `--stream` JSON as optional `framework`, `project` and `project_root` fields.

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
