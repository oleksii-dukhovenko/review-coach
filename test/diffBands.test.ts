import { expect, it } from "vitest";
import { bandPath, mergeBands } from "../web/src/essay/diffBands.ts";

it("joins adjacent insertions and deletions at their opposite points", () => {
  const bands = mergeBands([
    { top: 12, left: 0, right: 22 }, { top: 34, left: 0, right: 44 },
    { top: 78, left: 22, right: 0 }, { top: 100, left: 22, right: 0 },
  ]);
  expect(bands).toEqual([{ top: 12, left: 0, right: 66 }, { top: 78, left: 44, right: 0 }]);
  expect(bandPath(bands[0])).toBe("M 0 0 H 100 V 66 C 56 66 44 0 0 0 Z");
  expect(bandPath(bands[1])).toBe("M 0 0 H 100 V 0 C 56 0 44 44 0 44 Z");
});

it("follows wrapped lines and breaks at inline comments and folds", () => {
  expect(mergeBands([
    { top: 0, left: 23, right: 23 }, { top: 23, left: 46, right: 23 },
    { top: 69, left: 23, right: 23 }, { top: 240, left: 23, right: 23 },
  ])).toEqual([
    { top: 0, left: 69, right: 46 }, { top: 69, left: 23, right: 23 }, { top: 240, left: 23, right: 23 },
  ]);
});
