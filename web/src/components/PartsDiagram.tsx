import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";

import type { StepChange } from "../flowLanes.ts";
import { BADGE_RADIUS, BOX_HEIGHT, BOX_WIDTH, handOffStepIndexes, layOutParts, type HandOffArrow, type PartBox } from "../partsLayout.ts";

// - Below this width the boxes stack in one column.
const NARROW_WIDTH = 460;
// - Characters per line of a box's name.
const NAME_LINE_LENGTH = 18;
const LANE_COLOUR_COUNT = 5;

type Jump = (stepIndex: number) => void;

/** One letter per arrow, in step order: A, B, C. */
export function handOffLetter(arrowIndex: number): string {
  return String.fromCharCode("A".charCodeAt(0) + arrowIndex);
}

/** Each arrowed step's letter, by step index. */
export function handOffLetters(stepLanes: number[]): Map<number, string> {
  return new Map(handOffStepIndexes(stepLanes).map((stepIndex, arrowIndex) => [stepIndex, handOffLetter(arrowIndex)]));
}

/** Up to two lines of a name, cut at word breaks. */
function nameLines(name: string): string[] {
  const lines: string[] = [];
  for (const word of name.split(/\s+/)) {
    const last = lines.at(-1);
    const fitsOnLast = last !== undefined && `${last} ${word}`.length <= NAME_LINE_LENGTH;
    if (fitsOnLast) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.slice(0, 2);
}

function stepNumbersOf(lane: number, stepLanes: number[]): number[] {
  return stepLanes.flatMap((stepLane, stepIndex) => (stepLane === lane ? [stepIndex + 1] : []));
}

function stepsLabel(numbers: number[]): string {
  return numbers.length === 1 ? `step ${numbers[0]}` : `steps ${numbers.join(", ")}`;
}

function useIsNarrow(container: RefObject<HTMLDivElement | null>): boolean {
  const [isNarrow, setIsNarrow] = useState(false);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = () => setIsNarrow(element.clientWidth < NARROW_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return isNarrow;
}

/** Enter or Space acts like a click. */
function pressKeys(action: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    action();
  };
}

type BoxProps = { box: PartBox; name: string; stepNumbers: number[]; isChanged: boolean; onJump: Jump };

function Box({ box, name, stepNumbers, isChanged, onJump }: BoxProps) {
  const left = box.center.x - BOX_WIDTH / 2;
  const top = box.center.y - BOX_HEIGHT / 2;
  const lines = nameLines(name);
  const jump = () => onJump(stepNumbers[0] - 1);
  const firstLineY = box.center.y - (lines.length - 1) * 8 - 6;
  return (
    <g className={`parts-box lane-${box.lane % LANE_COLOUR_COUNT} ${isChanged ? "is-changed" : ""}`} role="button" tabIndex={0}
      aria-label={`${name}, ${stepsLabel(stepNumbers)}${isChanged ? ", changed by this PR" : ""}`} onClick={jump} onKeyDown={pressKeys(jump)}>
      <rect x={left} y={top} width={BOX_WIDTH} height={BOX_HEIGHT} rx={10} />
      {lines.map((line, lineIndex) => (
        <text key={lineIndex} className="parts-box-name" x={box.center.x} y={firstLineY + lineIndex * 16} textAnchor="middle">{line}</text>
      ))}
      <text className="parts-box-steps" x={box.center.x} y={top + BOX_HEIGHT - 10} textAnchor="middle">{stepsLabel(stepNumbers)}</text>
    </g>
  );
}

function Arrow({ arrow, letter, markerId, onJump }: { arrow: HandOffArrow; letter: string; markerId: string; onJump: Jump }) {
  const path = `M ${arrow.from.x} ${arrow.from.y} Q ${arrow.control.x} ${arrow.control.y} ${arrow.to.x} ${arrow.to.y}`;
  const jump = () => onJump(arrow.stepIndex);
  return (
    <g className="parts-arrow" role="button" tabIndex={0} aria-label={`Hand-off ${letter}`} onClick={jump} onKeyDown={pressKeys(jump)}>
      <path d={path} markerEnd={`url(#${markerId})`} />
      <circle cx={arrow.labelAt.x} cy={arrow.labelAt.y} r={BADGE_RADIUS} />
      <text x={arrow.labelAt.x} y={arrow.labelAt.y + 4} textAnchor="middle">{letter}</text>
    </g>
  );
}

// - stepLanes: each step's part, as an index into lanes.
type DiagramProps = { lanes: string[]; stepLanes: number[]; changes: StepChange[]; onJumpToStep: Jump; onJumpToHandOff: Jump };

/**
 * One box per part of the system, one lettered arrow per hand-off.
 * - Clicking a box or arrow jumps to its step.
 */
export function PartsDiagram({ lanes, stepLanes, changes, onJumpToStep, onJumpToHandOff }: DiagramProps) {
  const container = useRef<HTMLDivElement>(null);
  const markerId = useId();
  const isNarrow = useIsNarrow(container);
  const layout = layOutParts(lanes.length, stepLanes, isNarrow ? 1 : 2);
  const isLaneChanged = (lane: number) => changes.some((change, stepIndex) => stepLanes[stepIndex] === lane && change === "changed");
  const { x, y, width, height } = layout.viewBox;
  return (
    <div className="parts-diagram" ref={container}>
      <svg viewBox={`${x} ${y} ${width} ${height}`} style={{ maxWidth: width }} role="group" aria-label="Parts of the system and what they pass">
        <defs>
          <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" />
          </marker>
        </defs>
        {layout.arrows.map((arrow, arrowIndex) => (
          <Arrow key={arrow.stepIndex} arrow={arrow} letter={handOffLetter(arrowIndex)} markerId={markerId} onJump={onJumpToHandOff} />
        ))}
        {layout.boxes.map((box) => (
          <Box key={box.lane} box={box} name={lanes[box.lane]} stepNumbers={stepNumbersOf(box.lane, stepLanes)}
            isChanged={isLaneChanged(box.lane)} onJump={onJumpToStep} />
        ))}
      </svg>
    </div>
  );
}
