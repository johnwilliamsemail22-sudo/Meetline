import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  ChevronDown,
  ChevronUp,
  Ear,
  GripHorizontal,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Pause,
  Send,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  CoachEntry,
  CopilotInputMode,
  CopilotPanelSize,
  ListeningStatus,
  QuickActionType,
  TranscriptEntry,
} from '../types';

interface HostCopilotPanelProps {
  size: CopilotPanelSize;
  onSizeChange: (next: CopilotPanelSize) => void;
  listeningStatus: ListeningStatus;
  isHostSpeaking: boolean;
  inGraceWindow: boolean;
  interimText: string;
  interimSpeaker: 'host' | 'them';
  isSpeechSupported: boolean;
  onStatusClick: () => void;
  onToggleHostSpeaking: () => void;
  coachEntries: CoachEntry[];
  chatMessages: ChatMessage[];
  transcript: TranscriptEntry[];
  isLoading: boolean;
  onQuickAction: (action: QuickActionType) => void;
  onSubmitInput: (text: string, mode: CopilotInputMode) => void;
  onOpenFullChat: () => void;
  onOpenSettings: () => void;
}

const POSITION_STORAGE_KEY = 'clearline_glass_coach_pos_v1';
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
  const base = 215;
  const lenBonus = Math.min(120, Math.max(0, word.length - 4) * 18);
  const pauseBonus = /[.!?]$/.test(word) ? 260 : /[,;:—]$/.test(word) ? 130 : 0;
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

function StatusIcon({icon}: {icon: 'ear' | 'mic' | 'muted' | 'paused'}) {
  if (icon === 'ear') return <Ear className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  if (icon === 'mic') return <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  if (icon === 'muted') return <MicOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  return <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

const STATUS_SHORT: Record<
  ListeningStatus,
  {label: string; tone: string; icon: 'ear' | 'mic' | 'muted' | 'paused'}
> = {
  listening: {
    label: 'Listening',
    tone: 'text-emerald-300',
    icon: 'ear',
  },
  host_speaking: {
    label: 'You',
    tone: 'text-amber-300',
    icon: 'mic',
  },
  muted: {
    label: 'Muted',
    tone: 'text-red-300',
    icon: 'muted',
  },
  paused: {
    label: 'Paused',
    tone: 'text-slate-300',
    icon: 'paused',
  },
};

interface TeleprompterTextProps {
  id: string;
  text: string;
}

/**
 * Progressively fills each word into crisp bold white as the host reads aloud,
 * using an invisible bold sizing layer per word so lines never jump sideways.
 */
function TeleprompterText({id, text}: TeleprompterTextProps) {
  const reducedMotion = useReducedMotion();
  const words = useMemo(() => text.trim().split(/\s+/).filter(Boolean), [text]);
  const [filledCount, setFilledCount] = useState(() => (reducedMotion ? words.length : 0));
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
      title={filledCount < words.length ? 'Tap to show all bold' : 'Tap to replay reading highlight'}
      className="block w-full text-left text-[17px] leading-[1.42] tracking-[-0.01em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-lg"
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
                className={`col-start-1 row-start-1 transition-[opacity,color] duration-200 ${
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

export function HostCopilotPanel({
  size,
  onSizeChange,
  listeningStatus,
  isHostSpeaking,
  inGraceWindow,
  interimText,
  interimSpeaker,
  isSpeechSupported,
  onStatusClick,
  onToggleHostSpeaking,
  coachEntries,
  chatMessages,
  transcript,
  isLoading,
  onQuickAction,
  onSubmitInput,
  onOpenFullChat,
  onOpenSettings,
}: HostCopilotPanelProps) {
  const [mode, setMode] = useState<CopilotInputMode>('they_said');
  const [inputText, setInputText] = useState('');
  const [showControls, setShowControls] = useState(false);
  const [position, setPosition] = useState<Position>(loadSavedPosition);
  const [isDragging, setIsDragging] = useState(false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const latestCoach =
    [...coachEntries].reverse().find((e) => e.kind === 'suggestion') ??
    coachEntries[coachEntries.length - 1] ??
    null;

  const latestChatReply =
    [...chatMessages].reverse().find((m) => m.role === 'assistant') ?? null;

  const hasActiveReply = Boolean(latestCoach || isLoading);
  const statusMeta = STATUS_SHORT[listeningStatus];

  // Clamp inside viewport whenever size, reply content, or screen dimensions change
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
  }, [
    reclamp,
    size,
    showControls,
    mode,
    isLoading,
    latestCoach?.id,
    latestCoach?.reply,
    latestChatReply?.id,
    interimText,
  ]);

  useEffect(() => {
    const onResize = () => reclamp();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);

    const el = panelRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => reclamp());
      observer.observe(el);
    }

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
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

  useEffect(() => {
    if (showControls && mode === 'ask_ai') {
      chatEndRef.current?.scrollIntoView({behavior: 'smooth'});
    }
  }, [showControls, mode, chatMessages.length, isLoading]);

  const handleDragStart = (e: React.PointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, textarea, a')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: position.x,
      originY: position.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;
    const el = panelRef.current;
    const rect = el?.getBoundingClientRect();
    const w = rect?.width ?? 320;
    const h = rect?.height ?? 56;
    setPosition(clampPosition({x: d.originX + dx, y: d.originY + dy}, w, h));
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || isLoading) return;
    onSubmitInput(trimmed, mode);
    setInputText('');
    if (mode === 'they_said') {
      setShowControls(false);
    }
  };

  const toggleControls = () => {
    setShowControls((prev) => {
      const next = !prev;
      if (next && size === 'collapsed') onSizeChange('compact');
      return next;
    });
  };

  // Collapsed state: tiny draggable Liquid Glass handle anywhere on screen
  if (size === 'collapsed') {
    return (
      <div
        ref={panelRef}
        style={{transform: `translate3d(${position.x}px, ${position.y}px, 0)`}}
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        className={`fixed left-0 top-0 z-30 flex touch-none select-none items-center gap-1 rounded-full border border-white/25 bg-[linear-gradient(155deg,rgba(255,255,255,0.2)_0%,rgba(16,20,30,0.68)_100%)] py-1 pl-2.5 pr-1 shadow-[0_14px_38px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.34)] backdrop-blur-2xl ${
          isDragging ? 'cursor-grabbing scale-[1.03]' : 'cursor-grab'
        } transition-transform duration-150`}
      >
        <GripHorizontal className="h-4 w-4 shrink-0 text-white/60" aria-hidden="true" />
        <button
          type="button"
          onClick={() => onSizeChange('compact')}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/15 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/25 whitespace-nowrap"
        >
          <StatusIcon icon={statusMeta.icon} />
          <span>AI Coach</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      ref={panelRef}
      aria-label="Floating AI coach"
      style={{transform: `translate3d(${position.x}px, ${position.y}px, 0)`}}
      className={`fixed left-0 top-0 z-30 flex w-[min(calc(100vw-20px),368px)] flex-col overflow-hidden rounded-[26px] border border-white/[0.22] bg-[linear-gradient(155deg,rgba(255,255,255,0.16)_0%,rgba(20,25,36,0.58)_42%,rgba(10,13,20,0.72)_100%)] shadow-[0_20px_54px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.34),inset_0_-1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl ${
        isDragging ? 'cursor-grabbing ring-1 ring-white/30' : ''
      }`}
    >
      {/* Ultra-slim draggable top bar — always thin & easy to move anywhere */}
      <div
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        className={`flex min-h-[44px] shrink-0 touch-none select-none items-center justify-between gap-1.5 px-2.5 py-1.5 ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex min-w-0 items-center gap-1">
          <GripHorizontal
            className="h-4 w-4 shrink-0 text-white/45"
            aria-hidden="true"
          />

          {/* Listening / pause toggle */}
          <button
            type="button"
            onClick={onStatusClick}
            title={
              listeningStatus === 'muted'
                ? 'Tap to unmute microphone'
                : 'Tap to pause or resume listening'
            }
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors hover:bg-white/15 whitespace-nowrap shrink-0 ${statusMeta.tone}`}
          >
            <StatusIcon icon={statusMeta.icon} />
            <span>{statusMeta.label}</span>
          </button>

          {/* Hands-free speaker toggle (replaces Hold Now) */}
          <button
            type="button"
            onClick={onToggleHostSpeaking}
            aria-pressed={isHostSpeaking}
            title="Tap when you talk so the AI logs your words quietly. Tap again when the client talks."
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-full border px-2.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 active:scale-[0.97] ${
              isHostSpeaking
                ? 'border-amber-300/60 bg-amber-400/30 text-amber-50 shadow-[0_0_16px_rgba(251,191,36,0.28)]'
                : inGraceWindow
                  ? 'border-amber-300/35 bg-amber-400/15 text-amber-100'
                  : 'border-white/20 bg-white/10 text-white/90 hover:bg-white/20'
            }`}
          >
            <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {isHostSpeaking ? 'You ON' : inGraceWindow ? 'Switching…' : 'My turn'}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={toggleControls}
            aria-expanded={showControls}
            aria-label={showControls ? 'Hide actions & input' : 'Show actions & input'}
            title={showControls ? 'Hide actions & input' : 'Type or quick actions'}
            className={`flex min-h-[34px] min-w-[34px] items-center justify-center rounded-full transition-colors ${
              showControls
                ? 'bg-white/25 text-white'
                : 'text-white/75 hover:bg-white/15 hover:text-white'
            }`}
          >
            {showControls ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSizeChange('collapsed')}
            aria-label="Minimize AI coach"
            title="Minimize"
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-full text-white/65 transition-colors hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Auto-sizing teleprompter body — thin/hidden when idle, expands cleanly for full reply with zero scrolling */}
      {(hasActiveReply || interimText) && (
        <div className="border-t border-white/[0.12] px-4 pb-3.5 pt-2.5">
          {isLoading && (
            <div className="flex items-center gap-2 text-sm font-medium text-white/85">
              <Loader2 className="h-4 w-4 animate-spin text-sky-300 shrink-0" aria-hidden="true" />
              <span>Drafting reply…</span>
            </div>
          )}

          {!isLoading && latestCoach && (
            <div>
              <TeleprompterText id={latestCoach.id} text={latestCoach.reply} />
              {latestCoach.source === 'fallback' && latestCoach.fallbackReason && (
                <p className="mt-1.5 text-[11px] leading-snug text-amber-200/85">
                  {latestCoach.fallbackReason}
                </p>
              )}
            </div>
          )}

          {interimText && (
            <p className={`${hasActiveReply ? 'mt-2' : ''} truncate text-xs text-white/60`}>
              <span className="font-medium text-white/80">
                {interimSpeaker === 'host' ? 'You:' : 'Client:'}
              </span>{' '}
              {interimText}
            </p>
          )}
        </div>
      )}

      {/* Quiet hint only when panel controls are open and no reply yet */}
      {!hasActiveReply && !interimText && showControls && (
        <div className="border-t border-white/[0.10] px-4 py-2 text-xs leading-snug text-white/65">
          {isSpeechSupported
            ? 'Ready. Tap My turn when you speak, or tap again when the client speaks.'
            : 'Type what the client said below or tap a quick action.'}
        </div>
      )}

      {/* Expandable drawer for Quick Actions, Ask AI / Client said input, Full Chat & Settings */}
      {showControls && (
        <div className="space-y-2.5 border-t border-white/[0.12] bg-black/25 px-3 pb-3 pt-2.5">
          {/* Quick Actions */}
          {mode === 'they_said' && (
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  {id: 'answer', label: 'Answer'},
                  {id: 'close', label: 'Close it'},
                  {id: 'objection', label: 'Objection'},
                  {id: 'shorter', label: 'Shorter'},
                ] as Array<{id: QuickActionType; label: string}>
              ).map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    onQuickAction(btn.id);
                    setShowControls(false);
                  }}
                  className="min-h-[38px] rounded-xl border border-white/15 bg-white/10 px-1.5 text-xs font-medium text-white transition-colors hover:bg-white/20 disabled:opacity-40 whitespace-nowrap"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          )}

          {/* Compact chat history when Ask AI mode is selected */}
          {mode === 'ask_ai' && (
            <div className="scrollbar-subtle max-h-40 space-y-2 overflow-y-auto rounded-2xl border border-white/10 bg-black/25 p-2.5">
              {chatMessages.length === 0 ? (
                <p className="text-xs leading-relaxed text-white/65">
                  Ask anything privately or plan your next line.
                </p>
              ) : (
                chatMessages.slice(-8).map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-3 py-1.5 text-xs leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-[#4F7CFF]/90 text-white'
                          : 'bg-white/12 text-white'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>
          )}

          {/* Recent call notes toggle hint inside Client said mode */}
          {mode === 'they_said' && transcript.length > 0 && (
            <div className="flex items-center justify-between px-1 text-[11px] text-white/55">
              <span className="truncate">
                Last: {transcript[transcript.length - 1]?.speaker === 'host' ? 'You' : 'Client'} —{' '}
                {transcript[transcript.length - 1]?.text}
              </span>
            </div>
          )}

          {/* Mode switch + utility icons */}
          <div className="flex items-center gap-1.5">
            <div className="flex flex-1 items-center gap-1 rounded-full bg-white/10 p-0.5">
              <button
                type="button"
                onClick={() => setMode('they_said')}
                className={`min-h-[30px] flex-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'they_said'
                    ? 'bg-white/25 text-white'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                Client said
              </button>
              <button
                type="button"
                onClick={() => setMode('ask_ai')}
                className={`min-h-[30px] flex-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === 'ask_ai'
                    ? 'bg-white/25 text-white'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                Ask AI
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Copilot settings"
              title="Settings"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onOpenFullChat}
              aria-label="Open full-screen AI chat"
              title="Full chat"
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white shrink-0"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Input composer */}
          <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                mode === 'they_said'
                  ? 'Type what the client said…'
                  : 'Ask your coach privately…'
              }
              className="min-h-[42px] flex-1 rounded-2xl border border-white/15 bg-black/35 px-3.5 text-sm text-white placeholder:text-white/45 focus:border-white/40 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isLoading}
              aria-label={mode === 'they_said' ? 'Get suggested reply' : 'Ask AI'}
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-2xl bg-[#4F7CFF] text-white transition-colors hover:bg-[#3F6DF5] disabled:opacity-40 shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>
      )}
    </aside>
  );
}
