/**
 * The film's words, each at the moment it is said: what captions are written from.
 *
 * The words are the scene's sentence (`scene.note`), which is what its voice reads. When each
 * is said is **worked out, not heard**: nothing here listens. The voice's loudness, kept on
 * the scene every 20 ms (`sound/envelope.ts`), says where there is speech and where there is
 * a pause; the words are laid along the speech by how long each takes to say, and a pause is
 * given to the comma or the full stop it most likely is.
 *
 * ponytail: a guess from syllables and silences. Against a speech recogniser's own times, over
 * 185 words of 22 English lines read by two voices, half the words were within 0.08 s, four in
 * five within 0.2 s, and the worst was two seconds off: the reader had stopped where nothing
 * is written. The weights below were set on those same lines.
 *
 * Pure. No oracle: Excalidraw makes no film.
 */

import { ENV_STEP_MS, decodeEnv } from "../sound/envelope.ts";

/** A word, and when it is being said, in milliseconds of its scene. */
export interface Word {
  text: string;
  fromMs: number;
  toMs: number;
}

/** What is on screen together: a line or two, and when. */
export interface CaptionLine {
  words: Word[];
  fromMs: number;
  toMs: number;
}

/** As much of a voice as this needs: its loudness, and the part of the take that is heard. */
export interface SaidVoice {
  env?: string | undefined;
  fromMs: number;
  toMs: number;
}

/** A pause shorter than this is the breath inside a word, not the end of one. */
const PAUSE_MS = 90;
/** Of 255, as a share of the loudest: under it nobody is speaking. */
const QUIET = 0.06;

const ENDS = /[.!?…:;]["'”’)]*$/;
const BREAKS = /[,–—]["'”’)]*$/;

/** Words that are hardly said: the little ones a sentence is held together by. */
const LIGHT = new Set(
  (
    "a an the of to in on at for and or but is are was be it its i you he she we they my your his her " +
    "our that this with as so if from by do does can will not " +
    "le la les l un une des du de d et ou à au aux en on je tu il elle nous vous ils ce se ne pas que qui"
  ).split(" "),
);
const LIGHTLY = 0.6;
/** A word is drawn out before a pause: by as much again as this. */
const LAST = 1.7;

/** How long a word takes to say, against another: its syllables, and a little for itself. */
export function weightOf(word: string): number {
  const bare = word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");
  if (bare === "") {
    // Another alphabet: its letters, where the syllables are not ones this can count.
    const letters = word.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
    return letters === 0 ? 0 : 0.3 + letters * 0.45;
  }
  if (/^\d+$/.test(bare)) return 1 + bare.length * 1.4;
  // Letters said one by one: PDF, AI. In small letters a word of no vowel is one too.
  const plain = word.replace(/['’]s\b/, "").replace(/[^\p{L}]/gu, "");
  if (plain.length > 1 && plain.length < 6 && plain === plain.toUpperCase()) {
    return 0.6 + plain.length;
  }
  const beats = bare.replace(/e$/, "").match(/[aeiouy]+/g)?.length ?? 1;
  const whole = 0.3 + Math.max(1, beats) + bare.length * 0.06;
  return LIGHT.has(bare) ? whole * LIGHTLY : whole;
}

/** The stretches of speech in a voice, in milliseconds of the scene it is laid on. */
export function speechOf(voice: SaidVoice): { fromMs: number; toMs: number }[] {
  const whole = Math.max(0, voice.toMs - voice.fromMs);
  const env = voice.env ? decodeEnv(voice.env) : new Uint8Array(0);
  const from = Math.floor(voice.fromMs / ENV_STEP_MS);
  const heard = env.subarray(from, Math.ceil(voice.toMs / ENV_STEP_MS));
  const loudest = heard.reduce((most, value) => Math.max(most, value), 0);
  if (loudest === 0) return whole > 0 ? [{ fromMs: 0, toMs: whole }] : [];
  const floor = Math.max(3, loudest * QUIET);
  const spans: { fromMs: number; toMs: number }[] = [];
  heard.forEach((value, at) => {
    if (value <= floor) return;
    const begins = at * ENV_STEP_MS;
    const last = spans.at(-1);
    if (last && begins - last.toMs < PAUSE_MS) last.toMs = begins + ENV_STEP_MS;
    else spans.push({ fromMs: begins, toMs: begins + ENV_STEP_MS });
  });
  return spans;
}

/** `words` along one stretch, each as long as its weight. */
function along(words: readonly string[], fromMs: number, toMs: number): Word[] {
  const weights = words.map((word, at) => weightOf(word) * (at === words.length - 1 ? LAST : 1));
  const all = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  let at = fromMs;
  return words.map((text, index) => {
    const next = at + ((toMs - fromMs) * weights[index]!) / all;
    const word = { text, fromMs: at, toMs: next };
    at = next;
    return word;
  });
}

/** A pause written, after word `after`, and a pause heard: how far through the speaking. */
type Written = { after: number; share: number; worth: number };
type Heard = { index: number; share: number; ms: number };

/** How well a pause heard is the one written: more for a long one, and for one in its place. */
function suits(written: Written, heard: Heard): number {
  const far = Math.abs(written.share - heard.share);
  return Math.min(0.45, heard.ms / 1600) * written.worth + 0.02 - far;
}

/**
 * The pauses heard that are the ones written, in order and none twice: of every way to pair
 * them, the one that suits best as a whole. Going from the first to the last, each taking
 * what it liked, gave a comma the pause of the full stop after it.
 */
function pairedPauses(
  written: readonly Written[],
  heard: readonly Heard[],
): { after: number; gap: number }[] {
  // best[i][j]: the most that pausing at the first i written and j heard can come to.
  const best = Array.from({ length: written.length + 1 }, () => new Float64Array(heard.length + 1));
  written.forEach((one, i) => {
    heard.forEach((other, j) => {
      best[i + 1]![j + 1] = Math.max(
        best[i]![j + 1]!,
        best[i + 1]![j]!,
        best[i]![j]! + suits(one, other),
      );
    });
  });
  const pairs: { after: number; gap: number }[] = [];
  let [i, j] = [written.length, heard.length];
  while (i > 0 && j > 0) {
    if (best[i]![j] === best[i - 1]![j]) i -= 1;
    else if (best[i]![j] === best[i]![j - 1]) j -= 1;
    else pairs.unshift({ after: written[--i]!.after, gap: heard[--j]!.index });
  }
  return pairs;
}

/**
 * When each word of `sentence` is said. With a voice, along its speech; without one, along
 * the scene at the pace it is read at, a breath left at each end.
 */
export function wordsOf(sentence: string, lengthMs: number, voice: SaidVoice | null): Word[] {
  const words: string[] = [];
  for (const word of sentence.split(/[ \t\r\n]+/)) {
    // A dash or an ellipsis standing by itself is the end of the word before it.
    if (/^[–—…!?:;]/.test(word) && words.length > 0) words.push(`${words.pop()}\u00a0${word}`);
    else if (word !== "") words.push(word);
  }
  if (words.length === 0) return [];
  const spans = voice ? speechOf(voice) : [];
  if (spans.length === 0) {
    const edge = Math.min(250, lengthMs * 0.06);
    return along(words, edge, Math.max(edge + 1, lengthMs - edge * 2));
  }

  // The sentence's own pauses, and how far through the speaking each one should come.
  const total = words.reduce((sum, word) => sum + weightOf(word), 0) || 1;
  let said = 0;
  const stops = words.slice(0, -1).flatMap((word, index) => {
    said += weightOf(word);
    const worth = ENDS.test(word) ? 1 : BREAKS.test(word) ? 0.6 : 0;
    return worth > 0 ? [{ after: index + 1, share: said / total, worth }] : [];
  });
  const spoken = spans.reduce((sum, span) => sum + span.toMs - span.fromMs, 0) || 1;
  let heard = 0;
  const gaps = spans.slice(0, -1).map((span, index) => {
    heard += span.toMs - span.fromMs;
    return { index, share: heard / spoken, ms: spans[index + 1]!.fromMs - span.toMs };
  });

  const pairs = pairedPauses(stops, gaps);

  // Between two paired pauses, the words lie along the speech there is, its other pauses
  // counted in no word.
  const out: Word[] = [];
  let word = 0;
  let span = 0;
  for (const { after, gap } of [...pairs, { after: words.length, gap: spans.length - 1 }]) {
    out.push(...overSpans(words.slice(word, after), spans.slice(span, gap + 1)));
    word = after;
    span = gap + 1;
  }
  return out;
}

/** `words` along several stretches of speech, as if nothing were between them. */
function overSpans(
  words: readonly string[],
  spans: readonly { fromMs: number; toMs: number }[],
): Word[] {
  const long = spans.reduce((sum, span) => sum + span.toMs - span.fromMs, 0);
  const place = (ms: number, ending: boolean): number => {
    let left = ms;
    for (const span of spans) {
      const wide = span.toMs - span.fromMs;
      if (left < wide || (ending && left <= wide + 0.5)) return span.fromMs + left;
      left -= wide;
    }
    return spans.at(-1)?.toMs ?? 0;
  };
  return along(words, 0, long).map((word) => {
    const fromMs = place(word.fromMs, false);
    const toMs = place(word.toMs, true);
    // A short word begun as a stretch begins ends in that one, not in the one before.
    return { text: word.text, fromMs, toMs: toMs < fromMs ? place(word.toMs, false) : toMs };
  });
}

/** The most letters a line on screen has, and the most words. */
const LINE_LETTERS = 34;
const LINE_WORDS = 7;
/** A line stays this long after its last word, unless the next one is there. */
const LINGER_MS = 350;

/**
 * The words in lines, as they are on screen: broken after a full stop, after a comma once
 * there is enough to be a line, and where one is full — never leaving a last word alone.
 */
export function linesOf(words: readonly Word[], endMs: number): CaptionLine[] {
  const lines: Word[][] = [];
  let line: Word[] = [];
  const letters = (of: readonly Word[]): number =>
    of.reduce((sum, word) => sum + word.text.length + 1, -1);
  words.forEach((word, at) => {
    const full = letters([...line, word]) > LINE_LETTERS || line.length >= LINE_WORDS;
    if (line.length > 0 && full) {
      lines.push(line);
      line = [];
    }
    line.push(word);
    const ends = ENDS.test(word.text) || (BREAKS.test(word.text) && letters(line) > 14);
    if (ends && words.length - at > 2) {
      lines.push(line);
      line = [];
    }
  });
  if (line.length > 0) lines.push(line);
  // A word left by itself at the end of a sentence takes the last of the line before it.
  lines.forEach((each, at) => {
    const before = lines[at - 1];
    if (each.length !== 1 || !before || before.length < 3) return;
    if (ENDS.test(before.at(-1)!.text)) return;
    each.unshift(before.pop()!);
  });
  return lines.map((each, at) => {
    const next = lines[at + 1]?.[0]?.fromMs ?? endMs;
    return {
      words: each,
      fromMs: each[0]!.fromMs,
      toMs: Math.min(next, Math.max(each.at(-1)!.toMs, each.at(-1)!.toMs + LINGER_MS)),
    };
  });
}

/** `1:02:03,450`, as a subtitle file writes a moment. */
const stamp = (ms: number): string => {
  const whole = Math.max(0, Math.round(ms));
  const two = (value: number): string => String(value).padStart(2, "0");
  return (
    `${two(Math.floor(whole / 3_600_000))}:${two(Math.floor(whole / 60_000) % 60)}:` +
    `${two(Math.floor(whole / 1000) % 60)},${String(whole % 1000).padStart(3, "0")}`
  );
};

/** The film's words as a subtitle file (`.srt`), which every player and site reads. */
export function subtitles(lines: readonly CaptionLine[]): string {
  return lines
    .map(
      (line, at) =>
        `${at + 1}\n${stamp(line.fromMs)} --> ${stamp(line.toMs)}\n` +
        `${line.words.map((word) => word.text).join(" ")}\n`,
    )
    .join("\n");
}
