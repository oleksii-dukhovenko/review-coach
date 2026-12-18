import { describe, expect, it } from "vitest";
import { renderCodeLine } from "../web/src/components/highlight.ts";
import { stepForLine } from "../web/src/essay/ChangeSteps.tsx";

import { fileToNumberedPatchText, parseUnifiedDiff } from "../server/diff.ts";
import type { DiffFile } from "../server/types.ts";
import type { Guide, WalkthroughData } from "../web/src/api.ts";
import type { Change, EssayStep } from "../web/src/essay/model.ts";
import { firstUnread, isStepDone, withChangesRead, withFileUnreviewed } from "../web/src/essay/progress.ts";
import { buildSteps, changeFor, hasStory, placeAfter, placeBefore } from "../web/src/essay/storySteps.ts";
import type { ReviewState } from "../web/src/savedState.ts";

function fileFrom(patch: string, tag: DiffFile["tag"] = "normal"): DiffFile {
  return { ...parseUnifiedDiff(patch)[0], tag, tagReason: "" };
}

// - New lines: 1 import, 2 open, 3 select, 4 gap, 5 gap, 6 gap, 7 gap, 8 send.
const POPUP = fileFrom(`diff --git a/popup.ts b/popup.ts
--- a/popup.ts
+++ b/popup.ts
@@ -1,7 +1,8 @@
+import { sale } from "./sale";
 open()
-select(first)
+select(sale)
 gap1
 gap2
 gap3
 gap4
-send()
+send(sale)
`);

const POPUP_TEST = fileFrom(`diff --git a/popup.test.ts b/popup.test.ts
--- a/popup.test.ts
+++ b/popup.test.ts
@@ -1 +1 @@
-old
+new
`, "skim");

const MENU = fileFrom(`diff --git a/menu.ts b/menu.ts
--- a/menu.ts
+++ b/menu.ts
@@ -1 +1 @@
-a
+b
`);

const question = {
  id: "q1", line: 8, endLine: 8, side: "RIGHT" as const, question: "", because: "", example: "",
  severity: "problem" as const, source: "logic" as const, suggestedComment: "",
  proof: { status: "proven" as const, file: "popup.ts", line: 8, side: "RIGHT" as const, note: "" },
};

const data = {
  walkthrough: { tour: [{ file: "popup.ts", whyItMatters: "The popup.", notes: [], questions: [question] }] },
  files: [POPUP, POPUP_TEST, MENU],
  removed: [],
} as unknown as WalkthroughData;

function storyChange(title: string, firstLine: number, lastLine: number) {
  return { title, text: "", steps: [], pieces: [{ file: "popup.ts", firstLine, lastLine, side: "RIGHT" as const }] };
}

const guide: Guide = {
  headline: "A server transfers the sale they are in",
  moments: [
    { title: "Server taps Transfer", who: "Server", action: "A server taps Transfer.", before: "", now: "", role: "core", changes: [storyChange("The popup selects the sale", 3, 3)] },
    { title: "Server taps Send", who: "Server", action: "A server taps Send.", before: "", now: "", role: "core", changes: [storyChange("The popup sends it", 8, 8), storyChange("Points nowhere", 90, 99)] },
  ],
};

const noProgress = { readChanges: {}, reviewedFiles: {} } as unknown as ReviewState;

function codeIn(change: Change): string[] {
  return change.files.flatMap((file) => file.figures).flatMap((figure) => figure.lines).map((line) => line.text);
}

function changesIn(steps: EssayStep[]): Change[] {
  return steps.flatMap((step) => step.changes);
}

describe("buildSteps", () => {
  const steps = buildSteps(data, guide);

  it("splits one file across the moments that use it", () => {
    expect(steps.map((step) => step.title)).toEqual(["Server taps Transfer", "Server taps Send", "Everything else"]);
    expect(codeIn(steps[0].changes[0])).toEqual(["select(first)", "select(sale)"]);
    expect(codeIn(steps[1].changes[0])).toEqual(["send()", "send(sale)"]);
  });

  it("drops a change that points at no code", () => {
    expect(steps[1].changes.map((change) => change.title)).toEqual(["The popup sends it"]);
  });

  it("shows every changed line somewhere", () => {
    const shown = new Set(changesIn(steps).flatMap((change) => change.files).flatMap((file) => file.figures).flatMap((figure) => figure.lines));
    const changed = data.files.flatMap((file) => file.hunks).flatMap((hunk) => hunk.lines).filter((line) => line.kind !== "ctx");
    expect(changed.filter((line) => !shown.has(line))).toEqual([]);
  });

  it("puts leftovers, untold files and tests last", () => {
    expect(steps[2].changes.map((change) => change.title)).toEqual(["Small leftovers in popup.ts", "menu.ts also changes", "Tests and other files you can skim"]);
  });

  it("puts a question under the screen that shows its line", () => {
    expect(steps[1].changes[0].files[0].figures[0].questionsAfter.map((placed) => placed.id)).toEqual(["q1"]);
    expect(steps[1].problemCount).toBe(1);
  });

  it("makes one step per file with notes when there is no story", () => {
    expect(buildSteps(data, null).map((step) => step.title)).toEqual(["popup.ts", "Everything else"]);
    expect(hasStory({ chapters: [] } as unknown as Guide)).toBe(false);
  });
});

describe("moving between screens", () => {
  const steps = buildSteps(data, guide);

  it("goes on to the next moment and back", () => {
    expect(placeAfter(steps, { index: 0, change: 0 })).toEqual({ index: 1, change: 0 });
    expect(placeBefore(steps, { index: 1, change: 0 })).toEqual({ index: 0, change: 0 });
    expect(placeBefore(steps, { index: 0, change: 0 })).toBeUndefined();
    expect(placeAfter(steps, { index: 2, change: 2 })).toBeUndefined();
  });

  it("finds the screen that shows a line, else the first with its file", () => {
    expect(changeFor(changesIn(steps), "popup.ts", { line: 8, side: "RIGHT" })?.title).toBe("The popup sends it");
    expect(changeFor(changesIn(steps), "popup.ts", { line: 500, side: "RIGHT" })?.title).toBe("The popup selects the sale");
  });
});

describe("reading progress", () => {
  const steps = buildSteps(data, guide);
  const popupChanges = changesIn(steps).filter((change) => change.files.some((file) => file.path === "popup.ts"));

  it("marks a file reviewed only when all its changes are read", () => {
    const halfRead = withChangesRead(noProgress, popupChanges.slice(0, 1), steps);
    expect(halfRead.reviewedFiles).toEqual({});
    expect(isStepDone(steps[0], halfRead)).toBe(true);
    expect(firstUnread(steps, halfRead)).toEqual({ index: 1, change: 0 });
    expect(Object.keys(withChangesRead(halfRead, popupChanges, steps).reviewedFiles)).toEqual(["popup.ts"]);
  });

  it("forgets a file's changes when it is unmarked", () => {
    const read = withChangesRead(noProgress, popupChanges, steps);
    expect(firstUnread(steps, withFileUnreviewed(read, "popup.ts", steps))).toEqual({ index: 0, change: 0 });
  });
});

describe("fileToNumberedPatchText", () => {
  it("puts each line's number in front", () => {
    expect(fileToNumberedPatchText(MENU)).toContain("old 1 -a\n1 +b");
  });
});

describe("change steps", () => {
  const select = { file: "popup.ts", side: "RIGHT" as const, line: 3, expression: "sale" };
  const old = { ...select, side: "LEFT" as const, line: 2, expression: "first" };
  function example(point: typeof select = select) {
    const copy = structuredClone(guide);
    copy.moments[0].changes[0].steps = [
      { sentence: "Read the sale.", value: "Tbl 12", lines: [point] },
      { sentence: "Select the sale.", value: "[Tbl 12]", lines: [select, old] },
    ];
    return buildSteps(data, copy)[0].changes[0];
  }

  it("keeps both sides and cycles repeated lines in run order", () => {
    const change = example();
    const steps = change.steps!;
    const [deleted, added] = change.files[0].figures[0].lines;
    expect(steps[1].lines.get(deleted)).toBe("first");
    expect(steps[0].lines.get(added)).toBe("sale");
    expect(steps[0].value).toBe("Tbl 12");
    expect(stepForLine({ steps, index: 0, select: () => {} }, added)).toBe(1);
    expect(stepForLine({ steps, index: 1, select: () => {} }, added)).toBe(0);
    expect(change.key).toBe(buildSteps(data, guide)[0].changes[0].key);
  });

  it("falls back to prose for lines outside the change or on the wrong side", () => {
    expect(example({ ...select, line: 8 }).steps).toBeUndefined();
    expect(example({ ...select, line: 2 }).steps).toBeUndefined();
    expect(example({ ...select, file: "menu.ts" }).steps).toBeUndefined();
  });

  it("lights the whole line for unmatched expressions and escapes markup", () => {
    const change = example({ ...select, expression: "unknown" });
    expect([...change.steps![0].lines.values()]).toEqual([""]);
    expect(renderCodeLine("x <tag>", undefined, false, "<tag>")).toBe("x <mark>&lt;tag&gt;</mark>");
  });
});
