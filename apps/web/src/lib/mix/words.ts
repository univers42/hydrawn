/**
 * Every word of the timeline's tracks — its tools, its effects, its sounds, its music, the
 * captions, the preview — in English and in French, side by side.
 *
 * Components read `MIX_WORDS`, which is the English until there is a switch.
 */
import { wordsFor } from "../draw-chrome/wordsFor.ts";
import type { MusicKind } from "./beds.ts";
import type { EffectKind } from "./effects.ts";
import type { CaptionLook, CaptionPlace, Lane } from "./mix.ts";
import type { SoundKind } from "./synth.ts";

export interface MixWords {
  play: string;
  pause: string;
  cut: string;
  cutHint: string;
  tracks: string;
  lanes: Record<Lane | "captions", string>;
  /** An empty track, by what is laid on it. */
  emptyLanes: Record<Lane, string>;
  add: Record<Lane, string>;
  effects: Record<EffectKind, string>;
  sounds: Record<SoundKind, string>;
  music: Record<MusicKind, string>;
  /** The sounds, in the groups the menu has them in. */
  soundGroups: { hits: string; places: string };
  bringIn: string;
  captions: string;
  captionHint: string;
  looks: Record<CaptionLook, string>;
  place: string;
  places: Record<CaptionPlace, string>;
  /** Where one scene has them: the heading, and what it says to be as the film. */
  hereOnly: (scene: number) => string;
  asFilm: string;
  nowhere: string;
  size: string;
  sizes: Record<75 | 100 | 130, string>;
  subtitles: string;
  /** A clip, to a screen reader: what it is, when it begins, how long it lasts. */
  clip: (name: string, at: string, length: string) => string;
  volume: string;
  strength: string;
  fadeIn: string;
  fadeOut: string;
  percent: (value: number) => string;
  again: string;
  remove: string;
  /** The piece of a cut scene that is under the mark. */
  piece: (scene: number, piece: number, pieces: number) => string;
  speed: string;
  times: (speed: number) => string;
  removePiece: string;
  uncut: string;
  preview: string;
  closePreview: string;
  film: string;
  said: {
    laid: (name: string, at: string) => string;
    removed: string;
    cut: string;
    noCut: string;
    noScene: string;
    full: string;
    filmOver: string;
    noRoomForFile: string;
    unreadable: string;
    tooLong: string;
    tooLarge: string;
    noWords: string;
  };
}

export const MIX_WORDS_EN: MixWords = {
  play: "Play the film here",
  pause: "Pause",
  cut: "Cut",
  cutHint: "Cut at the mark",
  tracks: "Show or hide the tracks",
  lanes: { captions: "Captions", fx: "Effects", sfx: "Sounds", music: "Music" },
  emptyLanes: {
    fx: "Effects: zooms, fades, flashes, looks",
    sfx: "Sounds: pops, whooshes, a crowd, or your own",
    music: "Music: under the voice, by itself",
  },
  add: { fx: "Effect", sfx: "Sound", music: "Music" },
  effects: {
    fadeIn: "Fade in",
    fadeOut: "Fade out",
    flash: "Flash",
    zoomIn: "Slow zoom in",
    zoomOut: "Slow zoom out",
    punch: "Punch",
    shake: "Shake",
    blur: "Blur",
    vignette: "Dark edges",
    grain: "Film grain",
    mono: "Black and white",
    warm: "Warm light",
    cold: "Cold light",
    letterbox: "Cinema bars",
  },
  sounds: {
    pop: "Pop",
    click: "Click",
    ding: "Ding",
    success: "Success",
    wrong: "Wrong",
    whoosh: "Whoosh",
    swipe: "Swipe",
    puff: "Puff",
    thud: "Thud",
    stamp: "Stamp",
    boing: "Boing",
    rise: "Rise",
    sparkle: "Sparkle",
    paper: "Paper",
    clap: "Clap",
    shutter: "Camera",
    cheer: "Cheer",
    typing: "Typing",
    steps: "Steps",
    machine: "Machine",
    murmur: "Crowd",
    birds: "Birds",
    rain: "Rain",
    wind: "Wind",
    tension: "Tension",
  },
  music: { sunny: "Sunny", calm: "Calm", drive: "Driving" },
  soundGroups: { hits: "Once", places: "For as long as you like" },
  bringIn: "Bring in a sound file…",
  captions: "Captions",
  captionHint: "Written from each scene's sentence, in time with its voice.",
  looks: {
    none: "None",
    karaoke: "Word by word",
    pop: "Big and punchy",
    clean: "Plain",
    typed: "Typewriter",
  },
  place: "Where",
  places: { bottom: "Bottom", middle: "Middle", top: "Top" },
  hereOnly: (scene) => `In scene ${scene} only`,
  asFilm: "As the film",
  nowhere: "Hidden",
  size: "Size",
  sizes: { 75: "Small", 100: "Medium", 130: "Large" },
  subtitles: "Download the subtitles (.srt)",
  clip: (name, at, length) => `${name}, at ${at}, ${length}`,
  volume: "Volume",
  strength: "Strength",
  fadeIn: "Comes in over",
  fadeOut: "Goes out over",
  percent: (value) => `${value}%`,
  again: "Once more, after it",
  remove: "Remove",
  piece: (scene, piece, pieces) => `Scene ${scene}, part ${piece} of ${pieces}`,
  speed: "Speed",
  times: (speed) => `${speed}×`,
  removePiece: "Leave this part out",
  uncut: "All of the scene again",
  preview: "The film, as it will be downloaded",
  closePreview: "Back to the board",
  film: "Moment of the film",
  said: {
    laid: (name, at) => `${name} at ${at}`,
    removed: "Removed. Undo brings it back.",
    cut: "Cut here. The voice is not cut.",
    noCut: "Too near an end to cut.",
    noScene: "Make a scene first: everything here is laid on one.",
    full: "This scene has as much on it as it can hold.",
    filmOver: "The film ends before it could come again.",
    noRoomForFile: "Every scene before this one has a sound file already.",
    unreadable: "This browser cannot read that sound.",
    tooLong: "That sound is longer than ten minutes.",
    tooLarge: "That sound is too heavy: 4 MB at most. Save it as an MP3.",
    noWords: "Nothing to caption yet: write a sentence for a scene, in its Script.",
  },
};

export const MIX_WORDS_FR: MixWords = {
  play: "Lire le film ici",
  pause: "Pause",
  cut: "Couper",
  cutHint: "Couper au repère",
  tracks: "Afficher ou masquer les pistes",
  lanes: { captions: "Sous-titres", fx: "Effets", sfx: "Sons", music: "Musique" },
  emptyLanes: {
    fx: "Effets : zooms, fondus, éclairs, ambiances",
    sfx: "Sons : pop, souffle, foule, ou les vôtres",
    music: "Musique : sous la voix, toute seule",
  },
  add: { fx: "Effet", sfx: "Son", music: "Musique" },
  effects: {
    fadeIn: "Fondu d'ouverture",
    fadeOut: "Fondu de fin",
    flash: "Éclair",
    zoomIn: "Zoom lent avant",
    zoomOut: "Zoom lent arrière",
    punch: "Coup de zoom",
    shake: "Secousse",
    blur: "Flou",
    vignette: "Bords sombres",
    grain: "Grain de pellicule",
    mono: "Noir et blanc",
    warm: "Lumière chaude",
    cold: "Lumière froide",
    letterbox: "Bandes de cinéma",
  },
  sounds: {
    pop: "Pop",
    click: "Clic",
    ding: "Ding",
    success: "Réussi",
    wrong: "Raté",
    whoosh: "Souffle",
    swipe: "Glissement",
    puff: "Pouf",
    thud: "Choc sourd",
    stamp: "Tampon",
    boing: "Boing",
    rise: "Montée",
    sparkle: "Étincelles",
    paper: "Papier",
    clap: "Clap",
    shutter: "Photo",
    cheer: "Acclamations",
    typing: "Clavier",
    steps: "Pas",
    machine: "Machine",
    murmur: "Foule",
    birds: "Oiseaux",
    rain: "Pluie",
    wind: "Vent",
    tension: "Tension",
  },
  music: { sunny: "Ensoleillée", calm: "Calme", drive: "Entraînante" },
  soundGroups: { hits: "Une fois", places: "Aussi long que voulu" },
  bringIn: "Importer un fichier son…",
  captions: "Sous-titres",
  captionHint: "Écrits depuis la phrase de chaque scène, au rythme de sa voix.",
  looks: {
    none: "Aucun",
    karaoke: "Mot à mot",
    pop: "Gros et percutant",
    clean: "Simple",
    typed: "Machine à écrire",
  },
  place: "Où",
  places: { bottom: "En bas", middle: "Au milieu", top: "En haut" },
  hereOnly: (scene) => `Dans la scène ${scene} seulement`,
  asFilm: "Comme le film",
  nowhere: "Cachés",
  size: "Taille",
  sizes: { 75: "Petite", 100: "Moyenne", 130: "Grande" },
  subtitles: "Télécharger les sous-titres (.srt)",
  clip: (name, at, length) => `${name}, à ${at}, ${length}`,
  volume: "Volume",
  strength: "Force",
  fadeIn: "Arrive en",
  fadeOut: "S'en va en",
  percent: (value) => `${value} %`,
  again: "Encore une fois, à la suite",
  remove: "Retirer",
  piece: (scene, piece, pieces) => `Scène ${scene}, partie ${piece} sur ${pieces}`,
  speed: "Vitesse",
  times: (speed) => `${String(speed).replace(".", ",")}×`,
  removePiece: "Laisser cette partie de côté",
  uncut: "Toute la scène à nouveau",
  preview: "Le film, tel qu'il sera téléchargé",
  closePreview: "Retour au tableau",
  film: "Moment du film",
  said: {
    laid: (name, at) => `${name} à ${at}`,
    removed: "Retiré. Annuler le ramène.",
    cut: "Coupé ici. La voix n'est pas coupée.",
    noCut: "Trop près d'un bord pour couper.",
    noScene: "Il faut d'abord une scène : tout se pose sur une scène.",
    full: "Cette scène porte déjà tout ce qu'elle peut.",
    filmOver: "Le film se termine avant qu'il puisse revenir.",
    noRoomForFile: "Chaque scène avant celle-ci a déjà un fichier son.",
    unreadable: "Ce navigateur ne sait pas lire ce son.",
    tooLong: "Ce son dure plus de dix minutes.",
    tooLarge: "Ce son est trop lourd : 4 Mo au plus. L'enregistrer en MP3.",
    noWords: "Rien à sous-titrer : écrire d'abord une phrase pour une scène, dans son Script.",
  },
};

export const MIX_WORDS: MixWords = wordsFor(MIX_WORDS_EN, MIX_WORDS_FR);
