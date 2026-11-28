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

function setReduced(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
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
