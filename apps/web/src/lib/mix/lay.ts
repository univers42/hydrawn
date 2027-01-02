/**
 * The film as it is laid out to be seen and heard: every scene's clips, words and voice at
 * the time of the film they come at. What the preview and the export are both made from
 * (`paint.ts`, `soundtrack.ts`), so that what is looked at is what is downloaded.
 *
 * Where a scene is comes from `filmPlaces`, the one sum of the film's time. What is kept is
 * kept from its scene's start (`mix.ts`); this adds the two, and cuts at the film's end.
 *
 * Pure.
 */

import { linesOf, speechOf, wordsOf, type CaptionLine, type SaidVoice } from "./captions.ts";
import { NO_CAPTIONS, type Captions, type Clip, type SceneMix } from "./mix.ts";

/** A scene's voice as it is heard: the part of the take between its ends, and how loud. */
export interface LaidVoice extends SaidVoice {
  gain: number;
}

/** A scene in the film, and what is kept on it. */
export interface MixScene {
  frameId: string;
  startMs: number;
  lengthMs: number;
  /** Its sentence. */
  note: string;
  voice: LaidVoice | null;
  mix: SceneMix;
}

/** A clip at its time in the film. */
export interface LaidClip extends Clip {
  frameId: string;
  /** Its scene's place in the film. */
  index: number;
  fromMs: number;
  toMs: number;
}

/** A voice at its time in the film: cut where its scene is. */
export interface VoiceSpan extends LaidVoice {
  frameId: string;
  index: number;
  atMs: number;
  endMs: number;
}

export interface LaidFilm {
  lengthMs: number;
  clips: LaidClip[];
  voices: VoiceSpan[];
  /** When anybody is speaking, in order: what the music makes room for. */
  speech: { fromMs: number; toMs: number }[];
  captions: Captions;
  /** What is written on the pictures, line by line. */
  lines: PlacedLine[];
}

/** A line of the film's words, and where its scene has it if not where the film does. */
export interface PlacedLine extends CaptionLine {
  here: SceneMix["captionsHere"];
}

/** The film's captions: written on every scene, and read from the first that has them. */
export const captionsOf = (mixes: readonly SceneMix[]): Captions =>
  mixes.find((mix) => mix.captions !== null)?.captions ?? NO_CAPTIONS;

/**
 * The lines of the film's words. **In a film with a voice, what is said**: a scene without
 * one has a sentence nobody reads aloud, a note to whoever draws it. In a film with no
 * voice at all, every sentence, to be read. Those a scene hides are in it: they are said.
 */
export function captionLines(scenes: readonly MixScene[]): PlacedLine[] {
  const spoken = scenes.some((scene) => scene.voice !== null);
  return scenes.flatMap(({ note, startMs, lengthMs, voice, mix }) => {
    if (spoken && !voice) return [];
    return linesOf(wordsOf(note, lengthMs, voice), lengthMs).flatMap((line) => {
      if (line.fromMs >= lengthMs) return [];
      return [
        {
          here: mix.captionsHere,
          fromMs: startMs + line.fromMs,
          toMs: startMs + Math.min(line.toMs, lengthMs),
          words: line.words.map(({ text, fromMs, toMs }) => ({
            text,
            fromMs: startMs + fromMs,
            toMs: startMs + toMs,
          })),
        },
      ];
    });
  });
}

/** Every clip of the film at its time, first to last; none that begins after its end. */
export function laidClips(scenes: readonly MixScene[], lengthMs: number): LaidClip[] {
  return scenes
    .flatMap(({ frameId, startMs, mix }, index) =>
      mix.clips.map((clip) => {
        const fromMs = startMs + clip.at;
        return { ...clip, frameId, index, fromMs, toMs: Math.min(lengthMs, fromMs + clip.len) };
      }),
    )
    .filter((clip) => clip.toMs > clip.fromMs)
    .sort((a, b) => a.fromMs - b.fromMs);
}

/** Silences shorter than this are the speaker's own: the music does not come up in them. */
const SAME_SPEECH_MS = 900;

export function layFilm(scenes: readonly MixScene[], lengthMs: number): LaidFilm {
  const captions = captionsOf(scenes.map((scene) => scene.mix));
  const voices = scenes.flatMap(({ frameId, startMs, lengthMs: long, voice }, index) =>
    voice
      ? [
          {
            ...voice,
            frameId,
            index,
            atMs: startMs,
            endMs: startMs + Math.min(long, voice.toMs - voice.fromMs),
          },
        ]
      : [],
  );
  const speech: LaidFilm["speech"] = [];
  for (const voice of voices) {
    for (const span of speechOf(voice)) {
      const fromMs = voice.atMs + span.fromMs;
      const toMs = Math.min(voice.endMs, voice.atMs + span.toMs);
      const last = speech.at(-1);
      if (toMs <= fromMs) continue;
      if (last && fromMs - last.toMs < SAME_SPEECH_MS) last.toMs = Math.max(last.toMs, toMs);
      else speech.push({ fromMs, toMs });
    }
  }
  return {
    lengthMs,
    clips: laidClips(scenes, lengthMs),
    voices,
    speech,
    captions,
    lines:
      captions.look === "none" ? [] : captionLines(scenes).filter((line) => line.here !== "none"),
  };
}

/** Whether anything is laid over the pictures: if not, they are the board's own. */
export const paintsOver = (film: LaidFilm): boolean =>
  film.lines.length > 0 || film.clips.some((clip) => clip.lane === "fx");

/** Whether anything but the voices is heard: if not, the sound is theirs alone. */
export const soundsOver = (film: LaidFilm): boolean =>
  film.clips.some((clip) => clip.lane !== "fx");
