import { describe, expect, it } from "vitest";

import { parseUnifiedDiff } from "../server/diff.ts";
import type { DiffFile, DiffLine } from "../server/types.ts";
import type { Guide, WalkthroughData } from "../web/src/api.ts";
import { attentionItems, firstShownLine, foldRows, isLineInRange, rangeLabel, rangeOf, startHereOf } from "../web/src/essay/model.ts";
import { buildSteps } from "../web/src/essay/storySteps.ts";

function fileFrom(patch: string, tag: DiffFile["tag"] = "normal"): DiffFile {
  return { ...parseUnifiedDiff(patch)[0], tag, tagReason: "" };
}

const unchanged = Array.from({ length: 10 }, (_unused, index) => ` keep${index}`).join("\n");

const ORDER = fileFrom(`diff --git a/order.go b/order.go
--- a/order.go
+++ b/order.go
@@ -1,13 +1,14 @@
${unchanged}
 total := sum(items)
+tax := total * rate
 charge(total)
 }
`);

const LOCK = fileFrom(`diff --git a/go.sum b/go.sum
--- a/go.sum
+++ b/go.sum
@@ -1 +1 @@
-a v1
+a v2
`, "skim");

const question = {
  id: "q1", line: 12, endLine: 12, side: "RIGHT" as const, question: "Did you notice?", because: "b", example: "e",
  severity: "problem" as const, source: "logic" as const, suggestedComment: "c",
  proof: { status: "proven" as const, file: "order.go", line: 12, side: "RIGHT" as const, note: "" },
};

const note = { line: 12, endLine: 12, side: "RIGHT" as const, kind: "syntax" as const, conceptKey: "tax", title: "Tax", oneLiner: "o", explanation: "e", jsExample: "" };

const data: WalkthroughData = {
  walkthrough: {
    story: { moment: "", startHere: { problem: "", fix: "", howYouNotice: "" }, tldr: "t", before: "", after: "", whatItDoes: "w", whyNeeded: "n", glossary: [] },
    hardIdeas: [{ conceptKey: "k", title: "Rates are floats", oneLiner: "Money as float rounds wrong.", analogy: "", jsExample: "", term: "", file: "order.go", line: 12 }],
    flow: [],
    moreStories: [],
    shouldExist: { verdict: "yes", answer: "", reasons: [] },
    tour: [{ file: "order.go", whyItMatters: "Adds tax.", notes: [note], questions: [question] }],
  },
  files: [ORDER, LOCK],
  removed: [],
};

const moment = { who: "Cashier", action: "A cashier taps Pay.", before: "No tax.", now: "Tax is added.", role: "core" as const };

const guide: Guide = {
  headline: "A cashier charges the right tax",
  moments: [{
    ...moment, title: "Cashier taps Pay",
    changes: [{ title: "The order adds tax", text: "", steps: [], pieces: [{ file: "order.go", firstLine: 1, lastLine: 14, side: "RIGHT" }] }],
  }],
};

describe("foldRows", () => {
  const figure = buildSteps(data, guide)[0].changes[0].files[0].figures[0];

  it("folds a long run of unchanged lines, keeping two on each side", () => {
    const rows = foldRows(figure, () => false);
    const fold = rows.find((row) => row.kind === "fold");
    expect(fold?.kind === "fold" && fold.lines.length).toBe(7);
  });

  it("never folds a pinned line", () => {
    const rows = foldRows(figure, (line) => line.text === "keep5");
    expect(rows.some((row) => row.kind === "line" && row.line.text === "keep5")).toBe(true);
  });
});

describe("attentionItems", () => {
  it("ranks real problems first and ends with the low-risk step", () => {
    const items = attentionItems(buildSteps(data, guide), data.walkthrough.hardIdeas);
    expect(items.map((item) => [item.title, item.risk])).toEqual([["Cashier taps Pay", "problem"], ["Rates are floats", "hard"], ["Everything else is low-risk", "low"]]);
  });
});

describe("note ranges", () => {
  const added = (newLine: number): DiffLine => ({ kind: "add", oldLine: null, newLine, text: "" });
  const range = rangeOf({ line: 78, endLine: 84, side: "RIGHT" as const });

  it("covers every line from first to last", () => {
    expect([77, 78, 81, 84, 85].map((number) => isLineInRange(added(number), range))).toEqual([false, true, true, true, false]);
  });

  it("lines a note up with the first line a figure shows", () => {
    expect(firstShownLine([added(70), added(80), added(81)], range)?.newLine).toBe(80);
  });

  it("labels one line or a range", () => {
    expect(rangeLabel(range)).toBe("lines 78–84");
    expect(rangeLabel(rangeOf({ line: 81, endLine: 81, side: "RIGHT" as const }))).toBe("line 81");
  });
});

describe("startHereOf", () => {
  const story = data.walkthrough.story;

  it("uses the saved start-here lines", () => {
    const startHere = { problem: "Tax is missing.", fix: "Adds tax.", howYouNotice: "Totals go up." };
    expect(startHereOf({ ...story, startHere })).toEqual(startHere);
  });

  it("borrows from the story when the walkthrough is older", () => {
    expect(startHereOf({ ...story, after: "a" })).toEqual({ problem: "n", fix: "t", howYouNotice: "a" });
  });
});
