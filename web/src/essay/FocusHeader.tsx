import type { WalkthroughData } from "../api.ts";
import { EditorPicker } from "../components/OpenInEditor.tsx";
import { KeyHelpButton } from "../components/KeyHelp.tsx";
import { ThemePicker } from "../components/ThemePicker.tsx";
import { draftsOf } from "./ReviewMargin.tsx";
import type { EssayView, ReviewSession } from "./session.ts";

type HeaderProps = { session: ReviewSession; data: WalkthroughData; place: string; goTo: (view: EssayView) => void };

/** The bar above the story and each change. */
export function FocusHeader({ session, data, place, goTo }: HeaderProps) {
  const draftCount = draftsOf(session, data).length;
  return (
    <header className="focus-header">
      <button className="focus-pr" onClick={() => goTo({ kind: "lede" })} title="Back to the overview">{session.page.pr.title}</button>
      <nav className="focus-links" aria-label="Review">
        <button onClick={() => goTo({ kind: "story" })} title="See the whole story">{place}</button>
        <button onClick={() => goTo({ kind: "files" })}>All files</button>
        <button onClick={() => goTo({ kind: "finish" })}>{draftCount} draft{draftCount === 1 ? "" : "s"}</button>
        <EditorPicker />
        <KeyHelpButton />
        <ThemePicker />
      </nav>
    </header>
  );
}
