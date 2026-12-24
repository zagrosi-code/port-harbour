import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DockerContainer, DockerImage } from "./docker";
import { CONTAINER_FORMAT, parseContainers, parseImages, plainText } from "./dockerOutput";

const run = promisify(execFile);

export async function listContainers(signal: AbortSignal): Promise<DockerContainer[]> {
  return parseContainers(await docker(["ps", "--all", "--no-trunc", "--format", CONTAINER_FORMAT], signal));
}

export async function listImages(signal: AbortSignal): Promise<DockerImage[]> {
  return parseImages(await docker(["images", "--no-trunc", "--format", "{{json .}}"], signal));
}

/**
 * Runs `docker` without a shell. The arguments are fixed words, never text from outside.
 * Unlike `timeout`, `signal` also gives up on a command that does not end when told to.
 */
async function docker(args: string[], signal: AbortSignal): Promise<string> {
  try {
    const { stdout } = await run("docker", args, { signal, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
    return stdout;
  } catch (err) {
    const { name, code, stderr, message } = err as Error & { code?: unknown; stderr?: string };
    if (name === "AbortError") throw new Error("Docker did not answer in time.");
    if (code === "ENOENT") throw new Error("The docker command was not found.");
    throw new Error(plainText(stderr, 500) || plainText(message, 500));
  }
}
