<script lang="ts">
  import '../app.css';
  import '../theme-glass.css';
  // KaTeX's stylesheet: here, not in markdown.ts, which also runs in the render worker (UE5)
  import 'katex/dist/katex.min.css';
</script>

<slot />
