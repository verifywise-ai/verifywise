import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Reads a list of segments aloud, one sentence at a time, with the browser's
 * own speech synthesis (#5626).
 *
 * Only on-device voices are used. A browser may also list voices that send the
 * text to a server to be spoken (Chrome's "Google" voices do), and what is
 * read here is an organization's data, so those are never picked. Without an
 * on-device voice for the language, or when muted, the narrator makes no sound
 * and moves through the sentences on a timer, so the captions still play.
 */

export type NarratorStatus = "idle" | "playing" | "paused" | "finished";

export interface NarratorPosition {
  segment: number;
  sentence: number;
}

interface SpeakableSegment {
  sentences: string[];
}

interface SpeechNarratorOptions {
  segments: readonly SpeakableSegment[];
  /** The language of the sentences, e.g. "en" or "de". */
  lang: string;
  /** Speaking rate, 1 is normal. */
  rate?: number;
  /** Captions only. */
  muted?: boolean;
}

/** How long a sentence stays up when it is not spoken, at rate 1. */
const SILENT_MS_PER_CHARACTER = 55;
const SILENT_MIN_MS = 1500;

const START: NarratorPosition = { segment: 0, sentence: 0 };

const languageOf = (tag: string) => tag.toLowerCase().replace("_", "-");
const baseLanguageOf = (tag: string) => languageOf(tag).split("-")[0];

/**
 * The on-device voice to use for a language, or null when the device has none.
 * A voice of the exact region wins, then the device's default voice.
 */
export function pickLocalVoice(
  voices: readonly SpeechSynthesisVoice[],
  lang: string,
): SpeechSynthesisVoice | null {
  const base = baseLanguageOf(lang);
  const local = voices.filter((voice) => voice.localService && baseLanguageOf(voice.lang) === base);
  if (local.length === 0) return null;
  return (
    local.find((voice) => languageOf(voice.lang) === languageOf(lang)) ??
    local.find((voice) => voice.default) ??
    local[0]
  );
}

function getSynthesis(): SpeechSynthesis | null {
  if (typeof window === "undefined") return null;
  if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
    return null;
  }
  return window.speechSynthesis;
}

function positionAfter(
  segments: readonly SpeakableSegment[],
  position: NarratorPosition,
): NarratorPosition {
  const segment = segments[position.segment];
  if (segment && position.sentence + 1 < segment.sentences.length) {
    return { segment: position.segment, sentence: position.sentence + 1 };
  }
  return { segment: position.segment + 1, sentence: 0 };
}

export function useSpeechNarrator({
  segments,
  lang,
  rate = 1,
  muted = false,
}: SpeechNarratorOptions) {
  const [status, setStatus] = useState<NarratorStatus>("idle");
  const [position, setPosition] = useState<NarratorPosition>(START);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(
    () => getSynthesis()?.getVoices() ?? [],
  );

  // The segments are rebuilt whenever the page's data refreshes. Reading the
  // latest through a ref lets a walkthrough carry on instead of restarting.
  const latest = useRef({ segments, lang, rate, muted, voices });
  const statusRef = useRef<NarratorStatus>("idle");
  const positionRef = useRef<NarratorPosition>(START);
  // Cancelling an utterance still fires its end or error event. Each sentence
  // gets a run number, and an event from an earlier run is ignored.
  const runRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playRef = useRef<(position: NarratorPosition) => void>(() => {});

  useEffect(() => {
    latest.current = { segments, lang, rate, muted, voices };
  });

  // Chrome fills the voice list after the page has loaded.
  useEffect(() => {
    const synthesis = getSynthesis();
    if (!synthesis) return;
    const update = () => setVoices(synthesis.getVoices());
    update();
    synthesis.addEventListener?.("voiceschanged", update);
    return () => synthesis.removeEventListener?.("voiceschanged", update);
  }, []);

  const silence = useCallback(() => {
    runRef.current += 1;
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    getSynthesis()?.cancel();
  }, []);

  const moveTo = useCallback((next: NarratorPosition, nextStatus: NarratorStatus) => {
    positionRef.current = next;
    statusRef.current = nextStatus;
    setPosition(next);
    setStatus(nextStatus);
  }, []);

  /** Say the sentence at a position, then carry on with the one after it. */
  const play = useCallback(
    (target: NarratorPosition) => {
      silence();
      const run = runRef.current;
      const current = latest.current;

      // Skip a segment with nothing to say, and stop after the last one.
      let at = target;
      while (at.segment < current.segments.length && !current.segments[at.segment].sentences[0]) {
        at = { segment: at.segment + 1, sentence: 0 };
      }
      if (at.segment >= current.segments.length) {
        moveTo(positionRef.current, "finished");
        return;
      }
      const sentences = current.segments[at.segment].sentences;
      if (at.sentence >= sentences.length) at = { segment: at.segment, sentence: 0 };
      const text = sentences[at.sentence];
      moveTo(at, "playing");

      const advance = () => {
        if (runRef.current !== run) return;
        playRef.current(positionAfter(latest.current.segments, at));
      };
      const showSilently = () => {
        const duration =
          Math.max(SILENT_MIN_MS, text.length * SILENT_MS_PER_CHARACTER) / (current.rate || 1);
        timerRef.current = setTimeout(advance, duration);
      };

      const synthesis = getSynthesis();
      const voice = pickLocalVoice(current.voices, current.lang);
      if (!synthesis || !voice || current.muted) {
        showSilently();
        return;
      }

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = current.rate;
      utterance.onend = advance;
      // A sentence the device fails to speak is still shown for its time.
      utterance.onerror = () => {
        if (runRef.current === run) showSilently();
      };
      synthesis.speak(utterance);
    },
    [moveTo, silence],
  );

  useEffect(() => {
    playRef.current = play;
  }, [play]);

  const start = useCallback(() => play(START), [play]);

  // Pausing drops the current sentence and resuming says it again from its
  // start: the browsers' own pause and resume are unreliable on some devices.
  const pause = useCallback(() => {
    if (statusRef.current !== "playing") return;
    silence();
    moveTo(positionRef.current, "paused");
  }, [moveTo, silence]);

  const resume = useCallback(() => {
    if (statusRef.current === "paused") play(positionRef.current);
  }, [play]);

  const stop = useCallback(() => {
    silence();
    moveTo(START, "idle");
  }, [moveTo, silence]);

  const jump = useCallback(
    (delta: number) => {
      const current = statusRef.current;
      if (current === "idle") return;
      // After the end, "previous" goes back to the last segment.
      const from =
        current === "finished" ? latest.current.segments.length : positionRef.current.segment;
      const segment = Math.max(0, from + delta);
      const target = { segment, sentence: 0 };
      if (current === "paused" && segment < latest.current.segments.length) {
        moveTo(target, "paused");
        return;
      }
      play(target);
    },
    [moveTo, play],
  );

  const next = useCallback(() => jump(1), [jump]);
  const previous = useCallback(() => jump(-1), [jump]);

  // A change of speed or sound applies to the sentence being said.
  useEffect(() => {
    if (statusRef.current === "playing") playRef.current(positionRef.current);
  }, [rate, muted]);

  // Leaving the page stops the voice; it would otherwise talk over the next one.
  useEffect(() => silence, [silence]);

  return {
    status,
    position,
    /** False when the device has no on-device voice for the language. */
    voiceAvailable: pickLocalVoice(voices, lang) !== null,
    start,
    pause,
    resume,
    stop,
    next,
    previous,
  };
}
