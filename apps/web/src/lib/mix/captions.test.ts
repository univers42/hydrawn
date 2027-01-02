import { describe, expect, it } from "vitest";
import { encodeEnv } from "../sound/envelope.ts";
import { linesOf, speechOf, subtitles, weightOf, wordsOf } from "./captions.ts";

/** A voice that speaks in these stretches, in milliseconds, and is silent between them. */
function voiceOf(spans: [number, number][], toMs: number) {
  const env = new Uint8Array(Math.ceil(toMs / 20));
  for (const [from, to] of spans) env.fill(90, from / 20, to / 20);
  return { env: encodeEnv(env), fromMs: 0, toMs };
}
const texts = (words: { text: string }[]): string[] => words.map((word) => word.text);

describe("when somebody speaks", () => {
  it("is where the voice is loud, the breath inside a word not counted as a stop", () => {
    const voice = voiceOf(
      [
        [200, 1000],
        [1060, 1600],
        [2200, 3000],
      ],
      3200,
    );
    expect(speechOf(voice)).toEqual([
      { fromMs: 200, toMs: 1600 },
      { fromMs: 2200, toMs: 3000 },
    ]);
  });

  it("is counted from where the take is trimmed to", () => {
    expect(speechOf({ ...voiceOf([[1000, 2000]], 3000), fromMs: 800 })).toEqual([
      { fromMs: 200, toMs: 1200 },
    ]);
  });

  it("is the whole take when its loudness is not known", () => {
    expect(speechOf({ fromMs: 100, toMs: 900 })).toEqual([{ fromMs: 0, toMs: 800 }]);
  });
});

describe("when each word is said", () => {
  it("is along the speech, and in no silence", () => {
    const words = wordsOf(
      "One two three. Four five six.",
      4000,
      voiceOf(
        [
          [200, 1400],
          [2200, 3400],
        ],
        3600,
      ),
    );
    expect(words[0]!.fromMs).toBe(200);
    expect(words[2]!.toMs).toBe(1400);
    expect(words[3]!.fromMs).toBe(2200);
    expect(words.at(-1)!.toMs).toBe(3400);
  });

  it("is by the full stop where the long pause is, whatever the two sides weigh", () => {
    // Said slowly, then fast: by their weight alone "slowly." would end in the second half.
    const words = wordsOf(
      "Slow, slowly. And now a great deal faster than it was",
      5000,
      voiceOf(
        [
          [0, 2400],
          [3200, 4600],
        ],
        4800,
      ),
    );
    expect(words.find((word) => word.text === "And")!.fromMs).toBe(3200);
  });

  it("is read at an even pace from a scene with no voice, a breath left at each end", () => {
    const words = wordsOf("Nobody reads this aloud", 4000, null);
    expect(words[0]!.fromMs).toBeGreaterThan(100);
    expect(words.at(-1)!.toMs).toBeLessThan(3900);
  });

  it("is in order, each after the one before, whatever the voice is like", () => {
    const voice = voiceOf(
      [
        [0, 100],
        [300, 340],
        [900, 2000],
        [2100, 2200],
        [2900, 3000],
      ],
      3000,
    );
    const words = wordsOf("Yes, no; perhaps! Or, well… never. Not once, no.", 3000, voice);
    words.forEach((word, at) => {
      expect(word.toMs).toBeGreaterThanOrEqual(word.fromMs);
      expect(word.fromMs).toBeGreaterThanOrEqual(words[at - 1]?.fromMs ?? 0);
    });
    expect(texts(words).join(" ")).toBe("Yes, no; perhaps! Or, well… never. Not once, no.");
  });

  it("is nothing for no sentence", () => {
    expect(wordsOf("  ", 1000, null)).toEqual([]);
  });
});

describe("how long a word takes", () => {
  it("is by its syllables, and letter by letter for letters", () => {
    expect(weightOf("responsibility")).toBeGreaterThan(weightOf("strength") * 2);
    expect(weightOf("NASA's")).toBeGreaterThan(weightOf("nasal"));
    expect(weightOf("—")).toBe(0);
  });
});

describe("the lines on screen", () => {
  const lines = (sentence: string) => linesOf(wordsOf(sentence, 6000, null), 6000);

  it("end with a sentence, and are never longer than can be read", () => {
    const made = lines(
      "The first is short. The second one goes on for a good deal longer than a line can hold.",
    );
    expect(texts(made[0]!.words).join(" ")).toBe("The first is short.");
    for (const line of made) {
      expect(texts(line.words).join(" ").length).toBeLessThanOrEqual(40);
      expect(line.words.length).toBeGreaterThan(1);
    }
  });

  it("follow one another and never share the screen", () => {
    const made = lines(
      "One. Two and three, four and five, six and seven and eight and nine and ten.",
    );
    made.slice(1).forEach((line, at) => expect(line.fromMs).toBeGreaterThanOrEqual(made[at]!.toMs));
  });
});

describe("the subtitle file", () => {
  it("is numbered lines with their times", () => {
    const words = [
      { text: "Hello", fromMs: 3_661_050, toMs: 3_661_500 },
      { text: "there", fromMs: 3_661_500, toMs: 3_662_000 },
    ];
    expect(subtitles([{ words, fromMs: 3_661_050, toMs: 3_662_350 }])).toBe(
      "1\n01:01:01,050 --> 01:01:02,350\nHello there\n",
    );
  });
});

describe("a sentence in another alphabet", () => {
  it.each(["Привет мир", "你好 世界", "مرحبا بالعالم"])("%s is given its time", (sentence) => {
    const [first, last] = wordsOf(sentence, 4000, null);
    expect(first!.toMs).toBeGreaterThan(first!.fromMs + 500);
    expect(last!.toMs).toBeGreaterThan(last!.fromMs + 500);
    expect(weightOf("—")).toBe(0);
  });
});

it("no word ends before it begins, however many share a short voice", () => {
  const voice = voiceOf(
    [
      [0, 20],
      [120, 140],
    ],
    200,
  );
  for (const count of [3, 50, 200, 333]) {
    for (const word of wordsOf(Array(count).fill("a").join(" "), 200, voice)) {
      expect(word.toMs).toBeGreaterThanOrEqual(word.fromMs);
    }
  }
});
