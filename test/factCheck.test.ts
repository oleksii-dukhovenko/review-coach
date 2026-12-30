import { describe, expect, it } from "vitest";

import { collectClaims, keepProven, proveClaim, type Claim } from "../server/factCheck.ts";
import type { ClaimVerdict } from "../server/schemas.ts";
import { hideGuessedQuestions, hideGuessedVerdicts } from "../server/savedGuesses.ts";
import type { TriageData, WalkthroughData } from "../server/walkthrough.ts";
import { factCheckText } from "../web/src/essay/LedePage.tsx";

const question = {
  id: "q1", line: 5, side: "RIGHT", question: "What does the server answer?", because: "It answers 400.", severity: "problem",
  proof: { file: "server.go", line: 5, side: "RIGHT" },
};

const review = {
  story: { tldr: "Refuses a close.", glossary: [{ term: "batch", meaning: "a pile of payments" }] },
  shouldExist: { verdict: "yes", answer: "Yes.", reasons: ["It is real.", "Nothing else does it."] },
  tour: [{ file: "server.go", whyItMatters: "Refuses the close.", notes: [], questions: [question, { ...question, id: "q2" }] }],
};

describe("collectClaims", () => {
  it("finds every sentence and skips ids, paths and the writer's proof", () => {
    const claims = collectClaims(review);
    expect(claims.map((claim) => claim.id)).toEqual([
      "root.story", "root.story.glossary.0", "root.shouldExist", "root.shouldExist.reasons.0", "root.shouldExist.reasons.1",
      "root.tour.0", "root.tour.0.questions.0", "root.tour.0.questions.1",
    ]);
    const asked = claims.at(-1)!;
    expect(asked).toMatchObject({ file: "server.go", line: 5, needsCode: true });
    expect(Object.keys(asked.texts)).toEqual(["question", "because", "severity"]);
  });
});

describe("keepProven", () => {
  const nothingProven = keepProven(review, "root", new Map()) as typeof review;

  it("removes unproven list items, blanks the rest and keeps the file's stop", () => {
    expect(nothingProven.story).toEqual({ tldr: "", glossary: [] });
    expect(nothingProven.shouldExist).toEqual({ verdict: "yes", answer: "", reasons: [] });
    expect(nothingProven.tour).toEqual([{ file: "server.go", whyItMatters: "", notes: [], questions: [] }]);
  });

  it("keeps proven questions, corrected, with the checked proof", () => {
    const proof = { file: "server.go", line: 9, side: "RIGHT" as const };
    const corrections = { because: "It answers 500.", severity: "worth-knowing", id: "hacked", unknown: "x" };
    const kept = keepProven(review, "root", new Map([["root.tour.0.questions.1", { corrections, proof }]])) as typeof review;
    expect(kept.tour[0].questions).toEqual([{ ...question, id: "q2", because: "It answers 500.", severity: "worth-knowing", proof }]);
  });

  it("ignores a severity that does not exist", () => {
    const kept = keepProven(review, "root", new Map([["root.tour.0.questions.0", { corrections: { severity: "awful" } }]])) as typeof review;
    expect(kept.tour[0].questions[0].severity).toBe("problem");
  });
});

describe("proveClaim", () => {
  const claim: Claim = { id: "root.tour.0.questions.0", needsCode: true, texts: { because: "It answers 400." } };
  const sources = {
    readSource: async (file: string) => (file === "server.go" ? "start()\nreturn internalError(500)" : undefined),
    documents: [{ name: "pr_ticket", text: "Close is unreliable" }],
  };
  const inCode = { file: "server.go", line: 2, side: "RIGHT" as const, quote: "internalError(500)" };
  const inTicket = { file: "pr_ticket", line: 1, side: "RIGHT" as const, quote: "Close is unreliable" };
  const verdict = (changes: Partial<ClaimVerdict>): ClaimVerdict => ({ id: claim.id, verdict: "confirmed", evidence: [inCode], corrections: [], ...changes });

  it("accepts a claim whose quotes all exist", async () => {
    const proven = await proveClaim(claim, verdict({ evidence: [inTicket, inCode] }), sources);
    expect(proven?.proof).toEqual({ file: "server.go", line: 2, side: "RIGHT" });
  });

  it("refuses unproven claims, missing evidence and invented quotes", async () => {
    const invented = { ...inCode, quote: "badRequest(400)" };
    expect(await proveClaim(claim, verdict({ verdict: "unproven" }), sources)).toBeUndefined();
    expect(await proveClaim(claim, verdict({ evidence: [] }), sources)).toBeUndefined();
    expect(await proveClaim(claim, verdict({ evidence: [inCode, invented] }), sources)).toBeUndefined();
  });

  it("lets a story rest on the ticket, but not a question about code", async () => {
    const onlyTicket = verdict({ evidence: [inTicket] });
    expect(await proveClaim(claim, onlyTicket, sources)).toBeUndefined();
    expect(await proveClaim({ ...claim, needsCode: false }, onlyTicket, sources)).toBeDefined();
  });
});

describe("reviews saved before the fact check", () => {
  const saved = (id: string, status: string) => ({ ...question, id, proof: { ...question.proof, status } });
  const data = { walkthrough: { tour: [{ file: "server.go", questions: [saved("q1", "guess"), saved("q2", "proven"), saved("q3", "guess")] }] } } as unknown as WalkthroughData;

  it("hides guesses, but not one already in the reader's review", () => {
    const shown = hideGuessedQuestions(data, { q3: { decision: "problem" } });
    expect(shown.walkthrough.tour[0].questions.map(({ id }) => id)).toEqual(["q2", "q3"]);
  });

  it("turns a guessed verdict into unsure, without a reply to post", () => {
    const thread = { threadId: "t1", verdict: "noise", draftReply: "Not a bug", proposedFix: "", proof: { status: "guess" } };
    const triage = { triage: { threads: [thread] }, files: [] } as unknown as TriageData;
    expect(hideGuessedVerdicts(triage).triage.threads[0]).toMatchObject({ threadId: "t1", verdict: "unsure", draftReply: "" });
  });
});

describe("factCheckText", () => {
  it("says what was left out, or that nothing was checked", () => {
    expect(factCheckText(undefined)).toContain("before fact checking");
    expect(factCheckText(1)).toContain("1 it could not prove was left out");
  });
});
