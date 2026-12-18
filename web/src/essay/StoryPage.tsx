import type { Guide, WalkthroughData } from "../api.ts";
import { Icon } from "../components/Icon.tsx";
import { Working } from "../components/Working.tsx";
import { useKeys } from "../keys.ts";
import { FocusHeader } from "./FocusHeader.tsx";
import type { Change, EssayStep } from "./model.ts";
import { firstUnread, isChangeRead } from "./progress.ts";
import { RewriteInPlainWords } from "./ReviewMargin.tsx";
import type { EssayView, ReviewSession } from "./session.ts";
import { hasStory } from "./storySteps.ts";

type StoryProps = {
  session: ReviewSession;
  data: WalkthroughData;
  guide: Guide | null;
  steps: EssayStep[];
  goTo: (view: EssayView) => void;
};

type MomentProps = { session: ReviewSession; step: EssayStep; goTo: (view: EssayView) => void };

function ChangeLink({ change, isRead, onOpen }: { change: Change; isRead: boolean; onOpen: () => void }) {
  return (
    <li>
      <button className="story-change" onClick={onOpen}>
        <span className="story-mark">{isRead ? <Icon name="check" size={15} /> : <Icon name="arrowRight" size={15} />}</span>
        <span>{change.title}</span>
      </button>
    </li>
  );
}

function ChangeLinks({ session, step, goTo }: MomentProps) {
  return (
    <ol className="story-changes">
      {step.changes.map((change, changeIndex) => (
        <ChangeLink key={change.key} change={change} isRead={isChangeRead(change, session.state)}
          onOpen={() => goTo({ kind: "step", index: step.index, change: changeIndex })} />
      ))}
    </ol>
  );
}

function BeforeNow({ step }: { step: EssayStep }) {
  return (
    <dl className="story-before-now">
      {step.before ? <div><dt>Before</dt><dd>{step.before}</dd></div> : null}
      {step.now ? <div className="is-now"><dt>Now</dt><dd>{step.now}</dd></div> : null}
    </dl>
  );
}

/** What someone does, what they see, and what the app does about it. */
function Moment({ session, step, goTo }: MomentProps) {
  return (
    <section className="story-moment">
      <div className="story-who">{step.who}</div>
      <div className="story-body">
        <h2>{step.action}</h2>
        <BeforeNow step={step} />
        <ChangeLinks session={session} step={step} goTo={goTo} />
      </div>
    </section>
  );
}

function OutsideTheStory({ session, step, goTo }: MomentProps) {
  return (
    <section className="story-moment">
      <div className="story-who" />
      <div className="story-body"><h3>{step.title}</h3><ChangeLinks session={session} step={step} goTo={goTo} /></div>
    </section>
  );
}

/** The PR as a user story: the first screen of every review. */
export function StoryPage({ session, data, guide, steps, goTo }: StoryProps) {
  const unread = firstUnread(steps, session.state);
  const start = () => goTo(unread ? { kind: "step", ...unread } : { kind: "finish" });
  const isFresh = unread?.index === 0 && unread.change === 0;
  useKeys("story", { start, overview: () => goTo({ kind: "lede" }) });
  return (
    <div className="focus">
      <FocusHeader session={session} data={data} place="The story" goTo={goTo} />
      <article className="essay-article focus-stage is-story">
        <h1>{hasStory(guide) ? guide.headline : data.walkthrough.story.tldr}</h1>
        {hasStory(guide) ? null : <p className="muted"><Working size={14}>Writing the user story. This page updates when it is done.</Working></p>}
        {steps.map((step) => (step.action
          ? <Moment key={step.index} session={session} step={step} goTo={goTo} />
          : <OutsideTheStory key={step.index} session={session} step={step} goTo={goTo} />))}
        <RewriteInPlainWords session={session} data={data} />
      </article>
      <footer className="focus-footer">
        <button className="btn btn-secondary" onClick={() => goTo({ kind: "lede" })}>Overview</button>
        <button className="btn btn-primary focus-next" onClick={start}>{!unread ? "Finish review" : isFresh ? "See the first change" : "Continue reading"}</button>
      </footer>
    </div>
  );
}
