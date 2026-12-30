import { askClaudeWithRetry } from "./claude.ts";
import { config } from "./config.ts";
import { factCheckPrompt, type NamedText } from "./prompts.ts";
import { findInCode, lineOfQuote, type SourceReader } from "./proofCheck.ts";
import { factCheckJsonSchema, factCheckSchema, type ClaimVerdict, type Evidence, type Proof } from "./schemas.ts";
import type { DiffFile, PullRequest } from "./types.ts";

type JsonObject = Record<string, unknown>;

const ROOT_ID = "root";

// - id: the path to the item, e.g. "root.tour.0.questions.2".
export type Claim = { id: string; file?: string; line?: number; side?: string; needsCode: boolean; texts: Record<string, string> };

type ProvenClaim = { corrections: Record<string, string>; proof?: Proof };

export type FactCheckInput = {
  pr: PullRequest;
  worktree: string;
  files: DiffFile[];
  readSource: SourceReader;
  // - Texts besides the code that a claim may rest on, e.g. the ticket.
  documents: NamedText[];
};

export type FactChecked<T> = { data: T; leftOut: number; sessionId: string };

// - Ids, paths and labels, never sentences.
const NOT_CLAIMS = new Set(["id", "threadId", "conceptKey", "file", "side", "layer", "kind", "source", "role", "expression"]);

const CHOICES = [["problem", "worth-knowing"], ["valid", "noise", "unsure"], ["yes", "probably", "unclear", "probably-not"]];
const CHOICE_KEYS = new Set(["severity", "verdict"]);

const MAX_ROUNDS = 2;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null;
}

function isClaimText(key: string, value: unknown): value is string {
  return typeof value === "string" && !NOT_CLAIMS.has(key);
}

function textsOf(node: JsonObject): Record<string, string> {
  const texts = Object.entries(node).filter((entry): entry is [string, string] => isClaimText(...entry) && entry[1] !== "");
  return Object.fromEntries(texts);
}

function childId(parentId: string, key: string | number): string {
  return `${parentId}.${key}`;
}

/** The lists and objects inside a node; the writer's own proof is not a claim. */
function childrenOf(node: JsonObject): [string, unknown][] {
  return Object.entries(node).filter(([key, value]) => key !== "proof" && isObject(value));
}

function claimOf(node: JsonObject, id: string, file?: string): Claim[] {
  const texts = textsOf(node);
  if (Object.keys(texts).length === 0) return [];
  return [{ id, file, line: node.line as number | undefined, side: node.side as string | undefined, needsCode: "proof" in node, texts }];
}

/** Every item with a sentence in it, however deep. */
export function collectClaims(node: unknown, id = ROOT_ID, parentFile?: string): Claim[] {
  if (typeof node === "string") return [{ id, file: parentFile, needsCode: false, texts: { text: node } }];
  if (Array.isArray(node)) return node.flatMap((item, itemIndex) => collectClaims(item, childId(id, itemIndex), parentFile));
  if (!isObject(node)) return [];
  const file = (node.file as string | undefined) ?? parentFile;
  return [...claimOf(node, id, file), ...childrenOf(node).flatMap(([key, child]) => collectClaims(child, childId(id, key), file))];
}

function isAllowedCorrection(key: string, before: unknown, after: string): boolean {
  if (!isClaimText(key, before)) return false;
  if (!CHOICE_KEYS.has(key)) return true;
  return CHOICES.some((choices) => choices.includes(before) && choices.includes(after));
}

function correctTexts(node: JsonObject, corrections: Record<string, string>): JsonObject {
  const allowed = Object.entries(corrections).filter(([key, after]) => isAllowedCorrection(key, node[key], after));
  return { ...node, ...Object.fromEntries(allowed) };
}

function blankTexts(node: JsonObject): JsonObject {
  const blanks = Object.keys(textsOf(node)).filter((key) => !CHOICE_KEYS.has(key)).map((key) => [key, ""]);
  return { ...node, ...Object.fromEntries(blanks) };
}

/** A file's stop stays without its summary; its questions are claims of their own. */
function holdsOtherClaims(node: JsonObject): boolean {
  return "questions" in node;
}

function keepProvenItems(items: unknown[], id: string, proven: Map<string, ProvenClaim>): unknown[] {
  return items.flatMap((item, itemIndex) => {
    const itemId = childId(id, itemIndex);
    const claim = proven.get(itemId);
    if (typeof item === "string") return claim ? [claim.corrections.text ?? item] : [];
    if (!isObject(item)) return [item];
    const isUnproven = Object.keys(textsOf(item)).length > 0 && !claim;
    return isUnproven && !holdsOtherClaims(item) ? [] : [keepProven(item, itemId, proven)];
  });
}

/** The same data with corrected texts, and without anything unproven. */
export function keepProven(node: unknown, id: string, proven: Map<string, ProvenClaim>): unknown {
  if (Array.isArray(node)) return keepProvenItems(node, id, proven);
  if (!isObject(node)) return node;
  const claim = proven.get(id);
  const checked = claim ? correctTexts(node, claim.corrections) : blankTexts(node);
  const children = childrenOf(node).map(([key, child]) => [key, keepProven(child, childId(id, key), proven)]);
  const proof = "proof" in node && claim?.proof ? { proof: claim.proof } : {};
  return { ...checked, ...Object.fromEntries(children), ...proof };
}

function isInDocuments(evidence: Evidence, documents: NamedText[]): boolean {
  const document = documents.find((candidate) => candidate.name === evidence.file);
  return document !== undefined && lineOfQuote(document.text, evidence.quote, evidence.line) !== undefined;
}

/** Keeps a claim only if every quote Claude gave is really there. */
export async function proveClaim(claim: Claim, verdict: ClaimVerdict, input: Pick<FactCheckInput, "readSource" | "documents">): Promise<ProvenClaim | undefined> {
  if (verdict.verdict === "unproven" || verdict.evidence.length === 0) return undefined;
  const inCode = await Promise.all(verdict.evidence.map((evidence) => findInCode(evidence, input.readSource)));
  const isEveryQuoteReal = verdict.evidence.every((evidence, index) => inCode[index] || isInDocuments(evidence, input.documents));
  const proof = inCode.find((place) => place !== undefined);
  if (!isEveryQuoteReal || (claim.needsCode && !proof)) return undefined;
  return { corrections: Object.fromEntries(verdict.corrections.map(({ name, text }) => [name, text])), proof };
}

async function askForVerdicts(claims: Claim[], input: FactCheckInput) {
  return askClaudeWithRetry({
    cwd: input.worktree,
    prompt: factCheckPrompt({ pr: input.pr, files: input.files, claims, documents: input.documents }),
    jsonSchema: factCheckJsonSchema,
    parse: (raw) => factCheckSchema.parse(raw),
    addDirs: [config.conceptsDir],
  });
}

/** Asks about every claim, then once more about the ones left unanswered. */
async function collectVerdicts(claims: Claim[], input: FactCheckInput) {
  const verdicts = new Map<string, ClaimVerdict>();
  let sessionId = "";
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const unanswered = claims.filter((claim) => !verdicts.has(claim.id));
    if (unanswered.length === 0) break;
    const answer = await askForVerdicts(unanswered, input);
    answer.data.claims.forEach((verdict) => verdicts.set(verdict.id, verdict));
    sessionId ||= answer.sessionId;
  }
  return { verdicts, sessionId };
}

/** Has a second Claude check every sentence; whatever it cannot prove is left out. */
export async function factCheck<T>(data: T, input: FactCheckInput): Promise<FactChecked<T>> {
  const claims = collectClaims(data);
  const { verdicts, sessionId } = await collectVerdicts(claims, input);
  const proven = new Map<string, ProvenClaim>();
  for (const claim of claims) {
    const verdict = verdicts.get(claim.id);
    const provenClaim = verdict && (await proveClaim(claim, verdict, input));
    if (provenClaim) proven.set(claim.id, provenClaim);
  }
  return { data: keepProven(data, ROOT_ID, proven) as T, leftOut: claims.length - proven.size, sessionId };
}
