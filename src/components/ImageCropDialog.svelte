<script lang="ts">
  /**
   * Crop a picture (its toolbar's crop button): Cropper.js on the picture,
   * the kept part chosen by dragging the box. The result is written into the
   * note as `crop=T,R,B,L` (percent cut off each side, md/image-attrs.ts), so
   * the file itself is never changed.
   */
  import { createEventDispatcher, onDestroy, onMount } from "svelte";
  import Cropper from "cropperjs";
  import "cropperjs/dist/cropper.css";
  import { t } from "$lib/i18n";
  import { dialogA11y } from "$lib/dialog-a11y";

  type Crop = [number, number, number, number];
  export let url: string;
  export let crop: Crop | null = null;
  export let done: (crop: Crop | null) => void;

  const dispatch = createEventDispatcher<{ close: void }>();
  let img: HTMLImageElement;
  let cropper: Cropper | null = null;

  onMount(() => {
    cropper = new Cropper(img, {
      viewMode: 1,
      autoCropArea: 1,
      background: false,
      zoomable: false,
      rotatable: false,
      scalable: false,
      movable: false,
      guides: true,
      ready() {
        if (!crop || !cropper) return;
        const d = cropper.getImageData();
        const [top, right, bottom, left] = crop;
        const w = d.naturalWidth;
        const h = d.naturalHeight;
        cropper.setData({ x: (left / 100) * w, y: (top / 100) * h, width: w * (1 - (left + right) / 100), height: h * (1 - (top + bottom) / 100) });
      },
    });
  });
  onDestroy(() => cropper?.destroy());

  function close() {
    dispatch("close");
  }

  function apply() {
    if (!cropper) return close();
    const d = cropper.getData();
    const { naturalWidth: w, naturalHeight: h } = cropper.getImageData();
    const pct = (x: number, of: number) => Math.max(0, Math.min(90, Math.round((x / of) * 100)));
    const top = pct(d.y, h);
    const left = pct(d.x, w);
    const right = pct(w - d.x - d.width, w);
    const bottom = pct(h - d.y - d.height, h);
    done([top, right, bottom, left].some((x) => x > 0) ? [top, right, bottom, left] : null);
    close();
  }

  function reset() {
    done(null);
    close();
  }
</script>

<div class="overlay" on:click={close} role="presentation">
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="dialog"
    on:click|stopPropagation
    role="dialog"
    tabindex="-1"
    dir="rtl"
    aria-labelledby="crop-title"
    use:dialogA11y={{ onClose: close, onConfirm: apply, initialFocus: ".primary" }}
  >
    <div class="dialog-header">
      <h2 id="crop-title">{t("image.cropTitle")}</h2>
      <button class="close-btn" on:click={close} aria-label={t("common.close")}>✕</button>
    </div>
    <div class="dialog-body">
      <p class="hint">{t("image.cropHint")}</p>
      <div class="stage" dir="ltr">
        <img bind:this={img} src={url} alt="" />
      </div>
    </div>
    <div class="dialog-footer">
      <button class="primary" on:click={apply}>{t("image.cropApply")}</button>
      {#if crop}<button on:click={reset}>{t("image.cropReset")}</button>{/if}
      <button on:click={close}>{t("image.cropCancel")}</button>
    </div>
  </div>
</div>

<style>
  .overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); display: flex; align-items: center; justify-content: center; z-index: 1200; }
  .dialog { background: var(--field); color: var(--fg); border: 1px solid var(--hairline); border-radius: 10px; width: min(92vw, 760px); max-height: 90vh; display: flex; flex-direction: column; box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4); }
  .dialog-header { display: flex; justify-content: space-between; align-items: center; padding: 0.9rem 1.1rem; border-bottom: 1px solid var(--hairline); }
  .dialog-header h2 { margin: 0; font-size: 1.05rem; }
  .close-btn { background: none; border: none; color: inherit; cursor: pointer; font-size: 1rem; }
  .dialog-body { padding: 0.9rem 1.1rem; overflow: hidden; display: flex; flex-direction: column; gap: 0.6rem; min-height: 0; }
  .hint { margin: 0; font-size: 0.85rem; opacity: 0.75; }
  .stage { height: min(60vh, 520px); background: #222; border-radius: 6px; overflow: hidden; }
  .stage img { display: block; max-width: 100%; }
  .dialog-footer { display: flex; gap: 8px; justify-content: flex-start; padding: 0.8rem 1.1rem; border-top: 1px solid var(--hairline); }
  .dialog-footer button { padding: 6px 14px; border-radius: 6px; border: 1px solid var(--hairline); background: var(--btn-bg); color: inherit; cursor: pointer; }
  .dialog-footer button:hover { background: var(--hover-tint); border-color: var(--hover-edge); }
  .dialog-footer button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  /* the crop box in the app's accent */
  .stage :global(.cropper-view-box) { outline-color: rgba(226, 74, 125, 0.9); }
  .stage :global(.cropper-line), .stage :global(.cropper-point) { background-color: #e24a7d; }
</style>
