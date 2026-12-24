import { useState } from "react";
import { truncate } from "../../../src/text";
import type { DockerEvent, DockerSnapshot } from "../types";
import { ContainerItem } from "./ContainerItem";
import { NEON, actionColor } from "./colors";
import { SCOPES, createLayout, groupContainers, inScope, matches, type ContainerGroup, type Scope } from "./containers";
import { Chevron, FilterInput, ScopeButtons, Section, StatRow } from "./controls";

export function DockerTab({ docker, enabled, filterText, setFilterText, recentEvents }: {
  docker: DockerSnapshot | null;
  /** Whether the setting `harbour.docker` is on. */
  enabled: boolean;
  filterText: string;
  setFilterText: (text: string) => void;
  recentEvents: DockerEvent[];
}) {
  const [scope, setScope] = useState<Scope>("All");
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [layout] = useState(createLayout);

  if (!enabled) return <Notice>Docker is turned off. Turn on harbour.docker in the settings to see your containers here.</Notice>;
  if (!docker) return <Notice>Looking for Docker…</Notice>;
  if (!docker.available) {
    return (
      <Notice>
        Docker is not available.
        {docker.error && <p style={{ color: NEON.text, overflowWrap: "anywhere" }}>{docker.error}</p>}
        This list fills by itself as soon as Docker answers.
      </Notice>
    );
  }

  const all = docker.containers;
  const query = filterText.trim().toLowerCase();
  const found = all.filter((container) => matches(container, query));
  const shown = found.filter((container) => inScope(container, scope));
  const counts = Object.fromEntries(SCOPES.map((name) => [name, found.filter((container) => inScope(container, name)).length]));
  const grouped = all.some(({ project }) => project);
  const toggle = (id: string) => setUnfolded((before) => {
    const after = new Set(before);
    if (!after.delete(id)) after.add(id);
    return after;
  });

  return (
    <>
      <FilterInput
        label="Filter containers"
        placeholder="Find container, project or image…"
        value={filterText}
        onChange={setFilterText}
      />
      <ScopeButtons label="Show containers" scopes={SCOPES} counts={counts} value={scope} onChange={setScope} />
      <Section title={`CONTAINERS (${shown.length})`} color={NEON.cyan}>
        {groupContainers(all, shown, layout).map((group) => {
          const { project, containers, startsFolded } = group;
          const name = project || "No project";
          // What was searched for must not hide behind a fold.
          const folded = !query && grouped && (folds.get(project) ?? startsFolded);
          return (
            <div key={project} role="group" aria-label={grouped ? name : undefined}>
              {grouped && (
                <ProjectHeading
                  name={name}
                  group={group}
                  folded={folded}
                  onFold={query ? undefined : () => setFolds(new Map(folds).set(project, !folded))}
                />
              )}
              {!folded && containers.map((container) => (
                <ContainerItem
                  key={container.id}
                  container={container}
                  open={unfolded.has(container.id)}
                  onToggle={() => toggle(container.id)}
                />
              ))}
            </div>
          );
        })}
        {!shown.length && (
          <Notice>
            {all.length ? "No matching containers" : "No containers yet. Start one with docker run or docker compose up and it appears here."}
          </Notice>
        )}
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
      <StatRow label="images" value={docker.images.length} color={NEON.cyan} />
    </>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div role="status" style={{ color: NEON.dim }}>{children}</div>;
}

function ProjectHeading({ name, group: { running, total }, folded, onFold }: {
  name: string;
  group: ContainerGroup;
  folded: boolean;
  onFold?: () => void;
}) {
  const title = <span>{name}</span>;
  const count = <span style={{ color: running ? NEON.green : NEON.dim, fontWeight: 400 }}>{running} of {total} running</span>;
  return (
    <h3 className="fold-heading">
      {onFold
        ? <button className="fold" data-anchor aria-expanded={!folded} onClick={onFold}><Chevron />{title}{count}</button>
        : <span className="fold">{title}{count}</span>}
    </h3>
  );
}
