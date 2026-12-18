import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { readAgentDeskReview } from "../server/agentDesk.ts";
import { config } from "../server/config.ts";
import type { DiffFile, PrPageData } from "../web/src/api.ts";
import { agentDeskNotesOf, notesOutsideDiff } from "../web/src/essay/agentDesk.ts";
import { confirmText } from "../web/src/essay/ReviewMargin.tsx";
import { DEFAULT_REVIEW_STATE, withNoteAdded } from "../web/src/essay/session.ts";

const PR_URL = "https://github.com/example/bookshop/pull/1";
const COMMENTS = [{ id: "c1", path: "a.dart", line: 2, body: "Name this.", include: true }, { id: "c2", path: "a.dart", line: 90, body: "Far away.", include: true }];
const FINDINGS = [{ level: "must_fix", title: "Wrong label", why: "Reads Checks(s)" }];

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "agent-desk-"));
const originalDbFile = config.agentDeskDbFile;

function saveDraft(status: string, comments: string): void {
  const database = new DatabaseSync(config.agentDeskDbFile);
  database.exec("CREATE TABLE IF NOT EXISTS review_drafts (prUrl TEXT PRIMARY KEY, status TEXT, summary TEXT, findings TEXT, comments TEXT, headSha TEXT)");
  database.prepare("INSERT OR REPLACE INTO review_drafts VALUES (?, ?, 'Summary', ?, ?, 'head')").run(PR_URL, status, JSON.stringify(FINDINGS), comments);
  database.close();
}

function pageBuiltFor(builtFor: string): PrPageData {
  return { agentDesk: readAgentDeskReview(PR_URL), walkthrough: { builtFor } } as PrPageData;
}

beforeEach(() => {
  config.agentDeskDbFile = path.join(folder, `${crypto.randomUUID()}.db`);
});

afterAll(() => {
  config.agentDeskDbFile = originalDbFile;
  fs.rmSync(folder, { recursive: true });
});

describe("Agent Desk's review", () => {
  it("is null without Agent Desk", () => {
    expect(readAgentDeskReview(PR_URL)).toBeNull();
  });

  it("is read once it is ready", () => {
    saveDraft("ready", JSON.stringify(COMMENTS));
    expect(readAgentDeskReview(PR_URL)?.comments.map((comment) => comment.id)).toEqual(["c1", "c2"]);
    expect(readAgentDeskReview(PR_URL)?.findings).toEqual(FINDINGS);
  });

  it("is null while it is being written", () => {
    saveDraft("reviewing", "[]");
    expect(readAgentDeskReview(PR_URL)).toBeNull();
  });

  it("is null when its data is broken", () => {
    saveDraft("ready", "not json");
    expect(readAgentDeskReview(PR_URL)).toBeNull();
  });
});

describe("Agent Desk's comments beside the code", () => {
  it("show only for the commit on screen", () => {
    saveDraft("ready", JSON.stringify(COMMENTS));
    expect(agentDeskNotesOf(pageBuiltFor("head"), DEFAULT_REVIEW_STATE)).toHaveLength(2);
    expect(agentDeskNotesOf(pageBuiltFor("older"), DEFAULT_REVIEW_STATE)).toEqual([]);
  });

  it("carry your decision", () => {
    saveDraft("ready", JSON.stringify(COMMENTS));
    const state = { ...DEFAULT_REVIEW_STATE, agentDeskDecisions: { "head:c1": "dismissed" as const } };
    expect(agentDeskNotesOf(pageBuiltFor("head"), state).map((note) => note.decision)).toEqual(["dismissed", undefined]);
  });

  it("go under the file when their line is not in the diff", () => {
    saveDraft("ready", JSON.stringify(COMMENTS));
    const notes = agentDeskNotesOf(pageBuiltFor("head"), DEFAULT_REVIEW_STATE);
    const line = { kind: "add" as const, oldLine: null, newLine: 2, text: "final x;" };
    const diff = { path: "a.dart", hunks: [{ header: "", lines: [line] }] } as unknown as DiffFile;
    expect(notesOutsideDiff(notes, "a.dart", diff).map((note) => note.id)).toEqual(["c2"]);
  });
});

describe("adding Agent Desk's comments to the review", () => {
  it("joins two comments on one line into one draft", () => {
    const line = { kind: "add" as const, oldLine: null, newLine: 2, text: "final x;" };
    const files = [{ path: "a.dart", hunks: [{ header: "", lines: [line] }] }] as unknown as DiffFile[];
    const note = { id: "c1", path: "a.dart", line: 2, body: "First.", decisionKey: "head:c1", decision: undefined };
    const afterFirst = withNoteAdded(DEFAULT_REVIEW_STATE, note, files);
    const afterSecond = withNoteAdded(afterFirst, { ...note, id: "c2", body: "Second.", decisionKey: "head:c2" }, files);
    expect(afterSecond.lineComments.map((comment) => comment.body)).toEqual(["First.\n\nSecond."]);
    expect(afterSecond.agentDeskDecisions).toEqual({ "head:c1": "added", "head:c2": "added" });
  });

  it("warns before posting without them", () => {
    expect(confirmText("Approve", 0, 6)).toContain("Not included: 6 Agent Desk comments.");
    expect(confirmText("Approve", 1, 0)).toBe("Post your review to GitHub? Approve with 1 comment.");
  });
});
