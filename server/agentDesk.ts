import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { config } from "./config.ts";

const finding = z.object({ level: z.enum(["must_fix", "should_fix", "note"]).catch("note"), title: z.string(), why: z.string() });

const comment = z.object({ id: z.string(), path: z.string(), line: z.number().int(), body: z.string() });

const review = z.object({
  // - The commit Agent Desk read.
  headSha: z.string(),
  summary: z.string(),
  findings: z.preprocess(parseJsonText, z.array(finding)),
  comments: z.preprocess(parseJsonText, z.array(comment)),
});

export type AgentDeskReview = z.infer<typeof review>;
export type AgentDeskFinding = z.infer<typeof finding>;
export type AgentDeskComment = z.infer<typeof comment>;

function parseJsonText(text: unknown): unknown {
  return JSON.parse(String(text));
}

const READY_REVIEW_QUERY = "SELECT headSha, summary, findings, comments FROM review_drafts WHERE prUrl = ? AND status = 'ready'";

function readReviewRow(prUrl: string): unknown {
  const database = new DatabaseSync(config.agentDeskDbFile, { readOnly: true });
  try {
    return database.prepare(READY_REVIEW_QUERY).get(prUrl);
  } finally {
    database.close();
  }
}

/** Agent Desk's finished review of this PR, or null when there is none. */
export function readAgentDeskReview(prUrl: string): AgentDeskReview | null {
  if (!fs.existsSync(config.agentDeskDbFile)) return null;
  try {
    const row = readReviewRow(prUrl);
    return row ? review.parse(row) : null;
  } catch (error) {
    console.warn(`Could not read Agent Desk's review of ${prUrl}:`, error);
    return null;
  }
}
