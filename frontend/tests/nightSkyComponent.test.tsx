import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import NightSky from "../src/components/NightSky";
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

function mockMedia({ width, reduced }: { width: number; reduced: boolean }) {
  window.matchMedia = ((query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    const matches = min ? width >= Number(min[1]) : query.includes("prefers-reduced-motion") ? reduced : false;
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    };
  }) as unknown as typeof window.matchMedia;
}

describe("NightSky (task 20.2)", () => {
  beforeEach(() => mockMedia({ width: 1024, reduced: false }));
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("is aria-hidden, fixed, ignores pointer events and has no text", () => {
    render(<NightSky />);
    const root = screen.getByTestId("night-sky");
    expect(root).toHaveAttribute("aria-hidden", "true");
    expect(root.style.pointerEvents).toBe("none");
    expect(root.className).toContain("fixed");
    expect(root.className).toContain("inset-0");
    expect(root.className).toContain("-z-10");
    expect(root.textContent).toBe("");
  });

  it("mounts once in Layout as its first child, with SpookyDecor after the footer", () => {
    render(<App />);
    const skies = screen.getAllByTestId("night-sky");
    expect(skies).toHaveLength(1);
    expect(skies[0].parentElement!.firstElementChild).toBe(skies[0]);
    const footer = document.querySelector("footer")!;
    const decor = screen.getByTestId("spooky-decor");
    expect(footer.compareDocumentPosition(decor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows 4-6 bats at 1024 px", () => {
    render(<NightSky />);
    const n = screen.getAllByTestId("night-sky-bat").length;
    expect(n).toBeGreaterThanOrEqual(4);
    expect(n).toBeLessThanOrEqual(6);
  });

  it("shows 2-3 bats at 480 px", () => {
    mockMedia({ width: 480, reduced: false });
    render(<NightSky />);
    const n = screen.getAllByTestId("night-sky-bat").length;
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(3);
  });

  it("animates halo, lights and fog by default with their own durations", () => {
    const { container } = render(<NightSky />);
    expect(container.querySelector(".ns-anim-halo")).not.toBeNull();
    expect(container.querySelectorAll(".ns-anim-light").length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector(".ns-anim-fog")).not.toBeNull();
    expect(container.querySelectorAll(".ns-anim-wing").length).toBeGreaterThan(0);
  });

  it("applies no animation class or style under reduced motion, and still draws Moon and Graveyard", () => {
    mockMedia({ width: 1024, reduced: true });
    const { container } = render(<NightSky />);
    const root = screen.getByTestId("night-sky");
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
      expect(el.getAttribute("class") ?? "").not.toMatch(/ns-anim/);
      expect(el.getAttribute("style") ?? "").not.toMatch(/animation/);
    }
    expect(screen.queryAllByTestId("night-sky-bat")).toHaveLength(0);
    expect(screen.getByTestId("night-sky-moon")).toBeInTheDocument();
    expect(screen.getByTestId("night-sky-graveyard")).toBeInTheDocument();
    expect(container.querySelector("[data-testid='night-sky-graveyard'] path")).not.toBeNull();
  });
});
