import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: path.resolve(import.meta.dirname, "../out/webview"),
    emptyOutDir: true,
    sourcemap: true,
    target: "es2022",
    // The panel may load a font from a file of its own, but none that is written into the styles.
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name].[ext]",
        // React asks for its notices in every copy.
        comments: { legal: true }
      }
    }
  }
});
