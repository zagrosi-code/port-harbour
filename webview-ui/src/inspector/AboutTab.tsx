import { useEffect, useState } from "react";
import { truncate } from "../../../src/text";
import { useDiscoveries } from "../harbor/discoveries";
import type { DockerSnapshot, Snapshot } from "../types";
import { NEON, rotatingNeon } from "./colors";
import { Section, StatRow } from "./controls";
import type { SocketStats } from "./sockets";

export function AboutTab({
  snapshot,
  docker,
  stats
}: {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
  stats: SocketStats;
}) {
  return (
    <>
      <Section title="STATS" color={NEON.cyan}>
        <StatRow label="total" value={stats.total} color={NEON.cyan} />
        <StatRow label="TCP" value={stats.tcp} color={NEON.green} />
        <StatRow label="UDP" value={stats.udp} color={NEON.orange} />
        <StatRow label="LISTEN" value={stats.listen} color={NEON.green} />
        <StatRow label="LISTENER CLIENTS" value={stats.clients} color={NEON.cyan} />
        {snapshot && !snapshot.listening_only && <StatRow label="ESTAB" value={stats.estab} color={NEON.cyan} />}
        <StatRow label="IPv6" value={stats.ipv6} color={NEON.yellow} />
        <StatRow label="procs" value={stats.procs} color={NEON.purple} />
      </Section>
      <Section title="TOP PROCESSES" color={NEON.pink}>
        {stats.topProcs.length === 0 && (
          <div style={{ color: NEON.dim }}>no data</div>
        )}
        {stats.topProcs.map((p, i) => {
          const max = stats.topProcs[0]?.count || 1;
          const frac = p.count / max;
          return (
            <div key={p.name} style={{ marginBottom: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: NEON.text }}>{truncate(p.name, 18)}</span>
                <span style={{ color: rotatingNeon(i) }}>{p.count}</span>
              </div>
              <div
                style={{
                  height: 4,
                  background: "var(--tabs)",
                  borderRadius: 2,
                  overflow: "hidden"
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${Math.round(frac * 100)}%`,
                    background: rotatingNeon(i)
                  }}
                />
              </div>
            </div>
          );
        })}
      </Section>
      <Section title="ACHIEVEMENTS" color={NEON.green}>
        <AchievementList snapshot={snapshot} docker={docker} />
      </Section>
      <Section title="EASTER EGGS" color={NEON.purple}>
        <EasterEggList />
      </Section>
      <Section title="DEBUG" color={NEON.dim}>
        <FPSCounter />
        <div style={{ color: NEON.dim, fontSize: 10, marginTop: 4 }}>
          konami code: ↑↑↓↓←→←→ b a → CRT mode
        </div>
      </Section>
    </>
  );
}

const EGG_LIST: { key: string; label: string }[] = [
  { key: "princess", label: "👑 Princess Mikaela" },
  { key: "spotty", label: "🐱 Spotty (cat)" },
  { key: "tigger", label: "🐈 Tigger (cat)" },
  { key: "owl", label: "🦉 Belfry owl" },
  { key: "dolly", label: "🐕 Dolly (Pomeranian)" },
  { key: "mailman", label: "📮 Mailman" },
  { key: "oldman", label: "👴 Old man + pigeons" },
  { key: "treasure", label: "💰 Sunken treasure" },
  { key: "mermaid", label: "🧜 Mermaid" },
  { key: "whale", label: "🐳 Whale" },
  { key: "serpent", label: "🐉 Sea serpent" },
  { key: "ufo", label: "🛸 UFO (3 AM)" },
  { key: "lighthouse", label: "🗼 Lighthouse" },
  { key: "keeper", label: "🧑‍✈️ Lighthouse keeper" },
  { key: "jukebox", label: "🎵 Jukebox" },
  { key: "bottle", label: "🍾 Bottle (obicham te muti)" },
  { key: "fisherman_0", label: "🎣 Fisherman" }
];

function EasterEggList() {
  const eggs = useDiscoveries();
  const found = EGG_LIST.filter((e) => eggs.has(e.key)).length;
  return (
    <div style={{ fontSize: 10 }}>
      <div style={{ color: NEON.dim, marginBottom: 4 }}>
        {found}/{EGG_LIST.length} found
      </div>
      {EGG_LIST.map((e) => {
        const ok = eggs.has(e.key);
        return (
          <div
            key={e.key}
            style={{
              color: ok ? NEON.green : NEON.dim,
              opacity: ok ? 1 : "var(--not-found)"
            }}
          >
            {ok ? "✓" : "○"} {ok ? e.label : "???"}
          </div>
        );
      })}
    </div>
  );
}

function FPSCounter() {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let raf = 0;
    const tick = () => {
      frames++;
      const now = performance.now();
      if (now - last >= 500) {
        setFps(Math.round((frames * 1000) / (now - last)));
        frames = 0;
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div style={{ color: NEON.green, fontWeight: 700 }}>fps {fps}</div>;
}

function AchievementList({
  snapshot,
  docker
}: {
  snapshot: Snapshot | null;
  docker: DockerSnapshot | null;
}) {
  const sockets = snapshot?.conns.length ?? 0;
  const containers = docker?.containers.length ?? 0;
  const eggs = useDiscoveries();
  const eggCount = eggs.size;
  const items = [
    { name: "Harbour Master", unlocked: sockets >= 100, hint: "100+ sockets" },
    { name: "Fleet Captain", unlocked: containers >= 5, hint: "5+ containers" },
    { name: "Bustling Port", unlocked: sockets >= 25, hint: "25+ sockets" },
    { name: "Ghost Town", unlocked: sockets <= 1, hint: "≤1 socket" },
    { name: "Cat Hunter", unlocked: eggCount >= 2, hint: `${eggCount} eggs` },
    { name: "Treasure Found", unlocked: eggs.has("treasure"), hint: "spot sunken chest" },
    { name: "Cartographer", unlocked: eggCount >= 10, hint: `${eggCount}/10 eggs` }
  ];
  return (
    <div style={{ fontSize: 10 }}>
      {items.map((a) => (
        <div
          key={a.name}
          style={{
            display: "flex",
            justifyContent: "space-between",
            color: a.unlocked ? NEON.green : NEON.dim
          }}
        >
          <span>
            {a.unlocked ? "✓" : "○"} {a.name}
          </span>
          <span style={{ color: NEON.dim }}>{a.hint}</span>
        </div>
      ))}
    </div>
  );
}
