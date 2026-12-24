// The scenery: everything but the vessels and what is drawn around them. Moving code leaves the
// snapshot alone, and so does any change to a vessel. After an intended change, renew it:
//   node --test --test-update-snapshots scripts/scene-recording.test.mjs
import { recordScenes } from "./scene-recordings.mjs";

recordScenes("scenery");
