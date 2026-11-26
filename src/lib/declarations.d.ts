declare module 'markdown-it-footnote' {
  import type MarkdownIt from 'markdown-it';
  const plugin: (md: MarkdownIt) => void;
  export default plugin;
}

/** Cache-busted HarfBuzz entry (`harfbuzzjs` has no `exports` map, so queries need this). */
declare module 'harfbuzzjs?calligraphy=1' {
  export * from 'harfbuzzjs';
}
