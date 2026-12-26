import { serverKind, type ServerKind } from "../../../src/servers";
import type { Conn } from "../types";

export type VesselKind = ServerKind | "plain" | "container" | "forward" | "ghost";

/** What a listener is, which decides its vessel. Its port number has no say in it. */
export function vesselKind({ container_engine, forward, framework, leftover }: Conn, isPublished = false): VesselKind {
  if (container_engine) return "container";
  if (forward) return "forward";
  if (leftover) return "ghost";
  // Nobody else sees the process of a Docker that runs as root, but it does list whose port this is.
  if (isPublished) return "container";
  // A program that the scanner does not recognise keeps the plain boat.
  return serverKind(framework) ?? "plain";
}
