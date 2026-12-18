import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import dart from "highlight.js/lib/languages/dart";
import go from "highlight.js/lib/languages/go";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import python from "highlight.js/lib/languages/python";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import yaml from "highlight.js/lib/languages/yaml";

const LANGUAGES = { bash, dart, go, javascript, json, python, sql, typescript, yaml };

for (const [name, definition] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, definition);

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  go: "go", ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript",
  dart: "dart", py: "python", sql: "sql", sh: "bash", yml: "yaml", yaml: "yaml", json: "json",
};

export function languageForFile(filePath: string): string | undefined {
  return LANGUAGE_BY_EXTENSION[filePath.split(".").pop() ?? ""];
}

/** Highlights one line; safe HTML because hljs escapes the text. */
export function highlightLine(text: string, language: string | undefined): string {
  if (!language) return escapeHtml(text);
  return hljs.highlight(text, { language, ignoreIllegals: true }).value;
}

/** Whole-line comments skip code colors and read as comments. */
export function renderCodeLine(text: string, language: string | undefined, isComment: boolean, expression?: string): string {
  if (expression && text.includes(expression)) {
    const start = text.indexOf(expression);
    const before = renderCodeLine(text.slice(0, start), language, isComment);
    const after = renderCodeLine(text.slice(start + expression.length), language, isComment);
    return before + "<mark>" + escapeHtml(expression) + "</mark>" + after;
  }
  if (isComment) return `<span class="hljs-comment">${escapeHtml(text)}</span>`;
  return highlightLine(text, language);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function renderComparison(text: string, other: string, language: string | undefined, comment: boolean): string {
  const left = Array.from(text);
  const right = Array.from(other);
  const limit = Math.min(left.length, right.length);
  let start = 0;
  let end = 0;
  while (start < limit && left[start] === right[start]) start++;
  while (end < limit - start && left.at(-end - 1) === right.at(-end - 1)) end++;
  if (start + end === left.length || start + end === 0) return renderCodeLine(text, language, comment);
  const prefix = left.slice(0, start).join("");
  const changed = left.slice(start, left.length - end).join("");
  if (changed.trim() === text.trim()) return renderCodeLine(text, language, comment);
  const suffix = left.slice(left.length - end).join("");
  return renderCodeLine(prefix, language, comment) + '<span class="diff-edit">' + escapeHtml(changed)
    + "</span>" + renderCodeLine(suffix, language, comment);
}
