import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {GripHorizontal, Loader2, X} from 'lucide-react';

interface HostCopilotPanelProps {
  suggestion: {id: string; text: string} | null;
  errorMessage: string | null;
  isLoading: boolean;
  isConnected: boolean;
  activeSpeaker: 'host' | 'client' | null;
}

const POSITION_STORAGE_KEY = 'clearline_glass_coach_pos_v2';
const EDGE_MARGIN = 10;

interface Position {
  x: number;
  y: number;
}

function getDefaultPosition(): Position {
  if (typeof window === 'undefined') return {x: 12, y: 74};
  const width = Math.min(window.innerWidth - EDGE_MARGIN * 2, 360);
  return {
    x: Math.max(EDGE_MARGIN, Math.round((window.innerWidth - width) / 2)),
    y: 74,
  };
}

function loadSavedPosition(): Position {
  if (typeof window === 'undefined') return {x: 12, y: 74};
  try {
    const raw = localStorage.getItem(POSITION_STORAGE_KEY);
    if (!raw) return getDefaultPosition();
    const parsed = JSON.parse(raw) as Partial<Position>;
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return {x: parsed.x, y: parsed.y};
    }
  } catch {
    // ignore invalid saved state
  }
  return getDefaultPosition();
}

function clampPosition(pos: Position, elWidth: number, elHeight: number): Position {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const maxX = Math.max(EDGE_MARGIN, vw - elWidth - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, vh - elHeight - EDGE_MARGIN);
  return {
    x: Math.round(Math.min(Math.max(EDGE_MARGIN, pos.x), maxX)),
    y: Math.round(Math.min(Math.max(EDGE_MARGIN, pos.y), maxY)),
  };
}

function getWordDelayMs(word: string): number {
  const base = 205;
  const lenBonus = Math.min(115, Math.max(0, word.length - 4) * 16);
  const pauseBonus = /[.!?]$/.test(word) ? 240 : /[,;:—]$/.test(word) ? 120 : 0;
  return base + lenBonus + pauseBonus;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return reduced;
}

/**
 * Progressively fills each word into crisp bold white as the host reads aloud,
 * using an invisible bold sizing layer per word so lines never jump sideways.
 */
function TeleprompterText({id, text}: {id: string; text: string}) {
  const reducedMotion = useReducedMotion();
  const words = useMemo(() => text.trim().split(/\s+/).filter(Boolean), [text]);
  const [filledCount, setFilledCount] = useState(() => (reducedMotion ? words.length : 1));
  const [runToken, setRunToken] = useState(0);

  useEffect(() => {
    if (reducedMotion) {
      setFilledCount(words.length);
      return;
    }
    setFilledCount(1);
    let cancelled = false;
    let timerId: number | null = null;
    let idx = 1;

    const tick = () => {
      if (cancelled || idx >= words.length) return;
      const delay = getWordDelayMs(words[idx - 1] ?? '');
      timerId = window.setTimeout(() => {
        if (cancelled) return;
        idx += 1;
        setFilledCount(idx);
        tick();
      }, delay);
    };

    tick();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [id, words, reducedMotion, runToken]);

  const handleTap = () => {
    if (filledCount < words.length) {
      setFilledCount(words.length);
    } else {
      setRunToken((n) => n + 1);
    }
  };

  return (
    <button
      type="button"
      onClick={handleTap}
      className="block w-full rounded-xl text-left text-[17px] leading-[1.42] tracking-[-0.01em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
    >
      {words.map((word, index) => {
        const isFilled = index < filledCount;
        const isCurrent = index === filledCount - 1 && filledCount < words.length;
        return (
          <span key={`${id}-${index}`}>
            <span className="inline-grid align-baseline">
              <span
                className="col-start-1 row-start-1 invisible select-none font-bold"
                aria-hidden="true"
              >
                {word}
              </span>
              <span
                className={`col-start-1 row-start-1 transition-[opacity,color] duration-150 ${
                  isFilled
                    ? isCurrent
                      ? 'font-bold text-white opacity-100 [text-shadow:0_0_14px_rgba(255,255,255,0.45)]'
                      : 'font-bold text-white opacity-100'
                    : 'font-normal text-white/40 opacity-90'
                }`}
              >
                {word}
              </span>
            </span>
            {index < words.length - 1 ? ' ' : ''}
          </span>
        );
      })}
    </button>
  );
}

/**
 * Minimal, display-only floating Liquid Glass teleprompter.
 * Thin when idle, auto-grows to fit the full reply with zero scrolling,
 * and can be dragged freely anywhere on the screen.
 */
export function HostCopilotPanel({
  suggestion,
  errorMessage,
  isLoading,
  isConnected,
  activeSpeaker,
}: HostCopilotPanelProps) {
  const statusLabel = isLoading
    ? 'Suggesting…'
    : activeSpeaker === 'host'
      ? 'Hearing you'
      : activeSpeaker === 'client'
        ? 'Hearing client'
        : isConnected
          ? 'Listening…'
          : 'AI ready';
  const statusTone =
    activeSpeaker === 'host'
      ? 'text-amber-200'
      : activeSpeaker === 'client'
        ? 'text-emerald-200'
        : 'text-white/75';
  const [minimized, setMinimized] = useState(false);
  const [position, setPosition] = useState<Position>(loadSavedPosition);
  const [isDragging, setIsDragging] = useState(false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const hasContent = Boolean(suggestion || errorMessage || isLoading);

  const reclamp = useCallback(() => {
    const el = panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPosition((prev) => {
      const next = clampPosition(prev, rect.width, rect.height);
      if (next.x === prev.x && next.y === prev.y) return prev;
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    reclamp();
  }, [reclamp, minimized, hasContent, isLoading, suggestion?.id, suggestion?.text, errorMessage]);

  useEffect(() => {
    window.addEventListener('resize', reclamp);
    window.addEventListener('orientationchange', reclamp);

    const el = panelRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(reclamp);
      observer.observe(el);
    }

    return () => {
      window.removeEventListener('resize', reclamp);
      window.removeEventListener('orientationchange', reclamp);
      observer?.disconnect();
    };
  }, [reclamp]);

  useEffect(() => {
    try {
      localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(position));
    } catch {
      // ignore storage errors
    }
  }, [position]);

  const handleDragStart = (e: React.PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, textarea')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: position.x,
      originY: position.y,
    };
    setIsDragging(true);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const rect = panelRef.current?.getBoundingClientRect();
    setPosition(
      clampPosition(
        {x: d.originX + dx, y: d.originY + dy},
        rect?.width ?? 220,
        rect?.height ?? 44,
      ),
    );
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  // Minimized tiny glass pill
  if (minimized) {
    return (
      <div
        ref={panelRef}
        style={{transform: `translate3d(${position.x}px, ${position.y}px, 0)`}}
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        className={`fixed left-0 top-0 z-30 flex touch-none select-none items-center gap-1 rounded-full border border-white/25 bg-[linear-gradient(155deg,rgba(255,255,255,0.22)_0%,rgba(16,20,30,0.68)_100%)] py-1 pl-2.5 pr-1 shadow-[0_14px_34px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.34)] backdrop-blur-2xl ${
          isDragging ? 'cursor-grabbing scale-[1.03]' : 'cursor-grab'
        } transition-transform duration-150`}
      >
        <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-white/60" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="inline-flex min-h-[34px] items-center rounded-full bg-white/15 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/25 whitespace-nowrap"
        >
          AI
        </button>
      </div>
    );
  }

  // Idle razor-thin Liquid Glass capsule when waiting for client to speak
  if (!hasContent) {
    return (
      <aside
        ref={panelRef}
        aria-label="Live reply suggestion"
        style={{transform: `translate3d(${position.x}px, ${position.y}px, 0)`}}
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        className={`fixed left-0 top-0 z-30 flex touch-none select-none items-center gap-2 rounded-full border border-white/[0.22] bg-[linear-gradient(155deg,rgba(255,255,255,0.18)_0%,rgba(16,20,30,0.64)_100%)] py-1 pl-3 pr-1 shadow-[0_14px_36px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.32)] backdrop-blur-2xl ${
          isDragging ? 'cursor-grabbing ring-1 ring-white/30' : 'cursor-grab'
        }`}
      >
        <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-white/50" aria-hidden="true" />
        <span className={`text-xs font-medium tracking-wide whitespace-nowrap ${statusTone}`}>
          {statusLabel}
        </span>
        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="Hide AI display"
          className="flex min-h-[30px] min-w-[30px] items-center justify-center rounded-full text-white/55 transition-colors hover:bg-white/15 hover:text-white"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </aside>
    );
  }

  // Active Liquid Glass card — auto-grows to fit full reply with zero scrolling
  return (
    <aside
      ref={panelRef}
      aria-label="Suggested reply"
      style={{transform: `translate3d(${position.x}px, ${position.y}px, 0)`}}
      className={`fixed left-0 top-0 z-30 flex w-[min(calc(100vw-20px),368px)] flex-col overflow-hidden rounded-[24px] border border-white/[0.24] bg-[linear-gradient(155deg,rgba(255,255,255,0.17)_0%,rgba(18,23,34,0.62)_45%,rgba(10,13,20,0.78)_100%)] shadow-[0_20px_54px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.34),inset_0_-1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl ${
        isDragging ? 'cursor-grabbing ring-1 ring-white/30' : ''
      }`}
    >
      {/* Ultra-slim drag handle strip */}
      <div
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        className={`flex items-center justify-between px-3.5 pb-1 pt-1.5 touch-none select-none ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className={`flex items-center gap-1.5 text-[11px] font-medium ${statusTone}`}>
          <GripHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{activeSpeaker || isLoading ? statusLabel : 'Say this'}</span>
        </div>

        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="Hide AI display"
          className="flex min-h-[26px] min-w-[26px] items-center justify-center rounded-full text-white/55 transition-colors hover:bg-white/15 hover:text-white"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Pure reply text — zero scrolling */}
      <div className="px-4 pb-3.5 pt-1">
        {isLoading && !suggestion && (
          <div className="flex items-center gap-2 text-sm text-white/80">
            <Loader2 className="h-4 w-4 animate-spin text-sky-300 shrink-0" aria-hidden="true" />
            <span>Drafting reply…</span>
          </div>
        )}

        {suggestion && (
          <div className={isLoading ? 'opacity-65 transition-opacity' : ''}>
            <TeleprompterText id={suggestion.id} text={suggestion.text} />
          </div>
        )}

        {errorMessage && (
          <p className={`${suggestion ? 'mt-2' : ''} text-xs leading-snug text-amber-200/90`}>
            {errorMessage}
          </p>
        )}
      </div>
    </aside>
  );
}
