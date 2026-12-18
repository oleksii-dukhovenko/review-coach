import fs from "node:fs";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** True when the file exists and was written in the last day. */
export function isFreshFile(filePath: string): boolean {
  const stats = fs.statSync(filePath, { throwIfNoEntry: false });
  return stats !== undefined && Date.now() - stats.mtimeMs < ONE_DAY_MS;
}
