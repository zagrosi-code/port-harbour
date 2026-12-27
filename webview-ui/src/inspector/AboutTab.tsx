import { useEffect, useState } from "react";
import { truncate } from "../../../src/text";
import { useDiscoveries } from "../harbor/discoveries";
import type { DockerSnapshot, Snapshot } from "../types";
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
      <Section title="In numbers">
        <StatRow label="sockets" value={stats.total} />
        <StatRow label="TCP" value={stats.tcp} />
        <StatRow label="UDP" value={stats.udp} />
        <StatRow label="listening" value={stats.listen} />
        <StatRow label="clients of listeners" value={stats.clients} />
        {snapshot && !snapshot.listening_only && <StatRow label="established" value={stats.estab} />}
        <StatRow label="IPv6" value={stats.ipv6} />
        <StatRow label="programs" value={stats.procs} />
      </Section>
      <Section title="Programs with most sockets">
        {stats.topProcs.length === 0 && <p className="fine-print">{snapshot ? "No program has a socket open." : "No scan to show."}</p>}
        {stats.topProcs.map(({ name, count }) => (
          <div key={name} className="share">
            <StatRow label={truncate(name, 24)} value={count} />
            <div style={{ width: `${Math.round(count / stats.topProcs[0].count * 100)}%` }} />
          </div>
        ))}
      </Section>
      <Section title="Achievements">
        <AchievementList snapshot={snapshot} docker={docker} />
      </Section>
      <Section title="Seen in the harbour">
        <EasterEggList />
      </Section>
      <Section title="Debug">
        <FPSCounter />
        <p className="fine-print">Konami code: ↑↑↓↓←→←→ b a → CRT mode</p>
      </Section>
    </>
  );
}

const EGG_LIST: { key: string; label: string }[] = [
  { key: "princess", label: "Princess Mikaela" },
  { key: "spotty", label: "Spotty (cat)" },
  { key: "tigger", label: "Tigger (cat)" },
  { key: "owl", label: "Belfry owl" },
  { key: "dolly", label: "Dolly (Pomeranian)" },
  { key: "mailman", label: "Mailman" },
  { key: "oldman", label: "Old man + pigeons" },
  { key: "treasure", label: "Sunken treasure" },
  { key: "mermaid", label: "Mermaid" },
  { key: "whale", label: "Whale" },
  { key: "serpent", label: "Sea serpent" },
  { key: "ufo", label: "UFO (3 AM)" },
  { key: "lighthouse", label: "Lighthouse" },
  { key: "keeper", label: "Lighthouse keeper" },
  { key: "jukebox", label: "Jukebox" },
  { key: "bottle", label: "Bottle (obicham te muti)" },
  { key: "fisherman_0", label: "Fisherman" }
];

function EasterEggList() {
  const eggs = useDiscoveries();
  const found = EGG_LIST.filter((e) => eggs.has(e.key)).length;
  return (
    <>
      <p className="fine-print">{found} of {EGG_LIST.length} found</p>
      <ul className="found eggs">
        {EGG_LIST.map((e) => <Found key={e.key} name={eggs.has(e.key) ? e.label : "???"} isFound={eggs.has(e.key)} />)}
      </ul>
    </>
  );
}

function Found({ name, isFound, hint }: { name: string; isFound: boolean; hint?: string }) {
  return <li data-found={isFound}><span>{isFound ? "✓" : "○"}</span>{name}{hint && <small>{hint}</small>}</li>;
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
  return <StatRow label="frames per second" value={fps} />;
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
    { name: "Ghost Town", unlocked: sockets <= 1, hint: "0 or 1 socket" },
    { name: "Cat Hunter", unlocked: eggCount >= 2, hint: `${eggCount} eggs` },
    { name: "Treasure Found", unlocked: eggs.has("treasure"), hint: "spot sunken chest" },
    { name: "Cartographer", unlocked: eggCount >= 10, hint: `${eggCount}/10 eggs` }
  ];
  return (
    <ul className="found">
      {items.map(({ name, unlocked, hint }) => <Found key={name} name={name} isFound={unlocked} hint={hint} />)}
    </ul>
  );
}
