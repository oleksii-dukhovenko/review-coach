// - Where each part's box and each hand-off arrow sit in the parts diagram.

export const BOX_WIDTH = 176;
export const BOX_HEIGHT = 64;
const COLUMN_STEP = 276;
const ROW_STEP = 144;
const PADDING = 16;
// - Keeps arrow tips off the box edge.
const ARROW_GAP = 6;
// - Sideways shift so A to B and B to A never share a line.
const LANE_SHIFT = 13;
// - Extra sideways shift for each repeat of the same arrow.
const REPEAT_SHIFT = 18;
// - Clear space between a bowed curve and the box it goes round.
const BOW_CLEARANCE = 18;
// - Radius of the number badge on each arrow.
export const BADGE_RADIUS = 11;

export type Point = { x: number; y: number };

export type PartBox = { lane: number; center: Point };

export type HandOffArrow = {
  // - The step that passes something on, 0-based.
  stepIndex: number;
  from: Point;
  to: Point;
  // - Bend point; equal to the midpoint for a straight arrow.
  control: Point;
  // - Where the arrow's number badge sits.
  labelAt: Point;
};

// - The drawing's visible area, in SVG units.
export type ViewBox = { x: number; y: number; width: number; height: number };

export type PartsLayout = { viewBox: ViewBox; boxes: PartBox[]; arrows: HandOffArrow[] };

/** Row and column of a box; rows run left-right, then right-left. */
function cellOf(lane: number, columns: number): { row: number; column: number } {
  const row = Math.floor(lane / columns);
  const place = lane % columns;
  const isLeftToRight = row % 2 === 0;
  return { row, column: isLeftToRight ? place : columns - 1 - place };
}

function boxCenter(lane: number, columns: number): Point {
  const { row, column } = cellOf(lane, columns);
  return { x: PADDING + column * COLUMN_STEP + BOX_WIDTH / 2, y: PADDING + row * ROW_STEP + BOX_HEIGHT / 2 };
}

/** Where the line from a box's center towards `toward` leaves the box. */
function edgePoint(center: Point, toward: Point): Point {
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const halfWidth = BOX_WIDTH / 2 + ARROW_GAP;
  const halfHeight = BOX_HEIGHT / 2 + ARROW_GAP;
  const scale = 1 / Math.max(Math.abs(dx) / halfWidth, Math.abs(dy) / halfHeight);
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

function midpoint(start: Point, end: Point): Point {
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
}

/** A unit vector at right angles to the line, on its left. */
function sideways(start: Point, end: Point): Point {
  const length = Math.hypot(end.x - start.x, end.y - start.y) || 1;
  return { x: (start.y - end.y) / length, y: (end.x - start.x) / length };
}

function shifted(point: Point, direction: Point, distance: number): Point {
  return { x: point.x + direction.x * distance, y: point.y + direction.y * distance };
}

function isInsideBox(point: Point, box: Point): boolean {
  return Math.abs(point.x - box.x) < BOX_WIDTH / 2 && Math.abs(point.y - box.y) < BOX_HEIGHT / 2;
}

/** True when a straight line between two boxes runs through a third. */
function crossesOtherBox(start: Point, end: Point, others: Point[]): boolean {
  const samples = [0.25, 0.5, 0.75].map((fraction) => ({ x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction }));
  return others.some((box) => samples.some((sample) => isInsideBox(sample, box)));
}

/**
 * How far to put the bend so the curve clears a box.
 * - A curve's middle sits halfway to its bend.
 */
function bowFor(side: Point): number {
  const boxReach = Math.abs(side.x) * (BOX_WIDTH / 2) + Math.abs(side.y) * (BOX_HEIGHT / 2);
  return 2 * (boxReach + BOW_CLEARANCE);
}

type ArrowInput = { stepIndex: number; fromLane: number; toLane: number; repeat: number };

function arrowBetween(input: ArrowInput, centers: Point[]): HandOffArrow {
  const fromCenter = centers[input.fromLane];
  const toCenter = centers[input.toLane];
  const others = centers.filter((_center, lane) => lane !== input.fromLane && lane !== input.toLane);
  const side = sideways(fromCenter, toCenter);
  const shift = LANE_SHIFT + input.repeat * REPEAT_SHIFT;
  const needsBow = crossesOtherBox(fromCenter, toCenter, others);
  const control = shifted(midpoint(fromCenter, toCenter), side, needsBow ? bowFor(side) : shift);
  const from = shifted(edgePoint(fromCenter, needsBow ? control : toCenter), side, needsBow ? 0 : shift);
  const to = shifted(edgePoint(toCenter, needsBow ? control : fromCenter), side, needsBow ? 0 : shift);
  const labelAt = needsBow ? midpoint(midpoint(from, control), midpoint(control, to)) : midpoint(from, to);
  return { stepIndex: input.stepIndex, from, to, control: needsBow ? control : midpoint(from, to), labelAt };
}

/**
 * One arrow per step that hands over to a different part.
 * - Steps where the same part carries on get no arrow.
 */
function arrowInputs(stepLanes: number[]): ArrowInput[] {
  const seen = new Map<string, number>();
  const inputs: ArrowInput[] = [];
  stepLanes.slice(0, -1).forEach((fromLane, stepIndex) => {
    const toLane = stepLanes[stepIndex + 1];
    if (fromLane === toLane) return;
    const pair = `${fromLane}>${toLane}`;
    const repeat = seen.get(pair) ?? 0;
    seen.set(pair, repeat + 1);
    inputs.push({ stepIndex, fromLane, toLane, repeat });
  });
  return inputs;
}

/** The steps that hand over to a different part, in order; each gets an arrow. */
export function handOffStepIndexes(stepLanes: number[]): number[] {
  return arrowInputs(stepLanes).map((input) => input.stepIndex);
}

type Extent = { left: number; right: number; top: number; bottom: number };

function extentAround(center: Point, halfWidth: number, halfHeight: number): Extent {
  return { left: center.x - halfWidth, right: center.x + halfWidth, top: center.y - halfHeight, bottom: center.y + halfHeight };
}

/** Everything drawn: boxes, bends and labels, with padding. */
function viewBoxAround(centers: Point[], arrows: HandOffArrow[]): ViewBox {
  const boxExtents = centers.map((center) => extentAround(center, BOX_WIDTH / 2, BOX_HEIGHT / 2));
  const labelExtents = arrows.map((arrow) => extentAround(arrow.labelAt, BADGE_RADIUS, BADGE_RADIUS));
  const bendExtents = arrows.map((arrow) => extentAround(arrow.control, 0, 0));
  const extents = [...boxExtents, ...labelExtents, ...bendExtents];
  const left = Math.min(...extents.map((extent) => extent.left)) - PADDING;
  const top = Math.min(...extents.map((extent) => extent.top)) - PADDING;
  const right = Math.max(...extents.map((extent) => extent.right)) + PADDING;
  const bottom = Math.max(...extents.map((extent) => extent.bottom)) + PADDING;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Boxes snake across the grid in the order parts first act.
 * - stepLanes: each step's part, as a lane number.
 */
export function layOutParts(laneCount: number, stepLanes: number[], columns: number): PartsLayout {
  const usedColumns = Math.min(columns, laneCount);
  const centers = Array.from({ length: laneCount }, (_unused, lane) => boxCenter(lane, usedColumns));
  const boxes = centers.map((center, lane) => ({ lane, center }));
  const arrows = arrowInputs(stepLanes).map((input) => arrowBetween(input, centers));
  return { viewBox: viewBoxAround(centers, arrows), boxes, arrows };
}
