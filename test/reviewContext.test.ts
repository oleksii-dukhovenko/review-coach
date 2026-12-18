import { describe, expect, it } from "vitest";

import { describeTicket, ticketIdOf } from "../server/linearTicket.ts";
import { describePastComments } from "../server/pastComments.ts";
import { walkthroughPrompt } from "../server/prompts.ts";
import { screenGuidesFor } from "../server/rules.ts";
import type { PullRequest } from "../server/types.ts";

const PR: PullRequest = {
  key: "example/bookshop#1", owner: "example", repo: "bookshop", number: 1, kind: "review", isDraft: false,
  title: "[SHOP-42] Free shipping", body: "", author: "sam", url: "https://github.com/example/bookshop/pull/1",
  headSha: "head", baseSha: "base", baseRef: "develop", additions: 1, deletions: 0, updatedAt: "2026-12-17T00:00:00Z", openThreads: [],
};

function promptWith(context: { pastComments?: string; ticket?: string }): string {
  return walkthroughPrompt({
    pr: PR, files: [], removed: [],
    context: { rules: [{ name: "docs/STYLEGUIDE.md", text: "Name every number." }], pastComments: "", ticket: "", ...context },
  });
}

describe("the PR's ticket", () => {
  it("comes from the title first", () => {
    expect(ticketIdOf({ title: "[SHOP-42] Fix", body: "https://linear.app/example/issue/POS-1/other" })).toBe("SHOP-42");
  });

  it("falls back to a Linear link in the body", () => {
    expect(ticketIdOf({ title: "Fix totals", body: "See https://linear.app/example/issue/shop-12/slug" })).toBe("SHOP-12");
  });

  it("is missing when neither names one", () => {
    expect(ticketIdOf({ title: "Fix totals", body: "No link" })).toBeUndefined();
  });

  it("reads as title, description, then comments", () => {
    const comments = { nodes: [{ body: "Row stays.", user: { name: "Alex" } }, { body: "Built.", user: null }] };
    expect(describeTicket({ identifier: "POS-1", title: "Gift cards", description: "Step g", comments }))
      .toBe("POS-1: Gift cards\n\nStep g\n\nComments:\n[Alex]: Row stays.\n\n[someone]: Built.");
  });
});

describe("past comments", () => {
  it("are one bullet each, on one line", () => {
    expect(describePastComments([{ path: "a.dart", body: "Name this.\n\nIt hides\nthe rule." }])).toBe("- a.dart: Name this. It hides the rule.");
  });
});

describe("the walkthrough prompt", () => {
  it("includes the ticket and past comments when there are any", () => {
    const prompt = promptWith({ ticket: "SHOP-42: Free shipping", pastComments: "- a.dart: Name this." });
    expect(prompt).toContain("<pr_ticket>\nSHOP-42: Free shipping\n</pr_ticket>");
    expect(prompt).toContain("- a.dart: Name this.");
  });

  it("includes the full text of each guide", () => {
    expect(promptWith({})).toContain('<guide name="docs/STYLEGUIDE.md">\nName every number.\n</guide>');
  });

  it("leaves both sections out when there are none", () => {
    const prompt = promptWith({});
    expect(prompt).not.toContain("## The ticket");
    expect(prompt).not.toContain("## What the reader usually comments on");
  });
});

describe("screen guides", () => {
  it("match the folders a PR touches, each once", () => {
    expect(screenGuidesFor(["terminal/gui/cameras/a.dart", "terminal/gui/front-of-house/b.dart"])).toEqual(["docs/agents/ui-foh-style-guide.md"]);
    expect(screenGuidesFor(["terminal/services/bridge/a.go"])).toEqual([]);
  });
});
