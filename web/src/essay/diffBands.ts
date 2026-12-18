export type Band = { top: number; left: number; right: number };

// - Zero height marks the insertion or deletion point.
export function mergeBands(rows: Band[]): Band[] {
  const bands: Band[] = [];
  for (const row of rows) {
    const last = bands.at(-1);
    const sameSides = last && Boolean(last.left) === Boolean(row.left) && Boolean(last.right) === Boolean(row.right);
    const adjacent = last && Math.abs(last.top + Math.max(last.left, last.right) - row.top) < 0.1;
    if (sameSides && adjacent && (!last.left || !last.right || last.left === last.right)) {
      last.left += row.left;
      last.right += row.right;
    } else {
      bands.push({ ...row });
    }
  }
  return bands;
}

export function bandPath({ left, right }: Band): string {
  return `M 0 0 H 100 V ${right} C 56 ${right} 44 ${left} 0 ${left} Z`;
}
