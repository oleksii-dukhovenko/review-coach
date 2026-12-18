import { useEffect, useMemo, type ReactNode } from "react";

import { api, type Guide, type PrPageData, type PrRoute, type WalkthroughData } from "../api.ts";
import { FileViewer } from "../components/FileViewer.tsx";
import { focusPageHeading, useKeys } from "../keys.ts";
import { AgentDeskNoteList } from "./AgentDeskNoteBlock.tsx";
import { FilesPage } from "./FilesPage.tsx";
import { ChangePage } from "./ChangePage.tsx";
import { LedePage } from "./LedePage.tsx";
import type { EssayStep } from "./model.ts";
import { firstUnread } from "./progress.ts";
import { Rail } from "./Rail.tsx";
import { YourReview } from "./ReviewMargin.tsx";
import { useReviewSession, type EssayView, type ReviewSession } from "./session.ts";
import { StoryPage } from "./StoryPage.tsx";
import { buildSteps, hasStory } from "./storySteps.ts";

type EssayReviewProps = {
  route: PrRoute;
  page: PrPageData;
  view: EssayView;
  goTo: (view: EssayView) => void;
  actions: ReactNode;
  // - Preparing and out-of-date notices: under the header on the overview, on top elsewhere.
  banners?: ReactNode;
  extra?: ReactNode;
  // - Fetches the page data again.
  onReload: () => void;
};

function readyGuide(page: PrPageData): Guide | null {
  return page.guide?.builtAt ? (page.guide.data as Guide | null) : null;
}

/** Agent Desk comments still to decide on, before posting. */
function UndecidedNotes({ session }: { session: ReviewSession }) {
  const notes = session.openAgentDeskNotes;
  if (notes.length === 0) return null;
  return (
    <section>
      <h2>Agent Desk comments you haven't decided on</h2>
      <p className="essay-p">These are not in your review yet. Add or dismiss each one.</p>
      <AgentDeskNoteList session={session} notes={notes} />
    </section>
  );
}

function FinishPage({ session, data, steps, goTo, canGiveVerdict }: { session: ReviewSession; data: WalkthroughData; steps: EssayStep[]; goTo: (view: EssayView) => void; canGiveVerdict: boolean }) {
  return (
    <div className="essay-step">
      <Rail session={session} steps={steps} place="finish" goTo={goTo} />
      <article className="essay-article">
        <div className="small-caps">Finish</div>
        <h1 className="essay-title">{canGiveVerdict ? "Your verdict" : "Your comments"}</h1>
        <p className="essay-p">{canGiveVerdict
          ? "Read your drafts once more, pick a verdict, and post. Nothing goes to GitHub until you press Submit review."
          : "Choose which drafts to post on your own PR. Unchecked drafts stay private."}</p>
        {canGiveVerdict ? <UndecidedNotes session={session} /> : null}
        {canGiveVerdict ? (
          <>
            <label className="small-caps" htmlFor="review-summary">Summary (optional)</label>
            <textarea id="review-summary" className="input finish-summary" value={session.state.summary}
              onChange={(event) => session.setState((current) => ({ ...current, summary: event.target.value }))} />
          </>
        ) : null}
        <YourReview session={session} data={data} />
      </article>
    </div>
  );
}

function clampView(view: EssayView, steps: EssayStep[]): EssayView {
  if (view.kind !== "step") return view;
  return steps[view.index]?.changes[view.change] ? view : { kind: "story" };
}

/** The g o, g u, g s, g f and g d jumps between the review's views. */
function useJumpKeys(steps: EssayStep[], session: ReviewSession, goTo: (view: EssayView) => void): void {
  const goToFirstUnread = () => goTo({ kind: "step", ...(firstUnread(steps, session.state) ?? { index: 0, change: 0 }) });
  useKeys("prReview", {
    goOverview: () => goTo({ kind: "lede" }),
    goStory: () => goTo({ kind: "story" }),
    goSteps: goToFirstUnread,
    goFiles: () => goTo({ kind: "files" }),
    goFinish: () => goTo({ kind: "finish" }),
  });
}

// - A pending jump to a line takes focus later.
function useTopOnViewChange(shown: EssayView, session: ReviewSession): void {
  useEffect(() => {
    window.scrollTo(0, 0);
    focusPageHeading();
    session.setComposer(null);
  }, [shown.kind, shown.kind === "step" ? `${shown.index}:${shown.change}` : ""]);
}

// - Refresh cached guides missing change steps.
function useStoryForOldGuide(route: PrRoute, guide: Guide | null, onReload: () => void): void {
  const isOld = guide !== null && (!hasStory(guide) ||
    guide.moments.some((moment) => moment.changes.some((change) => !Array.isArray(change.steps))));
  useEffect(() => {
    if (isOld) void api.prepareGuide(route).then(onReload);
  }, [isOld]);
}

/** The walkthrough as a front page and an essay per step. */
export function EssayReview({ route, page, view, goTo, actions, banners, extra, onReload }: EssayReviewProps) {
  const data = page.walkthrough!.data as WalkthroughData;
  const guide = readyGuide(page);
  const steps = useMemo(() => buildSteps(data, guide), [page.walkthrough?.builtAt, page.guide?.builtAt]);
  const shown = clampView(view, steps);
  const session = useReviewSession(route, page, data.files, steps, shown, goTo);
  const canGiveVerdict = page.pr.kind === "review";
  useTopOnViewChange(shown, session);
  useJumpKeys(steps, session, goTo);
  useStoryForOldGuide(route, page.guide?.status === "ready" ? guide : null, onReload);
  return (
    <>
      {shown.kind === "lede" ? null : <div className="pr-banners">{banners}</div>}
      {shown.kind === "lede" ? <LedePage session={session} data={data} steps={steps} goTo={goTo} actions={actions} banners={banners} extra={extra} onReload={onReload} /> : null}
      {shown.kind === "story" ? <StoryPage session={session} data={data} guide={guide} steps={steps} goTo={goTo} /> : null}
      {shown.kind === "step" ? <ChangePage key={`${shown.index}:${shown.change}:${steps[shown.index].changes[shown.change].key}`} session={session} data={data} steps={steps} place={shown} goTo={goTo} /> : null}
      {shown.kind === "finish" ? <FinishPage session={session} data={data} steps={steps} goTo={goTo} canGiveVerdict={canGiveVerdict} /> : null}
      {shown.kind === "files" ? <FilesPage session={session} data={data} steps={steps} goTo={goTo} /> : null}
      <FileViewer route={route} viewer={session.viewer} files={data.files} />
    </>
  );
}
