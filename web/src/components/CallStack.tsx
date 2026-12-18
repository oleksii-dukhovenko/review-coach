import { useEffect, useState } from "react";

import { api, type CallFrame, type CallSearch, type PrRoute, type Reference, type ReferenceQuery } from "../api.ts";
import { OpenInEditor } from "./OpenInEditor.tsx";

type Props = { route: PrRoute; query: ReferenceQuery; onJump: (site: Reference) => void };

function sameFunction(a: CallFrame, b: CallFrame) {
  const x = a.definition;
  const y = b.definition;
  return x.file === y.file && x.line === y.line && x.column === y.column;
}

function Location({ frame, onJump }: { frame: CallFrame; onJump: Props["onJump"] }) {
  const { file, line } = frame.site;
  return (
    <button className="text-link mono" title={file} onClick={() => onJump(frame.site)}>
      {file.split("/").at(-1)}:{line}
    </button>
  );
}

export function CallStack({ route, query, onJump }: Props) {
  const [path, setPath] = useState<CallFrame[]>([]);
  const [result, setResult] = useState<CallSearch>();
  const [error, setError] = useState("");
  const top = path.at(-1);

  const follow = (next: CallFrame[]) => {
    setResult(undefined);
    setError("");
    setPath(next);
  };

  useEffect(() => {
    let active = true;
    const point = top ? { ...query, ...top.definition, word: top.name } : query;
    void api.callers(route, point).then((found) => {
      if (!active) return;
      if (top && !sameFunction(top, found.target)) {
        setError("The function could not be matched to its definition.");
        return;
      }
      setResult(found);
    }, (failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [top, query, route.owner, route.repo, route.number]);

  const frames = path.length ? path : result ? [result.target] : [];
  return (
    <section className="call-stack" aria-label="Call stack">
      <div className="muted small">Possible callers from source{result ? ` · ${result.engine}` : ""}. The PR was not run.</div>
      {frames.map((frame, index) => (
        <div className="call-frame" key={index}>
          <strong className="mono">{frame.name}</strong>
          <Location frame={frame} onJump={onJump} />
          <OpenInEditor route={route} file={frame.site.file} line={frame.site.line} className="text-link" />
          {index < frames.length - 1 ? <button className="text-link" onClick={() => follow(path.slice(0, index + 1))}>Back here</button> : null}
        </div>
      ))}
      {error ? <p role="alert">{error}</p> : !result ? <p role="status">Finding callers…</p> : (
        <>
          <div className="call-heading">{result.total ? `What calls ${result.target.name}?` : "No callers found in this checkout."}</div>
          {result.total > result.callers.length ? <div>Showing {result.callers.length} of {result.total} calls.</div> : null}
          {result.callers.map((caller, index) => {
            const repeats = frames.some((frame) => sameFunction(frame, caller));
            return (
              <div className="call-option" key={index}>
                <button className="text-link mono" disabled={repeats} onClick={() => follow([...frames, caller])}>
                  {caller.name}{repeats ? " (recursive)" : " →"}
                </button>
                <Location frame={caller} onJump={onJump} />
                <code>{caller.site.text.trim()}</code>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
