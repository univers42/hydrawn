<script lang="ts">
  import { onMount } from "svelte";
  import { bandClock } from "../draw-chrome/band.ts";
  import { takeFocus } from "../draw-chrome/focusHandback.ts";
  import Icon from "../draw-chrome/Icon.svelte";
  import type { Studio } from "./studio.svelte.ts";
  import { MIX_WORDS as w } from "./words.ts";

  /**
   * The film as it will be downloaded, over the board (`docs/reference/mix.md`): above the
   * timeline while it is worked on, or over everything to be watched.
   *
   * A canvas and its controls. What is on it is `filmShow.ts`, and when is `monitor.ts`.
   */
  let { studio, onClose }: { studio: Studio; onClose: () => void } = $props();

  let canvas: HTMLCanvasElement;
  let root: HTMLElement;
  const cinema = $derived(studio.mode === "cinema");
  const lengthMs = $derived(studio.laid?.lengthMs ?? 0);
  const label = $derived(studio.playing ? w.pause : w.play);

  onMount(() => {
    studio.mount(canvas);
    const handBack = takeFocus(root);
    return () => {
      studio.mount(null);
      handBack();
    };
  });

  /** While it is watched, its controls leave with the pointer, and come back with it. */
  let quiet = $state(false);
  let resting: ReturnType<typeof setTimeout> | undefined;
  function stir(): void {
    quiet = false;
    clearTimeout(resting);
    resting = setTimeout(() => (quiet = true), 2400);
  }
  // The status by itself: `at` is another at every picture, and would stir them each time.
  const status = $derived(studio.at.status);
  $effect(() => {
    if (cinema && status === "playing") stir();
    else quiet = false;
    return () => clearTimeout(resting);
  });

  function onKeydown(event: KeyboardEvent): void {
    const far = event.shiftKey ? 5000 : 1000;
    const act: Record<string, () => void> = {
      " ": () => studio.toggle(),
      k: () => studio.toggle(),
      Escape: onClose,
      ArrowLeft: () => studio.seek(studio.at.ms - far),
      ArrowRight: () => studio.seek(studio.at.ms + far),
      Home: () => studio.seek(0),
      End: () => studio.seek(lengthMs),
    };
    const run = act[event.key];
    if (!run || event.ctrlKey || event.metaKey || event.altKey) return;
    // The slider has its own arrows, and a button its own Space.
    const on = event.target as HTMLElement;
    if (event.key !== "Escape" && on.closest("input, button")) return;
    event.preventDefault();
    event.stopPropagation();
    run();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  bind:this={root}
  class="monitor"
  class:cinema
  class:quiet
  data-own-keys
  tabindex="-1"
  aria-label={w.preview}
  onkeydown={onKeydown}
  onpointermove={stir}
>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="stage" onclick={() => (studio.toggle(), stir())}>
    <canvas
      bind:this={canvas}
      width={studio.size?.width ?? 1280}
      height={studio.size?.height ?? 720}
      style:aspect-ratio="{studio.size?.width ?? 16} / {studio.size?.height ?? 9}"
    ></canvas>
    {#if studio.at.status === "paused" || studio.at.status === "ended"}
      <span class="big" aria-hidden="true"><Icon name="play" size={34} /></span>
    {/if}
  </div>

  <button
    type="button"
    class="close"
    aria-label={w.closePreview}
    title={w.closePreview}
    onclick={onClose}>×</button
  >

  {#if cinema}
    <div class="bar">
      <button type="button" aria-label={label} title={label} onclick={() => studio.toggle()}>
        <Icon name={studio.playing ? "pause" : "play"} size={20} />
      </button>
      <input
        type="range"
        min="0"
        max={Math.round(lengthMs)}
        step="100"
        value={studio.at.ms}
        aria-label={w.film}
        aria-valuetext={bandClock(studio.at.ms)}
        oninput={(event) => studio.seek(event.currentTarget.valueAsNumber)}
      />
      <span class="time">{bandClock(studio.at.ms)} / {bandClock(lengthMs)}</span>
    </div>
  {/if}
</section>

<style>
  /* Over the board and its bars, which are of no use on a film; under the timeline, which is
     lifted over it (DrawBand.svelte) and stands on `--chrome-bottom`, and under the notices. */
  .monitor {
    position: absolute;
    inset: 0;
    z-index: 42;
    padding-bottom: var(--chrome-bottom, 0px);
    display: flex;
    flex-direction: column;
    background: #101114;
    color: #fff;
    outline: none;
  }

  .monitor.cinema {
    position: fixed;
    z-index: 120;
    padding-bottom: 0;
    background: #000;
  }

  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    display: grid;
    place-items: center;
    padding: 14px;
    cursor: pointer;
  }

  .cinema .stage {
    padding: 0;
  }

  .cinema.quiet .stage {
    cursor: none;
  }

  canvas {
    display: block;
    max-width: 100%;
    max-height: 100%;
    min-height: 0;
    border-radius: 6px;
    background: #000;
  }

  .cinema canvas {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: 0;
  }

  .big {
    position: absolute;
    inset: 0;
    margin: auto;
    width: 72px;
    height: 72px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.5);
    pointer-events: none;
  }

  button {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.14);
    color: inherit;
    cursor: pointer;
  }

  button:hover {
    background: rgba(255, 255, 255, 0.26);
  }

  button:focus-visible,
  input:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 2px;
  }

  .close {
    position: absolute;
    top: max(12px, env(safe-area-inset-top));
    right: 12px;
    font-size: 22px;
    line-height: 1;
  }

  .bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 20px 16px max(14px, env(safe-area-inset-bottom));
    background: linear-gradient(transparent, rgba(0, 0, 0, 0.7));
  }

  .bar button {
    flex: none;
  }

  .bar input {
    flex: 1;
    min-width: 0;
    height: 32px;
    accent-color: #fff;
  }

  .time {
    flex: none;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }

  .bar,
  .cinema .close {
    transition: opacity 0.25s;
  }

  .quiet .bar:not(:focus-within),
  .cinema.quiet .close:not(:focus-visible) {
    opacity: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .bar,
    .cinema .close {
      transition: none;
    }
  }
</style>
