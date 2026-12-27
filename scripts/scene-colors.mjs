// What is drawn asks the page for its colours. Where a test has no page, or one without styles, this answers.
import { usual } from "./theme.mjs";

globalThis.getComputedStyle ??= () => ({ getPropertyValue: (name) => usual[name] ?? "" });
