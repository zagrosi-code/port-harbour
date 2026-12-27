// The colours of the page, as its style sheet has them. The lamps in the picture are painted with them.
import { readFileSync } from "node:fs";

const theme = readFileSync(new URL("../webview-ui/src/theme.css", import.meta.url), "utf8");
const [, everywhere] = /^:root \{\n(.*?)^\}/ms.exec(theme);
export const PAGE_COLORS = Object.fromEntries([...everywhere.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(([, name, color]) => [name, color]));
