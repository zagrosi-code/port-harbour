import type { DockerEvent, DockerSnapshot } from "../types";
import { NEON, actionColor } from "./colors";
import { Section, StatRow, truncate } from "./controls";

export function DockerTab({
  docker,
  recentEvents
}: {
  docker: DockerSnapshot | null;
  recentEvents: DockerEvent[];
}) {
  if (!docker) {
    return <div style={{ color: NEON.dim }}>waiting for docker scanner...</div>;
  }
  if (!docker.available) {
    return <div style={{ color: NEON.dim }}>docker daemon not detected</div>;
  }
  const running = docker.containers.filter((c) => c.state === "running");
  const stopped = docker.containers.filter((c) => c.state !== "running");
  return (
    <>
      <Section title="STATS" color={NEON.purple}>
        <StatRow label="running" value={running.length} color={NEON.green} />
        <StatRow label="stopped" value={stopped.length} color={NEON.dim} />
        <StatRow label="images" value={docker.images.length} color={NEON.cyan} />
      </Section>
      <Section title="RUNNING" color={NEON.green}>
        {running.length === 0 && <div style={{ color: NEON.dim }}>none</div>}
        {running.map((c) => (
          <div key={c.id} style={{ fontSize: 11, marginBottom: 4 }}>
            <div style={{ color: NEON.text }}>{c.name || c.id}</div>
            <div style={{ color: NEON.dim, fontSize: 10 }}>
              {c.image} · {c.status}
            </div>
            {c.ports.length > 0 && (
              <div style={{ color: NEON.cyan, fontSize: 10 }}>
                {c.ports.map((p) => `${p.host_port ?? "·"}→${p.container_port}`).join(" ")}
              </div>
            )}
          </div>
        ))}
      </Section>
      <Section title="RECENT EVENTS" color={NEON.yellow}>
        {recentEvents.length === 0 && (
          <div style={{ color: NEON.dim }}>no events</div>
        )}
        {recentEvents.slice(0, 8).map((e, i) => (
          <div key={i} style={{ fontSize: 10, color: NEON.text }}>
            <span style={{ color: actionColor(e.action) }}>{e.action}</span>{" "}
            <span style={{ color: NEON.dim }}>{truncate(e.name || e.image || e.id, 24)}</span>
          </div>
        ))}
      </Section>
    </>
  );
}
