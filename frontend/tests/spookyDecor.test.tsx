import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import SpookyDecor from "../src/components/SpookyDecor";
import * as tapesApi from "../src/api/tapes";

vi.mock("../src/api/tapes", async (importOriginal) => {
  const actual = await importOriginal<typeof tapesApi>();
  return {
    ...actual,
    getSettings: vi.fn().mockResolvedValue({
      demo_mode: false,
      time_warp_allowed: false,
      time_warp_enabled: false,
      time_scale: 1,
      real_now: "",
      virtual_now: "",
    }),
    listTapes: vi.fn().mockResolvedValue([]),
  };
});

const originalMatchMedia = window.matchMedia;

/** Mocked matchMedia: `reduced` answers prefers-reduced-motion, `wide` answers (min-width: 640px). */
function setReduced(reduced: boolean, wide = true) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? reduced : query.includes("min-width") ? wide : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

describe("SpookyDecor (task 19.1)", () => {
  beforeEach(() => setReduced(false));
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    vi.useRealTimers();
  });

  it("is aria-hidden, ignores pointer events and has no text", () => {
    render(<SpookyDecor />);
    const strip = screen.getByTestId("spooky-decor");
    expect(strip).toHaveAttribute("aria-hidden", "true");
    expect(strip.style.pointerEvents).toBe("none");
    expect(strip.textContent).toBe("");
  });

  it("renders once in Layout, in normal flow after the footer", () => {
    render(<App />);
    const strips = screen.getAllByTestId("spooky-decor");
    expect(strips).toHaveLength(1);
    expect(strips[0].className).not.toContain("fixed");
    const footer = document.querySelector("footer")!;
    expect(footer.compareDocumentPosition(strips[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strips[0].nextElementSibling).toBeNull();
  });

  it("animates flames by default and re-picks the spider crawl", () => {
    vi.useFakeTimers();
    const { container } = render(<SpookyDecor />);
    expect(container.querySelectorAll(".decor-flicker").length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector(".decor-crawl")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(20001);
    });
    expect(container.querySelector(".decor-crawl")).not.toBeNull();
  });

  it("sets no flicker, pulse or crawl animation under reduced motion", () => {
    setReduced(true);
    vi.useFakeTimers();
    const { container } = render(<SpookyDecor />);
    act(() => {
      vi.advanceTimersByTime(60000);
    });
    expect(container.querySelector(".decor-flicker")).toBeNull();
    expect(container.querySelector(".decor-pulse")).toBeNull();
    expect(container.querySelector(".decor-crawl")).toBeNull();
    // Same markup: flames and spider are still drawn at rest.
    expect(container.querySelectorAll("svg").length).toBeGreaterThanOrEqual(8);
  });
});

const CANDLE = 'svg[viewBox="0 0 24 64"]';
const PUMPKIN = 'svg[viewBox="0 0 62 48"]';
const WEB = 'svg[viewBox="0 0 64 64"]';

describe("SpookyDecor corner groups (task 21.1)", () => {
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("has 4 candles and 2 pumpkins in total at 1024 px (2 + 1 per side)", () => {
    setReduced(false, true);
    render(<SpookyDecor />);
    const left = screen.getByTestId("decor-left");
    const right = screen.getByTestId("decor-right");
    expect(document.querySelectorAll(CANDLE)).toHaveLength(4);
    expect(document.querySelectorAll(PUMPKIN)).toHaveLength(2);
    expect(left.querySelectorAll(CANDLE)).toHaveLength(2);
    expect(right.querySelectorAll(CANDLE)).toHaveLength(2);
    expect(left.querySelectorAll(PUMPKIN)).toHaveLength(1);
    expect(right.querySelectorAll(PUMPKIN)).toHaveLength(1);
  });

  it("has 3 candles (2 left, 1 right) and one pumpkin per side at 360 px", () => {
    setReduced(false, false);
    render(<SpookyDecor />);
    const left = screen.getByTestId("decor-left");
    const right = screen.getByTestId("decor-right");
    expect(left.querySelectorAll(CANDLE)).toHaveLength(2);
    expect(right.querySelectorAll(CANDLE)).toHaveLength(1);
    expect(left.querySelectorAll(PUMPKIN)).toHaveLength(1);
    expect(right.querySelectorAll(PUMPKIN)).toHaveLength(1);
  });

  it("puts a web on each outer edge, the spider on the left web only, and nothing in the middle", () => {
    setReduced(false, true);
    render(<SpookyDecor />);
    const strip = screen.getByTestId("spooky-decor");
    const left = screen.getByTestId("decor-left");
    const right = screen.getByTestId("decor-right");
    // The strip holds exactly the two groups, so the middle is empty.
    expect(Array.from(strip.children)).toEqual([left, right]);
    expect(strip.className).toContain("justify-between");
    expect(left.firstElementChild!.matches(WEB)).toBe(true);
    expect(right.lastElementChild!.matches(WEB)).toBe(true);
    expect(left.firstElementChild!.querySelector("circle.fill-plastic-300")).not.toBeNull();
    expect(right.querySelector("circle.fill-plastic-300")).toBeNull();
  });

  it("keeps the groups apart and unclipped at 360 px", () => {
    setReduced(false, false);
    render(<SpookyDecor />);
    const left = screen.getByTestId("decor-left");
    const right = screen.getByTestId("decor-right");
    expect(left.contains(right)).toBe(false);
    expect(right.contains(left)).toBe(false);
    for (const group of [left, right]) {
      expect(group.className).not.toMatch(/overflow|clip/);
      expect(group.style.overflow).toBe("");
      expect(group.style.clipPath).toBe("");
      expect(group.className).toContain("shrink-0");
    }
  });

  it("still sits in normal flow after the footer", () => {
    setReduced(false, false);
    render(<App />);
    const strip = screen.getByTestId("spooky-decor");
    const footer = document.querySelector("footer")!;
    expect(footer.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip.className).not.toMatch(/fixed|absolute/);
  });

  it("sets no flicker or crawl animation under reduced motion", () => {
    setReduced(true, true);
    const { container } = render(<SpookyDecor />);
    expect(container.querySelector(".decor-flicker")).toBeNull();
    expect(container.querySelector(".decor-crawl")).toBeNull();
    expect(container.querySelector("[style*='animation']")).toBeNull();
  });
});
