![Port Harbour: a lighthouse lights the name above boats that carry port numbers](docs/banner.png)

Port Harbour is a VS Code extension that shows what is running on your computer’s ports. Each port that a program listens on is a boat in a pixel-art harbour, with its number on it, and a list beside it groups them by project. You see at a glance whether your project is up, who has port 3000 and which server you forgot to stop, and you can open it, copy its address or stop it right there.

![At night in VS Code, a harbour with a boat for each port, a berth marked MISSING in the light of the lighthouse and, beside them, a list that puts the taken and the missing port first](docs/screenshots/harbour-night.png)

## What you can do

- **Look.** Open the harbour from the lighthouse in the Activity Bar, from **Port Harbour** in the status bar or with **Port Harbour: Open in Editor**. A lamp on each boat says how it is, such as connected or idle. **All ports**, beside the picture or below it, opens the list: ports grouped by project, a search, and the details of whatever you click.
- **Check that your project is up.** Name the ports that it needs, or let Port Harbour suggest them. A missing server leaves an empty berth. A port that somebody else has taken says TAKEN, and you can copy the next free one.
- **Start what is missing.** Click an empty berth, press **Start…** and pick a VS Code task or a Compose service. A pilot boat waits until the server is up, and says if it is late.
- **Act on a port.** Open its page, copy its address, open its folder or a terminal, or stop it. Port Harbour asks before it stops anything, and never stops a forward or a tunnel that it recognises.
- **Clear out what you forgot.** A dev server more than half a day old, with no visitor and a project that is not open in any window that Port Harbour knows of, becomes a ghost ship. **Tidy up…** stops the ones that you pick.
- **Hear about changes.** Watch a port, and VS Code tells you when its server stops, comes back or gives way to another. A log keeps who came and went.
- **See who can get in.** `Localhost` is this computer only, `Network` others too, unless a firewall keeps them out, and `Internet` everybody, through a tunnel. Port Harbour cannot see every tunnel.
- **Watch the load and the containers.** See what memory and processor time your servers take. With Docker, start, stop and restart containers and follow their logs.

<p align="center">
<img src="docs/screenshots/side-bar.png" width="340" align="top" alt="The harbour in the side bar in the evening, with the counts above, a boat for each port, one marked TAKEN and an empty berth marked MISSING">
<img src="docs/screenshots/details.png" width="340" align="top" alt="The details of port 5000: a portrait of its ferry, marked TAKEN, buttons to act on it, the free port 5001 to copy and its reach, Network">
</p>

## Who sails what

![The harbour by day with a sailing boat, a ferry, a freighter, a tanker, a ghost ship, yachts, a trawler and an empty berth](docs/screenshots/harbour-day.png)

| Vessel | What listens there |
| --- | --- |
| Sailing boat | A front end, such as Next.js or Vite |
| Ferry | An API or another web server |
| Tanker | A database or a queue |
| Freighter | A container, whatever is in it |
| Yacht | A port forward |
| Ghost ship | A dev server that you may have forgotten |
| Trawler | Any other program |
| Empty berth | Nobody, although your project expects somebody |

A wake means that somebody is connected. A boat that lies deep holds much memory, and one that smokes a lot keeps the processor busy. Each lit window of the red palazzo is a running container.

Port Harbour recognises the forwards of SSH, kubectl and [many other tools](docs/harbour.md#forwards), and you can mark the ones that it misses. Stop a forward with the tool that made it, such as VS Code’s **Ports** view. Port Harbour sinks no yachts. Look for a striped buoy beside an idle yacht. Connect a client and the party starts. Thanks to [OrcaCl](https://github.com/zagrosi-code/port-harbour/discussions/1) for the yacht party idea.

Look closer for a whale, a sea serpent, cats on the roofs, someone in the bell tower, UFOs at 3 AM and, with the Konami code, an old television.

## Install

Get it from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=zagrosi-code.port-harbour), or search for **Port Harbour** in the Extensions view. There are packages for macOS, for Windows on x64 and for Linux on x64 with glibc 2.34 or later, such as Ubuntu 22.04.

No telemetry, no account, and the harbour stands still while it is hidden. [What it stores](docs/harbour.md#what-is-stored) stays in VS Code’s storage. [Everything in the harbour](docs/harbour.md) has the details, with every command, setting and key.

## In the terminal

The scanner behind the harbour also runs on its own. With Rust 1.88 or later:

```sh
cargo install --locked --git https://github.com/zagrosi-code/port-harbour
portharbour
```

![The terminal view: the expected ports that are taken or missing on top, then numbers and history, the ports grouped by project and the details of the selected one](docs/screenshots/terminal.png)

For scripts there are `portharbour check`, which says whether the ports that your project expects are up, and `list`, `find`, `wait` and `kill`. [In the terminal](docs/terminal.md) has every key, every command and the JSON. [Build it yourself](docs/building.md) has the rest.

## Credits

Art inspired by [Igor Grincu](https://www.artstation.com/grigoreen) ([LinkedIn](https://www.linkedin.com/in/igor-g-3a152966/)). His harbours are hand-painted. Mine are drawn by code in a `<canvas>`.

Computer *ports* in a *harbour*. Pun and pleonasm (*port* = *harbour*), both intended. 🚢

## License

MIT.
