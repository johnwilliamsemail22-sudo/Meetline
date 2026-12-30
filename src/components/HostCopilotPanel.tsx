import {useEffect, useRef, useState} from 'react';
import {
  ChevronDown,
  ChevronUp,
  Ear,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Pause,
  Send,
  SlidersHorizontal,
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
  isHolding: boolean;
  inGraceWindow: boolean;
  interimText: string;
  interimSpeaker: 'host' | 'them';
  isSpeechSupported: boolean;
  onStatusClick: () => void;
  onStartHold: () => void;
  onEndHold: () => void;
  coachEntries: CoachEntry[];
  chatMessages: ChatMessage[];
  transcript: TranscriptEntry[];
  isLoading: boolean;
  onQuickAction: (action: QuickActionType) => void;
  onSubmitInput: (text: string, mode: CopilotInputMode) => void;
  onOpenFullChat: () => void;
  onOpenSettings: () => void;
}

const STATUS_META: Record<
  ListeningStatus,
  {label: string; shortLabel: string; className: string; icon: 'ear' | 'mic' | 'muted' | 'paused'}
> = {
  listening: {
    label: 'Listening to client',
    shortLabel: 'Listening',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    icon: 'ear',
  },
  host_speaking: {
    label: 'You speaking · logged',
    shortLabel: 'You speaking',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    icon: 'mic',
  },
  muted: {
    label: 'Mic muted',
    shortLabel: 'Muted',
    className: 'bg-red-500/15 text-red-300 border-red-500/30',
    icon: 'muted',
  },
  paused: {
    label: 'Paused · tap to resume',
    shortLabel: 'Paused',
    className: 'bg-slate-500/20 text-slate-300 border-white/15',
    icon: 'paused',
  },
};

function StatusIcon({icon}: {icon: 'ear' | 'mic' | 'muted' | 'paused'}) {
  if (icon === 'ear') return <Ear className="h-3.5 w-3.5" aria-hidden="true" />;
  if (icon === 'mic') return <Mic className="h-3.5 w-3.5" aria-hidden="true" />;
  if (icon === 'muted') return <MicOff className="h-3.5 w-3.5" aria-hidden="true" />;
  return <Pause className="h-3.5 w-3.5" aria-hidden="true" />;
}

export function HostCopilotPanel({
  size,
  onSizeChange,
  listeningStatus,
  isHolding,
  inGraceWindow,
  interimText,
  interimSpeaker,
  isSpeechSupported,
  onStatusClick,
  onStartHold,
  onEndHold,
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
  const [mobileHeight, setMobileHeight] = useState(280);
  const [desktopWidth, setDesktopWidth] = useState(370);
  const [isDesktop, setIsDesktop] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const dragStateRef = useRef<{startCoord: number; startSize: number} | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const latestSuggestion =
    [...coachEntries].reverse().find((e) => e.kind === 'suggestion') ??
    coachEntries[coachEntries.length - 1] ??
    null;

  useEffect(() => {
    if (mode === 'ask_ai') {
      threadEndRef.current?.scrollIntoView({behavior: 'smooth'});
    }
  }, [mode, chatMessages.length, isLoading]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const latestCoach = latestSuggestion;
  const statusMeta = STATUS_META[listeningStatus];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || isLoading) return;
    onSubmitInput(trimmed, mode);
    setInputText('');
  };

  // Drag resize handlers
  const handleResizePointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      startCoord: isDesktop ? e.clientX : e.clientY,
      startSize: isDesktop
        ? size === 'expanded'
          ? Math.max(desktopWidth, 440)
          : desktopWidth
        : size === 'expanded'
          ? Math.max(mobileHeight, Math.round(window.innerHeight * 0.52))
          : mobileHeight,
    };
  };

  const handleResizePointerMove = (e: React.PointerEvent) => {
    const state = dragStateRef.current;
    if (!state) return;
    if (isDesktop) {
      const delta = state.startCoord - e.clientX;
      const next = Math.max(300, Math.min(580, state.startSize + delta));
      setDesktopWidth(next);
      if (next >= 440 && size === 'compact') onSizeChange('expanded');
    } else {
      const delta = state.startCoord - e.clientY;
      const maxH = Math.round(window.innerHeight * 0.72);
      const next = Math.max(190, Math.min(maxH, state.startSize + delta));
      setMobileHeight(next);
      if (next >= Math.round(window.innerHeight * 0.45) && size === 'compact') {
        onSizeChange('expanded');
      }
    }
  };

  const handleResizePointerUp = () => {
    dragStateRef.current = null;
  };

  const cycleExpand = () => {
    if (size === 'compact') {
      onSizeChange('expanded');
      if (isDesktop) setDesktopWidth((w) => Math.max(w, 460));
      else setMobileHeight((h) => Math.max(h, Math.round(window.innerHeight * 0.56)));
    } else {
      onSizeChange('compact');
      if (isDesktop) setDesktopWidth(360);
      else setMobileHeight(280);
    }
  };

  // Collapsed compact bar tucked cleanly out of the way
  if (size === 'collapsed') {
    return (
      <div className="border-t border-white/10 bg-[#0F1218] px-3 py-2 lg:border-l lg:border-t-0 lg:px-2 lg:py-4">
        <div className="flex items-center justify-between gap-2 lg:flex-col lg:h-full">
          <button
            type="button"
            onClick={onStatusClick}
            title={statusMeta.label}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap ${statusMeta.className}`}
          >
            <StatusIcon icon={statusMeta.icon} />
            <span className="lg:hidden">{statusMeta.shortLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => onSizeChange('compact')}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#4F7CFF] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#3F6DF5] whitespace-nowrap lg:[writing-mode:vertical-rl] lg:px-2 lg:py-4"
          >
            <ChevronUp className="h-4 w-4 lg:-rotate-90" aria-hidden="true" />
            <span>Copilot</span>
          </button>
        </div>
      </div>
    );
  }

  const panelInlineSize: React.CSSProperties = isDesktop
    ? {width: `${desktopWidth}px`}
    : {height: `${mobileHeight}px`};

  return (
    <aside
      aria-label="Private host copilot"
      style={panelInlineSize}
      className="relative flex shrink-0 flex-col border-t border-white/10 bg-[#0F1218] lg:h-full lg:border-l lg:border-t-0"
    >
      {/* Resizable drag handle */}
      <div
        role="separator"
        aria-orientation={isDesktop ? 'vertical' : 'horizontal'}
        aria-label="Resize copilot panel"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
        className={`flex shrink-0 touch-none select-none items-center justify-center ${
          isDesktop
            ? 'absolute inset-y-0 -left-2 z-30 w-4 cursor-col-resize hover:bg-[#4F7CFF]/20'
            : 'h-5 w-full cursor-row-resize'
        }`}
      >
        <div
          className={`rounded-full bg-white/20 ${isDesktop ? 'h-12 w-1' : 'h-1 w-12'}`}
          aria-hidden="true"
        />
      </div>

      {/* Panel Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onStatusClick}
            title="Click to pause or resume listening"
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${statusMeta.className}`}
          >
            <StatusIcon icon={statusMeta.icon} />
            <span className="truncate">{statusMeta.label}</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            title="Copilot settings"
            aria-label="Copilot settings"
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onOpenFullChat}
            title="Open full-screen AI chat"
            aria-label="Open full-screen AI chat"
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={cycleExpand}
            title={size === 'expanded' ? 'Compact view' : 'Expand panel'}
            aria-label={size === 'expanded' ? 'Compact view' : 'Expand panel'}
            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
          >
            {size === 'expanded' ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronUp className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onSizeChange('collapsed')}
            title="Collapse panel"
            aria-label="Collapse panel"
            className="flex min-h-[34px] items-center rounded-lg px-2 text-xs font-medium text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
          >
            Hide
          </button>
        </div>
      </div>

      {/* Scrollable Coaching / Chat Body */}
      <div className="scrollbar-subtle flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {mode === 'ask_ai' ? (
          <div className="space-y-2.5">
            {chatMessages.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-[#161B24] p-3.5">
                <p className="text-sm leading-relaxed text-slate-300">
                  Chat freely like normal—plan your next move, brainstorm, or ask anything privately. Your conversation carries over to full-screen chat too.
                </p>
              </div>
            ) : (
              chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#4F7CFF] text-white'
                        : 'border border-white/[0.08] bg-[#161B24] text-slate-100'
                    }`}
                  >
                    <div>{msg.text}</div>
                    {msg.role === 'assistant' && msg.source === 'fallback' && msg.fallbackReason && (
                      <p className="mt-1.5 text-[11px] text-amber-300/80">
                        {msg.fallbackReason}
                      </p>
                    )}
                  </div>
                </div>
              ))
            )}
            {isLoading && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-[#161B24] px-3 py-2 text-xs text-slate-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4F7CFF]" aria-hidden="true" />
                  <span>Thinking…</span>
                </div>
              </div>
            )}
            <div ref={threadEndRef} />
          </div>
        ) : (
          <>
            {/* Live suggested reply card */}
            <div className="rounded-2xl border border-white/[0.08] bg-[#161B24] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400">
                  Say this next
                </span>
                {latestCoach?.source === 'fallback' && (
                  <span className="text-[11px] text-slate-500">Built-in</span>
                )}
              </div>

              {isLoading ? (
                <div className="mt-2 flex items-center gap-2 text-sm text-slate-300">
                  <Loader2 className="h-4 w-4 animate-spin text-[#4F7CFF]" aria-hidden="true" />
                  <span>Drafting reply…</span>
                </div>
              ) : latestCoach ? (
                <>
                  <p className="mt-1.5 text-[15px] font-medium leading-snug text-white">
                    {latestCoach.reply}
                  </p>
                  {latestCoach.source === 'fallback' && latestCoach.fallbackReason && (
                    <p className="mt-2 text-[11px] text-amber-300/80">
                      {latestCoach.fallbackReason}
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
                  {isSpeechSupported
                    ? 'Listening for the client. Hold Now when you speak so your words are logged quietly without triggering a reply.'
                    : 'Live voice capture isn’t supported in this browser. Type what the client said below or tap a quick action.'}
                </p>
              )}
            </div>

            {/* Live interim caption when hearing speech */}
            {interimText && (
              <p className="truncate px-1 text-xs text-slate-400">
                <span className="font-medium text-slate-300">
                  {interimSpeaker === 'host' ? 'You:' : 'Client:'}
                </span>{' '}
                {interimText}
              </p>
            )}

            {/* Hold Now tactile button */}
            <button
              type="button"
              onPointerDown={onStartHold}
              onPointerUp={onEndHold}
              onPointerLeave={onEndHold}
              onPointerCancel={onEndHold}
              className={`flex min-h-[48px] w-full touch-none select-none items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-colors ${
                isHolding
                  ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                  : inGraceWindow
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                    : 'border-white/10 bg-[#1B202A] text-slate-100 hover:bg-[#242B38]'
              }`}
            >
              <Mic className="h-4 w-4" aria-hidden="true" />
              <span>
                {isHolding
                  ? 'Holding — you are speaking'
                  : inGraceWindow
                    ? 'Finishing your turn…'
                    : 'Hold Now'}
              </span>
            </button>
            <p className="-mt-1.5 px-1 text-center text-[11px] text-slate-500">
              Hold while you speak (or hold Space). Release when the client talks.
            </p>

            {/* One-tap Quick Actions */}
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
                  onClick={() => onQuickAction(btn.id)}
                  className="min-h-[40px] rounded-xl border border-white/[0.08] bg-[#14181F] px-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-white/20 hover:bg-[#1B202A] hover:text-white disabled:opacity-40 whitespace-nowrap"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Expanded view: recent transcript & previous replies (only in Client said mode) */}
        {mode === 'they_said' && size === 'expanded' && (transcript.length > 0 || coachEntries.length > 1) && (
          <div className="space-y-2 border-t border-white/[0.07] pt-3">
            <p className="text-xs font-medium text-slate-400">Recent call notes</p>
            <div className="space-y-1.5">
              {transcript.slice(-6).map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg bg-[#14181F] px-3 py-2 text-xs leading-relaxed text-slate-300"
                >
                  <span
                    className={`font-semibold ${
                      entry.speaker === 'host' ? 'text-amber-300' : 'text-emerald-300'
                    }`}
                  >
                    {entry.speaker === 'host' ? 'You' : 'Client'}:
                  </span>{' '}
                  {entry.text}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Dual input composer */}
      <div className="pb-safe shrink-0 border-t border-white/[0.08] bg-[#0B0D11] px-3.5 pt-2.5">
        <div className="mb-2 flex items-center gap-1 rounded-lg bg-[#14181F] p-1">
          <button
            type="button"
            onClick={() => setMode('they_said')}
            className={`min-h-[30px] flex-1 rounded-md text-xs font-medium transition-colors ${
              mode === 'they_said'
                ? 'bg-[#232A38] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Client said
          </button>
          <button
            type="button"
            onClick={() => setMode('ask_ai')}
            className={`min-h-[30px] flex-1 rounded-md text-xs font-medium transition-colors ${
              mode === 'ask_ai'
                ? 'bg-[#232A38] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Ask AI
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              mode === 'they_said'
                ? 'Paste or type what the client said…'
                : 'Ask your coach privately…'
            }
            className="min-h-[42px] flex-1 rounded-xl border border-white/10 bg-[#14181F] px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-[#4F7CFF] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!inputText.trim() || isLoading}
            aria-label={mode === 'they_said' ? 'Get suggested reply' : 'Ask AI'}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl bg-[#4F7CFF] text-white transition-colors hover:bg-[#3F6DF5] disabled:opacity-40 shrink-0"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </aside>
  );
}
