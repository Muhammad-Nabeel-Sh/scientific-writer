import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      $lib: fileURLToPath(new URL('./src/lib', import.meta.url)),
      // prosemirror-image-plugin has no `exports`: Node would load its CommonJS build, with a
      // second copy of prosemirror-view; its ES build shares the app's copy, as in Vite
      'prosemirror-image-plugin': fileURLToPath(new URL('./node_modules/prosemirror-image-plugin/dist/index.es.js', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    server: { deps: { inline: ['prosemirror-image-plugin'] } },
  },
});
