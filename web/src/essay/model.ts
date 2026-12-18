import type { DiffFile, DiffLine, HardIdea, WalkthroughData } from "../api.ts";
import { commentFlags } from "../components/commentLines.ts";

type TourStop = WalkthroughData["walkthrough"]["tour"][number];
export type FlowStep = WalkthroughData["walkthrough"]["flow"][number];
export type NoteData = TourStop["notes"][number];
export type QuestionData = TourStop["questions"][number];
type Side = "LEFT" | "RIGHT";

export type Footnote = { number: number; file: string; note: NoteData };

export type Figure = {
  id: string;
  file: string;
  lines: DiffLine[];
  firstLine: number;
  lastLine: number;
  questionsAfter: QuestionData[];
};

export type EssayFile = {
  path: string;
  diff: DiffFile | undefined;
  figures: Figure[];
  isSkim: boolean;
};

/** One thing that happens, with the code that does it: one screen. */
export type ChangeStep = { sentence: string; value: string; lines: Map<DiffLine, string> };

export type Change = {
  steps?: ChangeStep[];
  // - Stays the same while its code does.
  key: string;
  title: string;
  text: string;
  files: EssayFile[];
  footnotes: Footnote[];
  // - Questions about lines that no figure shows.
  looseQuestions: { file: string; question: QuestionData }[];
  // - Tests and generated files, closed until asked for.
  isSkim: boolean;
};

/** One moment of the user's story: someone does something, and the changes are what happens. */
export type EssayStep = {
  index: number;
  title: string;
  // - who, action, before and now are empty outside the story.
  who: string;
  action: string;
  before: string;
  now: string;
  role: "core" | "follow-on" | "supporting";
  changes: Change[];
  // - Every file the moment touches, with its whole diff.
  files: EssayFile[];
  minutes: number;
  questionCount: number;
  problemCount: number;
};

type Anchored = { line: number; endLine?: number; side: Side };

/** Notes and questions belong to the last line they cover. */
export function anchorLine(item: Anchored): { line: number; side: Side } {
  return { line: Math.max(item.endLine ?? item.line, item.line), side: item.side };
}

export function isLineAt(line: DiffLine, point: { line: number; side: Side }): boolean {
  return point.side === "LEFT" ? line.kind === "del" && line.oldLine === point.line : line.kind !== "del" && line.newLine === point.line;
}

export type LineRange = { firstLine: number; lastLine: number; side: Side };

/** Every line a note or question covers. */
export function rangeOf(item: Anchored): LineRange {
  const endLine = item.endLine ?? item.line;
  return { firstLine: Math.min(item.line, endLine), lastLine: Math.max(item.line, endLine), side: item.side };
}

function numberOnSide(line: DiffLine, side: Side): number | null {
  if (side === "LEFT") return line.kind === "del" ? line.oldLine : null;
  return line.kind === "del" ? null : line.newLine;
}

export function isLineInRange(line: DiffLine, range: LineRange): boolean {
  const number = numberOnSide(line, range.side);
  return number !== null && number >= range.firstLine && number <= range.lastLine;
}

/** The first line of the range that a figure shows, where its note lines up. */
export function firstShownLine(lines: DiffLine[], range: LineRange): DiffLine | undefined {
  return lines.find((line) => isLineInRange(line, range));
}

export function rangeLabel(range: LineRange): string {
  return range.firstLine === range.lastLine ? `line ${range.firstLine}` : `lines ${range.firstLine}–${range.lastLine}`;
}

function newSideRange(lines: DiffLine[]): { firstLine: number; lastLine: number } {
  const newNumbers = lines.flatMap((line) => line.newLine ?? []);
  // - Purely deleted code only has old numbers.
  const numbers = newNumbers.length > 0 ? newNumbers : lines.flatMap((line) => line.oldLine ?? []);
  return { firstLine: Math.min(...numbers), lastLine: Math.max(...numbers) };
}

export function figureOf(id: string, file: string, lines: DiffLine[]): Figure {
  return { id, file, lines, ...newSideRange(lines), questionsAfter: [] };
}

export type FoldedRun = { kind: "fold"; id: string; lines: DiffLine[]; reason: "unchanged" | "comment" | "far" };

export type ShownRow = { kind: "line"; line: DiffLine } | FoldedRun;

const LONG_UNCHANGED_RUN = 6;
const KEPT_CONTEXT = 2;
const LONG_COMMENT_RUN = 3;
const LONG_FIGURE = 40;
const KEPT_AROUND_PIN = 6;
const LONG_FAR_RUN = 8;

export type Run = { start: number; end: number };

/** Stretches of neighbouring lines that all match, as first and last index. */
export function runsWhere(lines: DiffLine[], matches: (lineIndex: number) => boolean): Run[] {
  const runs: Run[] = [];
  let start = -1;
  lines.forEach((_line, lineIndex) => {
    if (matches(lineIndex) && start === -1) start = lineIndex;
    if (!matches(lineIndex) && start !== -1) {
      runs.push({ start, end: lineIndex - 1 });
      start = -1;
    }
  });
  if (start !== -1) runs.push({ start, end: lines.length - 1 });
  return runs;
}

/** In a long figure, lines far from every pinned line, so the eye lands on what the notes discuss. */
function farFromPins(figure: Figure, isPinned: (line: DiffLine) => boolean): Run[] {
  const pinned = figure.lines.map((line, lineIndex) => (isPinned(line) ? lineIndex : -1)).filter((lineIndex) => lineIndex !== -1);
  if (figure.lines.length <= LONG_FIGURE || pinned.length === 0) return [];
  const isFar = (lineIndex: number) => pinned.every((pin) => Math.abs(pin - lineIndex) > KEPT_AROUND_PIN);
  return runsWhere(figure.lines, isFar).filter((run) => run.end - run.start + 1 > LONG_FAR_RUN);
}

/** Long stretches of unchanged, comment-only, or far-off lines fold to one row; pinned lines never fold. */
export function foldRows(figure: Figure, isPinned: (line: DiffLine) => boolean): ShownRow[] {
  const isComment = commentFlags(figure.lines.map((line) => line.text), figure.file);
  const isFoldable = (lineIndex: number) => !isPinned(figure.lines[lineIndex]);
  const unchanged = runsWhere(figure.lines, (lineIndex) => figure.lines[lineIndex].kind === "ctx" && isFoldable(lineIndex))
    .filter((run) => run.end - run.start + 1 > LONG_UNCHANGED_RUN)
    .map((run) => ({ start: run.start + KEPT_CONTEXT, end: run.end - KEPT_CONTEXT, reason: "unchanged" as const }));
  const comments = runsWhere(figure.lines, (lineIndex) => isComment[lineIndex] && isFoldable(lineIndex))
    .filter((run) => run.end - run.start + 1 >= LONG_COMMENT_RUN)
    .map((run) => ({ ...run, reason: "comment" as const }));
  const far = farFromPins(figure, isPinned).map((run) => ({ ...run, reason: "far" as const }));
  const folds = [...far, ...unchanged, ...comments].sort((left, right) => left.start - right.start || right.end - left.end);
  const rows: ShownRow[] = [];
  let lineIndex = 0;
  for (const fold of folds) {
    if (fold.start < lineIndex) continue;
    figure.lines.slice(lineIndex, fold.start).forEach((line) => rows.push({ kind: "line", line }));
    rows.push({ kind: "fold", id: `${figure.id}:${fold.start}`, lines: figure.lines.slice(fold.start, fold.end + 1), reason: fold.reason });
    lineIndex = fold.end + 1;
  }
  figure.lines.slice(lineIndex).forEach((line) => rows.push({ kind: "line", line }));
  return rows;
}

// - problem: questions there point at a real bug. hard: an idea that takes care to follow. low: fine to skim.
export type AttentionRisk = "problem" | "hard" | "low";

export type AttentionItem = { title: string; body: string; stepRef: string; stepIndex: number; risk: AttentionRisk };

const MAX_ATTENTION = 4;

function stepRef(indexes: number[]): string {
  const numbers = [...new Set(indexes)].sort((left, right) => left - right).map((index) => index + 1);
  if (numbers.length === 0) return "";
  return numbers.length === 1 ? `step ${numbers[0]}` : `step ${numbers[0]}–${numbers.at(-1)}`;
}

function problemItems(steps: EssayStep[]): AttentionItem[] {
  return steps.filter((step) => step.problemCount > 0).map((step) => ({
    title: step.title,
    body: step.problemCount === 1 ? "1 question here points at a real problem." : `${step.problemCount} questions here point at a real problem.`,
    stepRef: stepRef([step.index]), stepIndex: step.index, risk: "problem",
  }));
}

function stepOfFile(steps: EssayStep[], path: string): number {
  return steps.findIndex((step) => step.files.some((file) => file.path === path));
}

function ideaItems(ideas: HardIdea[], steps: EssayStep[]): AttentionItem[] {
  return ideas.map((idea) => {
    const index = Math.max(0, stepOfFile(steps, idea.file));
    return { title: idea.title, body: idea.oneLiner, stepRef: stepRef([index]), stepIndex: index, risk: "hard" };
  });
}

function lowRiskItem(steps: EssayStep[]): AttentionItem[] {
  const quiet = steps.filter((step) => step.role === "supporting" && step.questionCount === 0);
  if (quiet.length === 0) return [];
  return [{ title: quiet.length === 1 ? `${quiet[0].title} is low-risk` : "Supporting steps are low-risk", body: "No questions there. Skim it.", stepRef: stepRef(quiet.map((step) => step.index)), stepIndex: quiet[0].index, risk: "low" }];
}

/** Ranked: steps with real problems, then hard ideas, then the quiet part to skim. */
export function attentionItems(steps: EssayStep[], ideas: HardIdea[] | undefined): AttentionItem[] {
  const ranked = [...problemItems(steps), ...ideaItems(ideas ?? [], steps)].slice(0, MAX_ATTENTION - 1);
  return [...ranked, ...lowRiskItem(steps)];
}

type Story = WalkthroughData["walkthrough"]["story"];

export type StartHereLines = { problem: string; fix: string; howYouNotice: string };

function firstSentence(text: string): string {
  return text.split(/(?<=\.)\s/)[0] ?? "";
}

/** Start-here lines; older walkthroughs fall back to the story. */
export function startHereOf(story: Story): StartHereLines {
  const saved: Partial<StartHereLines> = story.startHere ?? {};
  return {
    problem: saved.problem || story.whyNeeded,
    fix: saved.fix || story.tldr || firstSentence(story.whatItDoes),
    howYouNotice: saved.howYouNotice || story.after,
  };
}
