# The timeline's tracks

**DESIGN, ours.** Excalidraw makes no film, so there is no oracle here.

Under the scenes of [the timeline](band.md) are the film's tracks: its captions, its
effects, its sounds and its music, each a clip as wide as it lasts. What is laid there is in
the preview, in "Play the video" and in the file that is downloaded, and it is the same
picture and the same sound in all three: there is **one composer** (`mix/lay.ts`,
`mix/paint.ts`, `mix/soundtrack.ts`), and each of them asks it.

## What a person does

- **Plays the film** with the button at the head of the timeline, from the mark. The film is
  shown over the board, above the timeline, with everything on it. Space stops it and starts
  it, the arrows go along it, Escape or the cross closes it. Pressing the ruler goes there.
- **Lays an effect, a sound or music** at the mark, from three menus. Clips at the same time
  stack, a row each. Sounds are heard as they are laid, and their menu stays open to try
  another.
- **Brings in a sound file** of her own, from the Sound menu or the Music one.
- **Drags a clip** along, or by its ends; near a scene's edge, the mark or another clip, it
  is drawn to it (Alt holds it off). By a finger, a clip is picked first and then dragged, so
  that a swipe is the scroll's.
- **Changes what is picked**: how loud or how strong, how it comes in and goes, once more
  after it, or away.
- **Cuts**: a picked clip, or the scene under the mark. A part of a scene can be left out, or
  played slower or faster, and "All of the scene again" brings it back.
- **Writes the captions** on the film from each scene's sentence, in one of four looks, in
  time with the voice; puts them elsewhere or hides them in one scene, where the drawing is
  in their way; or downloads them as an `.srt`.

By the keys, on a clip: the arrows move it by 0.1 s, with Shift by 1 s, with Alt they move its
end; up and down go to the next one; Enter puts the mark on it; Delete takes it away.

## What is kept, and where

**On its scene, not at a time of the film.** A clip says how long after its scene begins it
does. So a scene that is moved takes its clips along, and one made longer pushes what follows
with it. A clip may go on past its scene's end, as music does.

| Field         | On        | What                                                                     |
| ------------- | --------- | ------------------------------------------------------------------------ |
| `scene.mix`   | the frame | a string of JSON: `clips`, `cuts`, `captions`, `here`, `file`            |
| `scene.track` | the frame | the name of the sound file brought in on this scene                      |
| `track`       | the frame | its bytes, a `data:audio/…` URL, sent once and stored once, like a voice |

The engine keeps the text and **never reads it** (`scene/mix.rs`): what is in it is the host's,
and a new effect is no new engine. What it does is what it does for every field: one step of
undo a write, a stamp, the live link, a scene someone else holds left alone. `mix/mix.ts` is
the one reader and the one writer, and it takes nothing on trust: a board is a file anybody
may have written. What it does not know it leaves out, every number is brought inside its
bounds, and the text is at most `MAX_MIX_LENGTH` bytes.

An AI connected to the board may write `scene.mix`, and the guides say how. It may not write
`track`, for the reasons it may not write a voice.

## Cuts

A cut takes nothing away. A scene is drawn once and has one clock; `cuts` is a list of the
parts of that clock that are played, each at its speed (`mix/pieces.ts`). So there are two
times, and a function that takes one for the other is wrong by as much as was cut:

- **the played time**: what the timeline, the mark, a clip's `t` and `ScenePlayer` count in;
- **the drawing's moment**: what the engine is asked for. `drawnAt()` goes from the first to
  the second, and only just before `engine.setPlayback` or `engine.filmScene`.

**The voice is not cut.** It is laid at the scene's first moment and heard as it was said, for
as long as the scene lasts: a scene cut shorter than its voice stops it, as a typed length
does. A picture is cut to the words, not the words to the picture. To take words away, the voice has
its own two ends ([`recording.md`](recording.md)).

## Captions

A film with a voice has the words that are said; a scene nobody reads has a note to whoever
draws it, which is not written. A film with no voice at all has every sentence.

When each word is said is worked out from the voice's own loudness (`env`), without listening
to it: the pauses in the sound are paired with the commas and full stops of the sentence, and
the words between two pauses share the time by how long they are (`mix/captions.ts`). Against a
speech recogniser, on 185 words of made voices: half are within 79 ms, nine in ten within
322 ms, and the worst was 2.1 s out, in a sentence read with a pause where nothing is written.
It is a guess, and it can be wrong by a word.

## Sounds and music

All made by code as they are first asked for (`synth.ts`, `beds.ts`): nothing is fetched, and
there is nobody to credit. The same kind is the same sound every time and on every machine.

`Soundtrack` mixes any stretch of the film it is asked for, for the file and for the preview
alike, and a film is asked for a quarter of a second at a time: a long one is never in memory
whole. The music makes room for the voices by itself, and stays down through a pause shorter
than 0.9 s (`lay.ts` › `SAME_SPEECH_MS`). What is too loud at the end is bent under full
scale and not cut off (`held`).

## The preview

`FilmMonitor.svelte` is a canvas; `monitor.ts` is its clock, which is **the sound's**: a
picture that is late is dropped, and a word is never heard late. The pictures are the
engine's film mode, the one an export uses. An edit made while it is up steps out of film
mode, writes, and steps in again, so the next picture is the new film's.

On a phone there is no timeline. "Play the video" shows the same film there, over everything.

## Known limits

- **No filmed footage.** What is cut is drawn scenes. A video file cannot be brought in.
- One sound file for each scene. The second goes on the nearest scene before it with room.
- "Record the video", which films the board as it is played by hand, has no tracks: it is a
  recording of the screen. "Download" has them all.
- The app makes no voices. They are recorded, or brought in as files.

## Tests

`mix/*.test.ts` for what is arithmetic; `engine/…/tests/ci_mix.rs` for what is kept;
`e2e/mix.spec.ts` for what a person does, of which the last goes the whole way: it cuts,
captions and lays a sound and a fade, downloads the film, and reads the cuts, the fade, the
words, the voice and the sound off the file.
