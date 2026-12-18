import { describe, expect, it, vi } from "vitest";
import { submitReview } from "../server/posting.ts";
import { postReview } from "../server/github.ts";
import { draftsOf, reviewPayload } from "../web/src/essay/ReviewMargin.tsx";
import type { ReviewSession } from "../web/src/essay/session.ts";
import type { WalkthroughData } from "../web/src/api.ts";

vi.mock("../server/db.ts", () => ({
  getPr: () => ({ kind: "mine" }),
  getJob: () => ({ builtFor: "commit", data: { files: [] } }),
}));
vi.mock("../server/github.ts", () => ({ postReview: vi.fn().mockResolvedValue("url") }));

const data = { walkthrough: { tour: [{ file: "test.dart", questions: [{ id: "a", line: 5, side: "RIGHT" }] }] } } as unknown as WalkthroughData;
function sessionFor(kind: string) {
  return {
    page: { pr: { kind } },
    state: { verdict: "APPROVE", summary: "private summary", answers: { a: { decision: "problem", draft: "question" } } },
    lineComments: [
      { id: "a", file: "test.dart", line: 1, side: "RIGHT", body: "selected" },
      { id: "b", file: "test.dart", line: 2, side: "RIGHT", body: "private" },
      { id: "c", file: "test.dart", line: 3, side: "RIGHT", body: "old", isOutdated: true },
    ],
  } as unknown as ReviewSession;
}

describe("posting comments on my PR", () => {
  it("only sends selected drafts even with a saved verdict and summary", () => {
    const session = sessionFor("mine");
    expect(reviewPayload(session, data, new Set())).toEqual({ event: "COMMENT", body: "", comments: [] });
    expect(reviewPayload(session, data, new Set(["line:a"]))).toEqual({
      event: "COMMENT", body: "", comments: [{ path: "test.dart", line: 1, side: "RIGHT", body: "selected" }],
    });
    const payload = reviewPayload(session, data, new Set(["question:a", "line:c"]));
    expect(payload.comments.map((item) => item.body)).toEqual(["question"]);
    expect(payload.body).toBe("- `test.dart`: old");
  });

  it("keeps unsent notes and allows edited comments after posting", () => {
    const session = sessionFor("mine");
    session.state.postedDrafts = { "line:a": "selected" };
    expect(draftsOf(session, data).map((draft) => draft.text)).toEqual(["question", "private", "old"]);
    session.lineComments[0].body = "edited";
    expect(draftsOf(session, data).map((draft) => draft.text)).toContain("edited");
  });

  it("keeps verdicts and summaries on others' PRs", () => {
    const payload = reviewPayload(sessionFor("review"), data, new Set());
    expect(payload.event).toBe("APPROVE");
    expect(payload.body).toContain("private summary");
    expect(payload.comments).toHaveLength(3);
  });

  it("rejects verdicts and empty comments before calling GitHub", async () => {
    for (const event of ["APPROVE", "REQUEST_CHANGES"] as const) {
      await expect(submitReview("pr", { event, body: "test", comments: [] })).rejects.toThrow("only post comments");
    }
    await expect(submitReview("pr", { event: "COMMENT", body: " ", comments: [] })).rejects.toThrow("Write a comment");
    expect(postReview).not.toHaveBeenCalled();
    await expect(submitReview("pr", { event: "COMMENT", body: "test", comments: [] })).resolves.toBe("url");
  });
});
