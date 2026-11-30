import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AssistantPanel } from './AssistantPanel';
import { clampRect, defaultRect, moveRect, parseRect, resizeRect, sheetHeight, STORAGE_KEY, type Delta, type Rect } from './window-geometry';

const SHEET_KEY = 'phosphor.ui.assistantSheet';
const NARROW = '(max-width: 900px)';
const STEP = 16;
const viewport = () => ({ width: innerWidth, height: innerHeight });

const loadRect = (): Rect => clampRect(parseRect(localStorage.getItem(STORAGE_KEY)) ?? defaultRect(viewport()), viewport());
const loadSheet = (): number => {
  const v = Number(localStorage.getItem(SHEET_KEY));
  return Number.isFinite(v) && v > 0 ? v : 0.6;
};

const ARROWS: Record<string, Delta> = {
  ArrowLeft: { dx: -STEP, dy: 0 },
  ArrowRight: { dx: STEP, dy: 0 },
  ArrowUp: { dx: 0, dy: -STEP },
  ArrowDown: { dx: 0, dy: STEP },
};

/** Track one pointer from press to release, reporting the delta since the press. */
function usePointerDrag(onDelta: (d: Delta) => void, onEnd: () => void) {
  return useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const el = e.currentTarget;
      const x0 = e.clientX;
      const y0 = e.clientY;
      el.setPointerCapture(e.pointerId);
      e.preventDefault();
      const move = (ev: globalThis.PointerEvent) => onDelta({ dx: ev.clientX - x0, dy: ev.clientY - y0 });
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        onEnd();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    },
    [onDelta, onEnd],
  );
}

/** Floating, movable, resizable assistant on desktop; a height-adjustable sheet on phones. */
export function AssistantWindow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  const [rect, setRect] = useState(loadRect);
  const [sheet, setSheet] = useState(loadSheet);
  const start = useRef<Rect>(rect);
  const sheetStart = useRef(sheet);
  const latest = useRef({ rect, sheet });
  latest.current = { rect, sheet };

  useEffect(() => {
    const mq = matchMedia(NARROW);
    const onMq = () => setNarrow(mq.matches);
    const onResize = () => setRect((r) => clampRect(r, viewport()));
    mq.addEventListener('change', onMq);
    addEventListener('resize', onResize);
    return () => {
      mq.removeEventListener('change', onMq);
      removeEventListener('resize', onResize);
    };
  }, []);

  // Move focus into the window on open so keyboard and screen-reader users land in the chat.
  useEffect(() => {
    if (open) document.querySelector<HTMLInputElement>('.assistant input[aria-label="Message"]')?.focus();
  }, [open, narrow]);

  const persist = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(latest.current.rect));
    localStorage.setItem(SHEET_KEY, String(latest.current.sheet));
  }, []);

  const onMove = useCallback((d: Delta) => setRect(moveRect(start.current, d, viewport())), []);
  const onResize = useCallback((d: Delta) => setRect(resizeRect(start.current, d, viewport())), []);
  const onSheet = useCallback((d: Delta) => setSheet(Math.min(Math.max(sheetStart.current - d.dy / innerHeight, 0.35), 0.92)), []);
  const drag = usePointerDrag(onMove, persist);
  const grip = usePointerDrag(onResize, persist);
  const sheetDrag = usePointerDrag(onSheet, persist);

  const onHeaderPointerDown = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button, input, a, select')) return;
    start.current = latest.current.rect;
    drag(e);
  };
  const keyNudge = (fn: (r: Rect, d: Delta) => Rect) => (e: KeyboardEvent) => {
    const d = ARROWS[e.key];
    if (!d) return;
    e.preventDefault();
    setRect((r) => fn(r, d));
    queueMicrotask(persist);
  };
  const reset = () => {
    setRect(defaultRect(viewport()));
    setSheet(0.6);
    queueMicrotask(persist);
  };

  if (narrow) {
    return (
      <AssistantPanel
        onClose={onClose}
        frame={{
          className: 'assistant sheet',
          hidden: !open,
          style: { height: sheetHeight(sheet, innerHeight) },
          extras: (
            <div
              className="sheet-grabber"
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize assistant"
              tabIndex={0}
              onPointerDown={(e) => {
                sheetStart.current = latest.current.sheet;
                sheetDrag(e);
              }}
              onKeyDown={(e) => {
                const d = e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowDown' ? -0.05 : 0;
                if (!d) return;
                e.preventDefault();
                setSheet((s) => Math.min(Math.max(s + d, 0.35), 0.92));
              }}
              data-testid="assistant-grabber"
            />
          ),
        }}
      />
    );
  }
  return (
    <AssistantPanel
      onClose={onClose}
      frame={{
        className: 'assistant floating',
        hidden: !open,
        style: { left: rect.x, top: rect.y, width: rect.width, height: rect.height },
        onHeaderPointerDown,
        extras: (
          <>
            <button className="win-move" aria-label="Move assistant (arrow keys)" title="Drag the title bar, or focus here and use arrow keys" onKeyDown={keyNudge((r, d) => moveRect(r, d, viewport()))} onDoubleClick={reset}>
              ⠿
            </button>
            <div
              className="resize-grip"
              role="separator"
              aria-label="Resize assistant (arrow keys)"
              tabIndex={0}
              onPointerDown={(e) => {
                start.current = latest.current.rect;
                grip(e);
              }}
              onKeyDown={keyNudge((r, d) => resizeRect(r, d, viewport()))}
              onDoubleClick={reset}
              data-testid="assistant-resize"
            />
          </>
        ),
      }}
    />
  );
}
