export type DuplicateCheckLine = { productId?: string; name: string; unit: string };

/**
 * Lines count as the same item when they share the product and the unit (a roll and a carton of
 * one product are different items). Lines typed by hand are compared by name and unit.
 */
function keyOf(l: DuplicateCheckLine): string | null {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  if (l.productId) return JSON.stringify(["product", l.productId, norm(l.unit)]);
  return norm(l.name) ? JSON.stringify(["custom", norm(l.name), norm(l.unit)]) : null;
}

/** For each line, the 1-based numbers of the other lines with the same item (empty = not repeated). */
export function findDuplicateLines(lines: DuplicateCheckLine[]): number[][] {
  const keys = lines.map(keyOf);
  return keys.map((k, i) => (k === null ? [] : keys.flatMap((other, j) => (j !== i && other === k ? [j + 1] : []))));
}
