<script lang="ts">
  /** A monochrome line icon from lib/ui/icons.ts (takes the text colour). */
  import { ICONS } from "$lib/ui/icons";
  export let name: string;
  export let size = 20;
  $: parts = ICONS[name] ?? [];
</script>

<svg
  class="icon"
  viewBox="0 0 24 24"
  width={size}
  height={size}
  fill="none"
  stroke="currentColor"
  stroke-width="1.6"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#each parts as part}
    {#if part[0] === "path"}<path d={part[1]} />
    {:else if part[0] === "circle"}<circle cx={part[1]} cy={part[2]} r={part[3]} />
    {:else}<rect x={part[1]} y={part[2]} width={part[3]} height={part[4]} rx={part[5] ?? 0} />{/if}
  {/each}
</svg>

<style>
  .icon { flex-shrink: 0; display: block; }
</style>
