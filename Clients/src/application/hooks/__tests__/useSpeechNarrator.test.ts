import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pickLocalVoice, useSpeechNarrator } from "../useSpeechNarrator";

const voice = (overrides: Partial<SpeechSynthesisVoice>): SpeechSynthesisVoice =>
  ({
    name: "Voice",
    lang: "en-US",
    localService: true,
    default: false,
    voiceURI: "voice",
    ...overrides,
  }) as SpeechSynthesisVoice;

class FakeUtterance {
  voice: SpeechSynthesisVoice | null = null;
  lang = "";
  rate = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public text: string) {}
}

const SEGMENTS = [
  { sentences: ["Opening."] },
  { sentences: ["First of two.", "Second of two."] },
  { sentences: ["Last."] },
];

let spoken: FakeUtterance[];
let voices: SpeechSynthesisVoice[];
const cancel = vi.fn();

const lastSpoken = () => spoken[spoken.length - 1];
const finishSentence = () => act(() => lastSpoken().onend?.());

const render = (props: { rate?: number; muted?: boolean; lang?: string } = {}) =>
  renderHook(
    (current: { rate?: number; muted?: boolean; lang?: string }) =>
      useSpeechNarrator({ segments: SEGMENTS, lang: "en", ...current }),
    { initialProps: props },
  );

beforeEach(() => {
  vi.useFakeTimers();
  spoken = [];
  voices = [voice({ name: "Local English" })];
  cancel.mockClear();
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => voices,
    speak: (utterance: FakeUtterance) => spoken.push(utterance),
    cancel,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("pickLocalVoice", () => {
  it("never picks a voice that speaks through a server", () => {
    const remote = voice({ name: "Google US English", localService: false, default: true });
    expect(pickLocalVoice([remote], "en")).toBeNull();
    const local = voice({ name: "Samantha" });
    expect(pickLocalVoice([remote, local], "en")).toBe(local);
  });

  it("matches the language, preferring the exact region, then the default voice", () => {
    const german = voice({ name: "Anna", lang: "de-DE" });
    const british = voice({ name: "Daniel", lang: "en-GB" });
    const american = voice({ name: "Samantha", lang: "en_US", default: true });
    const all = [german, british, american];
    expect(pickLocalVoice(all, "de")).toBe(german);
    expect(pickLocalVoice(all, "en-GB")).toBe(british);
    expect(pickLocalVoice(all, "en")).toBe(american);
    expect(pickLocalVoice(all, "fr")).toBeNull();
  });
});

describe("useSpeechNarrator", () => {
  it("speaks sentence by sentence through the segments, then finishes", () => {
    const { result } = render({ rate: 1.25 });
    expect(result.current.status).toBe("idle");
    expect(result.current.voiceAvailable).toBe(true);

    act(() => result.current.start());
    expect(result.current.status).toBe("playing");
    expect(lastSpoken().text).toBe("Opening.");
    expect(lastSpoken().voice?.name).toBe("Local English");
    expect(lastSpoken().rate).toBe(1.25);

    finishSentence();
    expect(result.current.position).toEqual({ segment: 1, sentence: 0 });
    finishSentence();
    expect(result.current.position).toEqual({ segment: 1, sentence: 1 });
    expect(lastSpoken().text).toBe("Second of two.");
    finishSentence();
    finishSentence();

    expect(result.current.status).toBe("finished");
    expect(spoken).toHaveLength(4);
  });

  it("ignores the end event of a sentence it cancelled", () => {
    const { result } = render();
    act(() => result.current.start());
    const opening = lastSpoken();

    act(() => result.current.next());
    expect(lastSpoken().text).toBe("First of two.");
    act(() => opening.onend?.());

    expect(result.current.position).toEqual({ segment: 1, sentence: 0 });
    expect(spoken).toHaveLength(2);
  });

  it("goes to the next and previous segment, starting at its first sentence", () => {
    const { result } = render();
    act(() => result.current.start());
    finishSentence();
    finishSentence();
    expect(result.current.position).toEqual({ segment: 1, sentence: 1 });

    act(() => result.current.next());
    expect(lastSpoken().text).toBe("Last.");
    act(() => result.current.previous());
    expect(result.current.position).toEqual({ segment: 1, sentence: 0 });
    act(() => result.current.previous());
    act(() => result.current.previous());
    expect(result.current.position).toEqual({ segment: 0, sentence: 0 });
  });

  it("pauses without a sound and resumes with the same sentence", () => {
    const { result } = render();
    act(() => result.current.start());
    finishSentence();
    cancel.mockClear();

    act(() => result.current.pause());
    expect(result.current.status).toBe("paused");
    expect(cancel).toHaveBeenCalled();

    // Moving while paused changes the place but says nothing.
    act(() => result.current.next());
    expect(result.current.position).toEqual({ segment: 2, sentence: 0 });
    expect(spoken).toHaveLength(2);

    act(() => result.current.resume());
    expect(result.current.status).toBe("playing");
    expect(lastSpoken().text).toBe("Last.");
  });

  it("stop goes back to the start", () => {
    const { result } = render();
    act(() => result.current.start());
    finishSentence();
    act(() => result.current.stop());
    expect(result.current.status).toBe("idle");
    expect(result.current.position).toEqual({ segment: 0, sentence: 0 });
  });

  it("without an on-device voice it shows each sentence for a time instead", () => {
    voices = [voice({ name: "Google US English", localService: false })];
    const { result } = render();
    expect(result.current.voiceAvailable).toBe(false);

    act(() => result.current.start());
    expect(spoken).toHaveLength(0);
    expect(result.current.position).toEqual({ segment: 0, sentence: 0 });

    act(() => vi.advanceTimersByTime(1500));
    expect(result.current.position).toEqual({ segment: 1, sentence: 0 });
  });

  it("works where the browser has no speech synthesis at all", () => {
    vi.unstubAllGlobals();
    const { result } = render();
    expect(result.current.voiceAvailable).toBe(false);
    act(() => result.current.start());
    act(() => vi.advanceTimersByTime(1500));
    expect(result.current.position).toEqual({ segment: 1, sentence: 0 });
  });

  it("muting stops the voice and keeps the place", () => {
    const { result, rerender } = render({ muted: false });
    act(() => result.current.start());
    finishSentence();
    expect(spoken).toHaveLength(2);

    rerender({ muted: true });
    expect(spoken).toHaveLength(2);
    expect(result.current.position).toEqual({ segment: 1, sentence: 0 });
    act(() => vi.advanceTimersByTime(1500));
    expect(result.current.position).toEqual({ segment: 1, sentence: 1 });

    rerender({ muted: false });
    expect(lastSpoken().text).toBe("Second of two.");
  });

  it("a new speed applies to the sentence being said", () => {
    const { result, rerender } = render({ rate: 1 });
    act(() => result.current.start());
    rerender({ rate: 1.5 });
    expect(spoken).toHaveLength(2);
    expect(lastSpoken().text).toBe("Opening.");
    expect(lastSpoken().rate).toBe(1.5);
  });

  it("a sentence the device fails to speak is still shown for its time", () => {
    const { result } = render();
    act(() => result.current.start());
    act(() => lastSpoken().onerror?.());
    expect(result.current.position).toEqual({ segment: 0, sentence: 0 });
    act(() => vi.advanceTimersByTime(1500));
    expect(lastSpoken().text).toBe("First of two.");
  });

  it("stops the voice when the page is left", () => {
    const { result, unmount } = render();
    act(() => result.current.start());
    cancel.mockClear();
    unmount();
    expect(cancel).toHaveBeenCalled();
  });
});
