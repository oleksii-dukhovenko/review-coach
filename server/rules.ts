import fs from "node:fs";
import path from "node:path";

import { config } from "./config.ts";
import { fetchRepoFile } from "./github.ts";
import { isFreshFile } from "./freshFile.ts";

const SHARED_GUIDES = [
  { fileName: "universal-STYLEGUIDE.md", repoPath: "STYLEGUIDE.md" },
  { fileName: "universal-agents-STYLEGUIDE.md", repoPath: "agents/STYLEGUIDE.md" },
];

// - Repo guides that apply only to some folders.
const SCREEN_GUIDES = [
  { folder: "terminal/gui/front-of-house/", guidePath: "docs/agents/ui-foh-style-guide.md" },
  { folder: "terminal/gui/cameras/", guidePath: "docs/agents/ui-foh-style-guide.md" },
  { folder: "terminal/gui/back-of-house/", guidePath: "docs/agents/ui-boh-style-guide.md" },
];

const REPO_GUIDE_PATH = "docs/STYLEGUIDE.md";

function readFileOrEmpty(filePath: string): string {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return "";
  }
}

async function downloadSharedGuide(repoPath: string, target: string): Promise<void> {
  try {
    fs.writeFileSync(target, await fetchRepoFile("Round2POS", "r2pos-common-skills", repoPath));
  } catch (error) {
    // - Offline keeps the last copy, if any.
    console.warn(`Could not download the style guide ${repoPath}:`, error);
  }
}

export type RuleText = { name: string; text: string };

async function readSharedGuide(guide: (typeof SHARED_GUIDES)[number]): Promise<RuleText> {
  const target = path.join(config.rulesDir, guide.fileName);
  if (!isFreshFile(target)) await downloadSharedGuide(guide.repoPath, target);
  return { name: `shared ${guide.repoPath}`, text: readFileOrEmpty(target) };
}

/** Screen guides for the folders these files are in, each once. */
export function screenGuidesFor(changedPaths: string[]): string[] {
  const touched = SCREEN_GUIDES.filter(({ folder }) => changedPaths.some((changedPath) => changedPath.startsWith(folder)));
  return [...new Set(touched.map((guide) => guide.guidePath))];
}

/** Both personal rules files, whole: headings get renamed, so none is picked by name. */
export function personalRules(): string {
  const ruleTexts = [config.personalRulesFile, config.globalRulesFile].map(readFileOrEmpty);
  return ruleTexts.map((text) => text.trim()).filter(Boolean).join("\n\n");
}

/** The full text of every guide that applies, the repo's own guide first. */
export async function collectRules(worktree: string, changedPaths: string[]): Promise<RuleText[]> {
  fs.mkdirSync(config.rulesDir, { recursive: true });
  const repoGuides = [REPO_GUIDE_PATH, ...screenGuidesFor(changedPaths)]
    .map((guidePath) => ({ name: guidePath, text: readFileOrEmpty(path.join(worktree, guidePath)) }));
  const sharedGuides = await Promise.all(SHARED_GUIDES.map(readSharedGuide));
  return [...repoGuides, ...sharedGuides].filter((guide) => guide.text !== "");
}

const DEFAULT_PROFILE = "a developer who reviews a lot of code, much of it written by AI.";

/** Who the reader is, in their own words: the env var first, then the profile file. */
export function readerProfile(): string {
  return process.env.REVIEW_COACH_ABOUT_ME?.trim() || readFileOrEmpty(config.profileFile).trim() || DEFAULT_PROFILE;
}
