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
- [Commands](#commands)
- [Settings](#settings)

## Come in, go out

Open the harbour from its icon in the Activity Bar, from the **Port Harbour** item in the status bar or with **Port Harbour: Open in Editor**. The arrow on the right opens the inspector. The **?** in the bottom left corner explains the picture.

**Mute** silences both harbour views in this VS Code window and remembers the preference. **Close** stops the harbour and its scanners, closes the editor tab and leaves an **Open Harbour** button in the Activity Bar view. Your services keep running.

A harbour that you have opened goes on scanning while it is out of sight, such as behind the Explorer. **Close** ends that. Without an open harbour only a watched port keeps the scanner running.

## Read the picture

- Every listening port is a vessel, and its number is on the hull. The [README](../README.md#who-sails-what) says which vessel stands for what. That follows from the program and never from the port number.
- A ghost ship is a [leftover server](#leftover-servers).
- A wake means that somebody is connected. On a yacht there is a party instead.
- Buildings are the programs that own the ports. The red palazzo is Docker: each lit window is a running container, and the crates in front of it are the others. There are 20 windows and room for 8 crates, and the sign counts them all.
- An empty berth is a port that your project expects and nobody listens on. **TAKEN** hangs from a vessel that lies where your project expects another server. In a crowd there is only room for a small cross beside its number.
- The line at the top shows the numbers: `expected=2/4  listen=10  clients=10  containers=2`. Of the containers it counts only those that run. The small map below it shows the vessels as green dots.

Point at anything to see what it is. Click a vessel or a berth, and the **Sockets** tab of the open inspector shows its details.

## Which project owns this port?

The **Sockets** tab groups the listening ports by project. Services in the same Git checkout or supported JavaScript workspace appear together, so a React front end and an Express API can share one group and still keep their package names. Search by port, project, framework, process or container, or filter for `Network`, `Forwards`, `Connected`, `Idle` or `Leftover`.

Port Harbour looks at the process that listens and at the project files near it, so it also recognises a server on an unusual port:

- **Front ends:** Angular, Astro, Next.js, Nuxt, React (also with Vite), React Router, Remix, Storybook, SvelteKit, Vite, webpack-dev-server
- **APIs and other web servers:** ASP.NET, Bun, Deno, Django, Express, FastAPI, Fastify, Flask, Go, Gunicorn, Jupyter, Laravel, NestJS, nginx, Ollama, PHP, Phoenix, Puma, Rails, Rust, Spring Boot, Streamlit, Uvicorn
- **Databases and queues:** Elasticsearch, Kafka, MariaDB, Memcached, MinIO, MongoDB, MySQL, PostgreSQL, RabbitMQ, Redis

A **port hint** such as Postgres on 5432 only says what usually has that port. Ports of other users may lack their process, and on macOS they do not appear at all.

**Connected** shows how many established TCP connections the scanner could match to that listener. **Idle** means none were observed in the latest scan. An open connection can be quiet, and short connections can fall between scans. **Unknown** means the scanner could not attribute a count. A total of **?** means no count was available, and **3+** means at least three clients were observed and some counts were unavailable.

## What you can do with a port

Select a vessel or a socket, or run **Port Harbour: Find Port…** from the Command Palette. You are offered what makes sense for it:

- **Open in browser**, for a port that can have a page
- **Copy address**
- **Open project folder** in a new window, or **Open terminal** in it
- **Watch port** and **End watch**
- **Stop process** or **Stop container**, at the very bottom of the details. Port Harbour asks first and names what it would end. A process gets SIGTERM, so it can clean up, and a stubborn one may stay. On Windows it ends at once.

![At night a ferry with port 5000 is selected and wears a TAKEN board. Beside it the inspector offers what you can do with the port, says that Search is expected here and that 5001 is free, and warns that the network can reach it.](screenshots/selected-port.png)

Some things cannot be stopped from here: a process with a forward or a tunnel that Port Harbour recognises or that you have marked, and a container engine, which runs every container. **Port Harbour: Stop Process or Container on Port…** leaves these out.

## Who can reach it

| Reach | Meaning |
| --- | --- |
| `Localhost` | Only programs on this computer, unless there is a tunnel that Port Harbour cannot see |
| `Network` | Others on the network too, unless a firewall keeps them out |
| `Internet` | Everybody, through a tunnel that `cloudflared` or `ngrok` keeps open to this port |

This is known for TCP ports only. Port Harbour reads the port of a tunnel from the command that started it. If a file or the provider’s website says where a tunnel leads, it cannot see that, and it does not recognise others, such as `ssh -R` or Tailscale Funnel. A port behind one of those says `Localhost` or `Network`, as it would without a tunnel.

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

A label such as **SSH forward → 5432** shows the target port, if the command line names one, and never the destination host. No command line is shown anywhere. With `harbour.showAll`, though, every connection is a row of its own, with the address at its other end.

To label another one yourself, select its TCP listener under **All** and choose **Mark as forward**. The mark lasts until the listener disappears or the window closes. **Unmark forward** removes it at once.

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

The inspector then lists each of them:

- **Listening**, if the server belongs to this project. If that is unclear, it only says who listens.
- **Nothing listens**
- **Taken by** somebody else, with the next free port and a button that copies it. Port Harbour tries that port again before it copies it.

On a Mac, AirPlay takes ports 5000 and 7000 by itself and counts as somebody else.

In a window with several folders each folder can expect its own ports. There can be up to 50 in all, with names of up to 40 characters.

## Leftover servers

A development server is a front end or an API, but never Jupyter, nginx or Ollama. It turns into a ghost ship when all of this is true:

- it runs under your user name
- its project folder is known, and is not one for installed programs, such as `/opt` or a hidden folder in your home (for a Git worktree the place of its repository counts)
- its project is not open in this window
- it started more than 12 hours ago (`harbour.leftoverHours` changes that)
- no tunnel is known to open it
- Port Harbour has seen no client of its project since it began to look

**Port Harbour: Tidy Up Leftover Servers…** lists them with nothing ticked. It asks once, looks at each server again and then stops the ones that you picked. Without an open folder nothing counts as left over. Where several processes share a port, as with `uvicorn --reload`, or a server has a UDP port too, Port Harbour cannot tell and leaves them alone.

## Watches and the log

**Watch port** brings a message when the server there stops, comes back or gives way to another. A change counts once it has lasted ten seconds, so a quick restart is no news. After a message the next one about that port waits for a minute or longer. A watch goes on after a reload and without an open harbour, and then Port Harbour scans at most once every five seconds. The status bar shows an eye with the number of watched ports. The **Close** button pauses the watches until you open the harbour again.

The **Log** tab lists what started, stopped, restarted or took over a port while a harbour view was open or a port was watched. It keeps the last 500 entries, and only in memory: they are gone when you reload or close the window. **Export…** saves them as CSV or JSON.

## Docker

Needs the `docker` command. The **Docker** tab groups your containers by Compose project and shows their health. Unfold one to open its page, start, stop or restart it, or follow its logs in a terminal. In **Sockets**, a port that a container publishes has the container’s name.

On Linux, Docker usually runs as root, and then nobody else can see which program holds its ports. They still get the name of the container, but their vessels are trawlers.

With `harbour.docker` turned off, Port Harbour runs no `docker` command.

## Without a mouse

| Key | In the picture |
| --- | --- |
| <kbd>Tab</kbd> | takes you there |
| <kbd>←</kbd> <kbd>→</kbd> | from vessel to vessel, then to the buildings and the scenery |
| <kbd>↑</kbd> <kbd>↓</kbd> | to the nearest one in the next row |
| <kbd>Home</kbd> <kbd>End</kbd> | first and last |
| <kbd>Enter</kbd> or <kbd>Space</kbd> | does what a click does |
| <kbd>Esc</kbd> | on to the inspector |
| <kbd>+</kbd> <kbd>-</kbd> | zoom |
| <kbd>0</kbd> | usual size |
| <kbd>Shift</kbd> with an arrow | moves the view |

Screen readers say the same words that the mouse finds.

## Motion, sound and weather

The harbour stands still when your system or VS Code asks for less motion, or when you turn on **pause world** under **Settings**. In a high-contrast theme its labels and the inspector take the colours of that theme. It draws less often while the keyboard is elsewhere and the mouse rests, and not at all while it is hidden.

Sounds wait for your first click in the picture, because browsers ask for one. A hidden view falls silent and waits for another click. Click the jukebox on the quay for retro music. The **Settings** tab has switches for horns, birds, waves and music, and one volume for all.

There you also find four themes and four kinds of weather. The heat map lights up busy buildings, the network graph draws lines between the vessels. You can take a screenshot, and export the look and the sounds as a profile.

The **About** tab has the statistics, your achievements and 17 easter eggs. It ticks off those that you have found since you opened the harbour.

## Remote windows

In a remote window you see the ports of the computer that runs the extension. The Extensions view shows where it is installed. VS Code forwards `localhost` and `127.0.0.1` by itself when you open a page. Before it opens any other address Port Harbour asks, because perhaps only the remote computer can reach it.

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
| `harbour.showAll` | `false` | Shows all sockets and not only the listening ones |
| `harbour.docker` | `true` | Shows Docker containers and names the ports that they publish |
| `harbour.dockerIntervalMs` | `3000` | Time between two looks at Docker in milliseconds |
| `harbour.leftoverHours` | `12` | Age in hours from which a server can count as [left over](#leftover-servers), at least 1 |
| `harbour.expectedPorts` | `{}` | The [ports that a project expects](#expected-ports), each with a name |
| `harbour.binaryPath` | empty | Path of another scanner to use, or `portharbour` for the one on your `PATH`. The settings of a folder cannot change it. |

New values of `harbour.intervalMs`, `harbour.showAll`, `harbour.dockerIntervalMs` and `harbour.binaryPath` apply after you **Close** the harbour and open it again.
