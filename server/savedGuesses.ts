import type { JobRecord } from "./db.ts";
import type { Proof } from "./schemas.ts";
import { unprovenThread, type TriageData, type WalkthroughData } from "./walkthrough.ts";

// - Reviews saved before the fact check marked what Claude did not verify.
type SavedProof = Proof & { status?: "proven" | "guess" };

export type SavedAnswers = Record<string, { decision?: string | null }>;

function isGuess(item: { proof: SavedProof }): boolean {
  return item.proof.status === "guess";
}

/** Hides saved guesses, except those already added to the reader's review. */
export function hideGuessedQuestions(data: WalkthroughData, answers: SavedAnswers = {}): WalkthroughData {
  const isInReview = (questionId: string) => answers[questionId]?.decision === "problem";
  const tour = data.walkthrough.tour.map((stop) => ({
    ...stop,
    questions: stop.questions.filter((question) => !isGuess(question) || isInReview(question.id)),
  }));
  return { ...data, walkthrough: { ...data.walkthrough, tour } };
}

export function hideGuessedVerdicts(data: TriageData): TriageData {
  return { ...data, triage: { threads: data.triage.threads.map((thread) => (isGuess(thread) ? unprovenThread(thread) : thread)) } };
}

/** The saved job with its data changed; unfinished jobs have none. */
export function withData<T>(job: JobRecord | undefined, change: (data: T) => T): JobRecord | null {
  if (!job) return null;
  return job.data ? { ...job, data: change(job.data as T) } : job;
}
