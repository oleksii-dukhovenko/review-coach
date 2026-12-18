import type { DiffFile } from "../api.ts";
import { diffFingerprint, reviewedStatusOf } from "../reviewedFiles.ts";
import type { ReviewState } from "../savedState.ts";
import type { Change, EssayStep } from "./model.ts";
import { placeOf, showsFile, type Place } from "./storySteps.ts";

function diffsIn(change: Change): DiffFile[] {
  return change.files.flatMap((file) => (file.diff ? [file.diff] : []));
}

/** Read with Next, or because all its files are marked reviewed. */
export function isChangeRead(change: Change, state: ReviewState): boolean {
  const diffs = diffsIn(change);
  const areFilesReviewed = diffs.length > 0 && diffs.every((diff) => reviewedStatusOf(diff, state.reviewedFiles) === "reviewed");
  return state.readChanges[change.key] === true || areFilesReviewed;
}

export function isStepDone(step: EssayStep, state: ReviewState): boolean {
  return step.changes.every((change) => isChangeRead(change, state));
}

export function firstUnread(steps: EssayStep[], state: ReviewState): Place | undefined {
  const unread = steps.flatMap((step) => step.changes).find((change) => !isChangeRead(change, state));
  return unread && placeOf(steps, unread);
}

/** Marks changes read; a file counts as reviewed once every change in it is read. */
export function withChangesRead(state: ReviewState, changes: Change[], steps: EssayStep[]): ReviewState {
  const readChanges = { ...state.readChanges, ...Object.fromEntries(changes.map((change) => [change.key, true as const])) };
  const allChanges = steps.flatMap((step) => step.changes);
  const isFileRead = (diff: DiffFile) => allChanges.filter((change) => showsFile(change, diff.path)).every((change) => readChanges[change.key]);
  const readDiffs = changes.filter((change) => !change.isSkim).flatMap(diffsIn).filter(isFileRead);
  const reviewedNow = Object.fromEntries(readDiffs.map((diff) => [diff.path, diffFingerprint(diff)]));
  return { ...state, readChanges, reviewedFiles: { ...state.reviewedFiles, ...reviewedNow } };
}

/** Forgets a file was reviewed, and that its changes were read. */
export function withFileUnreviewed(state: ReviewState, path: string, steps: EssayStep[]): ReviewState {
  const { [path]: _reviewed, ...reviewedFiles } = state.reviewedFiles;
  const forgotten = new Set(steps.flatMap((step) => step.changes).filter((change) => showsFile(change, path)).map((change) => change.key));
  const readChanges = Object.fromEntries(Object.entries(state.readChanges).filter(([key]) => !forgotten.has(key)));
  return { ...state, reviewedFiles, readChanges };
}
