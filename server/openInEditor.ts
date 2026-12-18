import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { ensureCheckout } from "./checkout.ts";
import { config } from "./config.ts";
import type { PullRequest } from "./types.ts";

// - How each terminal takes a folder and a command to run.
const TERMINALS: Record<string, (folder: string, command: string[]) => string[]> = {
  ptyxis: (folder, command) => ["--new-window", "-d", folder, "--", ...command],
  "gnome-terminal": (folder, command) => ["--working-directory", folder, "--", ...command],
  kitty: (folder, command) => ["--directory", folder, ...command],
  alacritty: (folder, command) => ["--working-directory", folder, "-e", ...command],
  wezterm: (folder, command) => ["start", "--cwd", folder, "--", ...command],
  foot: (folder, command) => ["-D", folder, ...command],
  ghostty: (folder, command) => [`--working-directory=${folder}`, "-e", ...command],
};

function isOnPath(program: string): boolean {
  const folders = (process.env.PATH ?? "").split(path.delimiter);
  return folders.some((folder) => fs.existsSync(path.join(folder, program)));
}

/** The terminal from the setting, else the first one installed. */
export function pickTerminal(): string | undefined {
  if (config.terminal) return config.terminal;
  return Object.keys(TERMINALS).find(isOnPath);
}

/** Inside a Vim single-quoted string only the quote itself needs doubling. */
function vimString(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

/** The diffview command for the whole PR, or for one file of it. */
export function diffviewCommand(mergeBase: string, file?: string): string {
  if (!/^[0-9a-f]{40}$/.test(mergeBase)) throw new Error("Unexpected merge base");
  if (!file) return `DiffviewOpen ${mergeBase}`;
  return `execute 'DiffviewOpen ${mergeBase} -- ' . fnameescape(${vimString(file)})`;
}

// - Keep in sync with JUMP_LUA in host/review-coach-open.
// - Waits for diffview to show the file, then moves there.
const JUMP_LUA = [
  "local file, line = unpack(vim.g.review_coach_jump)",
  "local path = vim.fn.fnamemodify(file, \":p\")",
  "local function jump_when_shown(tries_left)",
  "  for _, win in ipairs(vim.api.nvim_tabpage_list_wins(0)) do",
  "    local buffer = vim.api.nvim_win_get_buf(win)",
  "    if vim.api.nvim_buf_get_name(buffer) == path then",
  "      vim.api.nvim_set_current_win(win)",
  "      vim.api.nvim_win_set_cursor(win, { math.min(line, vim.api.nvim_buf_line_count(buffer)), 0 })",
  "      vim.cmd(\"normal! zz\")",
  "      return",
  "    end",
  "  end",
  "  if tries_left > 0 then vim.defer_fn(function() jump_when_shown(tries_left - 1) end, 100) end",
  "end",
  "jump_when_shown(50)",
].join(" ");

function isLineNumber(line: number | undefined): line is number {
  return line !== undefined && Number.isInteger(line) && line > 0;
}

/** Neovim commands that put the cursor on one line of the new file. */
export function jumpCommands(file: string, line: number): string[] {
  if (!isLineNumber(line)) throw new Error("Unexpected line number");
  return [`let g:review_coach_jump = [${vimString(file)}, ${line}]`, `lua ${JUMP_LUA}`];
}

/** Every Neovim command to run: the diff, then the jump when a line is given. */
export function neovimCommands(mergeBase: string, file?: string, line?: number): string[] {
  const openDiff = diffviewCommand(mergeBase, file);
  if (!file || line === undefined) return [openDiff];
  return [openDiff, ...jumpCommands(file, line)];
}

function isInsideCheckout(worktree: string, file: string | undefined): boolean {
  if (!file) return true;
  const fullPath = path.resolve(worktree, file);
  return fullPath.startsWith(`${path.resolve(worktree)}${path.sep}`);
}

export type Editor = "neovim" | "vscode" | "zed";

export function editorLink(pr: PullRequest, file?: string, line?: number, editor: Editor = "neovim"): string {
  const query = new URLSearchParams({ repo: `${pr.owner}/${pr.repo}`, pr: String(pr.number), base: pr.baseRef });
  // - A fork's branch is not in this repo.
  if (pr.headRef && !pr.isFromFork) query.set("head", pr.headRef);
  if (file) query.set("file", file);
  if (file && isLineNumber(line)) query.set("line", String(line));
  if (editor !== "neovim") query.set("editor", editor);
  return `review-coach://open?${query}`;
}

export type OpenResult = { opened: true } | { link: string };

export function editorArgs(editor: Exclude<Editor, "neovim">, root: string, file?: string, line?: number) {
  if (!file) return [root];
  if (!isInsideCheckout(root, file)) throw new Error("That file is outside the checkout");
  const location = path.resolve(root, file) + (isLineNumber(line) ? `:${line}:1` : "");
  return editor === "vscode" && isLineNumber(line) ? [root, "--goto", location] : [root, location];
}

export async function openInEditor(pr: PullRequest, file?: string, line?: number, editor: Editor = "neovim"): Promise<OpenResult> {
  if (config.neovimMode === "link") return { link: editorLink(pr, file, line, editor) };
  if (editor !== "neovim") {
    const { worktree } = await ensureCheckout(pr);
    const args = editorArgs(editor, worktree, file, line);
    const child = spawn(editor === "vscode" ? "code" : "zed", args, { detached: true, stdio: "ignore" });
    await new Promise<void>((resolve, reject) => {
      child.once("error", reject);
      child.once("spawn", resolve);
    });
    child.unref();
    return { opened: true };
  }
  const terminal = pickTerminal();
  if (!terminal || !Object.hasOwn(TERMINALS, terminal)) return { link: editorLink(pr, file, line) };
  await openTerminalHere(terminal, pr, file, line);
  return { opened: true };
}

async function openTerminalHere(terminal: string, pr: PullRequest, file?: string, line?: number): Promise<void> {
  const { worktree, mergeBase } = await ensureCheckout(pr);
  if (!isInsideCheckout(worktree, file)) throw new Error("That file is outside this PR's checkout");
  // - A login shell finds nvim wherever it is installed.
  const commandFlags = neovimCommands(mergeBase, file, line).flatMap((command) => ["-c", command]);
  const command = ["bash", "-lc", 'exec nvim "$@"', "nvim", ...commandFlags];
  spawn(terminal, TERMINALS[terminal](worktree, command), { detached: true, stdio: "ignore" }).unref();
}
