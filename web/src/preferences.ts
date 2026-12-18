import { useSyncExternalStore } from "react";

function preference<const T extends string>(key: string, choices: T[], fallback: () => T) {
  const listeners = new Set<() => void>();
  let current: T | undefined;
  function read() {
    if (current) return current;
    try {
      const saved = localStorage.getItem(key);
      current = choices.find((value) => value === saved);
    } catch {
      return fallback();
    }
    return current ?? fallback();
  }
  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
  function select(value: string) {
    const choice = choices.find((item) => item === value);
    if (!choice) return;
    current = choice;
    listeners.forEach((notify) => notify());
    try {
      localStorage.setItem(key, choice);
    } catch {
      // - Private windows keep the in-memory choice.
    }
  }
  return { useValue: () => useSyncExternalStore(subscribe, read), select };
}

export const editor = preference("review-coach:editor", ["neovim", "vscode", "zed"], () => "neovim");
export const diffLayout = preference("review-coach:diff", ["split", "synced", "unified"], () =>
  typeof window !== "undefined" && window.innerWidth < 850 ? "unified" : "split");
