# Changelog

## 0.5.0 – Harbour Lights – 2026-12-27

- A new look, with the lighthouse as the icon. The harbour fits every window, from a narrow side bar to a wide tab, and stays sharp. The town, the quay and the palazzo follow the hour and the weather, a server that holds much memory lies deeper in the water, and one that keeps the processor busy smokes more. Of containers nobody can tell.
- Every vessel and empty berth has its number and a lamp on one plate, and where there is room it says TAKEN, MISSING, STARTING, LATE or FAILED for a port that is not as your project expects it. The lighthouse shines on what you have chosen, or else on each port that needs you, one after the other.
- The inspector has the same lamps and words, lettering of its own and a portrait of the chosen vessel. Expected ports that are taken or missing stand first, a row shows the name that your project gives its port, and search finds words such as “idle”. The **Sockets** tab is now **Ports**, and **Clear** is **Back to list**. The counts stand above the list or in the corner of the sky, and the small map is gone. High-contrast themes keep the colours and typeface of VS Code.
- Start a missing server from its empty berth with a VS Code task or a service of your Compose files, or several at once with **Port Harbour: Start Expected Servers…**. A pilot boat waits in the berth, and you hear if the start fails.
- See what each server takes, together with all that it started: memory in the list, the details, the terminal view, `list` and `find`, and processor time in the first three. Put the lists in either order, heaviest first. In these two orders the cursor of the terminal view stays on the first line until you take a row, an exception to 0.2.0, where the selected row stays selected across scans and sorting.
- `portharbour check` says of each port that a project expects whether it is up, unclear, taken or missing. It can wait for the missing ones, answer in JSON and tell a script by its exit code. The live list shows taken and missing ports above the others.
- More tunnels are recognised: localtunnel, bore, zrok, Dev Tunnels, Tailscale and `ssh -R`. Where a tunnel asks for a password, a token or an account, the port says `Network`, and why, and no longer `Internet`.
- The terminal view has the colours, lamps and words of the harbour. Before it stops a process it looks again, and refuses if the process has opened a forward or a tunnel or left the port. A copy over SSH goes to the terminal in front of you, the history ends at now and columns come as soon as they fit.
- **Port Harbour: Tidy Up Leftover Servers…** spares a server whose project is open in another window that Port Harbour knows of. The containers of a Docker that runs as root are freighters, on Windows a stop says that it ends a process at once, and a socket that closes during a scan no longer gets another owner. Each package holds the notices of the libraries in it.
- A harbour in a tab comes back to life when VS Code restarts its extensions, as after an update of one. After <kbd>Esc</kbd> in a list that a button of the harbour has opened, the keyboard is back in the harbour.

## 0.4.0 – Ghost Ships – 2026-12-25

- Every listening port has a vessel with its number on the hull, and the vessel shows what listens there: a sailing boat for a front end, a ferry for an API, a tanker for a database, a freighter for a container. Port Harbour now recognises more than 40 frameworks, servers and databases instead of 12, from Astro and FastAPI to Kafka and Ollama.
- Do something about a port, in its details or from the Command Palette: open it in the browser, copy its address, open its project folder or a terminal there, or stop it. The question before a stop names the program and its project.
- List the ports that a project expects in `harbour.expectedPorts`, or let **Port Harbour: Suggest Expected Ports…** find them. An empty berth waits for each server that is missing. A vessel in the place of another says TAKEN, and you can copy the next free port.
- Dev servers that you forgot about turn into ghost ships. **Port Harbour: Tidy Up Leftover Servers…** stops the ones that you pick.
- Watch a port, and VS Code tells you when its server stops, comes back or gives way to another, even with the harbour out of sight. The new Log tab lists what started, stopped, restarted or took over a port, and exports it as CSV or JSON.
- Start, stop and restart containers in the Docker tab and follow their logs. They are grouped by Compose project, show their health and give their names to the ports that they publish.
- See who can reach a port: `Localhost`, `Network` or `Internet`. More forwards and tunnels are recognised: autossh, socat, cloudflared, ngrok, AWS Session Manager, the Google Cloud proxies, WSL and, on macOS and Windows, VS Code itself.
- Find your way through the harbour with the arrow keys. It stands still when your system, VS Code or **pause world** asks for that, follows high-contrast themes and draws less while you are busy elsewhere.
- The terminal view folds projects, shows details of the selected row, opens its page or folder and copies its address. `portharbour list`, `find`, `wait` and `kill` do single jobs and can answer in JSON. `kill` refuses forwards, tunnels, container engines and ports with several owners.
- **Four things work differently from before.** In the terminal view only `y` confirms a stop, and Enter no longer does. Container engines and programs that keep a tunnel open are protected like forwards and cannot be stopped from Port Harbour. Chimes no longer sound for every port at the first scan. The settings of a folder no longer change `harbour.binaryPath`, so that no project can choose the program that runs.

## 0.3.0 – Yacht Club – 2026-12-15

- Spot explicit SSH, SOCKS and kubectl forwards. Mark other visible TCP listeners as forwards from the Sockets tab.
- Filter for connected or idle listeners, see the last observed connection and watch moored yachts turn into deck parties. Thanks to [OrcaCl](https://github.com/zagrosi-code/port-harbour/discussions/1) for the idea.
- Mute both views, silence hidden views and close the harbour without stopping monitored services.
- See connection counts and forward labels in the terminal and JSON scanner. Protect processes that own detected forwards from accidental termination.

## 0.2.0 – 2026-12-02

- See which project and framework own a listening port. Port Harbour recognizes common launch patterns for Next.js, React, Vite, Angular, Express, Spring Boot, Django, Flask, PostgreSQL, MongoDB, and Redis, including on custom ports.
- Find sibling services under their shared project root in the socket list. Filter by project or framework, or select a boat to inspect its owner. Conventional port hints are labelled separately.
- Keep the same terminal socket selected across scans and sorting. Process termination rechecks the selected owner before signalling.
- Recover from scanner restarts and Docker interruptions. Newly opened views receive the latest available scan or startup error.
- Switch harbour themes without waiting for another scan, and dismiss first-run help in narrow sidebars using the keyboard or mouse.
