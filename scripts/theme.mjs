// The colours of the page as its styles set them, and what the high-contrast themes of VS Code make of them.
import { readdirSync, readFileSync } from "node:fs";

/** Every file of webview-ui/src that has code or styles in it */
export const files = readdirSync(new URL("../webview-ui/src/", import.meta.url), { recursive: true })
  .map((file) => file.replaceAll("\\", "/")).filter((file) => /\.(css|tsx?)$/.test(file));

/** One of them */
export const source = (file) => readFileSync(new URL(`../webview-ui/src/${file}`, import.meta.url), "utf8");
/** The same without its remarks */
export const styles = (file) => source(file).replace(/\/\*.*?\*\//gs, "");

/** The custom properties that the rule of this selector sets. */
function propertiesOf(selector) {
  const rule = styles("theme.css").split("}").find((rule) => rule.split("{")[0].split(";").at(-1).trim() === selector) ?? "";
  return Object.fromEntries([...rule.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

/** What every theme has but those of high contrast, and what these put in its place */
export const usual = propertiesOf(":root");
export const followed = propertiesOf(".vscode-high-contrast");

/** What the two high-contrast themes that come with VS Code say. */
const HIGH_CONTRAST = {
  dark: {
    "--vscode-foreground": "#ffffff", "--vscode-descriptionForeground": "#b3b3b3", "--vscode-editor-background": "#000000",
    "--vscode-errorForeground": "#f48771", "--vscode-contrastBorder": "#6fc3df", "--vscode-focusBorder": "#f38518",
    "--vscode-contrastActiveBorder": "#f38518"
  },
  light: {
    "--vscode-foreground": "#292929", "--vscode-descriptionForeground": "#696969", "--vscode-editor-background": "#ffffff",
    "--vscode-errorForeground": "#b5200d", "--vscode-contrastBorder": "#0f4a85", "--vscode-focusBorder": "#006bbd",
    "--vscode-contrastActiveBorder": "#006bbd"
  }
};

/** Each look of the page: the colour that a name has in it. */
export const THEMES = {
  usual: (name) => usual[name],
  ...Object.fromEntries(Object.entries(HIGH_CONTRAST).map(([theme, given]) =>
    [`high contrast, ${theme}`, (name) => given[/^var\((--vscode-[\w-]+)\)$/.exec(followed[name])?.[1]] ?? followed[name]]))
};
