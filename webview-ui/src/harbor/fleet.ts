import { serverKind, type ServerKind } from "../../../src/servers";
import type { Conn } from "../types";

export type VesselKind = ServerKind | "plain" | "container" | "forward";

/** What a listener is, which decides its vessel. Its port number has no say in it. */
export function vesselKind({ container_engine, forward, framework }: Conn): VesselKind {
  if (container_engine) return "container";
  if (forward) return "forward";
  // A program that the scanner does not recognise keeps the plain boat.
  return serverKind(framework) ?? "plain";
}
