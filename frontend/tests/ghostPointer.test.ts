import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Stylesheet checks for the Ghost pointer. Validates: Requirements 18.1-18.8 */
const css = readFileSync("src/styles/index.css", "utf-8");

const PREFIX = "data:image/svg+xml;charset=utf-8,";

function customProp(name: string): string {
  const m = css.match(new RegExp(`${name}:\\s*(url\\("[^"]*"\\)[^;]*);`));
  if (!m) throw new Error(`missing ${name}`);
  return m[1];
}

const def = customProp("--cursor-ghost");
const hover = customProp("--cursor-ghost-hover");

function uriOf(value: string): string {
  return value.match(/url\("([^"]*)"\)/)![1];
}

const media = css.slice(css.indexOf("@media (hover: hover) and (pointer: fine)"));

describe("ghost pointer stylesheet", () => {
  it("uses data-URIs with the prefix, encoded emoji, no raw < or emoji", () => {
    for (const v of [def, hover]) {
      const uri = uriOf(v);
      expect(uri.startsWith(PREFIX)).toBe(true);
      expect(uri).toContain("%F0%9F%91%BB");
      expect(uri).not.toContain("<");
      expect(uri).not.toContain("👻");
    }
  });

  it("has sizes 28 and 32", () => {
    expect(uriOf(def)).toContain("width=%2728%27%20height=%2728%27");
    expect(uriOf(hover)).toContain("width=%2732%27%20height=%2732%27");
  });

  it("has hotspots and fallbacks", () => {
    expect(def).toMatch(/\)\s+14 2,\s*auto$/);
    expect(hover).toMatch(/\)\s+16 2,\s*pointer$/);
  });

  it("puts the rules inside the media query", () => {
    expect(css.indexOf("@media (hover: hover) and (pointer: fine)")).toBeGreaterThan(-1);
    expect(media).toContain("html {");
    expect(media).toContain("cursor: var(--cursor-ghost);");
    expect(media).toContain("cursor: var(--cursor-ghost-hover);");
    // Nothing outside the media query sets cursor to a ghost.
    const before = css.slice(0, css.indexOf("@media (hover: hover) and (pointer: fine)"));
    expect(before).not.toMatch(/cursor:\s*var\(/);
  });

  it("excludes textarea and contenteditable from the clickable rule", () => {
    const line = media.split("\n").find((l) => l.includes(".cursor-pointer"))!;
    expect(line).toContain(":not(:disabled");
    expect(line).toContain("textarea");
    expect(line).toContain("[contenteditable]");
  });

  it("has a text cursor rule and a disabled rule", () => {
    expect(media).toContain("cursor: text;");
    expect(media).toMatch(/:is\(:disabled, \[aria-disabled="true"\]\)[^{]*\{\s*cursor: auto;/);
  });

  it("uses no url() that points at a file", () => {
    const urls = [...css.matchAll(/url\(\s*["']?([^"')]*)/g)].map((m) => m[1]);
    expect(urls.length).toBe(2);
    for (const u of urls) expect(u.startsWith("data:")).toBe(true);
  });
});
