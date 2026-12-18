import { Markdown } from "../components/basics.tsx";
import type { AgentDeskNote } from "./agentDesk.ts";
import type { ReviewSession } from "./session.ts";

type BlockProps = { session: ReviewSession; note: AgentDeskNote };

function NoteChoice({ session, note }: BlockProps) {
  if (note.decision === "added") return <p className="q-status">In your review as a draft comment. Click the line to change it.</p>;
  return (
    <div className="q-links">
      <button className="q-link is-main" onClick={() => session.addAgentDeskNotes([note])}>Add as review comment</button>
      <button className="q-link" onClick={() => session.dismissAgentDeskNote(note)}>Dismiss</button>
    </div>
  );
}

function DismissedNote({ session, note }: BlockProps) {
  return (
    <p className="q-status agent-desk-dismissed">
      Agent Desk comment dismissed · <button className="text-link" onClick={() => session.restoreAgentDeskNote(note)}>undo</button>
    </p>
  );
}

/** One comment Agent Desk drafted: add it to your review or dismiss it. */
export function AgentDeskNoteBlock({ session, note }: BlockProps) {
  if (note.decision === "dismissed") return <DismissedNote session={session} note={note} />;
  return (
    <div className="q-block agent-desk-note">
      <span className="small-caps">Agent Desk · {note.path.split("/").at(-1)}:{note.line}</span>
      <div className="q-coach-text"><Markdown text={note.body} /></div>
      <NoteChoice session={session} note={note} />
    </div>
  );
}

export function AgentDeskNoteList({ session, notes }: { session: ReviewSession; notes: AgentDeskNote[] }) {
  return <>{notes.map((note) => <AgentDeskNoteBlock key={note.decisionKey} session={session} note={note} />)}</>;
}
