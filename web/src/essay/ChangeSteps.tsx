import { createContext, useLayoutEffect, useRef } from "react";

import type { DiffLine } from "../api.ts";
import type { ChangeStep } from "./model.ts";

export type StepFocus = { steps: ChangeStep[]; index: number; select: (index: number) => void };

export const StepContext = createContext<StepFocus | undefined>(undefined);

export function stepForLine({ steps, index }: StepFocus, line: DiffLine): number | undefined {
  for (let offset = 1; offset <= steps.length; offset++) {
    const next = (index + offset) % steps.length;
    if (steps[next].lines.has(line)) return next;
  }
}

function revealLines(list: HTMLOListElement) {
  const page = list.closest(".focus");
  const lines = page?.querySelectorAll(".is-step-line");
  if (!lines?.length) return;
  const current = list.querySelector<HTMLElement>('[aria-current="step"]');
  current?.scrollIntoView({ block: "nearest" });
  const top = list.offsetHeight + 12;
  const bottom = window.innerHeight - (page?.querySelector(".focus-footer")?.clientHeight ?? 0) - 12;
  const first = lines[0].getBoundingClientRect().top;
  const last = lines[lines.length - 1].getBoundingClientRect().bottom;
  if (last - first > bottom - top) {
    const main = page?.querySelector(".is-step-primary") ?? lines[0];
    window.scrollBy(0, main.getBoundingClientRect().top - top);
  } else if (first < top || last > bottom) {
    window.scrollBy(0, first < top ? first - top : last - bottom);
  }
}

export function ChangeSteps({ steps, index, select }: StepFocus) {
  const list = useRef<HTMLOListElement>(null);
  const previous = useRef(index);
  useLayoutEffect(() => {
    if (previous.current !== index && list.current) revealLines(list.current);
    previous.current = index;
  }, [index]);

  return (
    <ol ref={list} className="change-steps" aria-label="Example from reading the code">
      {steps.map(({ sentence, value }, i) => (
        <li key={i}>
          <button type="button" aria-current={index === i ? "step" : undefined} onClick={() => index === i && list.current ? revealLines(list.current) : select(i)}>
            <span>{i + 1}</span>
            <span>{sentence}{index === i && value ? <output>Example · {value}</output> : null}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}
