<script lang="ts">
  import { tick } from "svelte";
  import { takeFocus } from "../draw-chrome/focusHandback.ts";
  import Icon from "../draw-chrome/Icon.svelte";
  import { eventOrigin } from "../draw-chrome/shadowRoot.ts";
  import { SOUND_FILE_TYPES } from "../sound/voiceHost.ts";
  import { MUSIC_KINDS } from "./beds.ts";
  import { EFFECT_KINDS } from "./effects.ts";
  import { CAPTION_LOOKS, CAPTION_PLACES, CAPTION_SIZES, type Captions, type Lane } from "./mix.ts";
  import { SPEEDS } from "./pieces.ts";
  import type { Studio } from "./studio.svelte.ts";
  import { SOUND_KINDS, soundFacts } from "./synth.ts";
  import { MIX_WORDS as w } from "./words.ts";

  /**
   * The tools over the timeline's tracks: what is laid at the mark, the cut, the captions,
   * and the rows of whatever is picked (`docs/reference/mix.md`).
   */
  let {
    studio,
    markMs,
    numberOf,
    tablet = false,
    onLook,
    onSaid,
  }: {
    studio: Studio;
    markMs: number;
    /** A scene's place in the film, from 1. */
    numberOf: (frameId: string) => number;
    tablet?: boolean;
    /** Puts the mark at `ms` of the film. */
    onLook: (ms: number) => void;
    onSaid: (text: string) => void;
  } = $props();

  type Menu = Lane | "captions";
  let open = $state<Menu | null>(null);
  let at = $state({ left: 0, bottom: 0 });
  let card = $state<HTMLElement | null>(null);
  let files: HTMLInputElement;
  let handBack: (() => void) | null = null;
  const holdFocus = (event: MouseEvent): void => event.preventDefault();

  const once = SOUND_KINDS.filter((kind) => !soundFacts(kind).bed);
  const places = SOUND_KINDS.filter((kind) => soundFacts(kind).bed);

  async function toggle(event: MouseEvent, menu: Menu): Promise<void> {
    const button = event.currentTarget as HTMLElement;
    if (open === menu) return close();
    close();
    const box = button.getBoundingClientRect();
    at = { left: box.left, bottom: window.innerHeight - box.top + 6 };
    open = menu;
    await tick();
    try {
      card?.showPopover();
    } catch {
      /* No popover here: it is fixed, and over the timeline by its own rule. */
    }
    // By a key, the keys go to it; by a pointer they stay the board's.
    if (event.detail === 0) handBack = takeFocus(card?.querySelector("button") ?? null);
  }

  function close(): void {
    open = null;
    handBack?.();
    handBack = null;
  }

  function onOutside(event: PointerEvent): void {
    if (!open) return;
    const on = eventOrigin(event) as Element | null;
    if (on && (card?.contains(on) || on.closest?.("[data-mix-menu]"))) return;
    close();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  function add(lane: Lane, kind: string): void {
    const said = studio.add(lane, kind, markMs);
    if (said) onSaid(said);
    // Sounds are tried one after another: their list stays. An effect is looked at.
    if (lane !== "sfx") close();
  }

  let fileLane: Lane = "sfx";
  function chooseFile(lane: Lane): void {
    fileLane = lane;
    studio.wake();
    files.click();
    close();
  }

  async function onFile(): Promise<void> {
    const file = files.files?.[0];
    files.value = "";
    if (!file) return;
    const said = await studio.bringIn(fileLane, file, markMs);
    if (said) onSaid(said);
  }

  const captions = $derived(studio.captions);
  const write = (patch: Partial<Captions>): void => studio.setCaptions({ ...captions, ...patch });

  /** The part under the mark, left out: the mark is then where it was cut, on what follows. */
  function leaveOut(): void {
    if (!piece) return;
    const from = piece.scene.startMs + piece.piece.atMs;
    studio.removePiece(markMs);
    onLook(from);
  }

  const clip = $derived(studio.pickedClip);
  const piece = $derived(studio.pieceAt(markMs));
  const cutUp = $derived(piece?.scene.pieces !== undefined);
  /** What one scene may say of them: as the film, somewhere else, or nowhere. */
  const HERE = [null, ...CAPTION_PLACES, "none"] as const;
  const FADES = [0, 200, 400, 800, 1500, 3000];
  /** The lengths offered, and the one it has if that is another. */
  const fades = (now: number): number[] => [...new Set([...FADES, now])].sort((a, b) => a - b);
  const seconds = (ms: number): string => `${ms / 1000} s`;
</script>

<!-- Before the chrome's own Escape, which would let go of the film first. -->
<svelte:window onpointerdown={onOutside} onkeydowncapture={onKeydown} />

<div class="tools" class:tablet>
  <button
    type="button"
    class="tool"
    title={w.cutHint}
    onmousedown={holdFocus}
    onclick={() => onSaid(studio.cut(markMs) ?? "")}
    ><Icon name="scissors" size={14} />{w.cut}</button
  >
  <span class="between" aria-hidden="true"></span>
  {#each ["fx", "sfx", "music"] as const as lane (lane)}
    <button
      type="button"
      class="tool {lane}"
      data-mix-menu={lane}
      aria-haspopup="dialog"
      aria-expanded={open === lane}
      onmousedown={holdFocus}
      onclick={(event) => void toggle(event, lane)}
      ><span class="plus" aria-hidden="true">+</span>{w.add[lane]}</button
    >
  {/each}
  <button
    type="button"
    class="tool"
    class:lit={captions.look !== "none"}
    data-mix-menu="captions"
    aria-haspopup="dialog"
    aria-expanded={open === "captions"}
    onmousedown={holdFocus}
    onclick={(event) => void toggle(event, "captions")}
    ><Icon name="captions" size={15} />{w.captions}</button
  >

  <div class="of" role="group" aria-label={clip ? studio.nameOf(clip) : undefined}>
    {#if clip && studio.picked}
      {@const ref = studio.picked}
      {@const sounds = clip.lane !== "fx"}
      <strong title={studio.nameOf(clip)}>{studio.nameOf(clip)}</strong>
      <label
        ><span>{sounds ? w.volume : w.strength}</span>
        <input
          type="range"
          min="0"
          max="200"
          step="5"
          value={clip.amount}
          aria-valuetext={w.percent(clip.amount)}
          onchange={(event) => studio.patch(ref, { amount: event.currentTarget.valueAsNumber })}
        /><span class="percent">{w.percent(clip.amount)}</span></label
      >
      {#if sounds}
        {#each [["fadeIn", w.fadeIn], ["fadeOut", w.fadeOut]] as const as [which, name] (which)}
          <label
            ><span>{name}</span>
            <select
              value={clip[which]}
              onchange={(event) =>
                studio.patch(ref, { [which]: Number(event.currentTarget.value) })}
            >
              {#each fades(clip[which]) as ms (ms)}<option value={ms}>{seconds(ms)}</option>{/each}
            </select></label
          >
        {/each}
      {/if}
      <button
        type="button"
        class="tool icon"
        aria-label={w.again}
        title={w.again}
        onmousedown={holdFocus}
        onclick={() => studio.repeat(ref)}><Icon name="copy" size={14} /></button
      >
      <button
        type="button"
        class="tool icon"
        aria-label={w.remove}
        title={w.remove}
        onmousedown={holdFocus}
        onclick={() => studio.remove(ref) && onSaid(w.said.removed)}
        ><Icon name="trash" size={14} /></button
      >
    {:else if piece}
      <span class="where"
        >{w.piece(numberOf(piece.scene.frameId), piece.piece.index + 1, piece.count)}</span
      >
      <label
        ><span>{w.speed}</span>
        <select
          value={piece.piece.speed}
          onchange={(event) => studio.speed(markMs, Number(event.currentTarget.value))}
        >
          {#each [...new Set( [...SPEEDS, piece.piece.speed] )].sort((a, b) => a - b) as speed (speed)}
            <option value={speed}>{w.times(speed)}</option>
          {/each}
        </select></label
      >
      {#if piece.count > 1}
        <button type="button" class="tool" onmousedown={holdFocus} onclick={() => leaveOut()}
          ><Icon name="trash" size={14} />{w.removePiece}</button
        >
      {/if}
      {#if cutUp}
        <button
          type="button"
          class="tool"
          onmousedown={holdFocus}
          onclick={() => studio.uncut(piece.scene.frameId)}>{w.uncut}</button
        >
      {/if}
    {/if}
  </div>
  <input
    bind:this={files}
    type="file"
    accept={SOUND_FILE_TYPES}
    hidden
    onchange={() => void onFile()}
  />

  {#if open}
    <div
      bind:this={card}
      class="menu"
      class:wide={open !== "music"}
      popover="manual"
      role="dialog"
      tabindex="-1"
      data-own-keys
      aria-label={open === "captions" ? w.captions : w.lanes[open]}
      style:left="clamp(8px, {at.left}px, calc(100vw - {open === 'music' ? 216 : 376}px))"
      style:bottom="{at.bottom}px"
    >
      {#if open === "fx"}
        <div class="grid">
          {#each EFFECT_KINDS as kind (kind)}
            <button
              type="button"
              data-add={kind}
              onmousedown={holdFocus}
              onclick={() => add("fx", kind)}>{w.effects[kind]}</button
            >
          {/each}
        </div>
      {:else if open === "sfx"}
        {#each [[w.soundGroups.hits, once], [w.soundGroups.places, places]] as const as [title, kinds] (title)}
          <h3>{title}</h3>
          <div class="grid">
            {#each kinds as kind (kind)}
              <button
                type="button"
                data-add={kind}
                onmousedown={holdFocus}
                onclick={() => add("sfx", kind)}>{w.sounds[kind]}</button
              >
            {/each}
          </div>
        {/each}
        <button type="button" class="whole" onclick={() => chooseFile("sfx")}>{w.bringIn}</button>
      {:else if open === "music"}
        {#each MUSIC_KINDS as kind (kind)}
          <button
            type="button"
            data-add={kind}
            onmousedown={holdFocus}
            onclick={() => add("music", kind)}>{w.music[kind]}</button
          >
        {/each}
        <button type="button" class="whole" onclick={() => chooseFile("music")}>{w.bringIn}</button>
      {:else}
        <p>{w.captionHint}</p>
        <div class="grid looks" role="group" aria-label={w.captions}>
          {#each CAPTION_LOOKS as look (look)}
            <button
              type="button"
              data-look={look}
              aria-pressed={captions.look === look}
              onmousedown={holdFocus}
              onclick={() => write({ look })}>{w.looks[look]}</button
            >
          {/each}
        </div>
        {#if captions.look !== "none"}
          <h3 id="mix-place">{w.place}</h3>
          <div class="row" role="group" aria-labelledby="mix-place">
            {#each CAPTION_PLACES as place (place)}
              <button
                type="button"
                aria-pressed={captions.place === place}
                onmousedown={holdFocus}
                onclick={() => write({ place })}>{w.places[place]}</button
              >
            {/each}
          </div>
          <h3 id="mix-size">{w.size}</h3>
          <div class="row" role="group" aria-labelledby="mix-size">
            {#each CAPTION_SIZES as size (size)}
              <button
                type="button"
                aria-pressed={captions.size === size}
                onmousedown={holdFocus}
                onclick={() => write({ size })}>{w.sizes[size]}</button
              >
            {/each}
          </div>
          {#if piece}
            {@const { frameId } = piece.scene}
            <h3 id="mix-here">{w.hereOnly(numberOf(frameId))}</h3>
            <div class="grid" role="group" aria-labelledby="mix-here">
              {#each HERE as here (here)}
                <button
                  type="button"
                  aria-pressed={studio.captionsIn(frameId) === here}
                  onmousedown={holdFocus}
                  onclick={() => studio.setCaptionsIn(frameId, here)}
                  >{here === null ? w.asFilm : here === "none" ? w.nowhere : w.places[here]}</button
                >
              {/each}
            </div>
          {/if}
        {/if}
        <button type="button" class="whole" onclick={() => studio.saveSubtitles()}
          >{w.subtitles}</button
        >
      {/if}
    </div>
  {/if}
</div>

<style>
  .tools {
    flex: none;
    height: 36px;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 8px;
    border-bottom: 1px solid var(--line);
    overflow: hidden;
  }

  .tools.tablet {
    height: 48px;
  }

  .tool {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 9px;
    border: 0;
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--fg-strong);
    font: inherit;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }

  .tablet .tool {
    height: 40px;
  }

  .tool.icon {
    padding: 0 7px;
  }

  .tablet .tool.icon {
    padding: 0 12px;
  }

  .tool:hover,
  .tool[aria-expanded="true"] {
    background: var(--bg-hover);
  }

  .tool.lit {
    background: var(--accent-subtle);
  }

  .tool:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  .plus {
    display: grid;
    place-items: center;
    width: 14px;
    height: 14px;
    border-radius: 4px;
    background: var(--own);
    color: #fff;
    font-size: 12px;
    line-height: 1;
  }

  /* Dark enough under white: the tracks' own colours, a shade down. */
  .fx {
    --own: #7c3aed;
  }

  .sfx {
    --own: #b45309;
  }

  .music {
    --own: #047857;
  }

  .between {
    width: 1px;
    height: 16px;
    background: var(--line);
  }

  .of {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  /* Its first thing stays in reach of the scroll, where the whole does not fit. */
  .of > :first-child {
    margin-left: auto;
  }

  .of strong {
    max-width: 130px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .where {
    color: var(--muted);
    white-space: nowrap;
  }

  label {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--muted);
    white-space: nowrap;
  }

  .percent {
    min-width: 32px;
    color: var(--fg-strong);
    font-variant-numeric: tabular-nums;
  }

  label input {
    width: 84px;
    accent-color: var(--accent);
  }

  select {
    height: 24px;
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    background: var(--surface);
    color: var(--fg-strong);
    font: inherit;
  }

  .tablet select {
    height: 36px;
  }

  .menu {
    position: fixed;
    inset: auto;
    margin: 0;
    z-index: 130;
    box-sizing: border-box;
    width: 208px;
    max-height: min(440px, 70dvh);
    overflow-y: auto;
    padding: 8px;
    border: 1px solid var(--glass-ring);
    border-radius: var(--r-lg);
    background: var(--chrome);
    box-shadow:
      inset 0 1px 0 var(--glass-rim),
      var(--glass-shadow-float);
    color: var(--fg-strong);
    font-size: 12.5px;
    scrollbar-width: thin;
  }

  .menu.wide {
    width: 368px;
    max-width: calc(100vw - 16px);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
  }

  .row {
    display: flex;
    gap: 4px;
  }

  .row button {
    flex: 1;
  }

  .menu button {
    min-height: 30px;
    width: 100%;
    padding: 4px 8px;
    border: 1px solid transparent;
    border-radius: var(--r-sm);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .grid button,
  .row button {
    border-color: var(--line);
    text-align: center;
  }

  .tablet .menu button {
    min-height: 44px;
  }

  .menu button:hover {
    background: var(--bg-hover);
  }

  .menu button[aria-pressed="true"] {
    border-color: var(--accent);
    background: var(--accent-subtle);
    font-weight: 600;
  }

  .menu button:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  .whole {
    margin-top: 8px;
  }

  h3 {
    margin: 10px 2px 5px;
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
  }

  h3:first-child {
    margin-top: 2px;
  }

  p {
    margin: 2px 2px 8px;
    color: var(--muted);
    font-size: 11.5px;
    line-height: 1.4;
  }
</style>
