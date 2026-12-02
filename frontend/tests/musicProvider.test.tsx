import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import * as tapesApi from "../src/api/tapes";
import MusicButton from "../src/components/MusicButton";
import MusicProvider, { useMusic, useMusicHold, useMusicHolds } from "../src/components/MusicProvider";
import Layout from "../src/components/Layout";
import { flush, makeMusicFactory, target } from "./musicHelpers";

vi.mock("../src/api/tapes", async (importOriginal) => {
  const actual = await importOriginal<typeof tapesApi>();
  return {
    ...actual,
    getSettings: vi.fn().mockResolvedValue({
      demo_mode: false,
      time_warp_allowed: false,
      time_warp_enabled: false,
      time_scale: 1,
      real_now: new Date().toISOString(),
      virtual_now: new Date().toISOString(),
    }),
    listTapes: vi.fn().mockResolvedValue([]),
  };
});

/** Exposes acquire() so a test can take and release holds by hand. */
let holds!: ReturnType<typeof useMusicHolds>;
function HoldProbe() {
  holds = useMusicHolds();
  return null;
}

function HoldBool({ active }: { active: boolean }) {
  useMusicHold(active);
  return null;
}

function StatusProbe() {
  const { on, failed } = useMusic();
  return <p data-testid="probe">{`${on}|${failed}`}</p>;
}

function Tree({ factory }: { factory: () => AudioContext }) {
  return (
    <MusicProvider factory={factory}>
      <MusicButton />
      <HoldProbe />
      <StatusProbe />
    </MusicProvider>
  );
}

const button = () => screen.getByRole("button", { name: "Background music" });

describe("MusicButton", () => {
  it("is a button with a fixed label, aria-pressed, a title and a different icon on and off", async () => {
    const { factory } = makeMusicFactory();
    render(<Tree factory={factory} />);
    const b = button();
    expect(b.tagName).toBe("BUTTON");
    expect(b).toHaveAttribute("type", "button");
    for (const c of ["h-10", "w-10", "shrink-0"]) expect(b.className).toContain(c);
    expect(b).toHaveAttribute("aria-pressed", "false");
    expect(b).toHaveAttribute("title", "Music off");
    expect(b.querySelector("svg")).toHaveAttribute("data-icon", "music-off");
    expect(b.textContent).toBe("");
    fireEvent.click(b);
    await act(flush);
    expect(button()).toHaveAttribute("aria-label", "Background music");
    expect(button()).toHaveAttribute("aria-pressed", "true");
    expect(button()).toHaveAttribute("title", "Music on");
    expect(button().querySelector("svg")).toHaveAttribute("data-icon", "music-on");
  });

  it("sits directly before the Settings button in the header", async () => {
    const { factory } = makeMusicFactory();
    render(
      <MemoryRouter>
        <MusicProvider factory={factory}>
          <Layout />
        </MusicProvider>
      </MemoryRouter>,
    );
    const music = button();
    const settings = screen.getByRole("button", { name: "Open settings" });
    expect(music.parentElement).toBe(settings.parentElement?.parentElement);
    expect(music.nextElementSibling).toBe(settings.parentElement);
    await act(flush);
  });
});

describe("MusicProvider", () => {
  it("creates no AudioContext until the button is clicked, then one", async () => {
    const { factory, made } = makeMusicFactory();
    render(<Tree factory={factory} />);
    expect(factory).not.toHaveBeenCalled();
    fireEvent.click(button());
    await act(flush);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(made[0].sources[0].start).toHaveBeenCalledTimes(1);
    expect(target(made[0])).toBe(0.2);
  });

  it("works under StrictMode: a click after the remount turns Music on with one open context", async () => {
    const { factory, made } = makeMusicFactory();
    render(
      <StrictMode>
        <Tree factory={factory} />
      </StrictMode>,
    );
    fireEvent.click(button());
    await act(flush);
    expect(button()).toHaveAttribute("aria-pressed", "true");
    const open = made.filter((m) => m.state.value !== "closed");
    expect(open).toHaveLength(1);
    expect(target(open[0])).toBe(0.2);
    fireEvent.click(button()); // off
    expect(button()).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button()); // on again reuses the context
    await act(flush);
    expect(made.filter((m) => m.state.value !== "closed")).toHaveLength(1);
  });

  it("a real unmount and remount starts with Music off and nothing stored", async () => {
    const { factory } = makeMusicFactory();
    const first = render(<Tree factory={factory} />);
    fireEvent.click(button());
    await act(flush);
    first.unmount();
    expect(localStorage.length).toBe(0);
    render(<Tree factory={factory} />);
    expect(button()).toHaveAttribute("aria-pressed", "false");
  });

  it("one engine and one context across route changes", async () => {
    const { factory } = makeMusicFactory();
    function Nav() {
      const nav = useNavigate();
      return <button onClick={() => nav("/other")}>go</button>;
    }
    render(
      <MemoryRouter>
        <MusicProvider factory={factory}>
          <MusicButton />
          <Nav />
          <Routes>
            <Route path="/" element={<p>home</p>} />
            <Route path="/other" element={<p>other</p>} />
          </Routes>
        </MusicProvider>
      </MemoryRouter>,
    );
    fireEvent.click(button());
    await act(flush);
    fireEvent.click(screen.getByText("go"));
    await screen.findByText("other");
    expect(button()).toHaveAttribute("aria-pressed", "true");
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it("silences Music while any hold is active and fades back when all are released", async () => {
    const { factory, made } = makeMusicFactory();
    render(<Tree factory={factory} />);
    fireEvent.click(button());
    await act(flush);
    let a!: ReturnType<typeof holds.acquire>;
    let b!: ReturnType<typeof holds.acquire>;
    act(() => {
      a = holds.acquire("x");
      b = holds.acquire("x"); // same id, independent
    });
    expect(target(made[0])).toBe(0);
    act(() => a.release());
    act(() => a.release()); // idempotent
    expect(target(made[0])).toBe(0);
    act(() => b.release());
    expect(target(made[0])).toBe(0.2);
  });

  it("releasing a hold while Music is off never turns it on", async () => {
    const { factory } = makeMusicFactory();
    render(<Tree factory={factory} />);
    let h!: ReturnType<typeof holds.acquire>;
    act(() => {
      h = holds.acquire("x");
    });
    act(() => h.release());
    expect(factory).not.toHaveBeenCalled();
    expect(button()).toHaveAttribute("aria-pressed", "false");
  });

  it("turning Music on during a hold keeps it silent until release", async () => {
    const { factory, made } = makeMusicFactory();
    render(<Tree factory={factory} />);
    let h!: ReturnType<typeof holds.acquire>;
    act(() => {
      h = holds.acquire("x");
    });
    fireEvent.click(button());
    await act(flush);
    expect(button()).toHaveAttribute("aria-pressed", "true");
    expect(target(made[0])).toBe(0);
    act(() => h.release());
    expect(target(made[0])).toBe(0.2);
  });

  it("a context that stops after running sets Music off, and a release does not restart it", async () => {
    const { factory, made } = makeMusicFactory();
    render(<Tree factory={factory} />);
    fireEvent.click(button());
    await act(flush);
    let h!: ReturnType<typeof holds.acquire>;
    act(() => {
      h = holds.acquire("x");
    });
    act(() => made[0].setState("suspended"));
    expect(button()).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("probe").textContent).toBe("false|true");
    act(() => h.release());
    expect(button()).toHaveAttribute("aria-pressed", "false");
    expect(made[0].sources).toHaveLength(1);
  });

  it("Web Audio failure shows Music off without breaking the app", () => {
    const factory = vi.fn(() => {
      throw new Error("no audio");
    });
    render(<Tree factory={factory as unknown as () => AudioContext} />);
    fireEvent.click(button());
    expect(button()).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("probe").textContent).toBe("false|true");
  });

  it("useMusicHold keeps one hold across playing, paused and flipping", async () => {
    const { factory, made } = makeMusicFactory();
    const acquireSpy = vi.fn();
    function Spy() {
      const h = useMusicHolds();
      acquireSpy(h);
      return null;
    }
    const view = render(
      <MusicProvider factory={factory}>
        <MusicButton />
        <Spy />
        <HoldBool active={false} />
      </MusicProvider>,
    );
    fireEvent.click(button());
    await act(flush);
    const rampsBefore = made[0].gains[0].ramps.length;
    const rerender = (active: boolean) =>
      view.rerender(
        <MusicProvider factory={factory}>
          <MusicButton />
          <Spy />
          <HoldBool active={active} />
        </MusicProvider>,
      );
    rerender(true);
    expect(target(made[0])).toBe(0);
    const rampsHeld = made[0].gains[0].ramps.length;
    expect(rampsHeld).toBe(rampsBefore + 1);
    rerender(true); // playing → paused → flipping is the same boolean
    rerender(true);
    expect(made[0].gains[0].ramps.length).toBe(rampsHeld);
    rerender(false);
    expect(target(made[0])).toBe(0.2);
  });

  it("without a provider the hooks do nothing and the button is off", () => {
    function Bare() {
      useMusicHold(true);
      const { acquire } = useMusicHolds();
      const h = acquire("x");
      h.release();
      return <p data-testid="wait">{h.waitMs}</p>;
    }
    render(
      <>
        <MusicButton />
        <Bare />
      </>,
    );
    expect(screen.getByTestId("wait").textContent).toBe("0");
    fireEvent.click(button());
    expect(button()).toHaveAttribute("aria-pressed", "false");
  });
});
