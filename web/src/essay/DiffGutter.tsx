import { useLayoutEffect, useRef, useState } from "react";

import { bandPath, mergeBands, type Band } from "./diffBands.ts";

function measure(body: HTMLElement): Band[] {
  const origin = body.getBoundingClientRect().top;
  const rows = body.querySelectorAll<HTMLElement>(":scope > .fig-row[data-change]");
  const measured = Array.from(rows, (row) => {
    const left = row.firstElementChild!;
    const right = row.lastElementChild!;
    return {
      top: row.getBoundingClientRect().top - origin,
      left: left.classList.contains("is-del") ? left.getBoundingClientRect().height : 0,
      right: right.classList.contains("is-add") ? right.getBoundingClientRect().height : 0,
    };
  });
  return mergeBands(measured);
}

export function DiffGutter() {
  const gutter = useRef<HTMLDivElement>(null);
  const [bands, setBands] = useState<Band[]>([]);

  useLayoutEffect(() => {
    const body = gutter.current!.parentElement!;
    const draw = () => setBands(measure(body));
    const resize = new ResizeObserver(draw);
    const observe = () => {
      resize.disconnect();
      for (const child of body.children) {
        if (child === gutter.current) continue;
        resize.observe(child);
        if (child.hasAttribute("data-change")) {
          resize.observe(child.firstElementChild!);
          resize.observe(child.lastElementChild!);
        }
      }
      draw();
    };
    const changes = new MutationObserver(observe);
    changes.observe(body, { childList: true });
    observe();
    return () => {
      changes.disconnect();
      resize.disconnect();
    };
  }, []);

  return (
    <div ref={gutter} className="diff-gutter" aria-hidden="true">
      {bands.map((band) => {
        const height = Math.max(band.left, band.right);
        const kind = !band.left ? "insert" : !band.right ? "delete" : "replace";
        return (
          <svg key={band.top} className={`diff-band ${kind}`} style={{ top: band.top, height }}
            viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
            <path d={bandPath(band)} vectorEffect="non-scaling-stroke" />
          </svg>
        );
      })}
    </div>
  );
}
