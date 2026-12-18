import type { AgentDeskComment, DiffFile, DiffLine, PrPageData } from "../api.ts";
import type { AgentDeskDecision, ReviewState } from "../savedState.ts";
import { isLineAt } from "./model.ts";

// - decisionKey: names the comment in your saved answers.
export type AgentDeskNote = AgentDeskComment & { decisionKey: string; decision: AgentDeskDecision | undefined };

/** True when Agent Desk read the same commit this walkthrough shows. */
export function isSameCommit(page: PrPageData): boolean {
  return page.agentDesk !== null && page.agentDesk.headSha === page.walkthrough?.builtFor;
}

/** Agent Desk's comments with your decisions; none when it read another commit. */
export function agentDeskNotesOf(page: PrPageData, state: ReviewState): AgentDeskNote[] {
  const review = page.agentDesk;
  if (!review || !isSameCommit(page)) return [];
  return review.comments.map((comment) => {
    const decisionKey = `${review.headSha}:${comment.id}`;
    return { ...comment, decisionKey, decision: state.agentDeskDecisions[decisionKey] };
  });
}

/** Agent Desk comments only on the new side. */
export function isNoteAt(note: AgentDeskNote, file: string, line: DiffLine): boolean {
  return note.path === file && isLineAt(line, { line: note.line, side: "RIGHT" });
}

function isShownIn(diff: DiffFile | undefined, note: AgentDeskNote): boolean {
  return diff?.hunks.some((hunk) => hunk.lines.some((line) => isNoteAt(note, diff.path, line))) ?? false;
}

/** Notes on this file whose line is not in its diff. */
export function notesOutsideDiff(notes: AgentDeskNote[], path: string, diff: DiffFile | undefined): AgentDeskNote[] {
  return notes.filter((note) => note.path === path && !isShownIn(diff, note));
}
