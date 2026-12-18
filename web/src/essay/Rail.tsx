import { BrandMark } from "../components/BrandMark.tsx";
import { Icon } from "../components/Icon.tsx";
import { KeyHelpButton } from "../components/KeyHelp.tsx";
import { ThemePicker } from "../components/ThemePicker.tsx";
import type { EssayStep } from "./model.ts";
import { isStepDone } from "./progress.ts";
import type { EssayView, ReviewSession } from "./session.ts";

type RailProps = { session: ReviewSession; steps: EssayStep[]; place: "finish" | "files"; goTo: (view: EssayView) => void };

function ReadingProgress({ steps, session }: { steps: EssayStep[]; session: ReviewSession }) {
  const openSteps = steps.filter((step) => !isStepDone(step, session.state));
  const doneShare = (steps.length - openSteps.length) / steps.length;
  const minutesLeft = openSteps.reduce((sum, step) => sum + step.minutes, 0);
  return (
    <div className="reading-progress">
      <span>Reading progress</span>
      <div className="progress-track"><div style={{ width: `${Math.round(doneShare * 100)}%` }} /></div>
      <span>{minutesLeft === 0 ? "All done" : `About ${minutesLeft} min left`}</span>
    </div>
  );
}

function RailStep({ step, session, goTo }: { step: EssayStep; session: ReviewSession; goTo: (view: EssayView) => void }) {
  const isDone = isStepDone(step, session.state);
  return (
    <li className={`rail-step ${isDone ? "is-done" : ""}`}>
      <span className="rail-number">{isDone ? <Icon name="checkCircle" /> : step.index + 1}</span>
      <button className="rail-link" onClick={() => goTo({ kind: "step", index: step.index, change: 0 })}>{step.title}</button>
    </li>
  );
}

/** The sidebar beside Finish and All files. */
export function Rail({ session, steps, place, goTo }: RailProps) {
  const { pr } = session.page;
  return (
    <nav className="essay-rail" aria-label="Steps">
      <a href="#/" className="rail-brand"><BrandMark size={20} /> Review Coach</a>
      <button className="rail-pr" onClick={() => goTo({ kind: "lede" })} title="Back to the overview">
        <span className="small muted">{pr.repo} · #{pr.number}</span>
        <span className="rail-pr-title">{pr.title}</span>
      </button>
      <button className="rail-link rail-files" onClick={() => goTo({ kind: "story" })}><Icon name="book" /> The story</button>
      <button className={`rail-link rail-files ${place === "files" ? "is-current" : ""}`} onClick={() => goTo({ kind: "files" })}>
        <Icon name="files" /> All files &amp; changes
      </button>
      <ol className="rail-steps">
        {steps.map((step) => <RailStep key={step.index} step={step} session={session} goTo={goTo} />)}
        <li className={`rail-step ${place === "finish" ? "is-current" : ""}`}>
          <span className="rail-number">{steps.length + 1}</span>
          <button className="rail-link" onClick={() => goTo({ kind: "finish" })}>Finish &amp; verdict</button>
        </li>
      </ol>
      <ReadingProgress steps={steps} session={session} />
      <KeyHelpButton />
      <ThemePicker />
    </nav>
  );
}
