import { describe, expect, it } from "vitest";

import { editorArgs, diffviewCommand, jumpCommands, neovimCommands, editorLink } from "../server/openInEditor.ts";
import type { PullRequest } from "../server/types.ts";

const base = "195af2825a7d4237db0b488087328bddbc93bf81";

describe("diffviewCommand", () => {
  it("opens the whole PR against its merge base", () => {
    expect(diffviewCommand(base)).toBe(`DiffviewOpen ${base}`);
  });

  it("keeps a file path inside a Vim string, so it cannot run commands", () => {
    expect(diffviewCommand(base, "a/it's | !rm.ts")).toBe(`execute 'DiffviewOpen ${base} -- ' . fnameescape('a/it''s | !rm.ts')`);
  });

  it("refuses anything that is not a commit id", () => {
    expect(() => diffviewCommand("main; !rm")).toThrow();
  });
});

describe("neovimCommands", () => {
  it("only opens the diff when no line is given", () => {
    expect(neovimCommands(base, "src/app.ts")).toEqual([diffviewCommand(base, "src/app.ts")]);
  });

  it("opens the diff, then moves the cursor to the line", () => {
    const commands = neovimCommands(base, "src/app.ts", 42);
    expect(commands).toHaveLength(3);
    expect(commands[1]).toBe("let g:review_coach_jump = ['src/app.ts', 42]");
    expect(commands[2]).toMatch(/^lua /);
  });

  it("ignores a line when there is no file", () => {
    expect(neovimCommands(base, undefined, 42)).toEqual([`DiffviewOpen ${base}`]);
  });
});

describe("jumpCommands", () => {
  it("keeps a file path inside a Vim string", () => {
    expect(jumpCommands("a/it's | !rm.ts", 3)[0]).toBe("let g:review_coach_jump = ['a/it''s | !rm.ts', 3]");
  });

  it("refuses a line that is not a whole positive number", () => {
    expect(() => jumpCommands("src/app.ts", 0)).toThrow();
    expect(() => jumpCommands("src/app.ts", 1.5)).toThrow();
  });
});

describe("editorLink", () => {
  const pr = { owner: "acme", repo: "shop", number: 42, baseRef: "feature-x" } as PullRequest;

  it("carries the repo, PR, base branch and file, encoded", () => {
    expect(editorLink(pr, "routes/[store]/+page.svelte")).toBe(
      "review-coach://open?repo=acme%2Fshop&pr=42&base=feature-x&file=routes%2F%5Bstore%5D%2F%2Bpage.svelte",
    );
  });

  it("carries the PR's own branch, unless it lives in a fork", () => {
    const onBranch = { ...pr, headRef: "pos-1/fix tax" };
    expect(editorLink(onBranch)).toBe("review-coach://open?repo=acme%2Fshop&pr=42&base=feature-x&head=pos-1%2Ffix+tax");
    expect(editorLink({ ...onBranch, isFromFork: true })).toBe("review-coach://open?repo=acme%2Fshop&pr=42&base=feature-x");
  });

  it("carries the line when there is a file", () => {
    expect(editorLink(pr, "src/app.ts", 12)).toBe("review-coach://open?repo=acme%2Fshop&pr=42&base=feature-x&file=src%2Fapp.ts&line=12");
    expect(editorLink(pr, undefined, 12)).toBe("review-coach://open?repo=acme%2Fshop&pr=42&base=feature-x");
  });
});

describe("desktop editors", () => {
  const pr = { owner: "demo", repo: "shop", number: 4, baseRef: "main" } as PullRequest;
  it("passes the choice even for a whole PR", () => {
    expect(editorLink(pr, undefined, undefined, "zed")).toContain("&editor=zed");
    expect(editorLink(pr, "x y.ts", 7, "vscode")).toContain("file=x+y.ts&line=7&editor=vscode");
  });
  it("keeps a file with spaces in one argument", () => {
    expect(editorArgs("vscode", "/repo", "x y.ts", 7)).toEqual(["/repo", "--goto", "/repo/x y.ts:7:1"]);
    expect(editorArgs("zed", "/repo", "x y.ts", 7)).toEqual(["/repo", "/repo/x y.ts:7:1"]);
    expect(editorArgs("zed", "/repo")).toEqual(["/repo"]);
    expect(() => editorArgs("vscode", "/repo", "../private")).toThrow();
  });
});
