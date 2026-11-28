import { render, screen } from "@testing-library/react";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import TapeSpirit from "../src/components/TapeSpirit";
import { figureFor } from "../src/domain/haunting";
import { condition, type Condition } from "../src/domain/strength";

const original = window.matchMedia;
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
afterEach(() => {
  window.matchMedia = original;
});

describe("TapeSpirit", () => {
  it("renders a ghost only for Haunted", () => {
    render(<TapeSpirit condition="Haunted" />);
    const el = screen.getByTestId("tape-spirit");
    expect(el).toHaveAttribute("data-figure", "ghost");
    expect(el).toHaveAttribute("aria-hidden", "true");
    expect(el.textContent).toBe("");
  });

  it("renders a reaper only for Dead", () => {
    render(<TapeSpirit condition="Dead" size="sm" />);
    const el = screen.getByTestId("tape-spirit");
    expect(el).toHaveAttribute("data-figure", "reaper");
    expect(el).toHaveAttribute("aria-hidden", "true");
  });

  it.each(["Mint", "Worn", "Warped"] as Condition[])("renders nothing for %s", (c) => {
    render(<TapeSpirit condition={c} />);
    expect(screen.queryByTestId("tape-spirit")).not.toBeInTheDocument();
  });

  it("sets no drift or sway with reduced motion", () => {
    setReduced(true);
    render(<TapeSpirit condition="Haunted" />);
    const m = screen.getByTestId("spirit-motion");
    expect(m).toHaveAttribute("data-drift", "0");
    expect(m).toHaveAttribute("data-sway", "0");
    expect(screen.getByTestId("tape-spirit")).toBeInTheDocument();
  });

  it("animates when motion is allowed", () => {
    setReduced(false);
    render(<TapeSpirit condition="Haunted" />);
    expect(screen.getByTestId("spirit-motion")).not.toHaveAttribute("data-drift", "0");
  });
});

describe("figureFor", () => {
  it("maps conditions to figures", () => {
    expect(figureFor("Haunted")).toBe("ghost");
    expect(figureFor("Dead")).toBe("reaper");
    expect(figureFor("Mint")).toBe("none");
    expect(figureFor("Worn")).toBe("none");
    expect(figureFor("Warped")).toBe("none");
  });

  // Property: the figure is a pure function of condition.
  // **Validates: Requirements 16.7, 16.8, 16.9**
  it("depends only on the condition band of a strength", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), (a, b) => {
        fc.pre(condition(a) === condition(b));
        expect(figureFor(condition(a))).toBe(figureFor(condition(b)));
        const expected = { Haunted: "ghost", Dead: "reaper" }[condition(a) as string] ?? "none";
        expect(figureFor(condition(a))).toBe(expected);
      }),
    );
  });
});
