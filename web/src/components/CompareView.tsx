import { useLayoutEffect, useMemo, useRef, useState } from "react";

import type { DiffFile, DiffLine, FileView } from "../api.ts";
import { CodeStage, SyncedGutter } from "../essay/DiffGutter.tsx";
import { foldRows, type FoldedRun } from "../essay/model.ts";
import { splitShownRows, wholeFileLines, type SplitRow } from "../essay/splitRows.ts";
import { commentFlags } from "./commentLines.ts";
import { languageForFile, renderCodeLine, renderComparison } from "./highlight.ts";

type Side = "left" | "right";

type LineLook = { language: string | undefined; isComment: Map<DiffLine, boolean> };

function Half({ line, other, side, look }: { line?: DiffLine; other?: DiffLine; side: Side; look: LineLook }) {
  if (!line) return <div className="fig-half is-empty" />;
  const isComment = look.isComment.get(line) ?? false;
  const html = other && other !== line
    ? renderComparison(line.text, other.text, look.language, isComment)
    : renderCodeLine(line.text, look.language, isComment);
  return (
    <div className={`fig-half is-${line.kind}`}>
      <span className="fig-gutter" />
      <span className="fig-number">{side === "left" ? line.oldLine : line.newLine}</span>
      <span className="code" dangerouslySetInnerHTML={{ __html: html || " " }} />
    </div>
  );
}

function PairRow({ row, look, isTarget }: { row: SplitRow; look: LineLook; isTarget: boolean }) {
  const isChange = row.left?.kind === "del" || row.right?.kind === "add";
  return (
    <div className={isTarget ? "fig-row compare-target" : "fig-row"} data-change={isChange ? "" : undefined}>
      <Half line={row.left} other={row.right} side="left" look={look} />
      <Half line={row.right} other={row.left} side="right" look={look} />
    </div>
  );
}

// - The same unchanged lines fold on both sides, so each side gets its own wavy line.
function FoldRow({ fold, onOpen }: { fold: FoldedRun; onOpen: () => void }) {
  const count = fold.lines.length;
  const label = `Show ${count} folded line${count === 1 ? "" : "s"}`;
  return (
    <div className="fig-row compare-fold-row">
      {(["left", "right"] as const).map((side) => (
        <button key={side} className="fig-half compare-fold" onClick={onOpen} title={label} aria-label={label}>
          <span className="fig-gutter" />
          <span className="fig-number">⋯</span>
          <span className="compare-wave" />
          <span className="compare-fold-count">{count} line{count === 1 ? "" : "s"}</span>
        </button>
      ))}
    </div>
  );
}

/** Both whole files side by side, unchanged stretches folded, the sides kept in step as in JetBrains. */
export function CompareView({ view, diff, targetLine }: { view: FileView; diff: DiffFile; targetLine: number }) {
  const lines = useMemo(() => wholeFileLines(view.lines, diff), [view, diff]);
  const look = useMemo<LineLook>(() => {
    const flags = commentFlags(lines.map((line) => line.text), diff.path);
    return { language: languageForFile(diff.path), isComment: new Map(lines.map((line, lineIndex) => [line, flags[lineIndex]])) };
  }, [lines]);
  const [openFolds, setOpenFolds] = useState<Set<string>>(new Set());
  const items = useMemo(() => {
    const figure = { id: `compare:${diff.path}`, file: diff.path, lines, firstLine: 1, lastLine: view.lines.length, questionsAfter: [] };
    const isPinned = (line: DiffLine) => line.kind !== "ctx" || line.newLine === targetLine;
    return splitShownRows(foldRows(figure, isPinned), openFolds);
  }, [lines, targetLine, openFolds]);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = body.current?.closest(".code-spacer")?.parentElement;
    const target = body.current?.querySelector<HTMLElement>(".compare-target");
    if (scroller && target) scroller.scrollTop = target.offsetTop - scroller.clientHeight / 3;
  }, [lines, targetLine]);
  return (
    <CodeStage className="code-figure is-split is-synced compare-view">
      <div className="diff-sides"><span>Before</span><span>After</span></div>
      <div className="fig-body" ref={body}>
        <SyncedGutter />
        {items.map((item) => (item.kind === "fold"
          ? <FoldRow key={item.id} fold={item} onOpen={() => setOpenFolds((current) => new Set(current).add(item.id))} />
          : <PairRow key={`${item.row.left?.oldLine}:${item.row.right?.newLine}`} row={item.row} look={look} isTarget={item.row.right?.newLine === targetLine} />))}
      </div>
    </CodeStage>
  );
}
