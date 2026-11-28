import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { layoutShelf } from "../src/domain/shelfLayout";

describe("layoutShelf", () => {
  it("fills each plank before starting the next", () => {
    expect(layoutShelf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(layoutShelf([], 3)).toEqual([]);
  });

  it("clamps perPlank below 1 to 1", () => {
    expect(layoutShelf([1, 2], 0)).toEqual([[1], [2]]);
    expect(layoutShelf([1, 2], -4)).toEqual([[1], [2]]);
  });

  // **Validates: Requirements 16.12, 16.13**
  it("Property: places every tape once, in order, without overfilling a plank", () => {
    fc.assert(
      fc.property(fc.array(fc.integer()), fc.integer({ min: 1, max: 12 }), (tapes, n) => {
        const rows = layoutShelf(tapes, n);
        expect(rows.flat()).toEqual(tapes);
        rows.forEach((r, i) => {
          expect(r.length).toBeGreaterThan(0);
          expect(r.length).toBeLessThanOrEqual(n);
          if (i < rows.length - 1) expect(r.length).toBe(n);
        });
      }),
    );
  });
});
