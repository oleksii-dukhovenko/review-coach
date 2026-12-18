import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { bandPath, mergeBands, sideShifts, sidesBandPath, type Band, type SideShift, type SyncBlock } from "./diffBands.ts";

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

// - Synced scroll. The rows keep their aligned layout, so keys, clicks and jumps work as in Side by side;
//   each line half is only drawn moved, packed against its own side's lines.

type Side = keyof SideShift;

type PackedHalf = { half: HTMLElement; side: Side; top: number; packedTop: number };

// - mark: the line across the side with no lines, where the other side's lines go in or came out.
type SegmentBlock = SyncBlock & { isChange: boolean; leftTop: number; rightTop: number; path?: SVGPathElement; mark?: HTMLElement };

// - A row folded on both sides: a wavy line on each, joined across the gap.
type FoldLink = { height: number; leftTop: number; rightTop: number; path?: SVGPathElement };

// - Rows between two full-width items: a fold, a comment box or a question.
type Segment = {
  top: number; height: number; left: number; right: number;
  blocks: SegmentBlock[]; halves: PackedHalf[]; links: FoldLink[]; shift?: SideShift;
};

function halfHeight(half: HTMLElement): number {
  return half.classList.contains("is-empty") ? 0 : half.offsetHeight;
}

function addRow(segment: Segment, row: HTMLElement): void {
  const isChange = row.hasAttribute("data-change");
  const halves = { left: row.firstElementChild as HTMLElement, right: row.lastElementChild as HTMLElement };
  // - Only a fold of unchanged lines has a wavy line on both sides to join.
  if (row.classList.contains("compare-fold-row") && !isChange) segment.links.push({ height: row.offsetHeight, leftTop: segment.left, rightTop: segment.right });
  let block = segment.blocks.at(-1);
  if (block?.isChange !== isChange) {
    block = { isChange, height: 0, left: 0, right: 0, leftTop: segment.left, rightTop: segment.right };
    segment.blocks.push(block);
  }
  for (const side of ["left", "right"] as const) {
    const height = halfHeight(halves[side]);
    if (height) segment.halves.push({ half: halves[side], side, top: row.offsetTop - segment.top, packedTop: segment[side] });
    segment[side] += height;
    block[side] += height;
  }
  block.height += row.offsetHeight;
  segment.height += row.offsetHeight;
}

function measureSegments(body: HTMLElement): Segment[] {
  const segments: Segment[] = [];
  let segment: Segment | undefined;
  for (const child of body.children) {
    if (!(child instanceof HTMLElement && child.classList.contains("fig-row"))) {
      segment = undefined;
      continue;
    }
    if (!segment) {
      segment = { top: child.offsetTop, height: 0, left: 0, right: 0, blocks: [], halves: [], links: [] };
      segments.push(segment);
    }
    addRow(segment, child);
  }
  return segments;
}

function bandKind(block: SyncBlock): string {
  if (!block.left) return "insert";
  return block.right ? "replace" : "delete";
}

function sideMark(block: SegmentBlock): HTMLElement | undefined {
  const kind = bandKind(block);
  if (kind === "replace") return undefined;
  const mark = document.createElement("div");
  mark.className = `diff-side-mark ${kind}`;
  return mark;
}

function drawBands(gutter: HTMLElement, svg: SVGSVGElement, segments: Segment[], height: number): void {
  const changes = segments.flatMap((segment) => segment.blocks.filter((block) => block.isChange));
  const groups = changes.map((block) => {
    const group = document.createElementNS(svg.namespaceURI, "g");
    group.setAttribute("class", `diff-band ${bandKind(block)}`);
    block.path = group.appendChild(document.createElementNS(svg.namespaceURI, "path") as SVGPathElement);
    block.path.setAttribute("vector-effect", "non-scaling-stroke");
    block.mark = sideMark(block);
    return group;
  });
  const links = segments.flatMap((segment) => segment.links).map((link) => {
    link.path = document.createElementNS(svg.namespaceURI, "path") as SVGPathElement;
    link.path.setAttribute("class", "diff-fold-link");
    link.path.setAttribute("vector-effect", "non-scaling-stroke");
    return link.path;
  });
  svg.setAttribute("viewBox", `0 0 100 ${Math.max(1, height)}`);
  svg.replaceChildren(...groups, ...links);
  gutter.querySelectorAll(".diff-side-mark").forEach((mark) => mark.remove());
  gutter.append(...changes.flatMap((block) => (block.mark ? [block.mark] : [])));
}

function isSameShift(first: SideShift | undefined, second: SideShift): boolean {
  return first !== undefined && Math.abs(first.left - second.left) < 0.25 && Math.abs(first.right - second.right) < 0.25;
}

function placeSegment(segment: Segment, shift: SideShift): void {
  segment.shift = shift;
  for (const packed of segment.halves) {
    packed.half.style.transform = `translateY(${packed.packedTop + shift[packed.side] - packed.top}px)`;
  }
  for (const block of segment.blocks) {
    const leftTop = segment.top + shift.left + block.leftTop;
    const rightTop = segment.top + shift.right + block.rightTop;
    block.path?.setAttribute("d", sidesBandPath(leftTop, leftTop + block.left, rightTop, rightTop + block.right));
    if (block.mark) block.mark.style.transform = `translateY(${block.left ? rightTop : leftTop}px)`;
  }
  for (const link of segment.links) {
    const leftMiddle = segment.top + shift.left + link.leftTop + link.height / 2;
    const rightMiddle = segment.top + shift.right + link.rightTop + link.height / 2;
    link.path?.setAttribute("d", `M 0 ${leftMiddle} L 100 ${rightMiddle}`);
  }
}

// - The code's window: visibleTop is the body's y at the window's top edge.
type CodeFrame = { visibleTop: number; height: number };

/** The window starts under any sticky header on the stage, which covers the body's offset. */
function codeFrame(body: HTMLElement, stage: HTMLElement): CodeFrame {
  return { visibleTop: stage.scrollTop, height: stage.clientHeight - body.offsetTop };
}

/** Lines facing each other meet a third of the way down the code's window, as in JetBrains. */
function place(segments: Segment[], { visibleTop, height }: CodeFrame): void {
  // - JetBrains moves this up to the top edge near the top of the file, because an editor cannot scroll above line 1.
  //   The room limit below already does that job; moving the line too made the first scroll start, stop, then start again.
  const readingLine = visibleTop + height / 3;
  for (const segment of segments) {
    const at = Math.min(Math.max(readingLine - segment.top, 0), segment.height);
    // - A side never slides below the frame's top edge: like an editor at line 1, it waits there instead of showing blank space.
    const room = Math.max(0, visibleTop - segment.top);
    const wanted = sideShifts(segment.blocks, at);
    const shift = { left: Math.min(wanted.left, room), right: Math.min(wanted.right, room) };
    if (!isSameShift(segment.shift, shift)) placeSegment(segment, shift);
  }
}

/** The code's stage and the outer box the reader scrolls; CodeStage builds them. */
function stageOf(body: HTMLElement) {
  const stage = body.parentElement!;
  return { stage, scroller: stage.parentElement!.parentElement! };
}

// - Goes inside a body on a CodeStage. The stage's scroll is set here in the same frame as the slid sides and
//   the bands; if the browser scrolled the code itself, it would run a frame ahead of the slid side, which shakes.
export function SyncedGutter() {
  const gutter = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    const body = gutter.current!.parentElement!;
    const { stage, scroller } = stageOf(body);
    let segments: Segment[] = [];
    let frame = 0;
    let stageScroll = 0;
    const draw = () => {
      frame = 0;
      if (Math.abs(stage.scrollTop - scroller.scrollTop) > 0.5) {
        stage.scrollTop = scroller.scrollTop;
        stageScroll = stage.scrollTop;
      }
      place(segments, codeFrame(body, stage));
    };
    // - Focus, find in page and scrollIntoView scroll the stage itself; the outer box follows so the two agree.
    const followStage = () => {
      if (Math.abs(stage.scrollTop - stageScroll) < 0.5) return;
      stageScroll = stage.scrollTop;
      scroller.scrollTop = stageScroll;
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(draw);
    };
    const measure = () => {
      segments = measureSegments(body);
      drawBands(gutter.current!, svg.current!, segments, body.clientHeight);
      draw();
    };
    const resize = new ResizeObserver(measure);
    const observe = () => {
      resize.disconnect();
      for (const child of body.children) {
        if (child === gutter.current) continue;
        resize.observe(child);
        if (child.classList.contains("fig-row")) for (const half of child.children) resize.observe(half);
      }
      measure();
    };
    const changes = new MutationObserver(observe);
    changes.observe(body, { childList: true });
    observe();
    scroller.addEventListener("scroll", schedule, { passive: true });
    stage.addEventListener("scroll", followStage, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      resize.disconnect();
      scroller.removeEventListener("scroll", schedule);
      stage.removeEventListener("scroll", followStage);
      window.removeEventListener("resize", schedule);
      for (const half of body.querySelectorAll<HTMLElement>(".fig-half")) half.style.transform = "";
    };
  }, []);

  return (
    <div ref={gutter} className="diff-gutter" aria-hidden="true">
      <svg ref={svg} className="diff-sync-bands" preserveAspectRatio="none" />
    </div>
  );
}

function contentHeight(stage: HTMLElement): number {
  return [...stage.children].reduce((sum, child) => sum + (child as HTMLElement).offsetHeight, 0);
}

/**
 * Synced code inside the box that holds it: that box scrolls an empty spacer as tall as the code,
 * while the code sits on a stage pinned to the box's height. Give it a sticky header and a body holding SyncedGutter.
 */
export function CodeStage({ className, children }: { className?: string; children: ReactNode }) {
  const spacer = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = spacer.current!.parentElement!;
    const fit = () => {
      spacer.current!.style.height = `${contentHeight(stage.current!)}px`;
      stage.current!.style.height = `${scroller.clientHeight}px`;
    };
    const resize = new ResizeObserver(fit);
    resize.observe(scroller);
    for (const child of stage.current!.children) resize.observe(child);
    fit();
    return () => resize.disconnect();
  }, []);
  return (
    <div className={className ? `code-spacer ${className}` : "code-spacer"} ref={spacer}>
      <div className="code-stage" ref={stage}>{children}</div>
    </div>
  );
}
