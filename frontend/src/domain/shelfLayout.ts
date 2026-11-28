/**
 * Split tapes into shelf rows (planks), in input order, filling each plank before the next.
 * A perPlank below 1 (or not a finite number) is treated as 1. Pure: no I/O.
 */
export function layoutShelf<T>(tapes: readonly T[], perPlank: number): T[][] {
  const n = Number.isFinite(perPlank) ? Math.max(1, Math.floor(perPlank)) : 1;
  const rows: T[][] = [];
  for (let i = 0; i < tapes.length; i += n) rows.push(tapes.slice(i, i + n));
  return rows;
}

/** Tapes per plank for a container width in px: about 2 on phones, 3-4 on tablets, 5-6 on desktop. */
export function perPlankForWidth(widthPx: number): number {
  if (widthPx < 480) return 2;
  if (widthPx < 640) return 3;
  if (widthPx < 900) return 4;
  if (widthPx < 1100) return 5;
  return 6;
}
