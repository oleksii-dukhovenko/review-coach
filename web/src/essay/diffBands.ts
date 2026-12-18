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

// - Synced scroll: each side packs its own lines with no blank rows, then slides down
//   so the lines at the reading line face each other, as in JetBrains' diff viewer.

/** A run of unchanged or changed rows: its height in the aligned layout, and on each side. */
export type SyncBlock = { height: number; left: number; right: number };

export type SideShift = { left: number; right: number };

function shiftsAt(blocks: SyncBlock[], at: number): SideShift {
  let top = 0;
  let left = 0;
  let right = 0;
  for (const block of blocks) {
    if (at <= top + block.height) {
      // - As in JetBrains: both sides move line for line until the shorter one runs out, then it holds still.
      const into = Math.max(0, at - top);
      return { left: at - left - Math.min(into, block.left), right: at - right - Math.min(into, block.right) };
    }
    top += block.height;
    left += block.left;
    right += block.right;
  }
  return { left: top - left, right: top - right };
}

/** How far each packed side sits below the top when the reading line is `at` px into the aligned layout. */
export function sideShifts(blocks: SyncBlock[], at: number): SideShift {
  const shift = shiftsAt(blocks, at);
  // - A side with no lines here has nothing to slide: its insertion point stays at the top.
  return {
    left: blocks.some((block) => block.left) ? shift.left : 0,
    right: blocks.some((block) => block.right) ? shift.right : 0,
  };
}

/** A band from lines on the left to lines on the right, which may sit at different heights. */
export function sidesBandPath(leftTop: number, leftBottom: number, rightTop: number, rightBottom: number): string {
  return `M 0 ${leftTop} C 44 ${leftTop} 56 ${rightTop} 100 ${rightTop} V ${rightBottom} C 56 ${rightBottom} 44 ${leftBottom} 0 ${leftBottom} Z`;
}
