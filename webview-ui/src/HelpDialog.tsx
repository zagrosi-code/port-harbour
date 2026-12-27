import { useEffect, useRef } from "react";
import { Brand } from "./Brand";
import { AT_WORK, BERTHS, type Exhibit, FLEET, STATES } from "./exhibits";
import { SIGN_SCALE } from "./inspector/StateRow";
import { Pixels } from "./pixels";
import { Portrait } from "./Portrait";
import { LIGHTS, SIGNS, STATE_WORDS } from "./signs";
import type { PortState } from "./state";
import "./help.css";

const HOW: [what: string, how: string][] = [
  ["Look closer", "Point at a vessel, a house or a window of the palazzo to learn what it is, and click a vessel, a berth or a house for its details. Mikaela in the bell tower and the jukebox have surprises."],
  ["Find a port", "The list has all of them, with their details. An arrow folds it away and brings it back."],
  ["Tell what you expect", "Run Suggest Expected Ports from the Command Palette, and pick the ports of this project."],
  ["Start a server", "Click its empty berth. You pick a VS Code task or a Compose service once, and the button names it from then on. Start missing… in Ports lists all that are not there."],
  ["Settle a taken port", "Click it. Copy free port gives you another one for your own server, and Stop process ends the one that is there."],
  ["Keep order", "In Ports, Tidy up… below Leftover ends forgotten servers. Mark as forward in the details names a port that you know from VS Code’s Ports view."],
  ["Look after containers", "Docker starts, stops and restarts them, and follows their logs."],
  ["See what happened", "Log tells what started, stopped, restarted or took over a port."],
  ["Keep watch", "With Watch port in the details, VS Code tells you when a server stops, comes back or gives way to another one, also with every view closed."],
  ["Have it quiet", "Mute and Close apply to both harbour views in this window. Pause world in Settings stops all motion, and so does asking your system for less."]
];

const KEYS: [keys: string[], what: string][] = [
  [["Tab"], "leads to the picture, and out of it"],
  [["Arrow keys"], "go from vessel to vessel, then to the houses and the scenery"],
  [["Home", "End"], "go to the first and to the last"],
  [["Enter", "Space"], "do what a click does"],
  [["Esc"], "goes to the buttons that start a chosen berth, or else to the list"],
  [["+", "-", "0"], "zoom in, out, and back to the usual size"],
  [["Shift"], "with an arrow key moves the view"]
];

function Exhibits({ of }: { of: Exhibit[] }) {
  return (
    <ul className="exhibits">
      {of.map(([name, meaning, sitter]) => (
        <li key={name}><Portrait {...sitter} /><strong>{name}</strong> <small>{meaning}</small></li>
      ))}
    </ul>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      id="harbour-help"
      aria-labelledby="harbour-help-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <header>
        <h2 id="harbour-help-title" aria-label="Port Harbour"><Brand /></h2>
        <button onClick={() => dialog.current?.close()}>To the harbour</button>
      </header>
      <p>
        Every listening port is a vessel, with its number and a lamp on one plate. The houses are the programs behind them. In the
        red palazzo every lit window is a Docker container that runs, and every crate at its door one that is stopped.
      </p>
      <h3>What the lamps say</h3>
      <ul className="lamps">
        {(Object.keys(STATES) as PortState[]).map((state) => (
          <li key={state}>
            <Pixels picture={SIGNS[state]} scale={SIGN_SCALE} />
            <span><strong>{STATE_WORDS[state]}</strong>: {STATES[state]} <small>{LIGHTS[state]}</small></span>
          </li>
        ))}
      </ul>
      <p>
        The lighthouse shines on what is taken, missing or late, one after the other, or on what you have chosen. If a project
        expects a port and nobody can tell whose server has it, the lamp stays dark until somebody connects.
      </p>
      <h3>Who lies in the harbour</h3>
      <Exhibits of={[...Object.values(FLEET), AT_WORK]} />
      <h3>What a berth tells</h3>
      <Exhibits of={Object.values(BERTHS)} />
      <h3>What you can do</h3>
      <dl>
        {HOW.map(([what, how]) => <div key={what}><dt>{what}</dt><dd>{how}</dd></div>)}
      </dl>
      <h3>Without a mouse</h3>
      <dl>
        {KEYS.map(([keys, what]) => (
          <div key={what}><dt>{keys.map((key) => <kbd key={key}>{key}</kbd>)}</dt><dd>{what}</dd></div>
        ))}
      </dl>
    </dialog>
  );
}
