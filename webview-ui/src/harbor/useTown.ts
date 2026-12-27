import { useEffect, useMemo, useRef } from "react";
import { containersAt } from "../../../src/docker";
import { reachOf } from "../../../src/reach";
import { clientTotal, type Conn, type DockerContainer, type DockerImage, type DockerSnapshot, type Snapshot, type ThemeKind } from "../types";
import { markNewBuildings } from "./cranes";
import { type Building, buildSkyline } from "./skyline";
import { recordPortTraffic } from "./traffic";

/** What the harbour works out from a scan and from Docker before it draws: who listens, for whom, and which houses that makes. */
export function useTown({ snapshot, docker, theme, still }: {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
  theme: ThemeKind;
  still: boolean;
}) {
  const listenConns = useMemo<Conn[]>(() => {
    if (!snapshot) return [];
    return snapshot.conns.filter((c) => c.state === "LISTEN");
  }, [snapshot]);

  // A port alone can refer to multiple owners, addresses or IP families.
  const total = useMemo(() => clientTotal(listenConns), [listenConns]);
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
    [listenConns, theme]
  );

  const previousProcesses = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (snapshot) previousProcesses.current = markNewBuildings(buildings, previousProcesses.current);
  }, [snapshot, buildings]);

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

  return { listenConns, total, clients, published, reaches, buildings, runningContainers, stoppedContainers, images };
}
