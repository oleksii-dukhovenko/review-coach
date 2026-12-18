import { useState } from "react";

import type { DiffLine, WalkthroughData } from "../api.ts";
import { spanBetween, type LineSpan } from "../../../server/anchors.ts";
import { Markdown } from "../components/basics.tsx";
import { ExplanationBox, explainPrompt, useExplainChat } from "../components/ExplainChat.tsx";
import { lineRefOf } from "../components/lineClicks.ts";
import { useActiveAnchor } from "../activeAnchor.ts";
import { focusQuietly, useKeys } from "../keys.ts";
import { AgentDeskNoteList } from "./AgentDeskNoteBlock.tsx";
import type { AgentDeskNote } from "./agentDesk.ts";
import { ChangeSteps, StepContext, type StepFocus } from "./ChangeSteps.tsx";
import { CodeFigure } from "./CodeFigure.tsx";
import { fileKeyHandlers } from "./fileKeys.ts";
import { FocusHeader } from "./FocusHeader.tsx";
import type { Change, EssayFile, EssayStep } from "./model.ts";
import { isChangeRead } from "./progress.ts";
import { focusNextOpenQuestion, QuestionBlock } from "./QuestionBlock.tsx";
import { CodeNote } from "./ReviewMargin.tsx";
import { afterRender, fileAnchorId, type EssayView, type ReviewSession } from "./session.ts";
import { SkimmedFiles } from "./SkimmedFiles.tsx";
import { changeFor, placeAfter, placeBefore, showsLine, type Place } from "./storySteps.ts";

type ChangePageProps = { session: ReviewSession; data: WalkthroughData; steps: EssayStep[]; place: Place; goTo: (view: EssayView) => void };

// - Moving between screens.

function viewAt(place: Place | undefined, otherwise: EssayView): EssayView {
  return place ? { kind: "step", ...place } : otherwise;
}

function useMoves({ session, steps, place, goTo }: ChangePageProps, focus?: StepFocus) {
  const step = steps[place.index];
  const isLastStep = place.index + 1 === steps.length;
  return {
    next: () => {
      if (focus && focus.index + 1 < focus.steps.length) return focus.select(focus.index + 1);
      session.markRead([step.changes[place.change]]);
      goTo(viewAt(placeAfter(steps, place), { kind: "finish" }));
    },
    back: () => {
      if (focus && focus.index > 0) return focus.select(focus.index - 1);
      goTo(viewAt(placeBefore(steps, place), { kind: "story" }));
    },
    finishStep: () => {
      session.markRead(step.changes);
      goTo(viewAt(isLastStep ? undefined : { index: place.index + 1, change: 0 }, { kind: "finish" }));
    },
  };
}

function nextLabel(steps: EssayStep[], place: Place): string {
  const next = placeAfter(steps, place);
  if (!next) return "Finish review";
  return next.index === place.index ? "Next" : `Next: ${steps[next.index].title}`;
}

// - Everything that led to this change.

/** The chain so far: what the person did, then each thing that happened, e.g. "Server taps Transfer Sales", "The register sends the sale". */
function StoryTrail({ step, changeIndex, onOpen }: { step: EssayStep; changeIndex: number; onOpen: (changeIndex: number) => void }) {
  if (!step.action) return null;
  const earlier = step.changes.slice(0, changeIndex);
  return (
    <ol className="story-trail" aria-label="What happened so far">
      <li className="is-action"><span className="trail-who">{step.who}</span>{step.action}</li>
      {earlier.map((change, earlierIndex) => (
        <li key={change.key}><button onClick={() => onOpen(earlierIndex)}>{change.title}</button></li>
      ))}
    </ol>
  );
}

// - The code and what hangs off it.

function ChangedFile({ session, change, file }: { session: ReviewSession; change: Change; file: EssayFile }) {
  const [hoveredNote, setHoveredNote] = useState<number | null>(null);
  const footnotes = change.footnotes.filter((footnote) => footnote.file === file.path);
  const notes = { footnotes, hovered: hoveredNote, onHover: setHoveredNote };
  return (
    <section className="essay-file" id={fileAnchorId(file.path)}>
      {file.figures.length === 0 ? <p className="muted">{file.path}: no text to show.</p> : null}
      {file.figures.map((figure) => (
        <CodeFigure key={figure.id} figure={figure} diff={file.diff!} session={session} notes={notes} showsQuestions />
      ))}
      {footnotes.length > 0 ? (
        <div className="code-notes">
          {footnotes.map((footnote) => (
            <CodeNote key={footnote.number} session={session} footnote={footnote} isHovered={hoveredNote === footnote.number} onHover={setHoveredNote} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** Agent Desk comments in this change's files whose line no screen shows. */
function notesWithoutALine(session: ReviewSession, steps: EssayStep[], change: Change): AgentDeskNote[] {
  const changes = steps.flatMap((step) => step.changes);
  return session.agentDeskNotes.filter((note) => {
    const point = { line: note.line, side: "RIGHT" as const };
    return changeFor(changes, note.path, point) === change && !showsLine(change, note.path, point);
  });
}

function ChangeCode({ session, steps, change }: { session: ReviewSession; steps: EssayStep[]; change: Change }) {
  return (
    <>
      {change.isSkim
        ? <SkimmedFiles files={change.files} session={session} />
        : change.files.map((file) => <ChangedFile key={file.path} session={session} change={change} file={file} />)}
      {change.looseQuestions.map(({ file, question }) => (
        <QuestionBlock key={question.id} session={session} file={file} question={question} onShowLines={() => session.openLine(file, question.line, question.side)} />
      ))}
      {change.isSkim ? null : <AgentDeskNoteList session={session} notes={notesWithoutALine(session, steps, change)} />}
    </>
  );
}

// - Comment and explain, for the change as a whole.

type ChangeTarget = { file: string; span: LineSpan };

/** Added lines, or deleted ones when nothing was added. */
function linesToCommentOn(lines: DiffLine[]): DiffLine[] {
  const added = lines.filter((line) => line.kind === "add");
  return added.length > 0 ? added : lines.filter((line) => line.kind === "del");
}

/** The first block's changed lines; undefined when there is no code to point at. */
function targetOf(change: Change): ChangeTarget | undefined {
  const file = change.files.find((candidate) => candidate.figures.length > 0);
  if (!file?.diff || change.isSkim) return undefined;
  const changedLines = linesToCommentOn(file.figures[0].lines);
  const first = changedLines.at(0);
  const last = changedLines.at(-1);
  if (!first || !last) return undefined;
  return { file: file.path, span: spanBetween(file.diff, lineRefOf(first), lineRefOf(last)) };
}

function showCommentBox(): void {
  const box = document.querySelector(".composer textarea");
  focusQuietly(box);
  box?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function openComment(session: ReviewSession, target: ChangeTarget | undefined): void {
  if (!target) return;
  session.setComposer({ file: target.file, ...target.span });
  afterRender(showCommentBox);
}

const NOTHING_TO_EXPLAIN: ChangeTarget = { file: "", span: { line: 1, side: "RIGHT" } };

function useExplainChange(session: ReviewSession, change: Change, target: ChangeTarget | undefined) {
  const chatKey = `change:${change.key}`;
  const chat = session.state.explainChats[chatKey];
  const { file, span } = target ?? NOTHING_TO_EXPLAIN;
  const subject = { route: session.route, file, span, topic: `this change: "${change.title}"` };
  const explainer = useExplainChat(subject, chat, (updated) => session.saveExplainChat(chatKey, updated));
  const start = () => {
    if (!explainer.isWriting) explainer.start(explainPrompt(subject.topic, change.text));
  };
  return { chat, explainer, start, isShown: chat !== undefined || explainer.isWriting || explainer.error !== null };
}

function ChangeDots({ session, step, current, onOpen }: { session: ReviewSession; step: EssayStep; current: number; onOpen: (changeIndex: number) => void }) {
  if (step.changes.length < 2) return <span />;
  return (
    <nav className="change-dots" aria-label="Changes in this part of the story">
      {step.changes.map((change, changeIndex) => (
        <button key={change.key} title={change.title} aria-label={change.title} aria-current={changeIndex === current ? "step" : undefined}
          className={isChangeRead(change, session.state) ? "is-read" : ""} onClick={() => onOpen(changeIndex)}><span /></button>
      ))}
    </nav>
  );
}

function openEditor(): void {
  const active = document.querySelector<HTMLElement>(".focus .open-in-editor.active-line");
  (active ?? document.querySelector<HTMLElement>(".focus .open-in-editor"))?.click();
}

type ChangeKeyParts = { props: ChangePageProps; change: Change; moves: ReturnType<typeof useMoves>; comment: () => void };

function useChangeKeys({ props, change, moves, comment }: ChangeKeyParts): void {
  const readingId = useActiveAnchor(change.files.map((file) => fileAnchorId(file.path)));
  useKeys("step", {
    ...fileKeyHandlers(change.files, readingId, props.session),
    next: moves.next,
    previous: moves.back,
    finishStep: moves.finishStep,
    commentOnChange: comment,
    openEditor,
    nextQuestion: () => focusNextOpenQuestion(undefined, "next"),
    previousQuestion: () => focusNextOpenQuestion(undefined, "previous"),
  });
}

/** One change on one screen: how we got here, what happens, and the code that does it. */
export function ChangePage(props: ChangePageProps) {
  const { session, data, steps, place, goTo } = props;
  const step = steps[place.index];
  const change = step.changes[place.change];
  const target = targetOf(change);
  const [index, select] = useState(0);
  const focus = change.steps ? { steps: change.steps, index: Math.min(index, change.steps.length - 1), select } : undefined;
  const moves = useMoves(props, focus);
  const label = focus && focus.index + 1 < focus.steps.length ? "Next" : nextLabel(steps, place);
  const explain = useExplainChange(session, change, target);
  const comment = () => openComment(session, target);
  const openChange = (changeIndex: number) => goTo({ kind: "step", index: step.index, change: changeIndex });
  useChangeKeys({ props, change, moves, comment });
  return (
    <div className="focus">
      <FocusHeader session={session} data={data} place={`Part ${step.index + 1} of ${steps.length}`} goTo={goTo} />
      <article className="essay-article focus-stage">
        <StoryTrail step={step} changeIndex={place.change} onOpen={openChange} />
        <h1>{change.title}</h1>
        {focus ? <ChangeSteps {...focus} /> : change.text ? <div className="focus-text"><Markdown text={change.text} /></div> : null}
        {explain.isShown ? <ExplanationBox chat={explain.chat ?? { explanation: "" }} isWriting={explain.explainer.isWriting} error={explain.explainer.error} onFollowUp={explain.explainer.followUp} /> : null}
        <StepContext.Provider value={focus}>
          <ChangeCode session={session} steps={steps} change={change} />
        </StepContext.Provider>
      </article>
      <footer className="focus-footer">
        <div className="focus-actions">
          <button className="btn btn-secondary" onClick={moves.back}>Back</button>
          {target ? <button className="btn btn-secondary" onClick={comment}>Comment</button> : null}
          {target ? <button className="btn btn-ghost" onClick={explain.start}>Explain more</button> : null}
        </div>
        <ChangeDots session={session} step={step} current={place.change} onOpen={openChange} />
        <button className="btn btn-primary focus-next" onClick={moves.next}><span>{label}</span></button>
      </footer>
    </div>
  );
}
