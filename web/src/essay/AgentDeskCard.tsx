import type { AgentDeskReview } from "../api.ts";
import { Markdown } from "../components/basics.tsx";
import { isSameCommit, type AgentDeskNote } from "./agentDesk.ts";
import type { ReviewSession } from "./session.ts";

type Finding = AgentDeskReview["findings"][number];

const LEVEL_LABEL: Record<Finding["level"], string> = { must_fix: "Must fix", should_fix: "Should fix", note: "Note" };

const LEVEL_RISK: Record<Finding["level"], string> = { must_fix: "problem", should_fix: "hard", note: "low" };

function FindingItem({ finding }: { finding: Finding }) {
  return (
    <li>
      <span className={`risk-badge risk-${LEVEL_RISK[finding.level]}`}>{LEVEL_LABEL[finding.level]}</span>
      <div>
        <div className="attention-title">{finding.title}</div>
        <div className="attention-body"><Markdown text={finding.why} /></div>
      </div>
    </li>
  );
}

function NoteLink({ session, note }: { session: ReviewSession; note: AgentDeskNote }) {
  const fileName = note.path.split("/").at(-1);
  return <li><button className="text-link mono" onClick={() => session.openLine(note.path, note.line, "RIGHT")}>{fileName}:{note.line}</button></li>;
}

function OpenNotes({ session }: { session: ReviewSession }) {
  const openNotes = session.openAgentDeskNotes;
  if (openNotes.length === 0) return null;
  return (
    <>
      <p>Comments to decide on, beside their code:</p>
      <ul className="agent-desk-links">{openNotes.map((note) => <NoteLink key={note.decisionKey} session={session} note={note} />)}</ul>
    </>
  );
}

/** What Agent Desk found in its own review of this PR. */
export function AgentDeskCard({ session }: { session: ReviewSession }) {
  const review = session.page.agentDesk;
  if (!review) return null;
  return (
    <section className="lede-card">
      <h2>What Agent Desk found</h2>
      {isSameCommit(session.page) ? null : <p className="small muted">It read a different commit, so its comments are not shown beside the code.</p>}
      <ol className="attention-list">{review.findings.map((finding) => <FindingItem key={finding.title} finding={finding} />)}</ol>
      <OpenNotes session={session} />
    </section>
  );
}
