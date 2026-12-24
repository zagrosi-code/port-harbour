import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DockerContainer, DockerImage } from "./docker";
import { parseContainers, parseImages } from "./dockerOutput";

const run = promisify(execFile);

export async function listContainers(signal: AbortSignal): Promise<DockerContainer[]> {
  return parseContainers(await docker(["ps", "-as", "--no-trunc", "--format", "{{json .}}"], signal));
}

export async function listImages(signal: AbortSignal): Promise<DockerImage[]> {
  return parseImages(await docker(["images", "--no-trunc", "--format", "{{json .}}"], signal));
}

/** Runs `docker` without a shell. The arguments are fixed words, never text from outside. */
async function docker(args: string[], signal: AbortSignal): Promise<string> {
  const { stdout } = await run("docker", args, { maxBuffer: 8 * 1024 * 1024, signal });
  return stdout;
}
