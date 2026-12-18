import { useState } from "react";

import { api, type PrRoute } from "../api.ts";
import { editor } from "../preferences.ts";
import { Icon } from "./Icon.tsx";

// - file: one file's diff; unset opens the whole PR.
// - line: where the cursor starts in the new file.
type OpenProps = { route: PrRoute; file?: string; line?: number; className?: string; fullLabel?: boolean };

// - In Docker the app answers with a review-coach:// link for this computer to open.
function followLink(result: { link?: string }) {
  if (result.link) window.location.href = result.link;
}

const names = { neovim: "Neovim", vscode: "VS Code", zed: "Zed" };

export function EditorPicker() {
  const choice = editor.useValue();
  return (
    <label className="editor-picker">IDE
      <select value={choice} onChange={(e) => editor.select(e.target.value)}>
        {Object.entries(names).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
    </label>
  );
}

export function OpenInEditor({ route, file, line, className = "btn btn-ghost btn-small btn-quiet", fullLabel }: OpenProps) {
  const choice = editor.useValue();
  const name = names[choice];
  const [error, setError] = useState<string | null>(null);
  const open = () => {
    setError(null);
    api.openInEditor(route, choice, file, line).then(followLink, (openError: Error) => setError(openError.message));
  };
  return (
    <>
      <button className={className} onClick={open} title={file ? `Open ${file} in ${name}` : `Open the PR in ${name}`}>
        <Icon name="code" size={15} /> {fullLabel ? `Open in ${name}` : name}
      </button>
      {error ? <span className="composer-error" role="alert">{error}</span> : null}
    </>
  );
}
