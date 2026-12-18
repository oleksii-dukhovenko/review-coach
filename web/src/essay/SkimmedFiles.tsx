import { useState } from "react";

import { AgentDeskNoteList } from "./AgentDeskNoteBlock.tsx";
import { notesOutsideDiff, type AgentDeskNote } from "./agentDesk.ts";
import { CodeFigure } from "./CodeFigure.tsx";
import type { EssayFile } from "./model.ts";
import { fileAnchorId, type ReviewSession } from "./session.ts";

/** Every note while the diff is closed; open, its lines show their own. */
function notesUnder(file: EssayFile, isOpen: boolean, session: ReviewSession): AgentDeskNote[] {
  if (isOpen) return notesOutsideDiff(session.agentDeskNotes, file.path, file.diff);
  return session.agentDeskNotes.filter((note) => note.path === file.path);
}

function SkimmedFile({ file, session }: { file: EssayFile; session: ReviewSession }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <section className="essay-file skim-file" id={fileAnchorId(file.path)}>
      <button className="skim-toggle" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <span className="mono">{file.path.split("/").at(-1)}</span>
        <span className="muted">{file.diff?.tagReason || "skim"}</span>
        <span className="skim-action">{isOpen ? "Hide" : "Show"}</span>
      </button>
      {isOpen ? file.figures.map((figure) => <CodeFigure key={figure.id} figure={figure} diff={file.diff!} session={session} />) : null}
      <AgentDeskNoteList session={session} notes={notesUnder(file, isOpen, session)} />
    </section>
  );
}

/** Tests and generated files, each closed until you open it. */
export function SkimmedFiles({ files, session }: { files: EssayFile[]; session: ReviewSession }) {
  return <div className="skim-files">{files.map((file) => <SkimmedFile key={file.path} file={file} session={session} />)}</div>;
}
