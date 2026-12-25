// Every docker command that Port Harbour runs. The arguments are fixed words, and at most the full ID of a container
// that Docker itself listed. No other text from outside becomes one, and no shell reads them.
import { execFile, spawn } from "node:child_process";
import { access, constants, stat } from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import type { ContainerChange, DockerContainer, DockerImage } from "./docker";
import { CONTAINER_FORMAT, isElsewhere, parseContainers, parseImages } from "./dockerOutput";
import { plainText } from "./text";

const run = promisify(execFile);

/** No look at Docker may take longer. */
export const LOOK_SECONDS = 20;
/**
 * Docker waits for the program in a container to finish, for as long as the container was set up to. Giving up earlier
 * would report a failure that is none, and Docker 23 and 24 would then kill the program.
 */
const CHANGE_SECONDS = 600;

/** All containers, and where the engine is that lists them. That can name a host, so it stays within the extension. */
export async function listContainers(signal: AbortSignal): Promise<{ containers: DockerContainer[]; engine?: string }> {
  const [containers, engine] = await Promise.all([
    docker(["ps", "--all", "--no-trunc", "--format", CONTAINER_FORMAT], signal).then(parseContainers),
    // Podman under docker's name knows no contexts. It is taken for one that runs here.
    docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], signal).catch(() => undefined)
  ]);
  const remote = engine !== undefined && isElsewhere(engine);
  return { containers: remote ? containers.map((container) => ({ ...container, remote })) : containers, engine };
}

/** One container as it is now. */
export async function findContainer(id: string): Promise<DockerContainer | undefined> {
  const args = ["ps", "--all", "--no-trunc", "--filter", `id=${id}`, "--format", CONTAINER_FORMAT];
  const found = await docker(args, AbortSignal.timeout(LOOK_SECONDS * 1000));
  return parseContainers(found).find((container) => container.id === id);
}

export async function listImages(signal: AbortSignal): Promise<DockerImage[]> {
  return parseImages(await docker(["images", "--no-trunc", "--format", "{{json .}}"], signal));
}

export async function changeContainer(change: ContainerChange, id: string) {
  await docker([change, id], AbortSignal.timeout(CHANGE_SECONDS * 1000));
}

export function followEvents() {
  return spawn("docker", ["events", "--format", "{{json .}}", "--filter", "type=container"], {
    stdio: ["ignore", "pipe", "ignore"], windowsHide: true
  });
}

/** The last lines and all that follow, each behind the time it was written. */
export function followLogs(id: string) {
  return spawn("docker", ["logs", "--follow", "--timestamps", "--tail", "1000", id], {
    stdio: ["ignore", "pipe", "pipe"], windowsHide: true
  });
}

/** Where the command is, for whoever runs it elsewhere. A relative entry of the PATH would lead into the project there. */
export async function findDocker(): Promise<string | undefined> {
  const name = process.platform === "win32" ? "docker.exe" : "docker";
  for (const folder of (process.env.PATH ?? "").split(path.delimiter)) {
    const file = path.join(folder, name);
    if (path.isAbsolute(folder) && await isProgram(file)) return file;
  }
  return undefined;
}

async function isProgram(file: string) {
  try {
    await access(file, constants.X_OK);
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Unlike `timeout`, `signal` also gives up on a command that does not end when told to. */
async function docker(args: string[], signal: AbortSignal): Promise<string> {
  try {
    const { stdout } = await run("docker", args, { signal, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
    return stdout;
  } catch (err) {
    throw new Error(whyFailed(err as Error));
  }
}

/** Docker's own message if there is one. */
export function whyFailed(err: Error & { code?: unknown; stderr?: string }) {
  if (err.name === "AbortError") return "Docker did not answer in time.";
  if (err.code === "ENOENT") return "The docker command was not found.";
  return plainText(err.stderr, 500) || plainText(err.message, 500);
}
