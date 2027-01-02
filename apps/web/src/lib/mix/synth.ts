/**
 * The sounds that come with the timeline, **made and not stored**: each is a few lines of
 * arithmetic. So there is no file to fetch, nobody's licence to keep, and a sound on a
 * scene is its name and nothing more — it weighs nothing in a save or on the live link, and
 * is the same sample for sample on every machine.
 *
 * Two families. A **hit** is as long as it is: a pop, a stamp. A **bed** goes on for as long
 * as its clip does: rain, a room, typing. Both are made to peak at {@link PEAK}, so that one
 * volume means one loudness.
 *
 * Pure: numbers in, samples out.
 */

export const RATE = 48_000;
/** The loudest sample of any sound made here. A voice is brought to 0.89. */
export const PEAK = 0.5;

const TAU = Math.PI * 2;

/** Noise that is the same every time. */
export function noiseFrom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) / 0xffffffff) * 2 - 1;
  };
}

const samplesOf = (ms: number): number => Math.max(1, Math.round((ms * RATE) / 1000));

/** `ms` of sound, `at` seconds in; its ends taken down over a few samples, so none clicks. */
function sound(ms: number, at: (seconds: number, index: number) => number): Float32Array {
  const out = new Float32Array(samplesOf(ms));
  const edge = Math.min(120, out.length >> 2);
  for (let i = 0; i < out.length; i++) {
    const end = Math.min(1, i / 24, (out.length - 1 - i) / edge);
    out[i] = at(i / RATE, i) * Math.max(0, end);
  }
  return out;
}

/** A band of a signal, its middle moving as `hz` says: a state-variable filter. */
function band(q: number, kind: "band" | "low" | "high" = "band") {
  let low = 0;
  let mid = 0;
  return (input: number, hz: number): number => {
    const f = Math.min(0.9, 2 * Math.sin((Math.PI * Math.min(hz, RATE / 6)) / RATE));
    // Twice a sample: it holds still up to six thousand hertz and past it.
    let high = 0;
    for (let twice = 0; twice < 2; twice++) {
      low += (f / 2) * mid;
      high = input - low - mid / q;
      mid += (f / 2) * high;
    }
    return kind === "low" ? low : kind === "high" ? high : mid;
  };
}

const fall = (t: number, seconds: number): number => Math.exp(-t / seconds);
/** Up and down again over `long`, smooth at both ends; `peak` is where it is highest. */
const swell = (t: number, long: number, peak = 0.5): number => {
  const share = Math.min(1, Math.max(0, t / long));
  const bent = share < peak ? share / peak / 2 : 0.5 + (share - peak) / (1 - peak) / 2;
  return Math.sin(Math.PI * bent) ** 2;
};

/** A tone whose pitch moves: its phase is added up, or a moving pitch would jump. */
function tone(shape: "sine" | "triangle" | "saw" = "sine") {
  let phase = 0;
  return (hz: number): number => {
    phase = (phase + hz / RATE) % 1;
    if (shape === "sine") return Math.sin(TAU * phase);
    if (shape === "triangle") return 1 - 4 * Math.abs(phase - 0.5);
    return 2 * phase - 1;
  };
}

/** A struck bell: partials that are no whole multiples, the high ones gone first. */
const bell = (t: number, hz: number, long: number): number =>
  Math.sin(TAU * hz * t) * fall(t, long) +
  0.5 * Math.sin(TAU * hz * 2.76 * t) * fall(t, long * 0.45) +
  0.25 * Math.sin(TAU * hz * 5.4 * t) * fall(t, long * 0.2);

const thump = (t: number, from: number, to: number, long: number): number => {
  const k = 26;
  const phase = to * t + ((from - to) * (1 - Math.exp(-k * t))) / k;
  return Math.sin(TAU * phase) * fall(t, long);
};

type Hit = { ms: number; make: () => Float32Array };
type Bed = { ms: number; bed: true; make: (ms: number) => Float32Array };

const rush = (ms: number, low: number, high: number, peak: number, seed: number) => () => {
  const noise = noiseFrom(seed);
  const filter = band(1.6);
  const long = ms / 1000;
  return sound(ms, (t) => {
    const up = swell(t, long, peak);
    return filter(noise(), low + (high - low) * up) * up;
  });
};

const notes = (ms: number, hz: readonly number[], every: number, long: number) => () =>
  sound(ms, (t) =>
    hz.reduce((sum, each, at) => {
      const since = t - at * every;
      return since < 0 ? sum : sum + bell(since, each, long);
    }, 0),
  );

/** Happenings at odd moments along a bed: when each is, from a seed. */
function moments(ms: number, every: number, loose: number, seed: number): number[] {
  const noise = noiseFrom(seed);
  const out: number[] = [];
  for (let at = 40; at < ms; at += every * (1 + noise() * loose)) out.push(at / 1000);
  return out;
}

/** Many short sounds laid on one bed. */
function scattered(
  ms: number,
  at: readonly number[],
  piece: (since: number, index: number) => number,
  long: number,
): Float32Array {
  const out = new Float32Array(samplesOf(ms));
  at.forEach((begins, index) => {
    const from = Math.round(begins * RATE);
    const most = Math.min(out.length, from + Math.round(long * RATE));
    for (let i = from; i < most; i++) out[i]! += piece((i - from) / RATE, index);
  });
  return out;
}

/** A bed comes in and goes over this long, whatever its clip says: it is never cut on. */
const BED_EDGE_MS = 120;

function edged(out: Float32Array): Float32Array {
  const edge = Math.min(samplesOf(BED_EDGE_MS), out.length >> 1);
  for (let i = 0; i < edge; i++) {
    const share = i / edge;
    out[i]! *= share;
    out[out.length - 1 - i]! *= share;
  }
  return out;
}

const MADE = {
  pop: {
    ms: 110,
    make: () => {
      const osc = tone();
      return sound(110, (t) => osc(320 + 900 * Math.min(1, t / 0.05)) * fall(t, 0.03));
    },
  },
  click: {
    ms: 45,
    make: () => {
      const noise = noiseFrom(7);
      const filter = band(3);
      return sound(45, (t) => filter(noise(), 3200) * fall(t, 0.004) + bell(t, 2100, 0.006) * 0.4);
    },
  },
  ding: { ms: 1300, make: notes(1300, [1318.5], 1, 0.38) },
  success: { ms: 1500, make: notes(1500, [1046.5, 1318.5, 1568, 2093], 0.085, 0.34) },
  wrong: {
    ms: 480,
    make: () => {
      const a = tone("triangle");
      const b = tone("triangle");
      return sound(480, (t) => {
        const on = t < 0.19 || (t > 0.23 && t < 0.46) ? 1 : 0;
        const hz = t < 0.21 ? 233 : 185;
        return (a(hz) + 0.5 * b(hz * 1.005)) * on;
      });
    },
  },
  whoosh: { ms: 520, make: rush(520, 260, 2600, 0.55, 11) },
  swipe: { ms: 260, make: rush(260, 700, 4200, 0.4, 13) },
  puff: {
    ms: 340,
    make: () => {
      const noise = noiseFrom(17);
      const filter = band(0.8, "low");
      return sound(340, (t) => filter(noise(), 1400 * fall(t, 0.12) + 180) * swell(t, 0.34, 0.14));
    },
  },
  thud: {
    ms: 320,
    make: () => {
      const noise = noiseFrom(19);
      const filter = band(0.9, "low");
      return sound(
        320,
        (t) => thump(t, 150, 48, 0.09) + filter(noise(), 900) * fall(t, 0.012) * 0.7,
      );
    },
  },
  stamp: {
    ms: 300,
    make: () => {
      const noise = noiseFrom(23);
      const filter = band(1.2);
      return sound(
        300,
        (t) => thump(t, 210, 70, 0.06) + filter(noise(), 1900) * fall(t, 0.018) * 1.1,
      );
    },
  },
  boing: {
    ms: 620,
    make: () => {
      const osc = tone("triangle");
      return sound(
        620,
        (t) => osc(210 + 260 * t + 90 * Math.sin(TAU * 13 * t) * fall(t, 0.3)) * fall(t, 0.2),
      );
    },
  },
  rise: {
    ms: 900,
    make: () => {
      const osc = tone("triangle");
      const noise = noiseFrom(29);
      const filter = band(2);
      return sound(900, (t) => {
        const share = t / 0.9;
        const hz = 220 * 2 ** (share * 2.2);
        return (osc(hz) * 0.6 + filter(noise(), hz * 3) * 0.5) * share ** 1.4;
      });
    },
  },
  sparkle: {
    ms: 1100,
    make: () => {
      const noise = noiseFrom(31);
      const scale = [1568, 1760, 2093, 2349, 2637, 3136, 3520];
      const at = Array.from({ length: 11 }, (_, n) => ({
        begins: n * 0.062 + Math.abs(noise()) * 0.03,
        hz: scale[Math.floor(Math.abs(noise()) * scale.length) % scale.length]!,
      }));
      return sound(1100, (t) =>
        at.reduce(
          (sum, { begins, hz }) => (t < begins ? sum : sum + bell(t - begins, hz, 0.12)),
          0,
        ),
      );
    },
  },
  paper: {
    ms: 360,
    make: () => {
      const noise = noiseFrom(37);
      const filter = band(0.9);
      let crackle = 0;
      return sound(360, (t, i) => {
        if (i % 190 === 0) crackle = Math.abs(noise()) ** 2;
        return filter(noise(), 3400 + 1500 * Math.sin(TAU * 5 * t)) * crackle * swell(t, 0.36, 0.3);
      });
    },
  },
  clap: {
    ms: 260,
    make: () => {
      const noise = noiseFrom(41);
      const filter = band(1.4);
      return sound(260, (t) => {
        const burst = [0, 0.011, 0.023].reduce(
          (sum, at) => (t < at ? sum : Math.max(sum, fall(t - at, 0.007))),
          0,
        );
        return filter(noise(), 1500) * (burst + (t > 0.023 ? 0.5 * fall(t - 0.023, 0.06) : 0));
      });
    },
  },
  shutter: {
    ms: 190,
    make: () => {
      const noise = noiseFrom(43);
      const filter = band(1.8);
      return sound(190, (t) => {
        const first = fall(t, 0.006);
        const second = t < 0.085 ? 0 : fall(t - 0.085, 0.01);
        return filter(noise(), t < 0.085 ? 3600 : 2300) * (first + second);
      });
    },
  },
  cheer: {
    ms: 2400,
    make: () => {
      const noise = noiseFrom(47);
      const vowels = [band(5), band(6), band(4)];
      const claps = moments(2400, 38, 0.8, 53);
      const clapping = scattered(2400, claps, (since) => noise() * fall(since, 0.005) * 0.35, 0.03);
      return sound(2400, (t, i) => {
        const wave = 1 + 0.25 * Math.sin(TAU * 3.1 * t) + 0.2 * Math.sin(TAU * 5.3 * t);
        const air = noise();
        const crowd =
          vowels[0]!(air, 740 + 60 * Math.sin(TAU * 1.3 * t)) +
          vowels[1]!(air, 1180 + 90 * Math.sin(TAU * 0.9 * t)) +
          vowels[2]!(air, 2500);
        return (crowd * wave + clapping[i]! * 2) * swell(t, 2.4, 0.25);
      });
    },
  },
  typing: {
    ms: 1200,
    bed: true,
    make: (ms) => {
      const noise = noiseFrom(59);
      const filter = band(2.2);
      const out = scattered(
        ms,
        moments(ms, 105, 0.45, 61),
        (since, index) =>
          filter(noise(), index % 5 === 0 ? 1500 : 2700) * fall(since, 0.005) +
          0.3 * thump(since, 260, 170, 0.008),
        0.04,
      );
      return out;
    },
  },
  steps: {
    ms: 1600,
    bed: true,
    make: (ms) => {
      const noise = noiseFrom(67);
      const filter = band(1, "low");
      const at = Array.from({ length: Math.ceil(ms / 270) }, (_, n) => (n * 270 + 20) / 1000);
      return scattered(
        ms,
        at,
        (since, index) =>
          thump(since, index % 2 ? 130 : 150, 60, 0.035) +
          filter(noise(), 1200) * fall(since, 0.014),
        0.16,
      );
    },
  },
  machine: {
    ms: 3000,
    bed: true,
    make: (ms) => {
      const noise = noiseFrom(71);
      const filter = band(1.3);
      const hum = tone("triangle");
      const beat = 0.31;
      return sound(ms, (t) => {
        const since = t % beat;
        const press =
          thump(since, 170, 62, 0.05) + filter(noise(), 2100) * fall(since, 0.012) * 0.8;
        return press + hum(98) * 0.09 * (1 + 0.5 * Math.sin(TAU * 6 * t));
      });
    },
  },
  murmur: {
    ms: 4000,
    bed: true,
    make: (ms) => {
      const voices = Array.from({ length: 7 }, (_, n) => ({
        noise: noiseFrom(101 + n * 7),
        low: band(6),
        high: band(7),
        hz: 320 + n * 62,
        pace: 2.1 + n * 0.37,
        at: n * 1.7,
      }));
      return edged(
        sound(ms, (t) =>
          voices.reduce((sum, { noise, low, high, hz, pace, at }) => {
            const air = noise();
            const says = Math.max(0, Math.sin(TAU * pace * t + at)) ** 2;
            const turn = 0.5 + 0.5 * Math.sin(TAU * 0.13 * t + at * 2);
            const mouth = hz * (1 + 0.25 * Math.sin(TAU * pace * 0.5 * t + at));
            return sum + (low(air, mouth) + 0.45 * high(air, mouth * 3.1)) * says * turn;
          }, 0),
        ),
      );
    },
  },
  birds: {
    ms: 4000,
    bed: true,
    make: (ms) => {
      const noise = noiseFrom(73);
      const songs = moments(ms, 560, 0.7, 79).map((at) => ({
        at,
        hz: 2600 + Math.abs(noise()) * 1900,
        turns: 2 + Math.floor(Math.abs(noise()) * 4),
        bend: 700 * noise(),
        loud: 0.35 + 0.65 * Math.abs(noise()),
      }));
      return edged(
        scattered(
          ms,
          songs.map(({ at }) => at),
          (since, index) => {
            const { hz, turns, bend, loud } = songs[index]!;
            const into = since % 0.09;
            const share = into / 0.09;
            if (since > turns * 0.09) return 0;
            // The pitch rises and falls in each chirp: this is that pitch added up.
            const turned = hz * into + ((bend * 0.09) / Math.PI) * (1 - Math.cos(Math.PI * share));
            return Math.sin(TAU * turned) * Math.sin(Math.PI * share) ** 2 * loud;
          },
          0.5,
        ),
      );
    },
  },
  rain: {
    ms: 4000,
    bed: true,
    make: (ms) => {
      const noise = noiseFrom(83);
      const filter = band(0.7, "high");
      let drop = 0;
      return edged(
        sound(ms, () => {
          if (noise() > 0.9985) drop = 1;
          drop *= 0.992;
          return filter(noise(), 2400) * (0.5 + drop);
        }),
      );
    },
  },
  wind: {
    ms: 4000,
    bed: true,
    make: (ms) => {
      const noise = noiseFrom(89);
      const filter = band(4);
      return edged(
        sound(ms, (t) => {
          const gust = 0.55 + 0.45 * Math.sin(TAU * 0.21 * t) * Math.sin(TAU * 0.07 * t + 1);
          return filter(noise(), 260 + 420 * gust) * gust;
        }),
      );
    },
  },
  tension: {
    ms: 3000,
    bed: true,
    make: (ms) => {
      const saws = [tone("saw"), tone("saw"), tone("saw")];
      const filter = band(1.6, "low");
      return edged(
        sound(ms, (t) => {
          const mix = saws[0]!(55) + saws[1]!(55.4) + 0.6 * saws[2]!(82.1);
          const open = 170 + 190 * Math.min(1, (t * 1000) / ms) + 50 * Math.sin(TAU * 0.5 * t);
          return filter(mix, open) * (0.75 + 0.25 * Math.sin(TAU * 4.5 * t));
        }),
      );
    },
  },
} as const satisfies Record<string, Hit | Bed>;

export type SoundKind = keyof typeof MADE;
export const SOUND_KINDS = Object.keys(MADE) as SoundKind[];

export const isSoundKind = (kind: string): kind is SoundKind => Object.hasOwn(MADE, kind);

/** How long a sound is when it is laid, and whether it goes on for as long as it is asked. */
export function soundFacts(kind: SoundKind): { ms: number; bed: boolean } {
  return { ms: MADE[kind].ms, bed: "bed" in MADE[kind] };
}

/** `samples` with its loudest at {@link PEAK}. */
export function levelled(samples: Float32Array, peak = PEAK): Float32Array {
  let most = 0;
  for (const sample of samples) most = Math.max(most, Math.abs(sample));
  if (most > 0) for (let i = 0; i < samples.length; i++) samples[i]! *= peak / most;
  return samples;
}

/** The sound itself, {@link RATE} samples a second: of `ms` for a bed, its own for a hit. */
export function makeSoundOf(kind: SoundKind, ms: number): Float32Array {
  const said: Hit | Bed = MADE[kind];
  return levelled("bed" in said ? said.make(ms) : said.make());
}
