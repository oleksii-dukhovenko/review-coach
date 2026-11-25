import { useState } from "react";

import type { DiffFile, PrRoute, Walkthrough } from "../api.ts";
import { actorOf, handOffOf, lanesOf, stepChange, type FlowStep, type StepChange } from "../flowLanes.ts";
import { Icon } from "./Icon.tsx";
import { OpenInNeovim } from "./OpenInNeovim.tsx";

type OpenLine = (file: string, line: number, side: "LEFT" | "RIGHT") => void;

export type RunStory = { moment: string; flow: FlowStep[] };

// - Space between two lanes on the rail, in pixels.
const LANE_GAP = 20;
// - Where the step's dot sits, from the top of its row.
const DOT_CENTER_Y = 14;
// - Lanes past this many reuse the colours from the start.
const LANE_COLOUR_COUNT = 5;

const CHANGE_LABEL: Record<StepChange, string> = {
  changed: "Changed by this PR",
  "same-file": "In a changed file",
  existing: "",
};

/**
 * The main story, then any other stories.
 * - Older walkthroughs have only the main one.
 */
export function storiesOf(walkthrough: Walkthrough): RunStory[] {
  const main = { moment: walkthrough.story.moment, flow: walkthrough.flow };
  const stories = [main, ...(walkthrough.moreStories ?? [])];
  return stories.filter((story) => story.flow.length > 0);
}

// - Older flows have no plain sentence.
function storyLineOf(step: FlowStep): string {
  return step.inPlainWords || `${actorOf(step)}: ${step.label}. ${step.explanation}`;
}

function laneX(laneIndex: number): number {
  return LANE_GAP / 2 + laneIndex * LANE_GAP;
}

function laneClass(laneIndex: number): string {
  return `lane-${laneIndex % LANE_COLOUR_COUNT}`;
}

/** Curve from the last step's lane into this dot. */
function bendFrom(previousLane: number, lane: number): string {
  const startX = laneX(previousLane);
  const endX = laneX(lane);
  const middleY = DOT_CENTER_Y / 2;
  return `M ${startX} 0 C ${startX} ${middleY}, ${endX} ${middleY}, ${endX} ${DOT_CENTER_Y}`;
}

type RailProps = { laneCount: number; lane: number; previousLane: number | undefined; isLast: boolean; number: number; change: StepChange };

/**
 * One row of the rail.
 * - A faint line per part of the system.
 * - A thread joins each dot to the next.
 */
function Rail({ laneCount, lane, previousLane, isLast, number, change }: RailProps) {
  const width = laneCount * LANE_GAP;
  return (
    <div className="story-rail" style={{ width }} aria-hidden="true">
      {Array.from({ length: laneCount }, (_unused, laneIndex) => (
        <span key={laneIndex} className={`rail-lane ${laneClass(laneIndex)}`} style={{ left: laneX(laneIndex) }} />
      ))}
      {previousLane === undefined ? null : (
        <svg className="rail-bend" width={width} height={DOT_CENTER_Y}><path d={bendFrom(previousLane, lane)} /></svg>
      )}
      {isLast ? null : <span className="rail-thread" style={{ left: laneX(lane), top: DOT_CENTER_Y }} />}
      <span className={`rail-dot ${laneClass(lane)} change-${change}`} style={{ left: laneX(lane), top: DOT_CENTER_Y }}>{number}</span>
    </div>
  );
}

type CardProps = { route: PrRoute; step: FlowStep; lane: number; change: StepChange; onOpenLine: OpenLine };

function StepCard({ route, step, lane, change, onOpenLine }: CardProps) {
  const fileName = step.file.split("/").at(-1);
  return (
    <div className={`story-card ${laneClass(lane)}`}>
      <div className="story-card-head">
        <span className="story-actor">{actorOf(step)}</span>
        {CHANGE_LABEL[change] ? <span className={`chip step-change change-${change}`}>{CHANGE_LABEL[change]}</span> : null}
      </div>
      <p className="story-sentence">{storyLineOf(step)}</p>
      <div className="story-card-code">
        <span className="mono small muted" title={step.file}>{fileName}:{step.line}</span>
        <OpenInNeovim route={route} file={step.file} line={step.line} label="Open in Neovim" />
        <button className="link-button small" onClick={() => onOpenLine(step.file, step.line, "RIGHT")}>See it here</button>
      </div>
    </div>
  );
}

/** What one step passes to the next. */
function HandOff({ step }: { step: FlowStep }) {
  const handOff = handOffOf(step);
  if (!handOff) return null;
  return <p className="story-hand-off small muted"><Icon name="arrowDown" size={13} /> passes on: {handOff}</p>;
}

/** Each part of the system, in its lane colour. */
function WhoTakesPart({ lanes }: { lanes: string[] }) {
  return (
    <div className="story-cast small">
      <span className="muted">Who takes part:</span>
      {lanes.map((lane, laneIndex) => <span key={lane} className={`story-cast-name ${laneClass(laneIndex)}`}>{lane}</span>)}
    </div>
  );
}

type RunProps = { route: PrRoute; story: RunStory; files: DiffFile[]; onOpenLine: OpenLine };

type RowProps = RunProps & { lanes: string[]; stepIndex: number };

/** One step: its dot on the rail, its card beside it. */
function StoryRow({ route, story, files, onOpenLine, lanes, stepIndex }: RowProps) {
  const laneOf = (step: FlowStep) => lanes.indexOf(actorOf(step));
  const step = story.flow[stepIndex];
  const previousStep = story.flow[stepIndex - 1];
  const isLast = stepIndex === story.flow.length - 1;
  const change = stepChange(step, files);
  return (
    <li className="story-row">
      <Rail laneCount={lanes.length} lane={laneOf(step)} previousLane={previousStep ? laneOf(previousStep) : undefined}
        isLast={isLast} number={stepIndex + 1} change={change} />
      <div className="story-step">
        <StepCard route={route} step={step} lane={laneOf(step)} change={change} onOpenLine={onOpenLine} />
        {isLast ? null : <HandOff step={step} />}
      </div>
    </li>
  );
}

/** One story, drawn top to bottom. */
function StoryRun(props: RunProps) {
  const { story } = props;
  const lanes = lanesOf(story.flow);
  return (
    <>
      {story.moment ? <p className="flow-moment">{story.moment}:</p> : null}
      <WhoTakesPart lanes={lanes} />
      <ol className="story-run">
        {story.flow.map((_step, stepIndex) => <StoryRow key={stepIndex} {...props} lanes={lanes} stepIndex={stepIndex} />)}
      </ol>
    </>
  );
}

type PickerProps = { stories: RunStory[]; pickedIndex: number; onPick: (storyIndex: number) => void };

/** One button per story, named by the moment it starts. */
function StoryPicker({ stories, pickedIndex, onPick }: PickerProps) {
  return (
    <div className="story-picker" role="group" aria-label="Stories in this PR">
      {stories.map((story, storyIndex) => (
        <button key={storyIndex} className={`story-pick ${storyIndex === pickedIndex ? "is-picked" : ""}`}
          aria-pressed={storyIndex === pickedIndex} onClick={() => onPick(storyIndex)}>
          <span className="story-pick-number">{storyIndex + 1}</span> {story.moment || `Story ${storyIndex + 1}`}
        </button>
      ))}
    </div>
  );
}

type StoryMapProps = { route: PrRoute; walkthrough: Walkthrough; files: DiffFile[]; onOpenLine: OpenLine };

/**
 * How it runs, drawn: who does what, in order.
 * - Several separate changes show one story at a time.
 */
export function StoryMap({ route, walkthrough, files, onOpenLine }: StoryMapProps) {
  const [pickedIndex, setPickedIndex] = useState(0);
  const stories = storiesOf(walkthrough);
  const story = stories[pickedIndex] ?? stories[0];
  if (!story) return null;
  const hasSeveralStories = stories.length > 1;
  return (
    <section id="how-it-runs" className="lede-card story-map">
      <h2>How it runs</h2>
      {hasSeveralStories ? <p className="small muted">This PR does {stories.length} separate things. Pick one to follow.</p> : null}
      {hasSeveralStories ? <StoryPicker stories={stories} pickedIndex={pickedIndex} onPick={setPickedIndex} /> : null}
      <StoryRun route={route} story={story} files={files} onOpenLine={onOpenLine} />
    </section>
  );
}
