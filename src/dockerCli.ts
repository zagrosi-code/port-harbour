import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DockerContainer, DockerImage } from "./docker";
import { CONTAINER_FORMAT, parseContainers, parseImages, plainText } from "./dockerOutput";

const run = promisify(execFile);
const LIST_SECONDS = 20;

export async function listContainers(signal: AbortSignal): Promise<DockerContainer[]> {
  return parseContainers(await docker(["ps", "--all", "--no-trunc", "--format", CONTAINER_FORMAT], LIST_SECONDS, signal));
}

export async function listImages(signal: AbortSignal): Promise<DockerImage[]> {
  return parseImages(await docker(["images", "--no-trunc", "--format", "{{json .}}"], LIST_SECONDS, signal));
}

/** Runs `docker` without a shell. The arguments are fixed words, never text from outside. */
async function docker(args: string[], seconds: number, signal: AbortSignal): Promise<string> {
  try {
    const { stdout } = await run("docker", args, {
      timeout: seconds * 1000, maxBuffer: 8 * 1024 * 1024, windowsHide: true, signal
    });
    return stdout;
  } catch (err) {
    const { code, killed, stderr, message } = err as Error & { code?: unknown; killed?: boolean; stderr?: string };
    if (code === "ENOENT") throw new Error("The docker command was not found.");
    if (killed) throw new Error(`Docker did not answer within ${seconds} seconds.`);
    throw new Error(plainText(stderr, 500) || plainText(message, 500));
  }
}
