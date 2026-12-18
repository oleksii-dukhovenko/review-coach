import { readTicket } from "./linearTicket.ts";
import { readPastComments } from "./pastComments.ts";
import { collectRules, type RuleText } from "./rules.ts";
import type { PullRequest } from "./types.ts";

/** What Claude reads besides the code; empty text when there is none. */
export type ReviewContext = {
  rules: RuleText[];
  // - Comments the reader left on other PRs.
  pastComments: string;
  ticket: string;
};

export async function collectReviewContext(pr: PullRequest, worktree: string, changedPaths: string[]): Promise<ReviewContext> {
  const [rules, pastComments, ticket] = await Promise.all([collectRules(worktree, changedPaths), readPastComments(pr.owner), readTicket(pr)]);
  return { rules, pastComments, ticket };
}
