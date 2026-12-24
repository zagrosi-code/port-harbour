import { CONTAINER_LABELS, containerActions, isUp, webPages, type ContainerAction } from "../../../src/docker";
import type { DockerContainer } from "../types";
import { vscode } from "../vscode";
import { HEALTH_COLORS, NEON } from "./colors";
import { portLabels, progressLabel } from "./containers";
import { ActionButton, Chevron, DetailRow } from "./controls";

/** More would push the other containers out of a narrow view. The details list them all. */
const PORTS_IN_ROW = 3;

/** One container: what it is and how it is, and once unfolded what can be done with it. */
export function ContainerItem({ container, open, onToggle }: {
  container: DockerContainer;
  open: boolean;
  onToggle: () => void;
}) {
  const { name, status, health, busy } = container;
  const { published } = portLabels(container);
  return (
    <>
      <button className="fold" data-anchor aria-expanded={open} onClick={onToggle}>
        <Chevron />
        <span style={{ color: isUp(container) ? NEON.cyan : NEON.dim }}>{name}</span>
        {health && <span style={{ color: HEALTH_COLORS[health] }}>{health === "starting" ? "health: starting" : health}</span>}
        <span className="fold-line">
          <span style={{ color: busy ? NEON.yellow : NEON.dim }}>
            {busy ? progressLabel(busy) : health ? status.replace(/ \([^()]*\)$/, "") : status}
          </span>
          {published.slice(0, PORTS_IN_ROW).map((port) => <span key={port} style={{ color: NEON.yellow }}>{port}</span>)}
          {published.length > PORTS_IN_ROW && <span style={{ color: NEON.dim }}>{published.length - PORTS_IN_ROW} more</span>}
        </span>
      </button>
      {open && <ContainerDetails container={container} />}
    </>
  );
}

function ContainerDetails({ container }: { container: DockerContainer }) {
  const { id, name, image, service, busy } = container;
  const { published, inside } = portLabels(container);
  const ports = [...published, ...inside].join(", ");
  const pages = webPages(container);
  const actions = containerActions(container);
  const send = (action: ContainerAction, page?: { port: number }) =>
    vscode().postMessage({ type: "containerAction", action, id, ...page });
  return (
    <div className="fold-details" role="group" aria-label={name}>
      <DetailRow label="image" value={image} />
      {service && <DetailRow label="service" value={service} />}
      {ports && <DetailRow label="ports" value={ports} />}
      <DetailRow label="id" value={id.slice(0, 12)} />
      <div className="row-actions">
        {actions.includes("open") && pages.map(({ port, url }) => (
          <ActionButton
            key={port}
            label={pages.length > 1 ? `Open port ${port}` : CONTAINER_LABELS.open}
            title={url}
            onClick={() => send("open", { port })}
          />
        ))}
        {actions.filter((action) => action !== "open").map((action) => (
          <ActionButton
            key={action}
            label={action === busy ? progressLabel(busy) : CONTAINER_LABELS[action]}
            disabled={Boolean(busy) && action !== "logs"}
            style={action === "stop" ? { color: NEON.red, border: `1px solid ${NEON.red}` } : undefined}
            onClick={() => send(action)}
          />
        ))}
      </div>
    </div>
  );
}
