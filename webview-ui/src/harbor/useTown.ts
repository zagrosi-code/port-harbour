import { useEffect, useMemo, useRef } from "react";
import { containersAt } from "../../../src/docker";
import { reachOf } from "../../../src/reach";
import type { Conn, DockerContainer, DockerImage, DockerSnapshot, Snapshot, ThemeKind } from "../types";
import { markNewProcesses } from "./cranes";
import { type Building, buildSkyline } from "./skyline";
import { recordPortTraffic } from "./traffic";

/** What the harbour works out from a scan and from Docker before it draws: who listens, for whom, and which houses that makes. */
export function useTown({ snapshot, docker, theme, columns, still }: {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
  theme: ThemeKind;
  /** How wide the harbour is, which decides where its houses stand */
  columns: number;
  still: boolean;
}) {
  const listenConns = useMemo<Conn[]>(() => {
    if (!snapshot) return [];
    return snapshot.conns.filter((c) => c.state === "LISTEN");
  }, [snapshot]);

  const clients = useMemo(() => new Map(
    listenConns.filter(c => c.clients !== undefined).map(c => [c, c.clients!])
  ), [listenConns]);

  const published = useMemo(() => containersAt(listenConns, docker?.containers ?? []), [listenConns, docker]);
  const reaches = useMemo(
    () => new Map(listenConns.map((conn) => [conn, reachOf(conn, published.get(conn))])),
    [listenConns, published]
  );

  useEffect(() => {
    recordPortTraffic(clients, still);
  }, [clients]);

  const buildings = useMemo<Building[]>(
    () => buildSkyline(listenConns, theme),
    [listenConns, theme, columns]
  );

  const previousProcesses = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (snapshot) previousProcesses.current = markNewProcesses(listenConns, previousProcesses.current);
  }, [snapshot, listenConns]);

  const runningContainers = useMemo<DockerContainer[]>(
    () => docker?.containers.filter((c) => c.state === "running") ?? [],
    [docker]
  );
  const stoppedContainers = useMemo<DockerContainer[]>(
    () => docker?.containers.filter((c) => c.state !== "running") ?? [],
    [docker]
  );
  const images = useMemo<DockerImage[]>(
    () => docker?.images.slice(0, 12) ?? [],
    [docker]
  );

  return { listenConns, clients, published, reaches, buildings, runningContainers, stoppedContainers, images };
}
