import { describe, expect, it } from "vitest";

import { handOffStepIndexes, layOutParts } from "../web/src/partsLayout.ts";

function centerOf(lane: number, laneCount: number, columns: number) {
  return layOutParts(laneCount, [0], columns).boxes[lane].center;
}

describe("layOutParts", () => {
  it("snakes four parts: left to right, then back right to left", () => {
    const [first, second, third, fourth] = [0, 1, 2, 3].map((lane) => centerOf(lane, 4, 2));
    expect(second.y).toBe(first.y);
    expect(second.x).toBeGreaterThan(first.x);
    expect(third.x).toBe(second.x);
    expect(fourth.x).toBe(first.x);
    expect(third.y).toBeGreaterThan(second.y);
  });

  it("stacks every part in one column when narrow", () => {
    const xs = [0, 1, 2].map((lane) => centerOf(lane, 3, 1).x);
    expect(new Set(xs).size).toBe(1);
  });

  it("draws no arrow while the same part carries on", () => {
    const layout = layOutParts(2, [0, 1, 1, 0], 2);
    expect(layout.arrows.map((arrow) => arrow.stepIndex)).toEqual([0, 2]);
  });

  it("keeps an arrow and its way back on separate lines", () => {
    const [there, back] = layOutParts(2, [0, 1, 0], 2).arrows;
    expect(there.from.y).not.toBe(back.to.y);
  });

  it("bends an arrow round a part that stands in its way", () => {
    const [arrow] = layOutParts(3, [0, 2], 1).arrows;
    const straightMiddleX = (arrow.from.x + arrow.to.x) / 2;
    expect(Math.abs(arrow.control.x - straightMiddleX)).toBeGreaterThan(50);
  });

  it("fits bent arrows inside the drawing", () => {
    const layout = layOutParts(3, [0, 2], 1);
    const [arrow] = layout.arrows;
    expect(arrow.control.x).toBeGreaterThanOrEqual(layout.viewBox.x);
    expect(arrow.control.x).toBeLessThanOrEqual(layout.viewBox.x + layout.viewBox.width);
  });
});

describe("handOffStepIndexes", () => {
  it("lists only the steps that hand over to a different part", () => {
    expect(handOffStepIndexes([0, 0, 1, 2, 2])).toEqual([1, 2]);
  });
});
