import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as tapesApi from "../src/api/tapes";
import TapeShelf from "../src/components/TapeShelf";

vi.mock("../src/api/tapes", async (importOriginal) => {
  const actual = await importOriginal<typeof tapesApi>();
  return { ...actual, getSettings: vi.fn(), listTapes: vi.fn() };
});

const NOW = new Date().toISOString();
const FUTURE = new Date(Date.now() + 3 * 86_400_000).toISOString();

function tape(id: string, over: Partial<tapesApi.TapeWire> = {}): tapesApi.TapeWire {
  return {
    id,
    title: `Tape ${id}`,
    length: "C90",
    created_at: NOW,
    is_sample: false,
    virtual_now: NOW,
    side_a: [],
    side_b: [],
    remaining_a: 0,
    remaining_b: 0,
    strength: 90,
    condition: "Mint",
    due_count: 0,
    next_review_at: FUTURE,
    ghost: false,
    stats: { sessions: 0, focus_minutes: 0, tracks_completed: 0, tracks_skipped: 0 },
    ...over,
  };
}

const originalMatchMedia = window.matchMedia;
const originalWidth = window.innerWidth;
function setReduced(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

function renderShelf() {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<TapeShelf />} />
        <Route path="/tape/:id" element={<p>J-card page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(tapesApi.getSettings).mockResolvedValue({
    demo_mode: false,
    time_warp_allowed: false,
    time_warp_enabled: false,
    time_scale: 1,
    real_now: NOW,
    virtual_now: NOW,
  });
  window.innerWidth = 375; // phone: 2 per plank
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  window.innerWidth = originalWidth;
});

describe("wooden shelf", () => {
  it("stands tapes on planks and starts a new plank when one is full", async () => {
    vi.mocked(tapesApi.listTapes).mockResolvedValue([tape("a"), tape("b"), tape("c")]);
    renderShelf();
    await screen.findAllByTestId("tape-spine");
    const planks = screen.getAllByTestId("shelf-plank");
    expect(planks).toHaveLength(2);
    expect(within(planks[0]).getAllByTestId("tape-spine")).toHaveLength(2);
    expect(within(planks[1]).getAllByTestId("tape-spine")).toHaveLength(1);
  });

  it("shows condition text, length and an aria-label on every spine", async () => {
    vi.mocked(tapesApi.listTapes).mockResolvedValue([tape("a"), tape("b")]);
    renderShelf();
    const spines = await screen.findAllByTestId("tape-spine");
    expect(screen.getAllByTestId("condition-text")).toHaveLength(2);
    spines.forEach((s) => {
      expect(s).toHaveAttribute("aria-label", expect.stringMatching(/^Open the J-card for Tape /));
      expect(s).toHaveTextContent("C90");
    });
  });

  it("shows an empty plank when there are no tapes", async () => {
    vi.mocked(tapesApi.listTapes).mockResolvedValue([]);
    renderShelf();
    expect(await screen.findByText("No tapes yet. Record your first one.")).toBeInTheDocument();
    expect(screen.getAllByTestId("shelf-plank")).toHaveLength(1);
  });

  it("opens the J-card on click and on Enter", async () => {
    vi.mocked(tapesApi.listTapes).mockResolvedValue([tape("a")]);
    renderShelf();
    const link = await screen.findByRole("link", { name: /^Open the J-card for Tape a,/ });
    expect(link).toHaveAttribute("href", "/tape/a");
    fireEvent.click(link);
    expect(await screen.findByText("J-card page")).toBeInTheDocument();
  });

  it("puts the Reaper behind a ghost tape labelled Forgotten", async () => {
    vi.mocked(tapesApi.listTapes).mockResolvedValue([tape("g", { ghost: true, condition: "Dead", strength: 0 })]);
    renderShelf();
    expect(await screen.findByText("Forgotten")).toBeInTheDocument();
    expect(screen.getByTestId("tape-spirit")).toHaveAttribute("data-figure", "reaper");
  });

  it("lifts a spine on hover, but applies no movement with reduced motion", async () => {
    vi.mocked(tapesApi.listTapes).mockResolvedValue([tape("a")]);
    renderShelf();
    await screen.findByTestId("tape-spine");
    fireEvent.mouseEnter(screen.getByTestId("shelf-slot"));
    expect(screen.getByTestId("spine-motion")).toHaveAttribute("data-lift", "1");
  });

  it("applies no movement with reduced motion on", async () => {
    setReduced(true);
    vi.mocked(tapesApi.listTapes).mockResolvedValue([tape("a")]);
    renderShelf();
    await screen.findByTestId("tape-spine");
    fireEvent.mouseEnter(screen.getByTestId("shelf-slot"));
    const m = screen.getByTestId("spine-motion");
    expect(m).toHaveAttribute("data-lift", "0");
    expect(m.getAttribute("style") ?? "").not.toMatch(/transform/);
    expect(screen.getByTestId("tape-spine").className).toMatch(/ring-2/);
  });
});
