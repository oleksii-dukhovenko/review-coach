import { useState } from "react";

import type { DiffFile, PrRoute, Walkthrough } from "../api.ts";
import { actorOf, handOffOf, lanesOf, stepChange, type FlowStep, type StepChange } from "../flowLanes.ts";
import { Icon } from "./Icon.tsx";
import { OpenInNeovim } from "./OpenInNeovim.tsx";
import { handOffLetters, PartsDiagram } from "./PartsDiagram.tsx";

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

type CardProps = { route: PrRoute; step: FlowStep; stepIndex: number; lane: number; change: StepChange; onOpenLine: OpenLine };

function StepCard({ route, step, stepIndex, lane, change, onOpenLine }: CardProps) {
  const fileName = step.file.split("/").at(-1);
  return (
    <div id={stepCardId(stepIndex)} tabIndex={-1} className={`story-card ${laneClass(lane)}`}>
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

function stepCardId(stepIndex: number): string {
  return `run-step-${stepIndex}`;
}

function handOffId(stepIndex: number): string {
  return `run-hand-off-${stepIndex}`;
}

function jumpTo(elementId: string): void {
  const element = document.getElementById(elementId);
  element?.scrollIntoView({ behavior: "smooth", block: "center" });
  element?.focus({ preventScroll: true });
}

/**
 * What gets passed, what it is, and where it comes from.
 * - Older walkthroughs have only the short name.
 */
function HandOffWords({ step, letter }: { step: FlowStep; letter: string | undefined }) {
  const handOff = handOffOf(step);
  const explanation = step.sendsExplained ? ` ${step.sendsExplained}` : "";
  return (
    <>
      {letter ? <span className="hand-off-letter">{letter}</span> : null}
      {handOff ? <span>Passes on <strong>{handOff}</strong>.{explanation}</span> : <span>Hands over to the next part.</span>}
    </>
  );
}

/** The hand-off between two step cards. */
function HandOff({ step, stepIndex, letter }: { step: FlowStep; stepIndex: number; letter: string | undefined }) {
  if (!handOffOf(step)) return null;
  return (
    <p id={handOffId(stepIndex)} tabIndex={-1} className="story-hand-off small">
      <Icon name="arrowDown" size={13} /> <HandOffWords step={step} letter={letter} />
    </p>
  );
}

type HandOffListProps = { story: RunStory; letters: Map<number, string> };

/** Each lettered arrow in the diagram, in words. */
function HandOffList({ story, letters }: HandOffListProps) {
  const arrowed = [...letters.entries()];
  if (arrowed.length === 0) return null;
  return (
    <div className="hand-off-list">
      <h3>What gets passed along</h3>
      <ul>
        {arrowed.map(([stepIndex, letter]) => {
          const step = story.flow[stepIndex];
          return (
            <li key={stepIndex}>
              <div className="hand-off-route small muted">{actorOf(step)} to {actorOf(story.flow[stepIndex + 1])}</div>
              <div className="hand-off-words"><HandOffWords step={step} letter={letter} /></div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type RunProps = { route: PrRoute; story: RunStory; files: DiffFile[]; onOpenLine: OpenLine };

type RowProps = RunProps & { lanes: string[]; stepIndex: number; letters: Map<number, string> };

/** One step: its dot on the rail, its card beside it. */
function StoryRow({ route, story, files, onOpenLine, lanes, stepIndex, letters }: RowProps) {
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
        <StepCard route={route} step={step} stepIndex={stepIndex} lane={laneOf(step)} change={change} onOpenLine={onOpenLine} />
        {isLast ? null : <HandOff step={step} stepIndex={stepIndex} letter={letters.get(stepIndex)} />}
      </div>
    </li>
  );
}

/** One story: the parts diagram, what gets passed, then each step. */
function StoryRun(props: RunProps) {
  const { story, files } = props;
  const lanes = lanesOf(story.flow);
  const stepLanes = story.flow.map((step) => lanes.indexOf(actorOf(step)));
  const changes = story.flow.map((step) => stepChange(step, files));
  const letters = handOffLetters(stepLanes);
  return (
    <>
      {story.moment ? <p className="flow-moment">{story.moment}:</p> : null}
      <PartsDiagram lanes={lanes} stepLanes={stepLanes} changes={changes}
        onJumpToStep={(stepIndex) => jumpTo(stepCardId(stepIndex))} onJumpToHandOff={(stepIndex) => jumpTo(handOffId(stepIndex))} />
      <p className="small muted parts-key">Yellow boxes: this PR changes their code. Click a box or a letter to jump to it.</p>
      <HandOffList story={story} letters={letters} />
      <h3 className="story-steps-heading">Step by step</h3>
      <ol className="story-run">
        {story.flow.map((_step, stepIndex) => <StoryRow key={stepIndex} {...props} lanes={lanes} stepIndex={stepIndex} letters={letters} />)}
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
