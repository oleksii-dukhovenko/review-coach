import fs from "node:fs";
import path from "node:path";

import { config } from "./config.ts";
import { isFreshFile } from "./freshFile.ts";
import { fetchMyReviewComments, type PastComment } from "./github.ts";

const MAX_COMMENTS = 80;
const MAX_COMMENT_CHARS = 500;

function describeComment(comment: PastComment): string {
  const body = comment.body.replace(/\s+/g, " ").trim().slice(0, MAX_COMMENT_CHARS);
  return `- ${comment.path}: ${body}`;
}

/** One bullet per comment, newest PR first. */
export function describePastComments(comments: PastComment[]): string {
  return comments.slice(0, MAX_COMMENTS).map(describeComment).join("\n");
}

async function downloadPastComments(owner: string, target: string): Promise<void> {
  try {
    fs.writeFileSync(target, describePastComments(await fetchMyReviewComments(owner)));
  } catch (error) {
    // - Offline keeps the last copy, if any.
    console.warn(`Could not download your past comments in ${owner}:`, error);
  }
}

/** Review comments the reader left on this owner's PRs; empty when none are known. */
export async function readPastComments(owner: string): Promise<string> {
  fs.mkdirSync(config.rulesDir, { recursive: true });
  const target = path.join(config.rulesDir, `past-comments-${owner}.md`);
  if (!isFreshFile(target)) await downloadPastComments(owner, target);
  return fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
}
