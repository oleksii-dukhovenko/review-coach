import { expect, it } from "vitest";
import { renderComparison } from "../web/src/components/highlight.ts";

it("marks only the changed section and escapes it", () => {
  expect(renderComparison("x = <tag>;", "x = old;", undefined, false)).toBe('x = <span class="diff-edit">&lt;tag&gt;</span>;');
  expect(renderComparison("a🙂z", "a🙃z", undefined, false)).toBe('a<span class="diff-edit">🙂</span>z');
  expect(renderComparison("ab", "abc", undefined, false)).toBe("ab");
});
