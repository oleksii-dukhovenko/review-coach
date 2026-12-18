import { useState } from "react";

import type { DiffFile, PrRoute, Walkthrough } from "../api.ts";
import { actorOf, handOffOf, lanesOf, stepChange, type FlowStep, type StepChange } from "../flowLanes.ts";
import type { EssayStep } from "../essay/model.ts";
import { showsLine } from "../essay/storySteps.ts";
import { Icon } from "./Icon.tsx";
import { OpenInEditor } from "./OpenInEditor.tsx";
import { handOffLetters, PartsDiagram } from "./PartsDiagram.tsx";

type OpenLine = (file: string, line: number, side: "LEFT" | "RIGHT") => void;

export type RunStory = { moment: string; flow: FlowStep[] };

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

function laneClass(laneIndex: number): string {
  return `lane-${laneIndex % LANE_COLOUR_COUNT}`;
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

function HandOff({ step, next, stepIndex, letter }: {
  step: FlowStep; next: FlowStep; stepIndex: number; letter?: string;
}) {
  const value = handOffOf(step);
  if (!value && !letter && !step.sendsExplained) return null;
  return (
    <div className="run-transfer" id={handOffId(stepIndex)} tabIndex={-1}>
      {letter ? <span className="run-letter">{letter}</span> : <Icon name="arrowDown" size={15} />}
      <p>
        {value ? <>Passes on <strong>{value}</strong></> : letter ? "Hands over" : null}
        {letter ? <> to <strong>{actorOf(next)}</strong></> : null}
        {letter || value ? ". " : null}
        {step.sendsExplained}
      </p>
    </div>
  );
}

export function openingAction(story: RunStory, files: DiffFile[], moments: EssayStep[]): string {
  const entry = story.flow.find((step) => stepChange(step, files) === "changed");
  if (!entry) return story.moment;
  const matches = moments.filter((moment) => moment.action && moment.changes.some((change) =>
    showsLine(change, entry.file, { side: "RIGHT", line: entry.line })));
  return matches.length === 1 ? matches[0].action : story.moment;
}

type RunProps = { route: PrRoute; story: RunStory; files: DiffFile[]; onOpenLine: OpenLine };
type RowProps = Omit<RunProps, "files"> & { stepIndex: number; lane: number; change: StepChange; letter?: string };

function StoryRow({ route, story, onOpenLine, stepIndex, lane, change, letter }: RowProps) {
  const step = story.flow[stepIndex];
  const next = story.flow[stepIndex + 1];
  const location = `${step.file.split("/").at(-1)}:${step.line}`;
  return (
    <li className={`run-entry ${laneClass(lane)}`} id={stepCardId(stepIndex)} tabIndex={-1}>
      <span className="run-number" aria-hidden="true">{stepIndex + 1}</span>
      <div className="run-content">
        <p className="run-sentence">{storyLineOf(step)}</p>
        <div className="run-heading">
          <strong>{actorOf(step)}</strong>
          {CHANGE_LABEL[change] ? <span className={`run-change change-${change}`}>{CHANGE_LABEL[change]}</span> : null}
        </div>
        <div className="run-source">
          <button title={`See ${step.file}:${step.line} here`} onClick={() => onOpenLine(step.file, step.line, "RIGHT")}>
            {location} <Icon name="arrowUpRight" size={13} />
          </button>
          <OpenInEditor route={route} file={step.file} line={step.line} className="run-editor" />
        </div>
        {next ? <HandOff step={step} next={next} stepIndex={stepIndex} letter={letter} /> : null}
      </div>
    </li>
  );
}

function StoryRun(props: RunProps & { opening: string }) {
  const { story, files } = props;
  const lanes = lanesOf(story.flow);
  const stepLanes = story.flow.map((step) => lanes.indexOf(actorOf(step)));
  const changes = story.flow.map((step) => stepChange(step, files));
  const letters = handOffLetters(stepLanes);
  return (
    <>
      <h3 className="flow-moment">{props.opening}</h3>
      <ol className="story-run">
        {story.flow.map((_step, index) => (
          <StoryRow key={index} route={props.route} story={story} onOpenLine={props.onOpenLine}
            stepIndex={index} lane={stepLanes[index]} change={changes[index]} letter={letters.get(index)} />
        ))}
      </ol>
      <PartsDiagram lanes={lanes} stepLanes={stepLanes} changes={changes}
        onJumpToStep={(stepIndex) => jumpTo(stepCardId(stepIndex))} onJumpToHandOff={(stepIndex) => jumpTo(handOffId(stepIndex))} />
      <p className="small muted parts-key">Yellow boxes: this PR changes their code. Click a box or a letter to jump to it.</p>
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

type StoryMapProps = { moments: EssayStep[]; route: PrRoute; walkthrough: Walkthrough; files: DiffFile[]; onOpenLine: OpenLine };

/**
 * How it runs, drawn: who does what, in order.
 * - Several separate changes show one story at a time.
 */
export function StoryMap({ route, walkthrough, files, onOpenLine, moments }: StoryMapProps) {
  const [pickedIndex, setPickedIndex] = useState(0);
  const stories = storiesOf(walkthrough);
  const story = stories[pickedIndex] ?? stories[0];
  if (!story) return null;
  const hasSeveralStories = stories.length > 1;
  const opening = hasSeveralStories ? story.moment : openingAction(story, files, moments);
  return (
    <section id="how-it-runs" className="lede-card story-map">
      <h2>How it runs</h2>
      {hasSeveralStories ? <p className="small muted">This PR does {stories.length} separate things. Pick one to follow.</p> : null}
      {hasSeveralStories ? <StoryPicker stories={stories} pickedIndex={pickedIndex} onPick={setPickedIndex} /> : null}
      <StoryRun opening={opening || walkthrough.story.tldr} route={route} story={story} files={files} onOpenLine={onOpenLine} />
    </section>
  );
}
