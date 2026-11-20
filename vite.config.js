import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [sveltekit()],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. Tauri uses modern WebView, so esnext target is safe
  build: {
    target: "esnext",
  },
  // the word processor's render worker (src/lib/wysiwyg/render-worker.ts) is an ES module
  worker: {
    format: /** @type {const} */ ("es"),
  },
  // 3. Svelte 5 runtime uses destructuring; must set esnext for dependency pre-bundling too
  optimizeDeps: {
    esbuildOptions: {
      target: "esnext",
    },
  },
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
