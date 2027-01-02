/**
 * The timeline's tracks and the film's preview, for the life of a board: what is on the
 * tracks, what is picked there, what is written, and the film being shown
 * (`docs/reference/mix.md`).
 *
 * `DrawSurface.svelte` makes one, tells it when the scenes were read again, and gives it
 * the few things that are the board's. What an edit means is `edit.ts`, how the film is
 * laid out `lay.ts`, what it looks like `paint.ts` and sounds like `soundtrack.ts`.
 */

import type { DrawEngine } from "@osionos/draw-engine/engine";
import type { PlayerScene } from "../draw-chrome/scenePlayer.ts";
import { bandClock } from "../draw-chrome/band.ts";
import { captionFaces, decodeSound } from "../export/boardExport.ts";
import type { FilmLayout } from "../export/filmFile.ts";
import type { ScenePlace } from "../export/videoExport.ts";
import { measureClip, newTakeId, soundBytes } from "../sound/clip.ts";
import { isMusicKind } from "./beds.ts";
import { mixScenes, readMixes, type CutPlan } from "./boardMix.ts";
import { subtitles } from "./captions.ts";
import * as edit from "./edit.ts";
import { isEffectKind } from "./effects.ts";
import { FilmShow } from "./filmShow.ts";
import {
  captionLines,
  layFilm,
  soundsOver,
  type LaidClip,
  type LaidFilm,
  type MixScene,
} from "./lay.ts";
import {
  FILE_KIND,
  NO_CAPTIONS,
  fits,
  hasRoom,
  withClip,
  writeMix,
  type Captions,
  type Clip,
  type Lane,
  type SceneMix,
} from "./mix.ts";
import { Monitor, type MonitorState } from "./monitor.ts";
import { FilmPainter, offscreen, type Size } from "./paint.ts";
import { Soundtrack, type SoundSources } from "./soundtrack.ts";
import { Speaker } from "./speaker.ts";
import { RATE, isSoundKind, makeSoundOf } from "./synth.ts";
import { MIX_WORDS } from "./words.ts";

/** How many pixels the preview's short side has: enough to see, and light to paint. */
const PREVIEW_SIDE = 720;
/** A sound played by itself, as it is laid: no longer than this. */
const HEARD_MS = 1600;

/** How the film is being shown: not at all, over the timeline, or over everything. */
export type ShowMode = "off" | "desk" | "cinema";

export interface StudioDeps {
  engine: () => DrawEngine | null;
  /** The scenes of the film in order, with their cuts, and where each is. */
  scenes: () => readonly PlayerScene[];
  layout: () => FilmLayout | null;
  noteOf: (frameId: string) => string;
  envOf: (frameId: string) => string | undefined;
  /** A film's picture of so many pixels a side (`engine.filmSize`, with the picks made). */
  size: (side: number) => Size | null;
  /** The board's own canvas, which the engine paints the film on. */
  canvas: () => HTMLCanvasElement | null;
  /** Writes to the board and reads the chrome back; a moment that is up is put back after. */
  write: (action: (engine: DrawEngine) => void) => void;
  /** Whether somebody else holds the scene, saying whose it is when they do. */
  held: (frameId: string) => boolean;
  notify: (text: string) => void;
  /** Before the film is shown: whatever else is being shown or written lets go. */
  clear: () => void;
  /** The camera is the film's from now on, or the board's again. */
  filming: (on: boolean) => void;
  save: (name: string, text: string) => void;
  storage: Pick<Storage, "getItem" | "setItem"> | undefined;
  /** Whether the window has room for the tracks and the board. */
  tall: () => boolean;
}

const TRACKS_KEY = "hydrawn:tracks";

export class Studio {
  /** What is kept on each scene, as last read. */
  mixes = $state.raw<edit.Mixes>(edit.NO_MIXES);
  /** The clip that is picked. */
  picked = $state.raw<edit.ClipRef | null>(null);
  mode = $state.raw<ShowMode>("off");
  at = $state.raw<MonitorState>({ status: "paused", ms: 0 });
  size = $state.raw<Size | null>(null);
  /** Whether the tracks are shown under the scenes. */
  tracks = $state(true);

  private film = $state.raw<LaidFilm | null>(null);
  private shown: FilmShow | null = null;
  private context: CanvasRenderingContext2D | null = null;
  private painter: FilmPainter | null = null;
  private audio: AudioContext | null = null;
  private track: Soundtrack | null = null;
  private heard: AudioBufferSourceNode | null = null;
  private stepping = false;
  private monitor: Monitor;
  private speaker: Speaker | null = null;

  constructor(private readonly deps: StudioDeps) {
    const kept = deps.storage?.getItem(TRACKS_KEY);
    // A low window has no room for them and the board: there they wait to be asked for.
    this.tracks = kept ? kept === "shown" : deps.tall();
    this.monitor = new Monitor({
      now: () => performance.now(),
      raf: (run) => requestAnimationFrame(run),
      caf: (handle) => cancelAnimationFrame(handle),
      lengthMs: () => this.film?.lengthMs ?? 0,
      ready: (ms) => this.context !== null && (this.shown?.ready(ms) ?? false),
      show: (ms) => {
        const board = this.deps.canvas();
        if (board && this.context) this.shown?.paint(ms, board, this.context);
      },
      sound: {
        play: (fromMs) => this.speaker?.play(fromMs) ?? Promise.resolve(),
        position: () => this.speaker?.position() ?? null,
        pump: () => this.speaker?.pump(),
        stop: () => this.speaker?.stop(),
      },
      onChange: (state) => (this.at = state),
    });
  }

  showTracks(shown: boolean): void {
    this.tracks = shown;
    try {
      this.deps.storage?.setItem(TRACKS_KEY, shown ? "shown" : "hidden");
    } catch {
      // Nowhere to remember it: it is as it is until the page is left.
    }
  }

  // --- what there is -------------------------------------------------------------------

  /** The scenes of the board were read again: so is what is on them. */
  read(): void {
    const engine = this.deps.engine();
    if (!engine) return;
    this.mixes = readMixes(engine);
    const { picked } = this;
    if (
      picked &&
      !edit.mixOf(this.mixes, picked.frameId).clips.some((clip) => clip.id === picked.id)
    ) {
      this.picked = null;
    }
    if (this.mode === "off" || this.stepping) return;
    // Somebody else's change, or an undo, while the film is up: it is the new film now.
    this.monitor.aside(() => this.lay());
  }

  /** The scenes as an edit sees them: where each is, and how it is made up. */
  private editScenes(): edit.EditScene[] {
    const places = this.deps.layout()?.places ?? [];
    return this.deps.scenes().flatMap(({ frameId, drawMs, holdMs, pieces }, at) => {
      const place = places[at];
      if (!place) return [];
      const { startMs, lengthMs } = place;
      return [{ frameId, drawMs, holdMs, startMs, lengthMs, ...(pieces ? { pieces } : {}) }];
    });
  }

  private laidScenes(places: readonly ScenePlace[]): MixScene[] {
    return mixScenes(
      this.deps.scenes() as readonly CutPlan[],
      places,
      this.mixes,
      this.deps.noteOf,
      this.deps.envOf,
    );
  }

  /** The film as it is now, laid out at `places`: the preview's, the timeline's, the file's. */
  layAt(places: readonly ScenePlace[], lengthMs: number): LaidFilm {
    return layFilm(this.laidScenes(places), lengthMs);
  }

  /** The film on the timeline's tracks. Read by what draws them, and so made again with it. */
  readonly laid = $derived.by<LaidFilm | null>(() => {
    const layout = this.deps.layout();
    return layout && this.layAt(layout.places, layout.lengthMs);
  });

  /** Whether the film has anything over its pictures and its voices, or is cut. */
  get mixed(): boolean {
    return this.deps.scenes().some(({ frameId }) => {
      const mix = this.mixes.get(frameId);
      return (
        mix !== undefined &&
        (mix.clips.length > 0 || mix.pieces.length > 0 || mix.captions !== null)
      );
    });
  }

  /** The scenes of the film with a sound laid on them: what makes it a film with sound. */
  get sounding(): number {
    const heard = this.laid?.clips.filter((clip) => clip.lane !== "fx") ?? [];
    return heard.filter((clip, at) => heard.findIndex((a) => a.index === clip.index) === at).length;
  }

  readonly pickedClip = $derived.by<LaidClip | null>(() => {
    const { picked, laid } = this;
    if (!picked || !laid) return null;
    return (
      laid.clips.find((clip) => clip.id === picked.id && clip.frameId === picked.frameId) ?? null
    );
  });

  /** What a clip is called: a sound file by its own name. */
  nameOf(clip: Pick<Clip, "kind"> & { frameId?: string }): string {
    const { kind } = clip;
    if (kind === FILE_KIND) return this.mixes.get(clip.frameId ?? "")?.file?.name ?? kind;
    if (isEffectKind(kind)) return MIX_WORDS.effects[kind];
    if (isSoundKind(kind)) return MIX_WORDS.sounds[kind];
    return isMusicKind(kind) ? MIX_WORDS.music[kind] : kind;
  }

  sources(): SoundSources {
    const decoded = async (sound: string | null | undefined): Promise<Float32Array[] | null> => {
      const bytes = soundBytes(sound ?? "");
      if (!bytes) return null;
      try {
        return await decodeSound(bytes, RATE);
      } catch {
        return null;
      }
    };
    return {
      voice: (frameId) => decoded(this.deps.engine()?.sceneSound(frameId)),
      file: (frameId) => decoded(this.deps.engine()?.sceneTrack(frameId)),
    };
  }

  // --- what is done --------------------------------------------------------------------

  /** Writes an edit, one step of undo; whether it was. Says why when it was not. */
  private write(done: edit.Edit | null, action?: (engine: DrawEngine) => boolean): boolean {
    if (!done || done.write.length === 0) return false;
    // A scene somebody else holds is theirs: and an edit of several is all of it or none.
    if (done.write.some(([frameId]) => this.deps.held(frameId))) return false;
    const texts = done.write.map(([frameId, mix]) => [frameId, writeMix(mix)] as const);
    if (!texts.every(([, text]) => fits(text)) || !done.write.every(([, mix]) => hasRoom(mix))) {
      this.deps.notify(MIX_WORDS.said.full);
      return false;
    }
    let written = false;
    this.aside(() =>
      this.deps.write((engine) => {
        written = action ? action(engine) : engine.setSceneMixes(texts);
      }),
    );
    if (written) this.picked = done.clip;
    return written;
  }

  /** The film steps aside for a write: the engine takes none while it is filming. */
  private aside(write: () => void): void {
    const engine = this.deps.engine();
    if (this.mode === "off" || !engine) {
      write();
      return;
    }
    this.stepping = true;
    try {
      this.monitor.aside(() => {
        engine.endFilm();
        try {
          write();
        } finally {
          this.lay();
        }
      });
    } finally {
      this.stepping = false;
    }
  }

  /** Lets a write of somebody else's — the length of a scene, its order — through the film. */
  letWrite(write: () => void): void {
    this.aside(write);
  }

  /** Lays a clip of `kind` at `ms`. What is said of it, or `null` where it was not laid. */
  add(lane: Lane, kind: string, ms: number): string | null {
    const scenes = this.editScenes();
    if (scenes.length === 0) {
      this.deps.notify(MIX_WORDS.said.noScene);
      return null;
    }
    const end = this.deps.layout()?.lengthMs ?? 0;
    const at = Math.min(Math.max(0, ms), Math.max(0, end - 100));
    if (!this.write(edit.laidAt(scenes, this.mixes, edit.newClip(lane, kind, end - at), at)))
      return null;
    if (this.at.status === "paused" && isSoundKind(kind)) this.hear(kind);
    return MIX_WORDS.said.laid(this.nameOf({ kind }), bandClock(at));
  }

  /** Brings a sound file in at `ms`, on `lane`. */
  async bringIn(lane: Lane, file: File, ms: number): Promise<string | null> {
    const { said } = MIX_WORDS;
    const audio = this.wake();
    const measured = await measureClip(file, {
      decode: async (bytes) => {
        const buffer = await audio.decodeAudioData(bytes);
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, at) =>
          buffer.getChannelData(at),
        );
        return { sampleRate: buffer.sampleRate, channels };
      },
      id: () => newTakeId((bytes) => crypto.getRandomValues(bytes)),
    });
    if (!measured.ok) {
      const why = {
        unreadable: said.unreadable,
        "too-long": said.tooLong,
        "too-large": said.tooLarge,
      };
      this.deps.notify(why[measured.why]);
      return null;
    }
    // Where the scenes are now: decoding took a while, and the board may have changed.
    const scenes = this.editScenes();
    const scene = edit.sceneForFile(scenes, this.mixes, ms);
    if (!scene) {
      this.deps.notify(scenes.length === 0 ? said.noScene : said.noRoomForFile);
      return null;
    }
    const { sound, voice } = measured;
    const end = this.deps.layout()?.lengthMs ?? 0;
    const at = Math.max(0, Math.round(ms - scene.startMs));
    const had = edit.mixOf(this.mixes, scene.frameId);
    const id = `f${had.clips.length + 1}${voice.id.slice(0, 4)}`;
    const clip = { ...edit.newClip(lane, FILE_KIND, Math.max(1000, end - ms), voice.ms), id, at };
    const name = file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 80) || file.name.slice(0, 80);
    const mix: SceneMix = { ...withClip(had, clip), file: { name, ms: voice.ms } };
    const ref = { frameId: scene.frameId, id };
    const written = this.write({ write: [[scene.frameId, mix]], clip: ref }, (engine) =>
      engine.setSceneTrack(scene.frameId, voice.id, sound, writeMix(mix)!),
    );
    return written ? said.laid(name, bandClock(ms)) : null;
  }

  move(ref: edit.ClipRef, ms: number): boolean {
    return this.write(edit.movedTo(this.editScenes(), this.mixes, ref, ms));
  }

  end(ref: edit.ClipRef, end: "start" | "end", ms: number): boolean {
    return this.write(edit.endedTo(this.editScenes(), this.mixes, ref, end, ms));
  }

  patch(ref: edit.ClipRef, patch: Partial<Pick<Clip, "amount" | "fadeIn" | "fadeOut">>): boolean {
    return this.write(edit.patched(this.mixes, ref, patch));
  }

  repeat(ref: edit.ClipRef): boolean {
    const done = edit.repeated(this.editScenes(), this.mixes, ref);
    if (!done) this.deps.notify(MIX_WORDS.said.filmOver);
    return this.write(done);
  }

  /** Takes the clip away: and its sound file with it, when nothing else plays it. */
  remove(ref: edit.ClipRef): boolean {
    const done = edit.removed(this.mixes, ref);
    const [written] = done?.write ?? [];
    if (!done || !written) return false;
    const [frameId, mix] = written;
    const fileLeft = mix.file !== null && !mix.clips.some((clip) => clip.kind === FILE_KIND);
    if (!fileLeft) return this.write(done);
    const without = { ...mix, file: null };
    return this.write({ write: [[frameId, without]], clip: null }, (engine) =>
      engine.clearSceneTrack(frameId, writeMix(without)),
    );
  }

  /** Cuts what is picked at `ms`, or the scene that is on then. What is said of it. */
  cut(ms: number): string | null {
    const { said } = MIX_WORDS;
    const scenes = this.editScenes();
    if (scenes.length === 0) return said.noScene;
    const clip = this.pickedClip;
    const inside = clip && this.picked && ms > clip.fromMs && ms < clip.toMs;
    const done = inside
      ? edit.splitAt(scenes, this.mixes, this.picked!, ms)
      : edit.sceneCut(scenes, this.mixes, ms);
    if (!done) return said.noCut;
    return this.write(done) ? said.cut : null;
  }

  /** The piece of a scene under the mark at `ms`. */
  pieceAt(ms: number): ReturnType<typeof edit.pieceAt> {
    return edit.pieceAt(this.editScenes(), ms);
  }

  removePiece(ms: number): boolean {
    return this.write(edit.pieceRemoved(this.editScenes(), this.mixes, ms));
  }

  speed(ms: number, speed: number): boolean {
    return this.write(edit.pieceSpeed(this.editScenes(), this.mixes, ms, speed));
  }

  uncut(frameId: string): boolean {
    return this.write(edit.uncut(this.mixes, frameId));
  }

  /** Ends a cut scene after `askedMs`, or `null` for one that is not cut. */
  endScene(frameId: string, askedMs: number): number | null {
    const scene = this.editScenes().find((each) => each.frameId === frameId);
    if (!scene?.pieces) return null;
    this.write(edit.sceneEnded(scene, this.mixes, askedMs));
    return this.editScenes().find((each) => each.frameId === frameId)?.lengthMs ?? null;
  }

  get captions(): Captions {
    return this.laid?.captions ?? NO_CAPTIONS;
  }

  setCaptions(captions: Captions): void {
    const scenes = this.editScenes();
    if (scenes.length === 0) return this.deps.notify(MIX_WORDS.said.noScene);
    if (captions.look !== "none" && this.lines().length === 0)
      this.deps.notify(MIX_WORDS.said.noWords);
    const { picked } = this;
    if (this.write(edit.captioned(scenes, this.mixes, captions))) this.picked = picked;
  }

  /** Where one scene has the film's captions; `null` is where the film does. */
  captionsIn(frameId: string): SceneMix["captionsHere"] {
    return this.mixes.get(frameId)?.captionsHere ?? null;
  }

  setCaptionsIn(frameId: string, here: SceneMix["captionsHere"]): void {
    const { picked } = this;
    if (this.write(edit.captionedHere(this.mixes, frameId, here))) this.picked = picked;
  }

  private lines() {
    const layout = this.deps.layout();
    return layout ? captionLines(this.laidScenes(layout.places)) : [];
  }

  /** The film's words as a subtitle file. */
  saveSubtitles(): void {
    const lines = this.lines();
    if (lines.length === 0) this.deps.notify(MIX_WORDS.said.noWords);
    else this.deps.save("subtitles.srt", subtitles(lines));
  }

  // --- what is heard by itself ---------------------------------------------------------

  /** The loudspeaker, asked for inside a press: a browser gives a page none otherwise. */
  wake(): AudioContext {
    this.audio ??= new AudioContext({ latencyHint: "interactive" });
    if (this.audio.state === "suspended") void this.audio.resume();
    return this.audio;
  }

  /** One of the sounds that come with the timeline, by itself. */
  hear(kind: string): void {
    if (!isSoundKind(kind)) return;
    const audio = this.wake();
    const samples = makeSoundOf(kind, HEARD_MS);
    const buffer = audio.createBuffer(1, samples.length, RATE);
    buffer.getChannelData(0).set(samples);
    this.heard?.stop();
    this.heard = audio.createBufferSource();
    this.heard.buffer = buffer;
    this.heard.connect(audio.destination);
    this.heard.start();
  }

  // --- the preview ---------------------------------------------------------------------

  get on(): boolean {
    return this.mode !== "off";
  }

  get playing(): boolean {
    return this.at.status === "playing" || this.at.status === "waiting";
  }

  /**
   * Shows the film, playing: from `from`, a moment of it, or the scene of that place in it.
   * The canvas it is shown on comes with {@link mount}.
   */
  open(mode: Exclude<ShowMode, "off">, from: number, by: "ms" | "scene" = "ms"): void {
    const engine = this.deps.engine();
    if (!engine) return;
    this.wake();
    if (this.mode !== "off") {
      this.mode = mode;
      this.monitor.seek(from);
      this.monitor.play();
      return;
    }
    this.deps.clear();
    this.size = this.deps.size(PREVIEW_SIDE);
    if (!this.size || this.deps.scenes().length === 0) {
      this.deps.notify(MIX_WORDS.said.noScene);
      return;
    }
    this.painter ??= new FilmPainter(offscreen);
    this.deps.filming(true);
    this.mode = mode;
    this.lay();
    void captionFaces().then(() => {
      // The words were in another face until theirs came: a still picture is painted again.
      if (this.mode !== "off" && !this.playing) this.monitor.still();
    });
    this.monitor.seek(by === "ms" ? from : (this.deps.layout()?.places[from]?.startMs ?? 0));
    this.monitor.play();
  }

  /** The canvas the film is shown on; `null` as it goes. */
  mount(canvas: HTMLCanvasElement | null): void {
    this.context = canvas?.getContext("2d", { alpha: false }) ?? null;
  }

  /** Lays the film out as it now is, and gives the engine's canvas to it. */
  private lay(): void {
    const engine = this.deps.engine();
    const layout = this.deps.layout();
    if (!engine || !layout || !this.size || !this.painter) return;
    this.film = this.layAt(layout.places, layout.lengthMs);
    const { width, height } = this.size;
    engine.beginFilm(width, height);
    this.shown = new FilmShow(
      engine,
      this.deps.scenes(),
      layout.places,
      this.size,
      this.film,
      this.painter,
    );
    this.track = new Soundtrack(this.film, this.sources());
    const { track } = this;
    this.speaker?.stop();
    this.speaker = new Speaker(
      this.wake(),
      (from, length) => track.stretch(from, length),
      () => track.samples,
    );
  }

  toggle(): void {
    this.wake();
    this.monitor.toggle();
  }

  seek(ms: number): void {
    this.monitor.seek(ms);
  }

  /** Back to the board. Nothing to do when the film is not up, or is only stepping aside. */
  close(): void {
    if (this.mode === "off" || this.stepping) return;
    this.monitor.stop();
    this.mode = "off";
    this.shown = null;
    this.track = null;
    this.speaker = null;
    this.deps.engine()?.endFilm();
    this.deps.filming(false);
  }

  /** What the export needs to make the same film (`export/boardExport.ts`). */
  job(): {
    lay: (places: readonly ScenePlace[], lengthMs: number) => LaidFilm;
    sources: SoundSources;
  } {
    return { lay: (places, lengthMs) => this.layAt(places, lengthMs), sources: this.sources() };
  }

  /** Whether the film has sounds of its own, besides its voices. */
  get heardOver(): boolean {
    return this.laid !== null && soundsOver(this.laid);
  }

  dispose(): void {
    this.close();
    this.heard?.stop();
    void this.audio?.close();
    this.audio = null;
  }
}
