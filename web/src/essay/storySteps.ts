// - Turns the user story into screens.
// - Every changed line ends up on one of them.

import type { DiffFile, DiffLine, Guide, WalkthroughData } from "../api.ts";
import { shortHash } from "../reviewedFiles.ts";
import {
  anchorLine, figureOf, isLineAt, isLineInRange, runsWhere,
  type Change, type EssayFile, type EssayStep, type Figure, type LineRange, type NoteData, type QuestionData,
} from "./model.ts";

type TourStop = WalkthroughData["walkthrough"]["tour"][number];
type GuideMoment = Guide["moments"][number];
type GuideChange = GuideMoment["changes"][number];
type CodePiece = GuideChange["pieces"][number];
type Point = { line: number; side: "LEFT" | "RIGHT" };

// - blocks: the stretches of code to show, in file order.
type FileDraft = { path: string; diff: DiffFile | undefined; blocks: DiffLine[][] };
type ChangeDraft = { steps?: GuideChange["steps"]; title: string; text: string; files: FileDraft[]; isSkim: boolean };
type StepDraft = Pick<EssayStep, "title" | "who" | "action" | "before" | "now" | "role"> & { changes: ChangeDraft[] };

const CHANGED_LINES_PER_MINUTE = 40;
const CONTEXT_LINES = 2;
const NOT_A_MOMENT = { who: "", action: "", before: "", now: "" };

function nameOf(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function wholeFile(diff: DiffFile): FileDraft {
  return { path: diff.path, diff, blocks: diff.hunks.map((hunk) => hunk.lines) };
}

// - Code a piece of the story points at.

/** A replaced line and its replacement stay together. */
function growOverReplacedLines(lines: DiffLine[], first: number, last: number): DiffLine[] {
  const isOtherHalf = (edge: DiffLine, neighbour: DiffLine | undefined) =>
    neighbour !== undefined && edge.kind !== "ctx" && neighbour.kind !== "ctx" && neighbour.kind !== edge.kind;
  let start = first;
  let end = last;
  while (isOtherHalf(lines[first], lines[start - 1])) start--;
  while (isOtherHalf(lines[last], lines[end + 1])) end++;
  return lines.slice(start, end + 1);
}

function linesOfPiece(lines: DiffLine[], piece: CodePiece): DiffLine[] {
  const range: LineRange = { firstLine: piece.firstLine, lastLine: piece.lastLine, side: piece.side };
  const first = lines.findIndex((line) => isLineInRange(line, range));
  if (first === -1) return [];
  const last = lines.findLastIndex((line) => isLineInRange(line, range));
  return growOverReplacedLines(lines, first, last);
}

/** Picked lines as blocks; overlapping pieces become one. */
function blocksOf(diff: DiffFile, picked: Set<DiffLine>): DiffLine[][] {
  return diff.hunks.flatMap(({ lines }) =>
    runsWhere(lines, (lineIndex) => picked.has(lines[lineIndex])).map((run) => lines.slice(run.start, run.end + 1)));
}

function fileOfPieces(diff: DiffFile, pieces: CodePiece[]): FileDraft {
  const picked = new Set(diff.hunks.flatMap((hunk) => pieces.flatMap((piece) => linesOfPiece(hunk.lines, piece))));
  return { path: diff.path, diff, blocks: blocksOf(diff, picked) };
}

function draftChange(change: GuideChange, files: DiffFile[]): ChangeDraft {
  const drafts = files.map((diff) => fileOfPieces(diff, change.pieces.filter((piece) => piece.file === diff.path)));
  return { steps: change.steps, title: change.title, text: change.text, files: drafts.filter((file) => file.blocks.length > 0), isSkim: false };
}

function draftMoment(moment: GuideMoment, files: DiffFile[]): StepDraft {
  const changes = moment.changes.map((change) => draftChange(change, files));
  return { ...moment, changes: changes.filter((change) => change.files.length > 0) };
}

/** Without a story, each file with notes is its own step. */
function draftStop(stop: TourStop, files: DiffFile[]): StepDraft {
  const name = nameOf(stop.file);
  const shown = files.filter((diff) => diff.path === stop.file).map(wholeFile);
  return { ...NOT_A_MOMENT, title: name, role: "core", changes: [{ title: stop.whyItMatters || name, text: "", files: shown, isSkim: false }] };
}

// - Code the story leaves out.

function shownLines(steps: StepDraft[]): Set<DiffLine> {
  return new Set(steps.flatMap((step) => step.changes).flatMap((change) => change.files).flatMap((file) => file.blocks.flat()));
}

function isMissed(line: DiffLine, shown: Set<DiffLine>): boolean {
  const isBlank = line.text.trim() === "";
  return line.kind !== "ctx" && !isBlank && !shown.has(line);
}

/** Missed lines, with a little code around them. */
function missedBlocks(diff: DiffFile, shown: Set<DiffLine>): DiffLine[][] {
  const picked = diff.hunks.flatMap(({ lines }) => lines.filter((_line, lineIndex) =>
    lines.slice(Math.max(0, lineIndex - CONTEXT_LINES), lineIndex + CONTEXT_LINES + 1).some((near) => isMissed(near, shown))));
  return blocksOf(diff, new Set(picked));
}

function draftLeftover(diff: DiffFile, shown: Set<DiffLine>, why: string): ChangeDraft | undefined {
  const isInStory = diff.hunks.some((hunk) => hunk.lines.some((line) => shown.has(line)));
  if (!isInStory) return { title: `${nameOf(diff.path)} also changes`, text: why, files: [wholeFile(diff)], isSkim: false };
  const blocks = missedBlocks(diff, shown);
  if (blocks.length === 0) return undefined;
  return {
    title: `Small leftovers in ${nameOf(diff.path)}`, text: "The story did not need these lines. They are often imports or fields.",
    files: [{ path: diff.path, diff, blocks }], isSkim: false,
  };
}

function draftSkim(files: DiffFile[]): ChangeDraft[] {
  if (files.length === 0) return [];
  return [{ title: "Tests and other files you can skim", text: "Open any file you want to check.", files: files.map(wholeFile), isSkim: true }];
}

function draftRest(steps: StepDraft[], data: WalkthroughData): StepDraft[] {
  const shown = shownLines(steps);
  const whyOf = (path: string) => data.walkthrough.tour.find((stop) => stop.file === path)?.whyItMatters ?? "";
  const leftovers = data.files.filter((diff) => diff.tag !== "skim").map((diff) => draftLeftover(diff, shown, whyOf(diff.path)));
  const changes = [...leftovers.filter((change) => change !== undefined), ...draftSkim(data.files.filter((diff) => diff.tag === "skim"))];
  return changes.length === 0 ? [] : [{ ...NOT_A_MOMENT, title: "Everything else", role: "supporting", changes }];
}

// - Drafts to screens.

function changeKey(draft: ChangeDraft): string {
  const code = draft.files.map((file) => [file.path, ...file.blocks.flat().map((line) => line.kind + line.text)].join("\n"));
  return shortHash(code.join("\n"));
}

function toEssayFile(file: FileDraft, idPrefix: string): EssayFile {
  const figures = file.blocks.map((lines, blockIndex) => figureOf(`${idPrefix}-${blockIndex}`, file.path, lines));
  return { path: file.path, diff: file.diff, figures, isSkim: file.diff?.tag === "skim" };
}

function resolveSteps(steps: ChangeDraft["steps"], files: EssayFile[]): Change["steps"] {
  if (!steps || steps.length < 2 || steps.length > 6) return;
  const resolved = [];
  for (const { sentence, value, lines } of steps) {
    if (!sentence.trim() || !lines.some((point) => point.side === "RIGHT")) return;
    const targets = new Map<DiffLine, string>();
    for (const point of lines) {
      const file = files.find((item) => item.path === point.file);
      const line = file?.figures.flatMap((figure) => figure.lines).find((item) => isLineAt(item, point));
      if (!line || !line.text.trim()) return;
      const expression = point.expression.trim();
      const start = line.text.indexOf(expression);
      targets.set(line, start >= 0 && start === line.text.lastIndexOf(expression) ? expression : "");
    }
    resolved.push({ sentence, value, lines: targets });
  }
  return resolved;
}

function toChange(draft: ChangeDraft, idPrefix: string): Change {
  const files = draft.files.map((file, fileIndex) => toEssayFile(file, `${idPrefix}-${fileIndex}`));
  return { key: changeKey(draft), steps: resolveSteps(draft.steps, files), title: draft.title, text: draft.text, files, footnotes: [], looseQuestions: [], isSkim: draft.isSkim };
}

function wholeFilesOf(changes: Change[], stepIndex: number): EssayFile[] {
  const diffs = new Set(changes.flatMap((change) => change.files).flatMap((file) => (file.diff ? [file.diff] : [])));
  return [...diffs].map((diff, fileIndex) => toEssayFile(wholeFile(diff), `file-fig-${stepIndex}-${fileIndex}`));
}

function toStep(draft: StepDraft, index: number): EssayStep {
  const changes = draft.changes.map((change, changeIndex) => toChange(change, `fig-${index}-${changeIndex}`));
  const { title, who, action, before, now, role } = draft;
  return { index, title, who, action, before, now, role, changes, files: wholeFilesOf(changes, index), minutes: 0, questionCount: 0, problemCount: 0 };
}

// - Notes and questions go to the first screen that shows their line.

function figureShowing(change: Change, path: string, point: Point): Figure | undefined {
  const figures = change.files.filter((file) => file.path === path).flatMap((file) => file.figures);
  return figures.find((figure) => figure.lines.some((line) => isLineAt(line, point)));
}

export function showsLine(change: Change, path: string, point: Point): boolean {
  return figureShowing(change, path, point) !== undefined;
}

export function showsFile(change: Change, path: string): boolean {
  return change.files.some((file) => file.path === path);
}

/** The screen that shows this line, else the first one with its file. */
export function changeFor(changes: Change[], path: string, point?: Point): Change | undefined {
  const exact = point && changes.find((change) => showsLine(change, path, point));
  return exact ?? changes.find((change) => showsFile(change, path));
}

function placeNote(changes: Change[], file: string, note: NoteData): void {
  const home = changeFor(changes, file, anchorLine(note));
  home?.footnotes.push({ number: home.footnotes.length + 1, file, note });
}

function placeQuestion(changes: Change[], file: string, question: QuestionData): void {
  const point = anchorLine(question);
  const home = changeFor(changes, file, point);
  const figure = home?.isSkim ? undefined : home && figureShowing(home, file, point);
  if (figure) figure.questionsAfter.push(question);
  else home?.looseQuestions.push({ file, question });
}

export function questionsIn(change: Change): QuestionData[] {
  const inCode = change.files.flatMap((file) => file.figures).flatMap((figure) => figure.questionsAfter);
  return [...inCode, ...change.looseQuestions.map((loose) => loose.question)];
}

function changedLineCount(change: Change): number {
  if (change.isSkim) return 0;
  return change.files.flatMap((file) => file.figures).flatMap((figure) => figure.lines).filter((line) => line.kind !== "ctx").length;
}

/** About a minute per 40 changed lines, plus a minute per question. */
function withCounts(step: EssayStep): EssayStep {
  const questions = step.changes.flatMap(questionsIn);
  const changedLines = step.changes.reduce((sum, change) => sum + changedLineCount(change), 0);
  return {
    ...step,
    minutes: Math.max(1, Math.round(changedLines / CHANGED_LINES_PER_MINUTE + questions.length)),
    questionCount: questions.length,
    problemCount: questions.filter((question) => question.severity === "problem").length,
  };
}

/** False for guides written before user stories. */
export function hasStory(guide: Guide | null): guide is Guide {
  return Array.isArray(guide?.moments);
}

/** The PR as moments of a user story, each with one screen per change. */
export function buildSteps(data: WalkthroughData, guide: Guide | null): EssayStep[] {
  const { tour } = data.walkthrough;
  const told = hasStory(guide) ? guide.moments.map((moment) => draftMoment(moment, data.files)) : tour.map((stop) => draftStop(stop, data.files));
  const drafts = told.filter((step) => step.changes.some((change) => change.files.length > 0));
  const steps = [...drafts, ...draftRest(drafts, data)].map(toStep);
  const changes = steps.flatMap((step) => step.changes);
  for (const stop of tour) {
    stop.notes.forEach((note) => placeNote(changes, stop.file, note));
    stop.questions.forEach((question) => placeQuestion(changes, stop.file, question));
  }
  return steps.map(withCounts);
}

export type Place = { index: number; change: number };

/** Where in the steps a change is. */
export function placeOf(steps: EssayStep[], change: Change): Place | undefined {
  const index = steps.findIndex((step) => step.changes.includes(change));
  return index === -1 ? undefined : { index, change: steps[index].changes.indexOf(change) };
}

/** The next screen, or undefined after the last one. */
export function placeAfter(steps: EssayStep[], place: Place): Place | undefined {
  if (place.change + 1 < steps[place.index].changes.length) return { ...place, change: place.change + 1 };
  return place.index + 1 < steps.length ? { index: place.index + 1, change: 0 } : undefined;
}

/** The screen before, or undefined at the first one. */
export function placeBefore(steps: EssayStep[], place: Place): Place | undefined {
  if (place.change > 0) return { ...place, change: place.change - 1 };
  return place.index > 0 ? { index: place.index - 1, change: steps[place.index - 1].changes.length - 1 } : undefined;
}
