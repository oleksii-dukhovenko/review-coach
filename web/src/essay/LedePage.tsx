import { useState, type MouseEvent, type ReactNode } from "react";

import type { WalkthroughData } from "../api.ts";
import { Markdown } from "../components/basics.tsx";
import { Icon } from "../components/Icon.tsx";
import { StoryMap } from "../components/StoryMap.tsx";
import { Working } from "../components/Working.tsx";
import { focusQuietly, useKeys, type KeyHandler } from "../keys.ts";
import { PrHeader, PrTabs, type PrTab } from "../pages/PrHeader.tsx";
import { BeforeAfter, ChangesBanner, GlossaryTerm, RemovedCodeSection } from "../pages/WalkthroughSections.tsx";
import { AgentDeskCard } from "./AgentDeskCard.tsx";
import { attentionItems, startHereOf, type AttentionItem, type AttentionRisk, type EssayStep } from "./model.ts";
import { firstUnread, isStepDone } from "./progress.ts";
import type { EssayView, ReviewSession } from "./session.ts";

type LedeProps = {
  session: ReviewSession;
  data: WalkthroughData;
  steps: EssayStep[];
  goTo: (view: EssayView) => void;
  // - Auto-update, Start over, GitHub.
  actions: ReactNode;
  // - Preparing and out-of-date notices, shown under the header.
  banners?: ReactNode;
  // - "Comments waiting on you" for your own PRs.
  extra?: ReactNode;
  // - Fetches the page data again.
  onReload: () => void;
};

type Story = WalkthroughData["walkthrough"]["story"];

type OpenLine = ReviewSession["openLine"];

function Glossary({ story }: { story: Story }) {
  if (story.glossary.length === 0) return null;
  return (
    <div className="glossary-row">
      <span className="small muted">Words you'll see:</span>
      {story.glossary.map((entry) => <GlossaryTerm key={entry.term} entry={entry} />)}
    </div>
  );
}

function StartHereLine({ label, text }: { label: string; text: string }) {
  if (!text) return null;
  return <div className="start-here-line"><dt>{label}</dt><dd>{text}</dd></div>;
}

/** Problem, fix and how you'd notice, before any code. */
function StartHereCard({ story }: { story: Story }) {
  const lines = startHereOf(story);
  return (
    <section className="lede-card start-here">
      <h2>Start here</h2>
      <dl className="start-here-lines">
        <StartHereLine label="The problem" text={lines.problem} />
        <StartHereLine label="The fix" text={lines.fix} />
        <StartHereLine label="How you'd notice" text={lines.howYouNotice} />
      </dl>
      <Glossary story={story} />
    </section>
  );
}

type ShouldExist = WalkthroughData["walkthrough"]["shouldExist"];

const VERDICT_LABEL: Record<ShouldExist["verdict"], string> = {
  yes: "Yes", probably: "Probably", unclear: "Unclear", "probably-not": "Probably not",
};

/**
 * Should this PR exist at all, and why.
 * - Older walkthroughs have no answer.
 */
function ShouldExistCard({ shouldExist }: { shouldExist: ShouldExist | undefined }) {
  if (!shouldExist?.answer) return null;
  return (
    <section className="lede-card should-exist">
      <h2>Should this even exist?</h2>
      <p className="should-exist-answer">
        <span className={`verdict verdict-${shouldExist.verdict}`}>{VERDICT_LABEL[shouldExist.verdict]}</span> {shouldExist.answer}
      </p>
      {shouldExist.reasons.length > 0 ? <ul className="should-exist-reasons">{shouldExist.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
    </section>
  );
}

/** What the fact check removed, or that this review never had one. */
export function factCheckText(leftOut: number | undefined): string {
  if (leftOut === undefined) return "This review was written before fact checking. Choose Start over to have every claim checked.";
  if (leftOut === 0) return "A second Claude checked every claim against the code.";
  return `A second Claude checked every claim against the code. ${leftOut} it could not prove ${leftOut === 1 ? "was" : "were"} left out.`;
}

const RISK_LABEL: Record<AttentionRisk, string> = { problem: "Problem", hard: "Look closely", low: "Low risk" };

function AttentionList({ items, goTo }: { items: AttentionItem[]; goTo: (view: EssayView) => void }) {
  if (items.length === 0) return null;
  return (
    <section className="lede-card">
      <h2>Where to look hardest</h2>
      <ol className="attention-list">
        {items.map((item, itemIndex) => (
          <li key={`${item.title}:${itemIndex}`} className={`is-${item.risk}`}>
            <span className={`risk-badge risk-${item.risk}`}>{RISK_LABEL[item.risk]}</span>
            <div>
              <div className="attention-title">{item.title}</div>
              <p className="attention-body">{item.body} <button className="step-ref" onClick={() => goTo({ kind: "step", index: item.stepIndex, change: 0 })}>{item.stepRef}</button></p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function diffStats(data: WalkthroughData) {
  const lines = data.files.flatMap((file) => file.hunks.flatMap((hunk) => hunk.lines));
  return { files: data.files.length, adds: lines.filter((line) => line.kind === "add").length, dels: lines.filter((line) => line.kind === "del").length };
}

function isGuidePending(session: ReviewSession): boolean {
  const status = session.page.guide?.status;
  return status === "queued" || status === "building";
}

function GuideStatus({ session }: { session: ReviewSession }) {
  if (!isGuidePending(session)) return null;
  return <p className="small muted guide-status"><Working size={13}>Writing the user story. The steps change when it is done.</Working></p>;
}

function firstOpenStep(steps: EssayStep[], session: ReviewSession): EssayStep | undefined {
  return steps.find((step) => !isStepDone(step, session.state));
}

function nextAction(steps: EssayStep[], session: ReviewSession, goTo: (view: EssayView) => void): { label: string; go: () => void } {
  const unread = firstUnread(steps, session.state);
  if (!unread) return { label: "Finish review", go: () => goTo({ kind: "finish" }) };
  const isFresh = unread.index === 0 && unread.change === 0;
  if (isFresh) return { label: "Start reading", go: () => goTo({ kind: "story" }) };
  return { label: "Continue reading", go: () => goTo({ kind: "step", ...unread }) };
}

function StepMark({ isDone, isNext }: { isDone: boolean; isNext: boolean }) {
  if (isDone) return <span className="plan-mark is-done"><Icon name="check" size={12} /></span>;
  return <span className={`plan-mark ${isNext ? "is-next" : ""}`} />;
}

/** The steps in reading order, what is done, and the button that picks up where you left off. */
function ReadingPlan({ session, steps, data, goTo }: { session: ReviewSession; steps: EssayStep[]; data: WalkthroughData; goTo: (view: EssayView) => void }) {
  const total = steps.reduce((sum, step) => sum + step.minutes, 0);
  const doneCount = steps.filter((step) => isStepDone(step, session.state)).length;
  const next = firstOpenStep(steps, session);
  const action = nextAction(steps, session, goTo);
  const stats = diffStats(data);
  return (
    <aside id={READING_PLAN_ID} className="lede-aside" aria-label="Reading plan">
      <section className="lede-card reading-plan">
        <div className="plan-head"><h2>Reading plan</h2><span className="small muted">about {total} min</span></div>
        <div className="reading-progress">
          <div className="progress-track"><div style={{ width: `${steps.length ? Math.round((doneCount / steps.length) * 100) : 0}%` }} /></div>
          <span>{doneCount} of {steps.length} steps read</span>
        </div>
        <ol className="plan-list">
          {steps.map((step) => (
            <li key={step.index}>
              <button className={`plan-step ${step === next ? "is-next" : ""}`} onClick={() => goTo({ kind: "step", index: step.index, change: 0 })}>
                <StepMark isDone={isStepDone(step, session.state)} isNext={step === next} />
                <span className="plan-title">{step.title}</span>
                <span className="small muted">{step.minutes} min</span>
              </button>
            </li>
          ))}
        </ol>
        <GuideStatus session={session} />
        <button className="btn btn-primary" onClick={action.go}>{action.label}</button>
      </section>
      <section className="lede-card lede-stats">
        <span className="mono">{stats.files} files</span>
        <span className="mono added-count">+{stats.adds}</span>
        <span className="mono deleted-count">−{stats.dels}</span>
        <button className="link-button" onClick={() => goTo({ kind: "files" })}>See all</button>
      </section>
    </aside>
  );
}

function Background({ session, data }: { session: ReviewSession; data: WalkthroughData }) {
  const { story } = data.walkthrough;
  const hasStoryCard = (story.before && story.after) || story.whatItDoes || story.whyNeeded;
  return (
    <>
      {hasStoryCard ? (
        <section className="lede-card">
          <h2>Before and after</h2>
          <BeforeAfter story={story} />
          <details className="more"><summary>The full story</summary><Markdown text={story.tldr} /><Markdown text={story.whatItDoes} /><Markdown text={story.whyNeeded} /></details>
        </section>
      ) : null}
      <RemovedCodeSection removed={data.removed} />
    </>
  );
}

function OverviewTabs({ steps, data, goTo, session }: { steps: EssayStep[]; data: WalkthroughData; goTo: (view: EssayView) => void; session: ReviewSession }) {
  const tabs: PrTab[] = [
    { label: "Overview", isCurrent: true, onPick: () => goTo({ kind: "lede" }) },
    { label: "Story", count: steps.length, isCurrent: false, onPick: () => goTo({ kind: "story" }) },
    { label: "Files", count: data.files.length, isCurrent: false, onPick: () => goTo({ kind: "files" }) },
    { label: session.page.pr.kind === "review" ? "Finish review" : "Finish", isCurrent: false, onPick: () => goTo({ kind: "finish" }) },
  ];
  return <PrTabs tabs={tabs} />;
}

const READING_PLAN_ID = "reading-plan";

function focusAndShow(element: Element | null): void {
  if (!focusQuietly(element)) return;
  element?.scrollIntoView({ behavior: "smooth", block: "center" });
}

// - Moves focus; leaves the route in the hash alone.
function SkipToReadingPlan() {
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    focusAndShow(document.getElementById(READING_PLAN_ID));
  };
  return <a className="skip-link" href={`#${READING_PLAN_ID}`} onClick={skip}>Skip to reading plan</a>;
}

function openStepKey(steps: EssayStep[], goTo: (view: EssayView) => void, stepNumber: number): KeyHandler {
  return { run: () => goTo({ kind: "step", index: stepNumber - 1, change: 0 }), when: () => stepNumber <= steps.length };
}

type OverviewKeyParts = { steps: EssayStep[]; session: ReviewSession; goTo: (view: EssayView) => void };

/** n for the plan's main button, 1 to 9 for a step, b for how it runs. */
function useOverviewKeys({ steps, session, goTo }: OverviewKeyParts): void {
  const openStep = (stepNumber: number) => openStepKey(steps, goTo, stepNumber);
  useKeys("overview", {
    mainAction: () => nextAction(steps, session, goTo).go(),
    step1: openStep(1), step2: openStep(2), step3: openStep(3),
    step4: openStep(4), step5: openStep(5), step6: openStep(6),
    step7: openStep(7), step8: openStep(8), step9: openStep(9),
    focusStoryMap: () => focusAndShow(document.querySelector("#how-it-runs button")),
  });
}

type MoreProps = { isOpen: boolean; onToggle: () => void; children: ReactNode };

/** Everything past the first read, folded until asked for. */
function MoreAboutThisPr({ isOpen, onToggle, children }: MoreProps) {
  return (
    <div className="lede-more">
      <button className="btn btn-ghost lede-more-toggle" aria-expanded={isOpen} onClick={onToggle}>
        {isOpen ? "Hide the details" : "More about this PR: where to look hardest, the full story"}
      </button>
      {isOpen ? <div className="lede-more-body">{children}</div> : null}
    </div>
  );
}

function StartReadingButton({ steps, session, goTo }: { steps: EssayStep[]; session: ReviewSession; goTo: (view: EssayView) => void }) {
  const action = nextAction(steps, session, goTo);
  return <button className="btn btn-primary lede-start" onClick={action.go}>{action.label} <Icon name="arrowRight" /></button>;
}

/** Front page: start here, how it runs, the rest folded. */
export function LedePage({ session, data, steps, goTo, actions, banners, extra, onReload }: LedeProps) {
  const [isMoreOpen, setMoreOpen] = useState(false);
  useOverviewKeys({ steps, session, goTo });
  return (
    <div className="lede">
      <PrHeader pr={session.page.pr} actions={actions} tabs={<OverviewTabs steps={steps} data={data} goTo={goTo} session={session} />} />
      {banners}
      <ChangesBanner change={data.changes?.at(-1)} onOpenFile={session.openFile} />
      <div className="lede-grid">
        <SkipToReadingPlan />
        <div className="lede-main">
          <p className="small muted">{factCheckText(data.leftOut)}</p>
          <StartHereCard story={data.walkthrough.story} />
          <ShouldExistCard shouldExist={data.walkthrough.shouldExist} />
          <StoryMap route={session.route} walkthrough={data.walkthrough} files={data.files} onOpenLine={session.openLine}
            moments={session.page.guide?.builtFor === session.page.walkthrough?.builtFor ? steps : []} />
          <AgentDeskCard session={session} />
          <StartReadingButton steps={steps} session={session} goTo={goTo} />
          {extra}
          <MoreAboutThisPr isOpen={isMoreOpen} onToggle={() => setMoreOpen(!isMoreOpen)}>
            <AttentionList items={attentionItems(steps, data.walkthrough.hardIdeas)} goTo={goTo} />
            <Background session={session} data={data} />
          </MoreAboutThisPr>
        </div>
        <ReadingPlan session={session} steps={steps} data={data} goTo={goTo} />
      </div>
    </div>
  );
}
