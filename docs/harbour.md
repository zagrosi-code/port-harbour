# Everything in the harbour

The long version of the [README](../README.md), for the VS Code extension. The [terminal view](terminal.md) has a page of its own.

- [Come in, go out](#come-in-go-out)
- [Read the picture](#read-the-picture)
- [Which project owns this port?](#which-project-owns-this-port)
- [What you can do with a port](#what-you-can-do-with-a-port)
- [Who can reach it](#who-can-reach-it)
- [Forwards](#forwards)
- [Expected ports](#expected-ports)
- [Leftover servers](#leftover-servers)
- [Watches and the log](#watches-and-the-log)
- [Docker](#docker)
- [Without a mouse](#without-a-mouse)
- [Motion, sound and weather](#motion-sound-and-weather)
- [Remote windows](#remote-windows)
- [What is stored](#what-is-stored)
- [Commands](#commands)
- [Settings](#settings)

## Come in, go out

Open the harbour from its icon in the Activity Bar, from the **Port Harbour** item in the status bar or with **Port Harbour: Open in Editor**. **All ports**, at the right edge of the picture or below it in the side bar, opens the list with its details. The **?** in the bottom left corner explains the picture.

**Mute** silences both harbour views in this VS Code window and remembers the preference. **Close** stops both views and their scanners, closes the editor tab and leaves an **Open Harbour** button in the Activity Bar view. Your services keep running.

A harbour that you have opened goes on scanning while it is out of sight, such as behind the Explorer. **Close** ends that. Without an open harbour the scanner still runs for a watch or while somebody waits for a server to start.

## Read the picture

![The harbour by day. Each listening port is a vessel with its number and a lamp on one plate, port 5000, which the project expects for its own server, is TAKEN, the berth at 8025 is MISSING, and the lighthouse shines on it.](screenshots/harbour-day.png)

- Every listening port is a vessel, and its number is on a plate with a lamp for its state. The [README](../README.md#who-sails-what) says which vessel stands for what. That follows from the program and never from the port number.
- A ghost ship is a [leftover server](#leftover-servers).
- A wake means that somebody is connected. On a yacht there is a party instead.
- A vessel that lies deep holds much in memory, and one that smokes a lot keeps the processor busy.
- Buildings are the programs that own the ports. In the red palazzo every lit window is a Docker container that runs, and every crate at its door one that does not. It has 20 windows and room for 8 crates.
- An empty berth waits for a server that your project expects. Where there is room, a plate also says in a word what is wrong: **TAKEN**, **MISSING**, **STARTING**, **LATE** or **FAILED**. A pilot boat lies in the berth of a server that is on its way.
- The lighthouse shines on what you have chosen, or else on each port that is taken, missing, failed or late, one after the other. With nothing to call for, it sweeps the water at night.

| Lamp | State | What it means |
| --- | --- | --- |
| Red can | Taken | A project expects the port, and somebody else has it |
| Amber ring | Missing | A project expects the port, and nothing listens there |
| Amber half | Starting | A server for the port is on its way |
| Bright green cone | Connected | It has clients |
| Plain green cone | Idle | It listens, and no client was seen. Clients of UDP ports are not counted |
| Blue and yellow diamond | Leftover | It has no clients, and its project is not open in any window that Port Harbour knows of: see [leftover servers](#leftover-servers) |

A start that has brought nothing after a minute counts as missing, with the word **Late**. One that ended with an error says **FAILED** in the picture and **Missing** in the list. Where nobody can tell whose server has an expected port, its lamp stays dark until somebody connects.

Point at anything to see what it is, in pixel letters that leave out accents. With the list open, a click on a vessel or a berth shows its portrait and what you can do with it. **+** goes closer to what you have chosen.

## Which project owns this port?

The **Ports** tab groups the listening ports by project. Services in the same Git checkout or supported JavaScript workspace appear together, so a React front end and an Express API can share one group and still keep their package names. Search by state, port, project, framework, process or container, or filter for `Network`, `Forwards`, `Connected`, `Idle` or `Leftover`.

Port Harbour looks at the process that listens and at the project files near it, so it also recognises a server on an unusual port:

- **Front ends:** Angular, Astro, Next.js, Nuxt, React (also with Vite), React Router, Remix, Storybook, SvelteKit, Vite, webpack-dev-server
- **APIs and other web servers:** ASP.NET, Bun, Deno, Django, Express, FastAPI, Fastify, Flask, Go, Gunicorn, Jupyter, Laravel, NestJS, nginx, Ollama, PHP, Phoenix, Puma, Rails, Rust, Spring Boot, Streamlit, Uvicorn
- **Databases and queues:** Elasticsearch, Kafka, MariaDB, Memcached, MinIO, MongoDB, MySQL, PostgreSQL, RabbitMQ, Redis

A **port hint** such as Postgres on 5432 only says what usually has that port. Ports of other users may lack their process, and on macOS they do not appear at all.

Under **All**, the ports that your project expects and does not have come first. A row shows the name that a project gives its port. A UDP row says so, and TCP goes without saying.

**Connected** shows how many established TCP connections the scanner could match to that listener. **Idle** means none were observed in the latest scan. An open connection can be quiet, and short connections can fall between scans. **Unknown** means the scanner could not attribute a count, as where several processes share a port. A UDP row has no count. The total of clients stands in **About**, where **?** means no count was available and **3+** that at least three were seen.

Each row and its details also show what the server takes: its memory and its processor time, together with everything that it started. 100% is one busy core, and memory that several processes share counts for each. Put the list **By project**, **By memory** or **By CPU**, the last two with the heaviest first. Where the system tells nothing, there is no number, such as for a server of another user, a container engine or a service manager. On Windows, processes that live shorter than a scan are not counted.

## What you can do with a port

Select a vessel or a port, or run **Port Harbour: Find Port…** from the Command Palette. You are offered what makes sense for it:

- **Open in browser**, for a port that can have a page
- **Copy address**
- **Open project folder** in a new window, or **Open terminal** in it
- **Watch port** and **End watch**
- **Stop process** or **Stop container**, at the very bottom of the details. Port Harbour asks first and names what it would end. A process gets SIGTERM, so it can clean up, and a stubborn one may stay. On Windows it ends at once.

![The details of port 5000: a portrait of the ferry with its TAKEN plate, buttons to open it in the browser, copy its address, open its folder or a terminal and watch it, the free port 5001 to copy, and its reach, Network.](screenshots/details.png)

Some things cannot be stopped from here: a process with a forward or a tunnel that Port Harbour recognises or that you have marked, and a container engine, which runs every container. **Port Harbour: Stop Process or Container on Port…** leaves these out.

## Who can reach it

| Reach | Meaning |
| --- | --- |
| `Localhost` | Only programs on this computer, unless there is a tunnel that Port Harbour cannot see |
| `Network` | Others on the network too, unless a firewall keeps them out |
| `Internet` | Everybody, through a tunnel |

This is known for TCP ports only. Port Harbour recognises tunnels of cloudflared, ngrok, localtunnel, bore, zrok, Dev Tunnels, Tailscale and `ssh -R`, and reads from the command that started one which port it opens and who may come in. A tunnel that asks for a password, a token or an account, or where nobody can tell, says **Network**, and the details say why. A new `devtunnel host` counts as asking for an account unless it has `--allow-anonymous`, and of one made before nobody can tell. A `cloudflared` tunnel always says `Internet`, and of `ngrok` only `--oauth`, `--oidc` and `--basic-auth` count as asking. What a tool reads from its environment, from a file or from an earlier set-up is not seen, and neither is `tailscale funnel --bg`. A port behind such a tunnel says `Localhost` or `Network`, as it would without one.

If the network can reach a database or a queue, the details usually say how to keep it local.

## Forwards

A forward brings a port from somewhere else to this computer. Port Harbour recognises these by the program that keeps them open:

- SSH with `-L` and `-D`, or from its configuration, also when `autossh` runs it
- `kubectl port-forward`
- `socat`
- `cloudflared access`
- AWS Session Manager
- the Google Cloud proxies for Cloud SQL, AlloyDB and Cloud Run, and `gcloud compute start-iap-tunnel`
- the ports that Windows opens for WSL
- the forwards of VS Code’s remote windows, on macOS and Windows. On Linux mark them yourself, because stopping one would hit VS Code itself.

A label such as **SSH forward → 5432** shows the target port, if the command line names one, and never the destination host. The forward label leaves out the command line. With `harbour.showAll`, though, every connection is a row of its own, with the address at its other end.

To label another one yourself, select its TCP port under **All** and choose **Mark as forward**. The mark lasts until the port disappears or the window closes. **Unmark forward** removes it at once.

To stop a forward, use the tool that created it, such as VS Code’s **Ports** view.

## Expected ports

List the ports that a project needs, each with a name:

```json
"harbour.expectedPorts": {
  "3000": "Web app",
  "5432": "Database"
}
```

In `.vscode/settings.json` everybody who works on the project has them. **Port Harbour: Suggest Expected Ports…** finds candidates in `package.json` scripts and Compose files and lets you pick. It never opens an `.env` file and starts nothing.

Under **Ports**, a line says how many of them are up, such as `2 of 4 expected are up`. The ones that are not stand first:

- **Taken** by somebody else. The row names the next free port, if there is one close by. The details have a button that copies it, once Port Harbour has made sure that it is still free.
- **Missing**: nothing listens, and you can start it.

If nobody can tell whose a server is, the row only says who listens, and the line counts it as one that may be up. Only TCP ports count. On macOS Port Harbour cannot see the servers of other users, so a port that one of them has is called missing.

**Start a missing server** from its empty berth or its details with **Start…**. Pick one of your VS Code tasks or a service of your Compose files. Port Harbour remembers what you picked and names it on the button from then on. **Start with…** picks another, and **Start missing…** or **Port Harbour: Start Expected Servers…** starts several at once. VS Code runs the task as if you had picked it there, and a Compose service is started by `docker` without a shell. Nothing runs without a click, and a task that is running already has its terminal shown instead of running twice. After a minute without a server the berth says **LATE**, and a start that fails brings one message, with the exit code if it got that far. **Show task terminal** leads to what the task printed. A reload of the window ends most tasks, while background tasks go on.

On a Mac, AirPlay takes ports 5000 and 7000 by itself and counts as somebody else.

In a window with several folders each folder can expect its own ports. There can be up to 50 in all, with names of up to 40 characters.

## Leftover servers

A development server is a front end or an API, but never Jupyter, nginx or Ollama. It turns into a ghost ship when all of this is true:

- it runs under your user name
- its project folder is known, and is not one for installed programs, such as `/opt` or a hidden folder in your home (for a Git worktree the place of its repository counts)
- its project is not open in any window that Port Harbour knows of
- it started more than 12 hours ago (`harbour.leftoverHours` changes that)
- no tunnel is known to open it
- Port Harbour has seen no client of its project since it began to look

Choose **Tidy up…** under **Leftover**, or use **Port Harbour: Tidy Up Leftover Servers…**. It lists them with nothing ticked. It asks once, looks at each server again and then stops the ones that you picked. Without an open folder nothing counts as left over. Where several processes share a port, as with `uvicorn --reload`, or a server has a UDP port too, Port Harbour cannot tell and leaves them alone.

## Watches and the log

**Watch port** brings a message when the server there stops, comes back or gives way to another. A change counts once it has lasted ten seconds, so a quick restart is no news. After a message the next one about that port waits for a minute or longer. A watch goes on after a reload and without an open harbour, and then Port Harbour scans at most once every five seconds. The status bar shows an eye with the number of watched ports. The **Close** button pauses the watches until you open the harbour again.

The **Log** tab lists what started, stopped, restarted or took over a port while a harbour view was open or a port was watched. It keeps the last 500 entries, and only in memory: they are gone when you reload or close the window. **Export…** saves them as CSV or JSON.

## Docker

Needs the `docker` command. The **Docker** tab groups your containers by Compose project and shows their health. Unfold one to open its page, start, stop or restart it, or follow its logs in a terminal. In **Ports**, a port that a container publishes has the container’s name.

If your `docker` command talks to another computer, the tab shows the containers there. You can start, stop and restart them, but Port Harbour opens no page of theirs, and no port of this computer is named after them.

On Linux, Docker usually runs as root, and then nobody else can see which program holds its ports. They still get the name of the container, and their vessels are freighters.

With `harbour.docker` turned off, Port Harbour runs no `docker` command.

## Without a mouse

| Key | In the picture |
| --- | --- |
| <kbd>Tab</kbd> | takes you there |
| <kbd>←</kbd> <kbd>→</kbd> | from vessel to vessel, then to the buildings and the scenery |
| <kbd>↑</kbd> <kbd>↓</kbd> | to the nearest one in the next row |
| <kbd>Home</kbd> <kbd>End</kbd> | first and last |
| <kbd>Enter</kbd> or <kbd>Space</kbd> | does what a click does |
| <kbd>Esc</kbd> | to the buttons that start a chosen berth, or else to the list |
| <kbd>+</kbd> <kbd>-</kbd> | zoom |
| <kbd>0</kbd> | usual size |
| <kbd>Shift</kbd> with an arrow | moves the view |

A button such as **Start…** opens a list of VS Code. <kbd>Esc</kbd> closes it, and the keyboard goes back to the harbour.

Screen readers say the same words that the mouse finds.

## Motion, sound and weather

The harbour stands still when your system or VS Code asks for less motion, or when you turn on **pause world** under **Settings**. In a high-contrast theme its labels and the inspector take the colours of that theme. It draws less often while the keyboard is elsewhere and the mouse rests, and not at all while it is hidden.

Sounds wait for your first click in the picture, because browsers ask for one. A hidden view falls silent and waits for another click. Click the jukebox on the quay for retro music. The **Settings** tab has switches for horns, birds, waves and music, and one volume for all.

There you also find four themes and four kinds of weather. The heat map lights up busy buildings, the network graph draws lines between the vessels. You can take a screenshot, and export the look and the sounds as a profile.

The Konami code (↑ ↑ ↓ ↓ ← → ← → b a) turns CRT mode on or off.

The **About** tab has the statistics, your achievements and 17 easter eggs. It ticks off those that you have found since you opened the harbour.

## Remote windows

In a remote window you see the ports of the computer that runs the extension. The Extensions view shows where it is installed. VS Code forwards `localhost` and `127.0.0.1` by itself when you open a page. Before it opens any other address Port Harbour asks, because perhaps only the remote computer can reach it.

## What is stored

Port Harbour sends no telemetry and needs no account. What it keeps stays in VS Code’s storage:

- your choices: sound, the look of the harbour and whether the list is open, and whether you have seen the help and found the jukebox
- for each workspace, the ports that you watch, what you picked to start a port, whether you closed the harbour, what it has told you about a faulty setting, and up to 50 tasks that run in its window, whoever started them: the name of each, its folder or Compose file, when it began and its process ID
- so that Tidy Up can spare a server whose project is open in another window, the paths of the folders that each window has open, of whatever the links in them lead to and of their Git repositories, and the process ID of the window’s extensions. Only your user account can read them, and they lie on the computer where the extension runs. A window takes them back when it closes, and another one clears away what a crash has left.

The log is kept in memory only. Another editor or edition, an older or disabled copy of Port Harbour and another computer leave no record, so before Tidy Up stops anything it asks you to make sure that nothing else needs the server.

## Commands

| Command | What it does |
| --- | --- |
| **Port Harbour: Open in Editor** | Opens the harbour in a tab |
| **Port Harbour: Show in Activity Bar** | Opens it in the side bar |
| **Port Harbour: Close Harbour** | Stops the harbour, but none of your services |
| **Port Harbour: Toggle Mute** | Turns all sounds off or on |
| **Port Harbour: Find Port…** | Finds a port, project, framework, container or process and offers what you can do with it |
| **Port Harbour: Stop Process or Container on Port…** | Stops what you pick, after a question |
| **Port Harbour: Tidy Up Leftover Servers…** | Stops the [leftover servers](#leftover-servers) that you pick |
| **Port Harbour: Suggest Expected Ports…** | Finds [ports to expect](#expected-ports) in the files of the project |
| **Port Harbour: Start Expected Servers…** | Starts the servers of the [expected ports](#expected-ports) that are missing |
| **Port Harbour: Watch Port…** | Begins a [watch](#watches-and-the-log) |
| **Port Harbour: End Watch…** | Ends one or more |
| **Port Harbour: Show Log** | Opens the log |
| **Port Harbour: Export Log…** | Saves all of it as CSV or JSON |

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `harbour.intervalMs` | `1000` | Time between two scans in milliseconds, from 200 to 10000 |
| `harbour.showAll` | `false` | Includes connections as well as ports |
| `harbour.docker` | `true` | Shows Docker containers and names the ports that they publish |
| `harbour.dockerIntervalMs` | `3000` | Time between two looks at Docker in milliseconds |
| `harbour.leftoverHours` | `12` | Age in hours from which a server can count as [left over](#leftover-servers), at least 1 |
| `harbour.expectedPorts` | `{}` | The [ports that a project expects](#expected-ports), each with a name |
| `harbour.binaryPath` | empty | Path of another scanner to use, or `portharbour` for the one on your `PATH`. The settings of a folder cannot change it. |

New values of `harbour.intervalMs`, `harbour.showAll`, `harbour.dockerIntervalMs` and `harbour.binaryPath` apply after you **Close** the harbour and open it again.
