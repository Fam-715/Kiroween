import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import NightSky from "../src/components/NightSky";
import * as tapesApi from "../src/api/tapes";
import { HEADER_HEIGHT_PX } from "../src/domain/nightSky";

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

  it("draws no bats", () => {
    render(<NightSky />);
    expect(screen.queryAllByTestId("night-sky-bat")).toHaveLength(0);
  });

  it("animates halo, lights and fog by default with their own durations", () => {
    const { container } = render(<NightSky />);
    expect(container.querySelector(".ns-anim-halo")).not.toBeNull();
    expect(container.querySelectorAll(".ns-anim-light").length).toBeGreaterThanOrEqual(3);
    expect(container.querySelector(".ns-anim-fog")).not.toBeNull();
  });

  it("applies no animation class or style under reduced motion, and still draws Moon and Graveyard", () => {
    mockMedia({ width: 1024, reduced: true });
    const { container } = render(<NightSky />);
    const root = screen.getByTestId("night-sky");
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
      expect(el.getAttribute("class") ?? "").not.toMatch(/ns-anim/);
      expect(el.getAttribute("style") ?? "").not.toMatch(/animation/);
    }
    expect(screen.getByTestId("night-sky-moon")).toBeInTheDocument();
    expect(screen.getByTestId("night-sky-graveyard")).toBeInTheDocument();
    expect(container.querySelector("[data-testid='night-sky-graveyard'] path")).not.toBeNull();
  });
});

describe("NightSky trees, Swing and Swing ghost (task 21.3)", () => {
  const originalHeight = window.innerHeight;
  function setViewport(width: number, height: number, reduced = false) {
    mockMedia({ width, reduced });
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: height });
  }
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: originalHeight });
  });

  it("at 1440x900 puts Left tree, Swing and ghost in one SVG, Right tree in another, outside the dimmed group", () => {
    setViewport(1440, 900);
    render(<NightSky />);
    const left = screen.getByTestId("night-sky-tree-left");
    const right = screen.getByTestId("night-sky-tree-right");
    const dimmed = screen.getByTestId("night-sky-dimmed");
    expect(left.tagName.toLowerCase()).toBe("svg");
    expect(right.tagName.toLowerCase()).toBe("svg");
    expect(left).not.toBe(right);
    expect(left).toContainElement(screen.getByTestId("night-sky-swing"));
    expect(left).toContainElement(screen.getByTestId("night-sky-swing-ghost"));
    expect(right.contains(screen.getByTestId("night-sky-swing"))).toBe(false);
    expect(dimmed.contains(left)).toBe(false);
    expect(dimmed.contains(right)).toBe(false);
    expect(left.getAttribute("preserveAspectRatio")).toBe("xMinYMax meet");
    expect(right.getAttribute("preserveAspectRatio")).toBe("xMaxYMax meet");
    const outline = left.querySelector("path.stroke-condition-haunted")!;
    expect(Number(outline.getAttribute("stroke-opacity"))).toBeLessThanOrEqual(0.5);
    expect(screen.getByTestId("night-sky")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("night-sky").textContent).toBe("");
  });

  it("gives both tree SVGs an explicit height of calc(100% - 213px) at 1440x900", () => {
    setViewport(1440, 900);
    render(<NightSky />);
    for (const id of ["night-sky-tree-left", "night-sky-tree-right"]) {
      const el = screen.getByTestId(id);
      expect(el.style.height).toBe("calc(100% - 213px)");
      expect(el.style.top).toBe(`${HEADER_HEIGHT_PX}px`);
      expect(el.style.bottom).toBe("");
    }
  });

  it("draws each tree as one closed path and the Swing in plastic-500 at 0.7, ghost not dimmed", () => {
    setViewport(1440, 900);
    render(<NightSky />);
    const left = screen.getByTestId("night-sky-tree-left");
    const right = screen.getByTestId("night-sky-tree-right");
    for (const svg of [left, right]) {
      const paths = svg.querySelectorAll("path.fill-plum-950:not([data-testid])");
      expect(paths).toHaveLength(1);
      expect((paths[0].getAttribute("d")!.match(/M/g) ?? []).length).toBe(1);
      expect(paths[0].getAttribute("d")!.trim().endsWith("Z")).toBe(true);
    }
    const ropes = screen.getByTestId("night-sky-swing-ropes");
    expect(ropes.getAttribute("class")).toContain("stroke-plastic-500");
    expect(Number(ropes.getAttribute("stroke-width"))).toBeGreaterThanOrEqual(2);
    expect(ropes.getAttribute("opacity")).toBe("0.7");
    const swing = screen.getByTestId("night-sky-swing");
    expect(swing.getAttribute("opacity")).toBeNull();
    const ghost = screen.getByTestId("night-sky-swing-ghost");
    expect(swing).toContainElement(ghost);
    expect(ghost.getAttribute("opacity")).toBeNull();
  });

  it("runs the Swing at 2s alternate and keeps the ghost on a 10s cycle", () => {
    setViewport(1440, 900);
    render(<NightSky />);
    const swing = screen.getByTestId("night-sky-swing");
    expect(swing.style.animationDuration).toBe("2s");
    expect(swing.style.animationDirection).toBe("alternate");
    expect(swing.getAttribute("class")).toContain("ns-anim-swing");
    expect(screen.getByTestId("night-sky-swing-ghost").style.animationDuration).toBe("10s");
  });

  it("at 1440x200 draws no tree or Swing", () => {
    setViewport(1440, 200);
    render(<NightSky />);
    expect(screen.queryByTestId("night-sky-tree-left")).toBeNull();
    expect(screen.queryByTestId("night-sky-tree-right")).toBeNull();
    expect(screen.queryByTestId("night-sky-swing")).toBeNull();
  });

  it("at 1024x768 both trees are in the dimmed layer with no outline, Swing or ghost", () => {
    setViewport(1024, 768);
    const { container } = render(<NightSky />);
    const dimmed = screen.getByTestId("night-sky-dimmed");
    expect(dimmed).toContainElement(screen.getByTestId("night-sky-tree-left"));
    expect(dimmed).toContainElement(screen.getByTestId("night-sky-tree-right"));
    expect(container.querySelector(".stroke-condition-haunted")).toBeNull();
    expect(screen.queryByTestId("night-sky-swing")).toBeNull();
    expect(screen.queryByTestId("night-sky-swing-ghost")).toBeNull();
  });

  it("at 480 px draws only the small Left tree", () => {
    setViewport(480, 800);
    render(<NightSky />);
    expect(screen.getByTestId("night-sky-dimmed")).toContainElement(screen.getByTestId("night-sky-tree-left"));
    expect(screen.queryByTestId("night-sky-tree-right")).toBeNull();
    expect(screen.queryByTestId("night-sky-swing")).toBeNull();
  });

  it("with reduced motion draws a still Swing and no ghost", () => {
    setViewport(1440, 900, true);
    render(<NightSky />);
    const root = screen.getByTestId("night-sky");
    expect(screen.getByTestId("night-sky-swing")).toBeInTheDocument();
    expect(screen.queryByTestId("night-sky-swing-ghost")).toBeNull();
    for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
      expect(el.getAttribute("class") ?? "").not.toMatch(/ns-anim/);
      expect(el.getAttribute("style") ?? "").not.toMatch(/animation/);
    }
  });
});

describe("NightSky Lamp post and Lamp light (task 22.3)", () => {
  const originalHeight = window.innerHeight;
  function setViewport(width: number, height: number, reduced = false) {
    mockMedia({ width, reduced });
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: height });
  }
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: originalHeight });
  });

  it("at 1440x900 draws post, light and halo in the Right tree SVG with a 40s animation", () => {
    setViewport(1440, 900);
    render(<NightSky />);
    const right = screen.getByTestId("night-sky-tree-right");
    expect(right).toContainElement(screen.getByTestId("night-sky-lamp-post"));
    expect(right).toContainElement(screen.getByTestId("night-sky-lamp-light"));
    expect(right).toContainElement(screen.getByTestId("night-sky-lamp-halo"));
    expect(screen.getByTestId("night-sky-lamp")).toHaveAttribute("aria-hidden", "true");
    const glow = screen.getByTestId("night-sky-lamp-glow");
    expect(glow.style.animationDuration).toBe("40s");
    expect(glow.getAttribute("class")).toMatch(/ns-anim-lamp/);
  });

  it.each([
    [1440, 200],
    [1024, 768],
    [480, 800],
  ])("at %ix%i draws no lamp", (w, h) => {
    setViewport(w, h);
    render(<NightSky />);
    expect(screen.queryByTestId("night-sky-lamp")).toBeNull();
  });

  it("with reduced motion draws a steady lamp with no animation class or style", () => {
    setViewport(1440, 900, true);
    render(<NightSky />);
    const lamp = screen.getByTestId("night-sky-lamp");
    expect(lamp).toBeInTheDocument();
    for (const el of [lamp, ...Array.from(lamp.querySelectorAll("*"))]) {
      expect(el.getAttribute("class") ?? "").not.toMatch(/ns-anim/);
      expect(el.getAttribute("style") ?? "").not.toMatch(/animation/);
    }
  });
});

describe("NightSky Lightning bolts (task 22.4)", () => {
  const originalHeight = window.innerHeight;
  function setViewport(width: number, height: number, reduced = false) {
    mockMedia({ width, reduced });
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: height });
  }
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: originalHeight });
  });

  it("at 1440x900 a bolt is in each tree SVG before the tree path, lasting 40s", () => {
    setViewport(1440, 900);
    render(<NightSky />);
    for (const side of ["left", "right"] as const) {
      const svg = screen.getByTestId(`night-sky-tree-${side}`);
      const bolt = screen.getByTestId(`night-sky-bolt-${side}`);
      expect(svg).toContainElement(bolt);
      expect(bolt).toHaveAttribute("aria-hidden", "true");
      expect(bolt.style.animationDuration).toBe("40s");
      expect(bolt.getAttribute("class")).toMatch(new RegExp(`ns-anim-bolt-${side}`));
      expect(svg.firstElementChild).toBe(bolt);
      expect(bolt.querySelector("path")?.getAttribute("class")).toMatch(/stroke-plastic-100/);
    }
  });

  it.each([
    [1440, 200],
    [1024, 768],
    [480, 800],
  ])("at %ix%i draws no bolt", (w, h) => {
    setViewport(w, h);
    render(<NightSky />);
    expect(screen.queryByTestId("night-sky-bolt-left")).toBeNull();
    expect(screen.queryByTestId("night-sky-bolt-right")).toBeNull();
  });

  it("with reduced motion draws no bolt", () => {
    setViewport(1440, 900, true);
    render(<NightSky />);
    expect(screen.queryByTestId("night-sky-bolt-left")).toBeNull();
    expect(screen.queryByTestId("night-sky-bolt-right")).toBeNull();
  });
});
