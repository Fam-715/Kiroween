import type { Condition } from "./strength";

export type Figure = "ghost" | "reaper" | "none";

/** Which spooky figure lurks behind a tape of this condition. Pure. */
export function figureFor(condition: Condition): Figure {
  switch (condition) {
    case "Haunted":
      return "ghost";
    case "Dead":
      return "reaper";
    default:
      return "none";
  }
}
