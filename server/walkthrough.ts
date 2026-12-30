import { randomUUID } from "node:crypto";

import { ensureCheckout, type Checkout } from "./checkout.ts";
import { askClaudeWithRetry, type BuiltJob } from "./claude.ts";
import { config } from "./config.ts";
import { readInterdiff, readPrDiff } from "./diff.ts";
import { tagFiles } from "./fileTags.ts";
import { factCheck, type FactChecked } from "./factCheck.ts";
import { sourceReaderFor } from "./proofCheck.ts";
import { threadStamps } from "./jobKinds.ts";
import { guidePrompt, triagePrompt, walkthroughPrompt, walkthroughUpdatePrompt, type NamedText } from "./prompts.ts";
import { readTicket } from "./linearTicket.ts";
import { traceRemovedCode } from "./removedCode.ts";
import { collectReviewContext } from "./reviewContext.ts";
import { personalRules, type RuleText } from "./rules.ts";
import {
  guideJsonSchema, guideSchema, triageJsonSchema, triageSchema, walkthroughJsonSchema, walkthroughSchema,
  walkthroughUpdateJsonSchema, walkthroughUpdateSchema, type Guide, type ThreadVerdict, type Triage, type Walkthrough, type WalkthroughUpdate,
} from "./schemas.ts";
import type { DiffFile, PullRequest, RemovedSymbol, ReviewThread } from "./types.ts";
import { mergeUpdate, planUpdate, type UpdatePlan, type WalkthroughChange } from "./walkthroughMerge.ts";

export type WalkthroughData = {
  walkthrough: Walkthrough;
  files: DiffFile[];
  removed: RemovedSymbol[];
  changes?: WalkthroughChange[];
  // - True once every note, and every question, follows the plain-words rules.
  plainNotes?: boolean;
  plainQuestions?: boolean;
  // - How many claims the fact check removed; missing on reviews it never saw.
  leftOut?: number;
};

export type TriageData = { triage: Triage; files: DiffFile[] };

type ReviewDocuments = { rules?: RuleText[]; ticket?: string };

/** The texts besides code that a claim may quote. */
function documentsFor(pr: PullRequest, { rules = [], ticket = "" }: ReviewDocuments): NamedText[] {
  const comments = pr.openThreads.flatMap((thread) => thread.comments.map((comment) => comment.body)).join("\n");
  const documents = [
    { name: "pr_title", text: pr.title },
    { name: "pr_description", text: pr.body },
    { name: "pr_ticket", text: ticket },
    { name: "pr_comments", text: comments },
    { name: "reader_rules", text: personalRules() },
    ...rules,
  ];
  return documents.filter((document) => document.text !== "");
}

type CheckInput = { pr: PullRequest; checkout: Checkout; files: DiffFile[] } & ReviewDocuments;

function checkFacts<T>(data: T, { pr, checkout, files, rules, ticket }: CheckInput): Promise<FactChecked<T>> {
  const readSource = sourceReaderFor(checkout.worktree, checkout.mergeBase);
  return factCheck(data, { pr, files, worktree: checkout.worktree, readSource, documents: documentsFor(pr, { rules, ticket }) });
}

/** A thread whose verdict could not be proven: you decide, with no ready-made reply. */
export function unprovenThread(thread: ThreadVerdict): ThreadVerdict {
  const why = "The code did not prove this comment right or wrong. Read it yourself before you answer.";
  return { ...thread, verdict: "unsure", meaning: "Not explained: the explanation could not be proven.", why, example: "", draftReply: "", proposedFix: "" };
}

/** Every thread stays, since each one still needs your answer. */
async function checkTriage(triage: Triage, input: CheckInput): Promise<BuiltJob<Triage>> {
  const checked = await checkFacts(triage, input);
  const provenById = new Map(checked.data.threads.map((thread) => [thread.threadId, thread]));
  const threads = triage.threads.map((thread) => provenById.get(thread.threadId) ?? unprovenThread(thread));
  return { data: { threads }, sessionId: checked.sessionId };
}

/** The walkthrough with every claim checked against the PR's code. */
export async function checkWalkthrough(pr: PullRequest, data: WalkthroughData): Promise<BuiltJob<WalkthroughData>> {
  const checkout = await ensureCheckout(pr);
  const context = await collectReviewContext(pr, checkout.worktree, data.files.map((file) => file.path));
  const checked = await checkFacts(data.walkthrough, { pr, checkout, files: data.files, ...context });
  return { data: { ...data, walkthrough: checked.data, leftOut: checked.leftOut }, sessionId: checked.sessionId };
}

async function readTaggedDiff(worktree: string, mergeBase: string, pr: PullRequest): Promise<DiffFile[]> {
  return tagFiles(await readPrDiff(worktree, mergeBase, pr.headSha));
}

export async function buildWalkthrough(pr: PullRequest): Promise<BuiltJob<WalkthroughData>> {
  const checkout = await ensureCheckout(pr);
  const files = await readTaggedDiff(checkout.worktree, checkout.mergeBase, pr);
  const removed = await traceRemovedCode(checkout.mirror, files, checkout.mergeBase, pr.headSha);
  const context = await collectReviewContext(pr, checkout.worktree, files.map((file) => file.path));
  const built = await askClaudeWithRetry({
    cwd: checkout.worktree,
    prompt: walkthroughPrompt({ pr, files, removed, context }),
    jsonSchema: walkthroughJsonSchema,
    parse: (raw) => walkthroughSchema.parse(raw),
    addDirs: [config.conceptsDir],
  });
  return checkWalkthrough(pr, { walkthrough: built.data, files, removed, plainNotes: true, plainQuestions: true });
}

export async function buildTriage(pr: PullRequest): Promise<BuiltJob<TriageData>> {
  const checkout = await ensureCheckout(pr);
  const files = await readTaggedDiff(checkout.worktree, checkout.mergeBase, pr);
  const built = await askClaudeWithRetry({
    cwd: checkout.worktree,
    prompt: triagePrompt({ pr, files }),
    jsonSchema: triageJsonSchema,
    parse: (raw) => triageSchema.parse(raw),
    addDirs: [config.conceptsDir],
  });
  const checked = await checkTriage(built.data, { pr, checkout, files });
  return { data: { triage: checked.data, files }, sessionId: checked.sessionId };
}

export type PreviousBuild<T> = { data: T; builtFor: string; sessionId: string | null };

type UpdateContext = { pr: PullRequest; worktree: string; mirror: string; files: DiffFile[]; previous: PreviousBuild<WalkthroughData> };

function updateIdPrefix(pr: PullRequest): string {
  return `u${pr.headSha.slice(0, 7)}-`;
}

async function askForUpdate(context: UpdateContext, plan: UpdatePlan): Promise<BuiltJob<WalkthroughUpdate>> {
  const { pr, files, previous } = context;
  const redoFiles = files.filter((file) => plan.redo.includes(file.path));
  const oldStops = previous.data.walkthrough.tour.filter((stop) => plan.redo.includes(stop.file));
  return askClaudeWithRetry({
    cwd: context.worktree,
    prompt: walkthroughUpdatePrompt({
      pr, files, redoFiles, oldStops, walkthrough: previous.data.walkthrough, idPrefix: updateIdPrefix(pr),
      interdiff: await readInterdiff(context.mirror, previous.builtFor, pr.headSha, plan.redo),
      context: await collectReviewContext(pr, context.worktree, plan.redo),
    }),
    jsonSchema: walkthroughUpdateJsonSchema,
    parse: (raw) => walkthroughUpdateSchema.parse(raw),
    addDirs: [config.conceptsDir],
  });
}

function withLatestSummary(changes: WalkthroughChange[], provenSummary: string): WalkthroughChange[] {
  const summary = provenSummary || "New commits changed the files below.";
  return changes.map((change, changeIndex) => (changeIndex === changes.length - 1 ? { ...change, summary } : change));
}

/**
 * Rewrites only files whose changes changed, then checks every claim again.
 * - A change in one file can make a note on another wrong.
 */
export async function updateWalkthrough(pr: PullRequest, previous: PreviousBuild<WalkthroughData>): Promise<BuiltJob<WalkthroughData>> {
  const checkout = await ensureCheckout(pr);
  const files = await readTaggedDiff(checkout.worktree, checkout.mergeBase, pr);
  const removed = await traceRemovedCode(checkout.mirror, files, checkout.mergeBase, pr.headSha);
  const plan = planUpdate(previous.data, files);
  const context = { pr, worktree: checkout.worktree, mirror: checkout.mirror, files, previous };
  const asked = plan.redo.length > 0 ? await askForUpdate(context, plan) : undefined;
  const change = { fromSha: previous.builtFor, toSha: pr.headSha, at: new Date().toISOString() };
  const merged = mergeUpdate({ previous: previous.data, plan, update: asked?.data, newFiles: files, removed, change, idPrefix: updateIdPrefix(pr) });
  const toCheck = { walkthrough: merged.walkthrough, sinceLastTime: asked?.data.sinceLastTime ?? "" };
  const reviewContext = await collectReviewContext(pr, checkout.worktree, files.map((file) => file.path));
  const checked = await checkFacts(toCheck, { pr, checkout, files, ...reviewContext });
  const changes = asked ? withLatestSummary(merged.changes ?? [], checked.data.sinceLastTime) : merged.changes;
  const { plainNotes, plainQuestions } = previous.data;
  return { data: { ...merged, walkthrough: checked.data.walkthrough, changes, plainNotes, plainQuestions, leftOut: checked.leftOut }, sessionId: checked.sessionId };
}

function threadsNeedingTriage(pr: PullRequest, previousFingerprint: string): ReviewThread[] {
  const stamps = threadStamps(previousFingerprint);
  const isNewOrAnswered = (thread: ReviewThread) => stamps.get(thread.id) !== String(thread.comments.at(-1)?.databaseId);
  return pr.openThreads.filter(isNewOrAnswered);
}

/** Triages only threads that are new or got a new comment. */
export async function updateTriage(pr: PullRequest, previous: PreviousBuild<TriageData>): Promise<BuiltJob<TriageData>> {
  const changed = threadsNeedingTriage(pr, previous.builtFor);
  const changedIds = new Set(changed.map((thread) => thread.id));
  const openIds = new Set(pr.openThreads.map((thread) => thread.id));
  const keptVerdicts = previous.data.triage.threads.filter((verdict) => openIds.has(verdict.threadId) && !changedIds.has(verdict.threadId));
  if (changed.length === 0) return { data: { ...previous.data, triage: { threads: keptVerdicts } }, sessionId: previous.sessionId ?? randomUUID() };
  const built = await buildTriage({ ...pr, openThreads: changed });
  return { data: { ...built.data, triage: { threads: [...keptVerdicts, ...built.data.triage.threads] } }, sessionId: built.sessionId };
}

/** The flow as numbered plain sentences, for the guide prompt. */
function flowStoryOf(walkthrough: WalkthroughData["walkthrough"]): string {
  const moment = walkthrough.story.moment ? [`${walkthrough.story.moment}:`] : [];
  const steps = walkthrough.flow.map((flowStep, flowIndex) => `${flowIndex + 1}. ${flowStep.inPlainWords || flowStep.explanation} (${flowStep.file})`);
  return [...moment, ...steps].join("\n");
}

/** The PR as a user story, written from an existing walkthrough. */
export async function buildGuide(pr: PullRequest, walkthroughData: WalkthroughData): Promise<BuiltJob<Guide>> {
  const checkout = await ensureCheckout(pr);
  const { walkthrough, files } = walkthroughData;
  const ticket = await readTicket(pr);
  const built = await askClaudeWithRetry({
    cwd: checkout.worktree,
    prompt: guidePrompt({
      pr,
      files,
      storySummary: `${walkthrough.story.whatItDoes}\n${walkthrough.story.whyNeeded}`,
      flowStory: flowStoryOf(walkthrough),
      tourNotes: walkthrough.tour.map((stop) => ({ file: stop.file, whyItMatters: stop.whyItMatters })),
      ticket,
    }),
    jsonSchema: guideJsonSchema,
    parse: (raw) => guideSchema.parse(raw),
    addDirs: [],
  });
  return checkFacts(built.data, { pr, checkout, files, ticket });
}
