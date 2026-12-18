import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";

import { stopAllServers } from "../server/languageServers.ts";
import { findCallers, type ReferenceQuery } from "../server/references.ts";
import type { PullRequest } from "../server/types.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "review-coach-calls-"));
vi.mock("../server/db.ts", () => ({ getJob: () => undefined }));
vi.mock("../server/checkout.ts", () => ({ worktreePath: () => root }));

it("follows real TypeScript callers and keeps call sites separate from definitions", async () => {
  const pr = { key: "test" } as PullRequest;
  const query: ReferenceQuery = { file: "main.ts", word: "save", line: 1, column: 9, side: "RIGHT" };
  fs.writeFileSync(path.join(root, "main.ts"), "function save() {}\nfunction edit() {\n  save();\n}\nfunction main() { edit(); }\n");
  fs.writeFileSync(path.join(root, "tsconfig.json"), "{}");
  try {
    const first = await findCallers(pr, query);
    expect(first.target.name).toBe("save");
    expect(first.callers[0]).toMatchObject({ name: "edit", definition: { line: 2 }, site: { line: 3 } });
    const second = await findCallers(pr, { ...query, ...first.callers[0].definition });
    expect(second.callers[0].name).toBe("main");
    await expect(findCallers(pr, { ...query, side: "LEFT" })).rejects.toThrow();
    await expect(findCallers(pr, { ...query, file: "../outside.ts" })).rejects.toThrow();
  } finally {
    stopAllServers();
    fs.rmSync(root, { recursive: true, force: true });
  }
}, 30000);
