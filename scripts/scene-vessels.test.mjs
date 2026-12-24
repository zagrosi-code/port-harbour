// The vessels of the same scenes, with what is drawn around them and where they can be pointed at.
// Moving code leaves the snapshot alone. After an intended change to a vessel, renew it:
//   node --test --test-update-snapshots scripts/scene-vessels.test.mjs
import { recordScenes } from "./scene-recordings.mjs";

recordScenes("vessels");
