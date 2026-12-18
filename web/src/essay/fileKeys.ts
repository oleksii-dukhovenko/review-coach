import type { DiffFile } from "../api.ts";
import { focusQuietly, moveCursor, type HandlersOf } from "../keys.ts";
import { focusLineInView } from "./lineCursor.ts";
import { fileAnchorId, type ReviewSession } from "./session.ts";

// - Keys shared by the change and all files pages.

type ReviewableFile = { path: string; diff: DiffFile | undefined };

// - Same reading line as useActiveAnchor.
const READING_LINE_PX = 140;

function fileSections(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(".essay-article .essay-file")];
}

function focusedSection(): HTMLElement | undefined {
  return document.activeElement?.closest<HTMLElement>(".essay-file") ?? undefined;
}

function hasReachedReadingLine(section: HTMLElement): boolean {
  return section.getBoundingClientRect().top <= READING_LINE_PX;
}

/** The file section holding focus, else the one being read. */
function sectionInUse(readingId: string | undefined): HTMLElement | undefined {
  const reading = readingId === undefined ? null : document.getElementById(readingId);
  return focusedSection() ?? reading ?? undefined;
}

/** Next or previous from the focused section, else from the one being read. */
function sectionToFocus(move: "next" | "previous"): HTMLElement | undefined {
  const sections = fileSections();
  const current = focusedSection() ?? sections.findLast(hasReachedReadingLine);
  const isAboveFirstSection = current === undefined;
  if (isAboveFirstSection) return move === "next" ? sections[0] : undefined;
  return moveCursor(sections, current, move);
}

function focusFileSection(move: "next" | "previous"): void {
  const target = sectionToFocus(move);
  if (!target) return;
  focusQuietly(target);
  target.scrollIntoView({ behavior: "smooth", block: "start" });
}

function toggleFileInUse(files: ReviewableFile[], readingId: string | undefined, session: ReviewSession): void {
  const sectionId = sectionInUse(readingId)?.id;
  const file = files.find((candidate) => fileAnchorId(candidate.path) === sectionId);
  if (file?.diff) session.toggleReviewed(file.diff);
}

/** Code line, file and reviewed keys; readingId is the file m marks when no section holds focus. */
export function fileKeyHandlers(files: ReviewableFile[], readingId: string | undefined, session: ReviewSession): HandlersOf<"files"> {
  return {
    lineDown: () => focusLineInView("down"),
    lineUp: () => focusLineInView("up"),
    nextFile: () => focusFileSection("next"),
    previousFile: () => focusFileSection("previous"),
    markReviewed: () => toggleFileInUse(files, readingId, session),
  };
}
