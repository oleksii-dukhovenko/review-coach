import { useEffect, useRef, useState } from "react";

import { api, type Concept, type DiffFile, type PrPageData, type PrRoute, type Reference, type ReferenceQuery } from "../api.ts";
import { spanStart, type LineSpan } from "../../../server/anchors.ts";
import type { ExplainChatState } from "../components/ExplainChat.tsx";
import { useFileViewer } from "../components/FileViewer.tsx";
import { jumpToLine } from "../jump.ts";
import { focusQuietly } from "../keys.ts";
import { lineTextFor, placeLineComments, type PlacedComment } from "../placeComments.ts";
import { diffFingerprint, reviewedStatusOf } from "../reviewedFiles.ts";
import { useSavedState, type LineComment, type QuestionAnswer, type ReviewState } from "../savedState.ts";
import { addHistoryStep } from "../scrollHistory.ts";
import { agentDeskNotesOf, type AgentDeskNote } from "./agentDesk.ts";
import { focusLine } from "./lineCursor.ts";
import type { Change, EssayStep } from "./model.ts";
import { withChangesRead, withFileUnreviewed } from "./progress.ts";
import { changeFor, placeOf, showsFile, showsLine } from "./storySteps.ts";

// - step: a moment of the story, and which of its changes.
export type EssayView = { kind: "lede" } | { kind: "story" } | { kind: "step"; index: number; change: number } | { kind: "finish" } | { kind: "files" };

export const DEFAULT_REVIEW_STATE: ReviewState = {
  answers: {}, explainChats: {}, lineComments: [], agentDeskDecisions: {}, readChanges: {}, reviewedFiles: {}, summary: "", verdict: null, postedUrl: null, postedDrafts: {},
};

type ReviewStateSetter = (update: (current: ReviewState) => ReviewState) => void;

export type ConceptSource = { conceptKey: string; title: string; explanation: string; jsExample: string };

/** Where a multi-line comment starts, with that line's code so it can follow it. */
function rangeStartOf(files: DiffFile[], file: string, span: LineSpan): Partial<LineComment> {
  if (span.startLine === undefined) return {};
  const start = spanStart(span);
  return { startLine: start.line, startSide: start.side, startLineText: lineTextFor(files, file, start.side, start.line) };
}

function newLineComment(files: DiffFile[], file: string, span: LineSpan, body: string): LineComment {
  return {
    id: crypto.randomUUID(), file, line: span.line, side: span.side, body,
    lineText: lineTextFor(files, file, span.side, span.line),
    ...rangeStartOf(files, file, span),
  };
}

function lineCommentActions(setState: ReviewStateSetter, files: DiffFile[]) {
  const setComments = (update: (comments: LineComment[]) => LineComment[]) =>
    setState((current) => ({ ...current, lineComments: update(current.lineComments) }));
  return {
    addLineComment: (file: string, span: LineSpan, body: string) =>
      setComments((comments) => [...comments, newLineComment(files, file, span, body)]),
    updateLineComment: (commentId: string, body: string) =>
      setComments((comments) => comments.map((comment) => (comment.id === commentId ? { ...comment, body } : comment))),
    removeLineComment: (commentId: string) =>
      setComments((comments) => comments.filter((comment) => comment.id !== commentId)),
  };
}

function draftOnLineOf(note: AgentDeskNote, comments: PlacedComment[]): PlacedComment | undefined {
  return comments.find((comment) => comment.file === note.path && comment.line === note.line && comment.side === "RIGHT" && !comment.isOutdated);
}

/**
 * The review with an Agent Desk comment added as a draft.
 * - A line holds one draft, so a second comment joins it.
 */
export function withNoteAdded(state: ReviewState, note: AgentDeskNote, files: DiffFile[]): ReviewState {
  const draft = draftOnLineOf(note, placeLineComments(state.lineComments, files));
  const joinDraft = (comment: LineComment) => (comment.id === draft?.id ? { ...comment, body: `${comment.body}\n\n${note.body}` } : comment);
  const lineComments = draft
    ? state.lineComments.map(joinDraft)
    : [...state.lineComments, newLineComment(files, note.path, { line: note.line, side: "RIGHT" }, note.body)];
  return { ...state, lineComments, agentDeskDecisions: { ...state.agentDeskDecisions, [note.decisionKey]: "added" } };
}

function agentDeskActions(setState: ReviewStateSetter, files: DiffFile[]) {
  return {
    addAgentDeskNotes: (notes: AgentDeskNote[]) =>
      setState((current) => notes.reduce((state, note) => withNoteAdded(state, note, files), current)),
    dismissAgentDeskNote: (note: AgentDeskNote) =>
      setState((current) => ({ ...current, agentDeskDecisions: { ...current.agentDeskDecisions, [note.decisionKey]: "dismissed" } })),
    restoreAgentDeskNote: (note: AgentDeskNote) =>
      setState((current) => {
        const { [note.decisionKey]: _dismissed, ...otherDecisions } = current.agentDeskDecisions;
        return { ...current, agentDeskDecisions: otherDecisions };
      }),
  };
}

function reviewedFileActions(state: ReviewState, setState: ReviewStateSetter, steps: EssayStep[]) {
  const statusOf = (file: DiffFile) => reviewedStatusOf(file, state.reviewedFiles);
  const toggleReviewed = (file: DiffFile) =>
    setState((current) => {
      const isReviewed = reviewedStatusOf(file, current.reviewedFiles) === "reviewed";
      if (isReviewed) return withFileUnreviewed(current, file.path, steps);
      return { ...current, reviewedFiles: { ...current.reviewedFiles, [file.path]: diffFingerprint(file) } };
    });
  const markRead = (changes: Change[]) => setState((current) => withChangesRead(current, changes, steps));
  return { statusOf, toggleReviewed, markRead };
}

function useConcepts(page: PrPageData) {
  const [concepts, setConcepts] = useState(page.concepts);
  const replaceConcept = (saved: Concept) =>
    setConcepts((current) => [...current.filter((existing) => existing.conceptKey !== saved.conceptKey), saved]);
  const saveConcept = (source: ConceptSource, status: Concept["status"]) =>
    void api.saveConcept({ ...source, status, seenIn: [page.pr.key] }).then(replaceConcept);
  return { conceptsByKey: new Map(concepts.map((concept) => [concept.conceptKey, concept])), saveConcept };
}

/** Runs after React has drawn the latest state. */
export function afterRender(callback: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(callback));
}

export function fileAnchorId(path: string): string {
  return `file-${path.replace(/[^a-zA-Z0-9]/g, "-")}`;
}

type PendingJump = { file: string; line?: number; side?: "LEFT" | "RIGHT" };

function scrollToFileSection(file: string): boolean {
  const section = document.getElementById(fileAnchorId(file));
  if (!section) return false;
  addHistoryStep();
  section.scrollIntoView({ behavior: "smooth", block: "start" });
  focusQuietly(section);
  return true;
}

function changeInView(steps: EssayStep[], view: EssayView): Change | undefined {
  return view.kind === "step" ? steps[view.index]?.changes[view.change] : undefined;
}

function showsJump(change: Change | undefined, jump: PendingJump): boolean {
  if (!change) return false;
  return jump.line === undefined ? showsFile(change, jump.file) : showsLine(change, jump.file, { line: jump.line, side: jump.side ?? "RIGHT" });
}

/** The screen a jump goes to; undefined when no screen has its file. */
function changeForJump(steps: EssayStep[], jump: PendingJump): Change | undefined {
  const point = jump.line === undefined ? undefined : { line: jump.line, side: jump.side ?? "RIGHT" };
  return changeFor(steps.flatMap((step) => step.changes), jump.file, point);
}

/** Goes to the change that shows a file or line, then to the line. */
function useEssayNavigation(steps: EssayStep[], view: EssayView, goTo: (view: EssayView) => void, viewer: ReturnType<typeof useFileViewer>) {
  const pending = useRef<PendingJump | null>(null);
  const land = (jump: PendingJump) => {
    const landed = jump.line === undefined ? scrollToFileSection(jump.file) : jumpToLine(jump.file, jump.line, jump.side ?? "RIGHT");
    if (!landed && jump.line !== undefined && jump.side !== "LEFT") viewer.open({ file: jump.file, line: jump.line });
  };
  useEffect(() => {
    const jump = pending.current;
    if (!jump) return;
    pending.current = null;
    afterRender(() => land(jump));
  }, [view]);
  const go = (jump: PendingJump) => {
    const shown = changeInView(steps, view);
    const target = showsJump(shown, jump) ? shown : changeForJump(steps, jump);
    const place = target && placeOf(steps, target);
    if (!place || target === shown) return afterRender(() => land(jump));
    pending.current = jump;
    goTo({ kind: "step", ...place });
  };
  return {
    openFile: (file: string) => go({ file }),
    openLine: (file: string, line: number, side: "LEFT" | "RIGHT") => go({ file, line, side }),
  };
}

export type ComposerTarget = { file: string } & LineSpan;

/** Everything the essay screens share: saved progress, drafts, concepts, navigation. */
export function useReviewSession(route: PrRoute, page: PrPageData, files: DiffFile[], steps: EssayStep[], view: EssayView, goTo: (view: EssayView) => void) {
  const [state, setState] = useSavedState<ReviewState>(route, page.reviewState, DEFAULT_REVIEW_STATE);
  const viewer = useFileViewer();
  const [composer, setComposer] = useState<ComposerTarget | null>(null);
  const [peek, setPeek] = useState<(ReferenceQuery & { panel?: "calls" }) | null>(null);
  const { conceptsByKey, saveConcept } = useConcepts(page);
  const navigation = useEssayNavigation(steps, view, goTo, viewer);
  const agentDeskNotes = agentDeskNotesOf(page, state);
  const jumpToReference = (reference: Reference) => {
    if (peek) focusLine(peek.file, peek.line, peek.side);
    setPeek(null);
    if (reference.isInPage) navigation.openLine(reference.file, reference.line, "RIGHT");
    else viewer.open({ file: reference.file, line: reference.line });
  };
  return {
    route, page, state, setState, viewer, composer, setComposer, peek, setPeek, jumpToReference, conceptsByKey, saveConcept,
    asks: page.asks,
    saveAnswer: (questionId: string, answer: QuestionAnswer) =>
      setState((current) => ({ ...current, answers: { ...current.answers, [questionId]: answer } })),
    saveExplainChat: (chatKey: string, chat: ExplainChatState) =>
      setState((current) => ({ ...current, explainChats: { ...current.explainChats, [chatKey]: chat } })),
    lineComments: placeLineComments(state.lineComments, files),
    ...lineCommentActions(setState, files),
    agentDeskNotes,
    // - Neither added nor dismissed.
    openAgentDeskNotes: agentDeskNotes.filter((note) => note.decision === undefined),
    ...agentDeskActions(setState, files),
    ...reviewedFileActions(state, setState, steps),
    ...navigation,
  };
}

export type ReviewSession = ReturnType<typeof useReviewSession>;
