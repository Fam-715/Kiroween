import "fake-indexeddb/auto";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as tapesApi from "../src/api/tapes";
import * as playback from "../src/audio/decayedPlayback";
import * as recordingStore from "../src/audio/recordingStore";
import CassettePlayer from "../src/components/CassettePlayer";
import JCard from "../src/components/JCard";
import MusicButton from "../src/components/MusicButton";
import MusicProvider from "../src/components/MusicProvider";
import RecallPanel from "../src/components/RecallPanel";
import { flush, makeMusicFactory, target, type MockMusicCtx } from "./musicHelpers";

vi.mock("../src/api/tapes", async (importOriginal) => {
  const actual = await importOriginal<typeof tapesApi>();
  return { ...actual, getTape: vi.fn(), deleteTape: vi.fn() };
});
vi.mock("../src/api/sessions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/api/sessions")>();
  return {
    ...actual,
    startSession: vi.fn().mockResolvedValue({ id: "s1" }),
    postSessionEvent: vi.fn().mockResolvedValue({ penalty: [] }),
    stopSession: vi.fn().mockResolvedValue({}),
  };
});
vi.mock("../src/audio/chime", () => ({
  createChime: () => ({ prime: vi.fn(), play: vi.fn(), dispose: vi.fn() }),
}));
const focusStub = vi.hoisted(() => ({
  sound: "brown",
  playing: false,
  volume: 50,
  muted: false,
  setSound: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  fadeTo: vi.fn(),
  setVolume: vi.fn(),
  mute: vi.fn(),
}));
vi.mock("../src/hooks/useFocusAudio", () => ({ useFocusAudio: () => focusStub }));
vi.mock("../src/audio/recordingStore", () => ({
  save: vi.fn().mockResolvedValue(undefined),
  get: vi.fn(),
  remove: vi.fn(),
  removeMany: vi.fn(),
}));
vi.mock("../src/audio/decayedPlayback", () => ({ playRecording: vi.fn() }));

const NOW = new Date().toISOString();
const FUTURE = new Date(Date.now() + 3 * 86_400_000).toISOString();

function track(id: string, name: string, side: "A" | "B", position: number): tapesApi.TapeItemWire {
  return {
    id,
    side,
    position,
    kind: "track",
    name,
    minutes: 10,
    key_terms: ["a", "b", "c"],
    memory: {
      recorded: true,
      strength: 100,
      condition: "Mint",
      stability_days: 5,
      review_count: 1,
      last_reviewed_at: NOW,
      next_review_at: FUTURE,
      due: false,
    },
  };
}

function tape(): tapesApi.TapeWire {
  return {
    id: "t1",
    title: "Biology",
    length: "C60",
    created_at: NOW,
    is_sample: false,
    virtual_now: NOW,
    side_a: [track("one", "Cells", "A", 0), track("two", "Genes", "A", 1)],
    side_b: [],
    remaining_a: 0,
    remaining_b: 0,
    strength: 100,
    condition: "Mint",
    due_count: 0,
    next_review_at: FUTURE,
    ghost: false,
    stats: { sessions: 0, focus_minutes: 0, tracks_completed: 0, tracks_skipped: 0 },
  };
}

const recording: recordingStore.StoredRecording = {
  blob: new Blob(["x"]),
  mimeType: "audio/webm",
  durationMs: 1000,
  recordedAt: 0,
};

const musicButton = () => screen.getByRole("button", { name: "Background music" });

async function musicOn(made: MockMusicCtx[]): Promise<MockMusicCtx> {
  fireEvent.click(musicButton());
  await act(flush);
  expect(target(made[0])).toBe(0.2);
  return made[0];
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(tapesApi.getTape).mockResolvedValue(tape());
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
});

// ---------------------------------------------------------------------------
// Player hold (19.20)
// ---------------------------------------------------------------------------
describe("CassettePlayer hold", () => {
  it("silences Music while playing and paused, and releases on stop; focus audio is untouched", async () => {
    const { factory, made } = makeMusicFactory();
    render(
      <MemoryRouter initialEntries={["/play/t1"]}>
        <MusicProvider factory={factory}>
          <MusicButton />
          <Routes>
            <Route path="/play/:tapeId" element={<CassettePlayer />} />
          </Routes>
        </MusicProvider>
      </MemoryRouter>,
    );
    await screen.findByTestId("lcd");
    const focusCalls = () =>
      [focusStub.start, focusStub.stop, focusStub.fadeTo, focusStub.setVolume, focusStub.mute].map(
        (f) => f.mock.calls.length,
      );
    const beforeMusic = focusCalls();
    const m = await musicOn(made);
    expect(focusCalls()).toEqual(beforeMusic); // turning Music on never touches focus audio

    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(target(m)).toBe(0);
    const ramps = m.gains[0].ramps.length;

    fireEvent.click(screen.getByRole("button", { name: "Pause" })); // paused: same hold
    expect(target(m)).toBe(0);
    expect(m.gains[0].ramps.length).toBe(ramps);
    fireEvent.click(screen.getByRole("button", { name: "Play" })); // resumed: same hold
    expect(m.gains[0].ramps.length).toBe(ramps);

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(target(m)).toBe(0.2);
  });

  it("releases the hold when the player unmounts", async () => {
    const { factory, made } = makeMusicFactory();
    const wrap = (show: boolean) => (
      <MemoryRouter initialEntries={["/play/t1"]}>
        <MusicProvider factory={factory}>
          <MusicButton />
          <Routes>
            <Route path="/play/:tapeId" element={show ? <CassettePlayer /> : <p>away</p>} />
          </Routes>
        </MusicProvider>
      </MemoryRouter>
    );
    const view = render(wrap(true));
    await screen.findByTestId("lcd");
    const m = await musicOn(made);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(target(m)).toBe(0);
    view.rerender(wrap(false));
    expect(target(m)).toBe(0.2);
  });
});

// ---------------------------------------------------------------------------
// Microphone hold (19.21, 19.22, 19.29 to 19.35)
// ---------------------------------------------------------------------------
class FakeRecorder {
  static failStart = false;
  static failCtor = false;
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: unknown) {
    if (FakeRecorder.failCtor) throw new Error("ctor");
  }
  start() {
    if (FakeRecorder.failStart) throw new Error("start");
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.onstop?.();
  }
}
class FakeSpeech {
  continuous = false;
  interimResults = false;
  lang = "";
  onresult: unknown = null;
  onerror: unknown = null;
  onend: unknown = null;
  start() {}
  stop() {}
  abort() {}
}

describe("RecallPanel microphone hold", () => {
  const log: string[] = [];
  const trackStop = vi.fn(() => log.push("tracks stopped"));
  const stream = { getTracks: () => [{ stop: trackStop }] };

  function setupMic(getUserMedia: () => Promise<unknown>) {
    vi.stubGlobal("MediaRecorder", FakeRecorder);
    vi.stubGlobal("SpeechRecognition", FakeSpeech);
    localStorage.setItem("cursed-cassette.speechNoticeAck", "1");
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
  }

  beforeEach(() => {
    log.length = 0;
    FakeRecorder.failStart = false;
    FakeRecorder.failCtor = false;
  });

  function Tree({ factory, show = true }: { factory: () => AudioContext; show?: boolean }) {
    return (
      <MusicProvider factory={factory}>
        <MusicButton />
        {show && <RecallPanel track={{ id: "one", name: "Cells" }} onClose={() => {}} />}
      </MusicProvider>
    );
  }
  const rec = () => screen.getByLabelText("Start voice recording");

  it("without Music there is no wait: getUserMedia is called synchronously in the click", () => {
    const gum = vi.fn(() => Promise.resolve(stream));
    setupMic(gum);
    const { factory } = makeMusicFactory();
    render(<Tree factory={factory} />);
    fireEvent.click(rec());
    expect(gum).toHaveBeenCalledTimes(1);
  });

  it("with audible Music: silent first, waits 60 ms, then getUserMedia, tracks stop, then the hold is released", async () => {
    const { factory, made } = makeMusicFactory();
    const gum = vi.fn(() => {
      log.push(`getUserMedia (music target ${target(made[0])})`);
      return Promise.resolve(stream);
    });
    setupMic(gum);
    render(<Tree factory={factory} />);
    const m = await musicOn(made);
    const t0 = performance.now();
    fireEvent.click(rec());
    expect(target(m)).toBe(0); // silent in the same call as the click
    expect(gum).not.toHaveBeenCalled(); // waiting for the ramp
    await screen.findByLabelText("Stop recording");
    expect(performance.now() - t0).toBeGreaterThanOrEqual(55);
    expect(gum).toHaveBeenCalledTimes(1);
    expect(target(m)).toBe(0); // still held while recording

    fireEvent.click(screen.getByLabelText("Stop recording"));
    expect(trackStop).toHaveBeenCalled();
    expect(target(m)).toBe(0.2); // released after the tracks stopped, without waiting for save
    expect(log).toEqual(["getUserMedia (music target 0)", "tracks stopped"]);
  });

  it("cancel (unmount) during the wait releases the hold and never calls getUserMedia", async () => {
    const { factory, made } = makeMusicFactory();
    const gum = vi.fn(() => Promise.resolve(stream));
    setupMic(gum);
    const view = render(<Tree factory={factory} />);
    const m = await musicOn(made);
    fireEvent.click(rec());
    expect(target(m)).toBe(0);
    view.rerender(<Tree factory={factory} show={false} />);
    await act(() => new Promise((r) => setTimeout(r, 120)));
    expect(gum).not.toHaveBeenCalled();
    expect(target(m)).toBe(0.2);
  });

  it("unmount while getUserMedia is pending keeps the hold until it settles, then stops the tracks and releases", async () => {
    const { factory, made } = makeMusicFactory();
    let settle!: (s: unknown) => void;
    const gum = vi.fn(
      () =>
        new Promise((r) => {
          settle = r;
        }),
    );
    setupMic(gum);
    const view = render(<Tree factory={factory} />);
    const m = await musicOn(made);
    fireEvent.click(rec());
    await waitFor(() => expect(gum).toHaveBeenCalled());
    view.rerender(<Tree factory={factory} show={false} />);
    expect(target(m)).toBe(0); // still held
    await act(async () => {
      settle(stream);
      await flush();
    });
    expect(trackStop).toHaveBeenCalled();
    expect(target(m)).toBe(0.2);
  });

  it("a denied microphone releases the hold and shows the typing fallback", async () => {
    const { factory, made } = makeMusicFactory();
    setupMic(() => Promise.reject(new DOMException("no", "NotAllowedError")));
    render(<Tree factory={factory} />);
    const m = await musicOn(made);
    fireEvent.click(rec());
    await waitFor(() =>
      expect(screen.getByLabelText("Voice unavailable").textContent).toMatch(/denied/i),
    );
    expect(target(m)).toBe(0.2);
    expect(screen.getByLabelText("Recall text")).toBeInTheDocument();
  });

  it("a MediaRecorder constructor error stops the tracks, releases and shows the fallback", async () => {
    FakeRecorder.failCtor = true;
    const { factory, made } = makeMusicFactory();
    setupMic(() => Promise.resolve(stream));
    render(<Tree factory={factory} />);
    const m = await musicOn(made);
    fireEvent.click(rec());
    await waitFor(() => expect(screen.getByLabelText("Voice unavailable")).toBeInTheDocument());
    expect(trackStop).toHaveBeenCalled();
    expect(target(m)).toBe(0.2);
  });

  it("a recorder.start() error stops the tracks, releases and shows the fallback", async () => {
    FakeRecorder.failStart = true;
    const { factory, made } = makeMusicFactory();
    setupMic(() => Promise.resolve(stream));
    render(<Tree factory={factory} />);
    const m = await musicOn(made);
    fireEvent.click(rec());
    await waitFor(() => expect(screen.getByLabelText("Voice unavailable")).toBeInTheDocument());
    expect(trackStop).toHaveBeenCalled();
    expect(target(m)).toBe(0.2);
    expect(screen.queryByLabelText("Stop recording")).toBeNull();
  });

  it("unmounting mid-recording releases the hold", async () => {
    const { factory, made } = makeMusicFactory();
    setupMic(() => Promise.resolve(stream));
    const view = render(<Tree factory={factory} />);
    const m = await musicOn(made);
    fireEvent.click(rec());
    await screen.findByLabelText("Stop recording");
    expect(target(m)).toBe(0);
    view.rerender(<Tree factory={factory} show={false} />);
    expect(target(m)).toBe(0.2);
  });
});

// ---------------------------------------------------------------------------
// J-card hold (19.23, 19.24, 19.40)
// ---------------------------------------------------------------------------
describe("JCard recording hold", () => {
  function renderJ(factory: () => AudioContext) {
    return render(
      <MemoryRouter initialEntries={["/tape/t1"]}>
        <MusicProvider factory={factory}>
          <MusicButton />
          <Routes>
            <Route path="/tape/:tapeId" element={<JCard />} />
            <Route path="*" element={<p>away</p>} />
          </Routes>
        </MusicProvider>
      </MemoryRouter>,
    );
  }
  const play = (name: string) => screen.findByRole("button", { name: `Play recording of ${name}` });

  it("holds from the press until playback ends", async () => {
    const { factory, made } = makeMusicFactory();
    let onEnded!: () => void;
    vi.mocked(recordingStore.get).mockResolvedValue(recording);
    vi.mocked(playback.playRecording).mockImplementation(async (_b, _e, cb) => {
      onEnded = cb?.onEnded ?? (() => {});
      return { stop: vi.fn() };
    });
    renderJ(factory);
    const b = await play("Cells");
    const m = await musicOn(made);
    fireEvent.click(b);
    expect(target(m)).toBe(0); // before loading finishes
    await screen.findByRole("button", { name: "Stop recording of Cells" });
    expect(target(m)).toBe(0);
    act(() => onEnded());
    expect(target(m)).toBe(0.2);
  });

  it("Stop takes no new hold and releases the playing one", async () => {
    const { factory, made } = makeMusicFactory();
    const stop = vi.fn();
    vi.mocked(recordingStore.get).mockResolvedValue(recording);
    vi.mocked(playback.playRecording).mockResolvedValue({ stop });
    renderJ(factory);
    const b = await play("Cells");
    const m = await musicOn(made);
    fireEvent.click(b);
    const stopBtn = await screen.findByRole("button", { name: "Stop recording of Cells" });
    const ramps = m.gains[0].ramps.length;
    fireEvent.click(stopBtn);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(target(m)).toBe(0.2);
    expect(m.gains[0].ramps.length).toBe(ramps + 1); // one fade-in, no extra silence
  });

  it("releases on no recording and on load failure", async () => {
    const { factory, made } = makeMusicFactory();
    vi.mocked(recordingStore.get).mockResolvedValueOnce(undefined);
    renderJ(factory);
    const b = await play("Cells");
    const m = await musicOn(made);
    fireEvent.click(b);
    expect(target(m)).toBe(0);
    await screen.findByText("No recording on this device");
    expect(target(m)).toBe(0.2);

    vi.mocked(recordingStore.get).mockResolvedValueOnce(recording);
    vi.mocked(playback.playRecording).mockRejectedValueOnce(new Error("bad"));
    fireEvent.click(await play("Cells"));
    await screen.findByText("Could not play this recording");
    expect(target(m)).toBe(0.2);
  });

  it("unmounting while loading keeps the hold until loading settles and the handle is stopped", async () => {
    const { factory, made } = makeMusicFactory();
    let settle!: (h: { stop: () => void }) => void;
    const stop = vi.fn();
    vi.mocked(recordingStore.get).mockResolvedValue(recording);
    vi.mocked(playback.playRecording).mockImplementation(
      () =>
        new Promise((r) => {
          settle = r;
        }),
    );
    const view = render(
      <MemoryRouter initialEntries={["/tape/t1"]}>
        <MusicProvider factory={factory}>
          <MusicButton />
          <Routes>
            <Route path="/tape/:tapeId" element={<JCard />} />
          </Routes>
        </MusicProvider>
      </MemoryRouter>,
    );
    const b = await play("Cells");
    const m = await musicOn(made);
    fireEvent.click(b);
    await waitFor(() => expect(playback.playRecording).toHaveBeenCalled());
    // Remove the J-card but keep the provider.
    view.rerender(
      <MemoryRouter initialEntries={["/tape/t1"]}>
        <MusicProvider factory={factory}>
          <MusicButton />
          <Routes>
            <Route path="/tape/:tapeId" element={<p>gone</p>} />
          </Routes>
        </MusicProvider>
      </MemoryRouter>,
    );
    expect(target(m)).toBe(0); // still held while loading
    await act(async () => {
      settle({ stop });
      await flush();
    });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(target(m)).toBe(0.2);
  });

  it("unmounting during playback stops it, then releases", async () => {
    const { factory, made } = makeMusicFactory();
    const order: string[] = [];
    vi.mocked(recordingStore.get).mockResolvedValue(recording);
    vi.mocked(playback.playRecording).mockResolvedValue({
      stop: () => order.push(`stop (target ${target(made[0])})`),
    });
    const wrap = (show: boolean) => (
      <MemoryRouter initialEntries={["/tape/t1"]}>
        <MusicProvider factory={factory}>
          <MusicButton />
          <Routes>
            <Route path="/tape/:tapeId" element={show ? <JCard /> : <p>gone</p>} />
          </Routes>
        </MusicProvider>
      </MemoryRouter>
    );
    const view = render(wrap(true));
    const b = await play("Cells");
    const m = await musicOn(made);
    fireEvent.click(b);
    await screen.findByRole("button", { name: "Stop recording of Cells" });
    view.rerender(wrap(false));
    expect(order).toEqual(["stop (target 0)"]); // stopped while still held
    expect(target(m)).toBe(0.2);
  });

  it("two rows loading and finishing in either order never leave a moment without a hold", async () => {
    const { factory, made } = makeMusicFactory();
    const settles: ((h: { stop: () => void }) => void)[] = [];
    const stops = [vi.fn(), vi.fn()];
    vi.mocked(recordingStore.get).mockResolvedValue(recording);
    vi.mocked(playback.playRecording).mockImplementation(
      () => new Promise((r) => settles.push(r)),
    );
    renderJ(factory);
    const a = await play("Cells");
    const b = await play("Genes");
    const m = await musicOn(made);
    // Row 1 starts loading. Row 2 can only start while row 1 is not busy: row 1 is busy,
    // but rows are independent, so both load at once.
    fireEvent.click(a);
    fireEvent.click(b);
    await waitFor(() => expect(settles).toHaveLength(2));
    const samples: number[] = [target(m)];
    // Finish row 2 first, then row 1: the last one to finish plays, the other is stopped.
    await act(async () => {
      settles[1]({ stop: stops[1] });
      await flush();
    });
    samples.push(target(m));
    await act(async () => {
      settles[0]({ stop: stops[0] });
      await flush();
    });
    samples.push(target(m));
    expect(samples).toEqual([0, 0, 0]);
    expect(stops[1]).toHaveBeenCalledTimes(1); // replaced by row 1
    // Row 1 is the active playback; stopping it releases the last hold.
    fireEvent.click(await screen.findByRole("button", { name: "Stop recording of Cells" }));
    expect(stops[0]).toHaveBeenCalledTimes(1);
    expect(target(m)).toBe(0.2);
  });
});
