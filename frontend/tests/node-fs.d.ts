/** Only what the stylesheet test needs, so @types/node is not required. */
declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf-8"): string;
}
