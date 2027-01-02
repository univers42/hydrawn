<script lang="ts">
  import { tick } from "svelte";
  import { bandClock, xOf, type BandView } from "../draw-chrome/band.ts";
  import type { ClipRef } from "./edit.ts";
  import { snapBy } from "./edit.ts";
  import { rowPx, tracksOf } from "./lanes.ts";
  import type { LaidClip } from "./lay.ts";
  import type { Studio } from "./studio.svelte.ts";
  import { MIX_WORDS as w } from "./words.ts";

  /**
   * The tracks under the film: its words, its effects, its sounds and its music, each clip as
   * wide as it lasts (`docs/reference/mix.md`).
   *
   * It draws and it forwards, as the timeline does. A drag moves a shape and writes nothing
   * until the pointer lifts: one drag, one step of undo.
   */
  let {
    studio,
    view,
    pad,
    markMs,
    marks,
    tablet = false,
    onLook,
  }: {
    studio: Studio;
    view: BandView;
    /** What is left clear before the film begins, in pixels. */
    pad: number;
    markMs: number;
    /** Where the scenes begin and end: what a dragged clip is drawn to. */
    marks: readonly number[];
    tablet?: boolean;
    onLook: (ms: number) => void;
  } = $props();

  const film = $derived(studio.laid);
  const tracks = $derived(tracksOf(film, tablet));
  const row = $derived(rowPx(tablet));

  // --- a clip in the hand ---------------------------------------------------------------

  type Held = {
    ref: ClipRef;
    what: "move" | "start" | "end";
    pointerId: number;
    fromX: number;
    clip: LaidClip;
    /** Where it is being dragged to; `null` until it has been dragged at all. */
    to: { fromMs: number; toMs: number } | null;
  };
  let held = $state.raw<Held | null>(null);
  /** Less than this is a press with an unsteady hand. */
  const STILL_PX = 4;
  const SNAP_PX = 7;

  const refOf = ({ frameId, id }: LaidClip): ClipRef => ({ frameId, id });
  const same = (clip: LaidClip, ref: ClipRef | null): boolean =>
    ref !== null && clip.id === ref.id && clip.frameId === ref.frameId;

  function press(event: PointerEvent, clip: LaidClip, what: Held["what"]): void {
    if (event.button !== 0) return;
    event.stopPropagation();
    const ref = refOf(clip);
    // By a finger only what is picked is dragged: a swipe over any other is the scroll's.
    const drags = event.pointerType !== "touch" || same(clip, studio.picked);
    studio.picked = ref;
    if (!drags) return;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    held = { ref, what, pointerId: event.pointerId, fromX: event.clientX, clip, to: null };
  }

  function drag(event: PointerEvent): void {
    if (!held || event.pointerId !== held.pointerId) return;
    const by = event.clientX - held.fromX;
    if (held.to === null && Math.abs(by) < STILL_PX) return;
    const { clip, what } = held;
    const ms = by / view.pxPerMs;
    let [fromMs, toMs] = [clip.fromMs, clip.toMs];
    if (what !== "end") fromMs = Math.max(0, fromMs + ms);
    if (what === "move") toMs = fromMs + clip.toMs - clip.fromMs;
    if (what === "end") toMs += ms;
    const others = film?.clips.filter((each) => !same(each, held!.ref)) ?? [];
    const edges = [markMs, ...marks, ...others.flatMap((each) => [each.fromMs, each.toMs])];
    const ends = what === "move" ? [fromMs, toMs] : [what === "start" ? fromMs : toMs];
    const snap = event.altKey ? 0 : snapBy(ends, edges, SNAP_PX / view.pxPerMs);
    if (what !== "end") fromMs += snap;
    if (what !== "start") toMs += snap;
    held = { ...held, to: { fromMs: Math.max(0, fromMs), toMs: Math.max(fromMs + 60, toMs) } };
  }

  function lift(event: PointerEvent): void {
    if (!held || event.pointerId !== held.pointerId) return;
    const { ref, what, to } = held;
    held = null;
    if (!to) return;
    if (what === "move") studio.move(ref, to.fromMs);
    else studio.end(ref, what, what === "start" ? to.fromMs : to.toMs);
  }

  function giveUp(event: KeyboardEvent): void {
    if (event.key !== "Escape" || !held) return;
    held = null;
    event.preventDefault();
    event.stopPropagation();
  }

  const placeOf = (clip: LaidClip): { fromMs: number; toMs: number } =>
    held?.to && same(clip, held.ref) ? held.to : clip;

  // --- the keys -------------------------------------------------------------------------

  /** Tab stops at one clip: the one that is picked, else the first. */
  const stop = $derived(studio.pickedClip ?? film?.clips[0] ?? null);

  function onKeydown(event: KeyboardEvent, clip: LaidClip): void {
    const ref = refOf(clip);
    const by = (event.shiftKey ? 1000 : 100) * (event.key === "ArrowLeft" ? -1 : 1);
    const clips = film?.clips ?? [];
    const at = clips.findIndex((each) => same(each, ref));
    let done = true;
    if (event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (event.altKey) studio.end(ref, "end", clip.toMs + by);
      else studio.move(ref, clip.fromMs + by);
    } else if (event.key === "Delete" || event.key === "Backspace") studio.remove(ref);
    else if (event.key === "Enter" || event.key === " ") {
      studio.picked = ref;
      onLook(clip.fromMs);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const next = clips[at + (event.key === "ArrowUp" ? -1 : 1)];
      if (next) studio.picked = refOf(next);
    } else done = false;
    if (!done) return;
    event.preventDefault();
    event.stopPropagation();
    // A clip moved into another scene is another button, and the one that had the focus is
    // gone before anything could ask whether it did.
    void tick().then(focusPicked);
  }

  const focusPicked = (): void =>
    lanes?.querySelector<HTMLElement>('.clip[aria-pressed="true"]')?.focus({ preventScroll: true });

  let lanes: HTMLElement;
  // What the keys have just picked or moved is another button, or the same one elsewhere:
  // the focus goes with it, and only when it was here.
  $effect(() => {
    void studio.picked;
    const root = lanes.getRootNode() as Document | ShadowRoot;
    if (!lanes.contains(root.activeElement)) return;
    focusPicked();
  });
</script>

<svelte:window onkeydowncapture={giveUp} />

<div class="lanes" class:tablet bind:this={lanes} style:--row="{row}px">
  {#each tracks as track (track.lane)}
    <div
      class="lane {track.lane}"
      role="group"
      aria-label={w.lanes[track.lane]}
      style:top="{track.topPx}px"
      style:height="{track.heightPx}px"
    >
      {#if track.lane === "captions"}
        {#each film?.lines ?? [] as line (line.fromMs)}
          {@const text = line.words.map((word) => word.text).join(" ")}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <span
            class="line"
            title={text}
            style:left="{pad + xOf(line.fromMs, view)}px"
            style:width="{Math.max(2, xOf(line.toMs - line.fromMs, view) - 1)}px"
            onclick={() => onLook(line.fromMs)}>{text}</span
          >
        {/each}
      {:else if track.clips.length === 0}
        <span class="hint">{w.emptyLanes[track.lane]}</span>
      {/if}
      {#each track.clips as { clip, row: at } (`${clip.frameId} ${clip.id}`)}
        {@const place = placeOf(clip)}
        {@const wide = xOf(place.toMs - place.fromMs, view)}
        {@const picked = same(clip, studio.picked)}
        {@const name = studio.nameOf(clip)}
        {@const says = w.clip(
          name,
          bandClock(clip.fromMs),
          `${((clip.toMs - clip.fromMs) / 1000).toFixed(1)} s`,
        )}
        <button
          type="button"
          class="clip"
          class:picked
          class:lifted={held?.to != null && same(clip, held.ref)}
          data-clip={clip.id}
          data-kind={clip.kind}
          aria-pressed={picked}
          aria-label={says}
          aria-keyshortcuts="ArrowLeft ArrowRight Alt+ArrowLeft Alt+ArrowRight Delete"
          title={says}
          tabindex={clip === stop ? 0 : -1}
          style:left="{pad + xOf(place.fromMs, view)}px"
          style:width="{Math.max(6, wide)}px"
          style:top="{at * row + 2}px"
          onpointerdown={(event) => press(event, clip, "move")}
          onpointermove={drag}
          onpointerup={lift}
          onpointercancel={() => (held = null)}
          onclick={(event) => {
            // A screen reader's press is a click and nothing before it.
            if (event.detail === 0) studio.picked = refOf(clip);
          }}
          onkeydown={(event) => onKeydown(event, clip)}
        >
          {#if clip.fadeIn > 0}
            <span class="fade comes" style:width="{Math.min(wide, xOf(clip.fadeIn, view))}px"
            ></span>
          {/if}
          {#if clip.fadeOut > 0}
            <span class="fade goes" style:width="{Math.min(wide, xOf(clip.fadeOut, view))}px"
            ></span>
          {/if}
          {#if wide > 26}<span class="name">{name}</span>{/if}
          {#if picked && wide > 22}
            <span
              class="grip starts"
              aria-hidden="true"
              onpointerdown={(event) => press(event, clip, "start")}
              onpointermove={drag}
              onpointerup={lift}
            ></span>
            <span
              class="grip ends"
              aria-hidden="true"
              onpointerdown={(event) => press(event, clip, "end")}
              onpointermove={drag}
              onpointerup={lift}
            ></span>
          {/if}
        </button>
      {/each}
    </div>
  {/each}
</div>

<style>
  .lanes {
    position: absolute;
    inset: 0;
  }

  .lane {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px solid var(--line);
  }

  .fx {
    --own: #8b5cf6;
  }

  .sfx {
    --own: #f59e0b;
  }

  .music {
    --own: #10b981;
  }

  /* It stays in sight however far along the film is scrolled. */
  .hint {
    position: sticky;
    left: 12px;
    display: inline-block;
    max-width: 420px;
    padding-left: 2px;
    overflow: hidden;
    color: var(--muted);
    line-height: calc(var(--row) - 1px);
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
  }

  .line {
    position: absolute;
    top: 2px;
    height: calc(var(--row) - 5px);
    overflow: hidden;
    padding: 0 4px;
    border-radius: 3px;
    background: var(--bg-hover);
    color: var(--fg-strong);
    font-size: 10px;
    line-height: calc(var(--row) - 5px);
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }

  .clip {
    position: absolute;
    height: calc(var(--row) - 5px);
    overflow: hidden;
    padding: 0 6px;
    border: 1px solid var(--own);
    border-radius: 5px;
    background: color-mix(in srgb, var(--own) 24%, var(--surface));
    color: var(--fg-strong);
    font-size: 10.5px;
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
    cursor: grab;
    touch-action: pan-x;
  }

  .clip.picked {
    z-index: 1;
    background: color-mix(in srgb, var(--own) 46%, var(--surface));
    box-shadow: 0 0 0 1px var(--own);
    touch-action: none;
  }

  .clip:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -3px;
  }

  .clip.lifted {
    z-index: 2;
    opacity: 0.8;
    cursor: grabbing;
  }

  .name {
    position: relative;
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* What is not yet, or no longer, as loud as it is: the corner a fade takes off. */
  .fade {
    position: absolute;
    top: 0;
    bottom: 0;
    background: var(--surface);
    opacity: 0.6;
  }

  .comes {
    left: 0;
    clip-path: polygon(0 0, 100% 0, 0 100%);
  }

  .goes {
    right: 0;
    clip-path: polygon(0 0, 100% 0, 100% 100%);
  }

  .grip {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 8px;
    background: var(--own);
    cursor: ew-resize;
    touch-action: none;
  }

  .tablet .grip {
    width: 18px;
  }

  .starts {
    left: 0;
  }

  .ends {
    right: 0;
  }
</style>
