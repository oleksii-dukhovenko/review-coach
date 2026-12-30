import fs from "node:fs";
import path from "node:path";

import type { Evidence, Proof } from "./schemas.ts";
import { runCommand } from "./shell.ts";

export type SourceReader = (file: string, side: Proof["side"]) => Promise<string | undefined>;

// - Shorter quotes, like "}", match almost any file.
const MIN_QUOTE_CHARS = 6;

/** Reads files from the head checkout (RIGHT) or the base commit (LEFT). */
export function sourceReaderFor(worktree: string, baseSha: string): SourceReader {
  const cache = new Map<string, Promise<string | undefined>>();
  return (file, side) => {
    const cacheKey = `${side}:${file}`;
    if (!cache.has(cacheKey)) cache.set(cacheKey, side === "RIGHT" ? readHeadFile(worktree, file) : readBaseFile(worktree, baseSha, file));
    return cache.get(cacheKey)!;
  };
}

async function readHeadFile(worktree: string, file: string): Promise<string | undefined> {
  const absolute = path.join(worktree, file);
  const isInsideWorktree = absolute.startsWith(worktree + path.sep);
  const isFile = isInsideWorktree && fs.statSync(absolute, { throwIfNoEntry: false })?.isFile();
  return isFile ? fs.readFileSync(absolute, "utf8") : undefined;
}

async function readBaseFile(worktree: string, baseSha: string, file: string): Promise<string | undefined> {
  const result = await runCommand("git", ["-C", worktree, "show", `${baseSha}:${file}`]);
  return result.exitCode === 0 ? result.stdout : undefined;
}

/**
 * The line that holds the quote, nearest to where Claude said it is.
 * - "return nil" quoted at line 40 but found at 12 and 42 gives 42.
 */
export function lineOfQuote(text: string, quote: string, claimedLine: number): number | undefined {
  const wanted = quote.trim();
  if (wanted.length < MIN_QUOTE_CHARS) return undefined;
  const matches = text.split("\n").flatMap((line, lineIndex) => (line.includes(wanted) ? [lineIndex + 1] : []));
  return matches.sort((left, right) => Math.abs(left - claimedLine) - Math.abs(right - claimedLine))[0];
}

/** Where the quoted code really is, or undefined if it is not there. */
export async function findInCode(evidence: Evidence, readSource: SourceReader): Promise<Proof | undefined> {
  const text = await readSource(evidence.file, evidence.side);
  const line = text === undefined ? undefined : lineOfQuote(text, evidence.quote, evidence.line);
  return line === undefined ? undefined : { file: evidence.file, line, side: evidence.side };
}
