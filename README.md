<div align="center">

```
█▀█ █▀█ █▀█ ▀█▀   █ █ ▄▀▄ █▀█ █▀▄ █▀█ █ █ █▀█
█▀▀ █▄█ █▀▄  █    █▀█ █▀█ █▀▄ █▄█ █▄█ █▄█ █▀▄
```

**Computer *ports* on a pixel-art *harbour*. Pun + pleonasm (*port* = *harbour*). Both intended. 🚢**

⭐ Now on the VS Code Marketplace: [Port Harbour](https://marketplace.visualstudio.com/items?itemName=zagrosi-code.port-harbour).

</div>

A VS Code extension that draws whatever listens on your computer’s ports as a living harbour.

Your dev servers get boats. Forwarded ports get long, double-deck yachts. Your Docker containers light up windows in the red palazzo on the right. The cathedral strikes the hour. The lighthouse rotates. The sun rises and sets with your system clock.

<div align="center">

![The harbour at golden hour: a vessel for each listening port in front of the old town, and beside it the inspector with the expected ports and the sockets of each project](docs/screenshots/sidebar-sockets.png)

<sub><i>Click a boat or select a socket to inspect its owner.</i></sub>

</div>

## Ask the harbour master

- **Who has port 3000?** Click its boat to see the project, the framework, the process and how long it has been there. Open its page, copy its address, go to its project folder. Or stop it: Port Harbour asks first and names what it would end.
- **Is everybody here?** Note the ports that your project expects. An empty berth waits for each server that is missing. If somebody else has taken the place, the vessel there says TAKEN and you can copy the next free port.
- **Who forgot that one?** A dev server that has been up for half a day without a visitor, for a project that you do not have open, turns into a ghost ship. Tidy up the ones that you pick.
- **Did something just stop?** Watch a port, and VS Code tells you when its server stops, comes back or gives way to another. A log keeps who came and went.
- **Who else can get in?** `Localhost` means this computer only. `Network` means others too, unless a firewall keeps them out. `Internet` means everybody, through a tunnel.
- **What about the containers?** Start, stop and restart them, and follow their logs. This one needs Docker. Everything else works without.

No telemetry, no account. [Everything in the harbour](docs/harbour.md) has the details, with all commands, settings and keys.

## Who sails what

| Vessel | What listens there |
| --- | --- |
| Sailing boat | A front end, such as Next.js or Vite |
| Ferry | An API or another web server |
| Tanker | A database or a queue |
| Freighter | A container |
| Yacht | A port forward |
| Ghost ship | A dev server that you may have forgotten |
| Trawler | Any other program |
| Empty berth | Nobody, although your project expects somebody |

The number on the hull is the port. A wake means that somebody is connected.

## Yacht Club

Look for a striped buoy beside an idle yacht. Connect a client and the crew casts off, the DJ starts and the deck lights come on.

Port Harbour recognises the forwards of SSH, kubectl and [many other tools](docs/harbour.md#forwards). You can mark the ones that it misses. To stop a forward, use the tool that created it, such as VS Code’s **Ports** view. Port Harbour sinks no yachts.

Thanks to [OrcaCl](https://github.com/zagrosi-code/port-harbour/discussions/1) for the yacht party idea.

## Install

Install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=zagrosi-code.port-harbour), or search for **Port Harbour** in the VS Code Extensions view. There are packages for macOS, for Linux on x64 and for Windows on x64.

After installing, open it from the Port Harbour Activity Bar icon, the **Port Harbour** status bar item, or the command palette command **Port Harbour: Open in Editor**. The arrow on the right opens the inspector.

## Things to look for

- 🌅 Day/night cycle (golden hour is the prettiest)
- ⛪ Someone waving from the cathedral window
- 🐱 Three cats. One has spots.
- 🐋 A whale. Dolphins. Glowing jellyfish at night. A sea serpent, too deep to see, but your mouse can find it.
- 🛸 UFOs at 3 AM (rare)
- 🍾 A bottle drifting past with a love note
- 🌈 Konami code → CRT mode

## No VS Code? There's a TUI

```sh
cd rust && cargo build --release
./target/release/portharbour
```

<kbd>q</kbd> quit · <kbd>/</kbd> filter · <kbd>s</kbd> sort · <kbd>k</kbd> kill PID · <kbd>?</kbd> help.

For scripts there are `portharbour list`, `find`, `wait` and `kill`. [In the terminal](docs/terminal.md) has every key, every command and the JSON. [Build it yourself](docs/building.md) has the rest.

## Credits

Art inspired by [Igor Grincu](https://www.artstation.com/grigoreen) ([LinkedIn](https://www.linkedin.com/in/igor-g-3a152966/)). His harbours are hand-painted. Mine are drawn by code in a `<canvas>` at 30 FPS.

## License

MIT.
