import { useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";

import { api, type ReviewEvent, type WalkthroughData } from "../api.ts";
import { Markdown } from "../components/basics.tsx";
import { StillFuzzyArea, useStillFuzzy } from "../components/ExplainChat.tsx";
import { Icon } from "../components/Icon.tsx";
import { Working } from "../components/Working.tsx";
import { comboOf, useWidgetKeys } from "../keys.ts";
import { allReviewComments, confirmedProblems, summaryWithOutdated, type ConfirmedProblem } from "../pages/FinishPanel.tsx";
import type { PlacedComment } from "../placeComments.ts";
import { rangeLabel, rangeOf, type Footnote } from "./model.ts";
import type { ReviewSession } from "./session.ts";

export function noteChatKey(footnote: Footnote): string {
  return `note:${footnote.file}:${footnote.note.conceptKey}:${footnote.note.line}`;
}

function isFocusLeaving(event: FocusEvent<HTMLElement>): boolean {
  return !event.currentTarget.contains(event.relatedTarget);
}

type NoteProps = { session: ReviewSession; footnote: Footnote; isHovered: boolean; onHover: (number: number | null) => void };

function alreadySaid(footnote: Footnote): string {
  const { note } = footnote;
  return [note.oneLiner, note.explanation, note.jsExample && `In JS: ${note.jsExample}`].filter(Boolean).join("\n\n");
}

/** A note on the code above it; pointing at it lights its lines. */
export function CodeNote({ session, footnote, isHovered, onHover }: NoteProps) {
  const { file, note } = footnote;
  const [isOpen, setIsOpen] = useState(false);
  const chatKey = noteChatKey(footnote);
  const chat = session.state.explainChats[chatKey];
  const concept = session.conceptsByKey.get(note.conceptKey);
  const range = rangeOf(note);
  const span = { line: range.lastLine, side: range.side, startLine: range.firstLine, startSide: range.side };
  const fuzzy = useStillFuzzy({
    subject: { route: session.route, file, span, topic: `the idea "${note.title}"` },
    alreadySaid: alreadySaid(footnote), chat, onChatChange: (updated) => session.saveExplainChat(chatKey, updated),
    onMarkFuzzy: () => session.saveConcept(note, "fuzzy"),
  });
  const isLearned = concept?.status === "learned";
  const showLines = () => onHover(footnote.number);
  const hideLines = (event: FocusEvent<HTMLElement>) => {
    if (isFocusLeaving(event)) onHover(null);
  };
  // - Keyboard focus in the card keeps its lines lit.
  const hideLinesOnPointerLeave = (event: MouseEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(document.activeElement)) onHover(null);
  };
  return (
    <div className={`sidenote-card ${isHovered ? "is-hovered" : ""} ${isLearned ? "is-learned" : ""}`}
      onMouseEnter={showLines} onMouseLeave={hideLinesOnPointerLeave} onFocus={showLines} onBlur={hideLines}>
      <div className="sidenote-head"><strong>{note.title}</strong></div>
      <p className="sidenote-body">{note.oneLiner || note.explanation}</p>
      {isOpen ? (
        <div className="sidenote-more">
          <Markdown text={note.explanation} />
          {note.jsExample ? <pre className="code-block"><span className="code-label">In JS</span>{note.jsExample}</pre> : null}
        </div>
      ) : null}
      <button className="line-ref" onClick={() => session.openLine(file, range.firstLine, range.side)}>→ {rangeLabel(range)}</button>
      <div className="sidenote-actions">
        {isLearned ? <span className="small-caps accent-text">You know this</span> : <button className="btn btn-ghost btn-small" onClick={() => session.saveConcept(note, "learned")}>Got it</button>}
        <button className="btn btn-ghost btn-small" onClick={fuzzy.markFuzzy}>Still fuzzy</button>
        <button className="btn btn-ghost btn-small btn-quiet" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>{isOpen ? "Less" : "More"}</button>
      </div>
      <StillFuzzyArea fuzzy={fuzzy} chat={chat} isFuzzy={concept?.status === "fuzzy"} />
    </div>
  );
}

/** Offers plainer notes and questions on walkthroughs written before the plain-words rules. */
export function RewriteInPlainWords({ session, data }: { session: ReviewSession; data: WalkthroughData }) {
  const [isRewriting, setIsRewriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (data.plainNotes && data.plainQuestions) return null;
  const rewrite = async () => {
    setIsRewriting(true);
    setError(null);
    try {
      await api.rewriteInPlainWords(session.route);
      window.location.reload();
    } catch (rewriteError) {
      setError(rewriteError instanceof Error ? rewriteError.message : String(rewriteError));
      setIsRewriting(false);
    }
  };
  if (isRewriting) return <div className="rewrite-notes small"><Working size={13}>Rewriting every note and question in plain words. The page reloads when it is done.</Working></div>;
  return (
    <div className="rewrite-notes small">
      Notes or questions hard to follow? <button className="text-link" onClick={() => void rewrite()}>Rewrite them in plain words</button>
      {error ? <div className="composer-error">Could not rewrite: {error}</div> : null}
    </div>
  );
}

type Draft = { key: string; location: string; text: string; status: string; isFromQuestion: boolean; open: () => void };

function lineCommentDraft(comment: PlacedComment, session: ReviewSession): Draft {
  const isEditing = session.composer?.file === comment.file && session.composer.line === comment.line;
  const status = comment.isOutdated ? "Its code changed: goes in the summary" : isEditing ? "Editing" : "Draft";
  const open = () => {
    session.openLine(comment.file, comment.line, comment.side);
    session.setComposer({ file: comment.file, line: comment.line, side: comment.side, startLine: comment.startLine, startSide: comment.startSide });
  };
  return { key: `line:${comment.id}`, location: `${comment.file.split("/").at(-1)}:${comment.line}`, text: comment.body, status, isFromQuestion: false, open };
}

function problemDraft(problem: ConfirmedProblem, session: ReviewSession): Draft {
  const open = () => session.openLine(problem.file, problem.question.line, problem.question.side);
  return { key: `question:${problem.question.id}`, location: `${problem.file.split("/").at(-1)}:${problem.question.line}`, text: problem.draft, status: "From your answer to Q.", isFromQuestion: true, open };
}

export function draftsOf(session: ReviewSession, data: WalkthroughData): Draft[] {
  const problems = confirmedProblems(data.walkthrough, session.state).map((problem) => problemDraft(problem, session));
  const drafts = [...problems, ...session.lineComments.map((comment) => lineCommentDraft(comment, session))];
  return drafts.filter((draft) => session.state.postedDrafts?.[draft.key] !== draft.text);
}

const VERDICTS: { event: ReviewEvent; label: string }[] = [
  { event: "COMMENT", label: "Comment" },
  { event: "APPROVE", label: "Approve" },
  { event: "REQUEST_CHANGES", label: "Changes" },
];

function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** What posting sends, and which Agent Desk comments it leaves out. */
export function confirmText(verdictLabel: string, commentCount: number, leftOutCount: number): string {
  const sent = `Post your review to GitHub? ${verdictLabel} with ${countOf(commentCount, "comment")}.`;
  if (leftOutCount === 0) return sent;
  return `${sent}\n\nNot included: ${countOf(leftOutCount, "Agent Desk comment")}. Press Cancel to add them first.`;
}

function verdictLabelOf(event: ReviewEvent): string {
  return VERDICTS.find((verdict) => verdict.event === event)?.label ?? event;
}

export function reviewPayload(session: ReviewSession, data: WalkthroughData, selected: Set<string>) {
  const own = session.page.pr.kind === "mine";
  const problems = confirmedProblems(data.walkthrough, session.state)
    .filter((problem) => !own || (selected.has(`question:${problem.question.id}`) && problem.draft.trim()));
  const lines = session.lineComments.filter((comment) => !own || selected.has(`line:${comment.id}`));
  return {
    event: own ? "COMMENT" as const : session.state.verdict ?? "COMMENT",
    body: summaryWithOutdated(own ? "" : session.state.summary, lines),
    comments: allReviewComments(problems, lines),
  };
}

function useSubmit(session: ReviewSession, payload: ReturnType<typeof reviewPayload>, onPosted: (url: string) => void) {
  const [isPosting, setIsPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { event, comments, body } = payload;
  const canPost = !isPosting && (event !== "COMMENT" || comments.length > 0 || body.trim() !== "");
  const submit = async () => {
    if (!canPost) return;
    const prompt = session.page.pr.kind === "mine"
      ? `Post the selected comments to GitHub on ${session.page.pr.repo}#${session.page.pr.number}?

${countOf(comments.length, "inline comment")}${body ? " plus the outdated notes in the summary" : ""}.`
      : confirmText(verdictLabelOf(event), comments.length, session.openAgentDeskNotes.length);
    if (!window.confirm(prompt)) return;
    setIsPosting(true);
    setError(null);
    try {
      const { url } = await api.submitReview(session.route, payload);
      onPosted(url);
    } catch (postError) {
      setError(postError instanceof Error ? postError.message : String(postError));
    } finally {
      setIsPosting(false);
    }
  };
  return { isPosting, error, submit, canPost };
}

function DraftItem({ draft }: { draft: Draft }) {
  return (
    <button className="draft-item" onClick={draft.open}>
      <span className="mono accent-text">{draft.location}</span>
      <span className="draft-text">{draft.text || "(empty)"}</span>
      <span className={`draft-status ${draft.isFromQuestion ? "magenta-text" : ""}`}>{draft.status}</span>
    </button>
  );
}

/** Agent Desk comments that posting would leave out. */
function LeftOutNotes({ session }: { session: ReviewSession }) {
  const leftOut = session.openAgentDeskNotes;
  if (leftOut.length === 0) return null;
  return (
    <div className="small left-out-notes">
      {countOf(leftOut.length, "Agent Desk comment")} not in your review · <button className="text-link" onClick={() => session.addAgentDeskNotes(leftOut)}>add all</button>
    </div>
  );
}

type YourReviewProps = { session: ReviewSession; data: WalkthroughData };

/** Mod+Enter anywhere in the box submits; submit still asks first. */
function submitOnModEnter(posting: ReturnType<typeof useSubmit>) {
  return (event: KeyboardEvent) => {
    const isSubmitKey = comboOf(event.nativeEvent) === "Mod+Enter";
    if (isSubmitKey && posting.canPost) {
      event.preventDefault();
      void posting.submit();
    }
  };
}

/** Your drafts so far, the verdict, and one button to post them all. */
export function YourReview({ session, data }: YourReviewProps) {
  const drafts = draftsOf(session, data);
  const own = session.page.pr.kind === "mine";
  const [selected, setSelected] = useState(new Set<string>());
  const chosen = drafts.filter((draft) => selected.has(draft.key) && draft.text.trim());
  const payload = reviewPayload(session, data, new Set(chosen.map((draft) => draft.key)));
  const posting = useSubmit(session, payload, (url) => {
    const sent = Object.fromEntries(chosen.map((draft) => [draft.key, draft.text]));
    session.setState((current) => ({ ...current, postedUrl: url, postedDrafts: { ...current.postedDrafts, ...sent } }));
    setSelected(new Set());
  });
  useWidgetKeys("yourReview", posting.canPost);
  const selectable = drafts.filter((draft) => draft.text.trim());
  const allSelected = selectable.every((draft) => selected.has(draft.key));
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
  };
  return (
    <div className="your-review" id="your-review" onKeyDown={submitOnModEnter(posting)}>
      <div>
        <div className="your-review-title">{own ? "Your drafts" : "Your review"}</div>
        <div className="small muted">
          {countOf(drafts.length, "draft")}
          {own && selectable.length > 0 ? (
            <button className="text-link select-drafts" disabled={posting.isPosting}
              onClick={() => setSelected(new Set(allSelected ? [] : selectable.map((draft) => draft.key)))}>
              {allSelected ? "Clear selection" : "Select all"}
            </button>
          ) : null}
        </div>
        {!own ? <LeftOutNotes session={session} /> : null}
      </div>
      {drafts.length ? (
        <div className="draft-list">
          {drafts.map((draft) => own ? (
            <div className="selectable-draft" key={draft.key}>
              <input type="checkbox" aria-label={`Post comment on ${draft.location}`} disabled={posting.isPosting || !draft.text.trim()}
                checked={selected.has(draft.key)} onChange={() => toggle(draft.key)} />
              <DraftItem draft={draft} />
            </div>
          ) : <DraftItem key={draft.key} draft={draft} />)}
        </div>
      ) : null}
      {!own ? (
        <div className="seg" role="radiogroup" aria-label="Verdict">
          {VERDICTS.map((option) => (
            <label key={option.event} className="seg-opt">
              <input type="radio" name="verdict" checked={payload.event === option.event}
                onChange={() => session.setState((current) => ({ ...current, verdict: option.event }))} />
              {option.label}
            </label>
          ))}
        </div>
      ) : null}
      <button className="btn btn-primary btn-block" disabled={!posting.canPost} onClick={() => void posting.submit()}>
        <Icon name="github" /> {posting.isPosting ? "Posting…" : own ? "Post selected comments" : "Submit review"}
      </button>
      {posting.error ? <div className="composer-error">Could not confirm posting. {posting.error}. Check GitHub before retrying.</div> : null}
      {session.state.postedUrl ? <div className="small">Last post confirmed. <a href={session.state.postedUrl} target="_blank" rel="noreferrer">Open on GitHub</a></div> : null}
    </div>
  );
}
