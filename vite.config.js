import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";
const host = process.env.TAURI_DEV_HOST;

/**
 * harfbuzzjs (calligraphy, CL4) starts its WASM with no options, so
 * Emscripten looks for harfbuzz.wasm beside the bundled chunk. Use a real
 * static asset (`static/harfbuzz/harfbuzz.wasm`) instead of Vite's `?url`
 * module wrapper: WebAssembly must be fetched as application/wasm.
 */
function harfbuzzWasm() {
  return {
    name: "harfbuzz-wasm-url",
    enforce: /** @type {const} */ ("pre"),
    /** @param {string} code @param {string} id */
    transform(code, id) {
      if (!/harfbuzzjs[\\/]dist[\\/]index\.mjs$/.test(id.split("?")[0])) return null;
      const call = "init(await createHarfBuzz());";
      if (!code.includes(call)) throw new Error("harfbuzzjs changed: update harfbuzzWasm() in vite.config.js");
      return {
        code: code.replace(
          call,
          'init(await createHarfBuzz({ locateFile: () => "/harfbuzz/harfbuzz.wasm" }));',
        ),
        map: null,
      };
    },
  };
}

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [harfbuzzWasm(), sveltekit()],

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
    // pre-bundling would skip the harfbuzzWasm() transform
    exclude: ["harfbuzzjs"],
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
