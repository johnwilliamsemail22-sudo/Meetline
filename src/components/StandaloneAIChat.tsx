import {useEffect, useRef, useState} from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Loader2,
  Mic,
  MicOff,
  Send,
  SlidersHorizontal,
  Trash2,
  Video,
} from 'lucide-react';
import {requestChatReply} from '../lib/aiClient';
import {TONE_PRESET_LABELS, type ChatMessage, type CopilotSettings} from '../types';

interface StandaloneAIChatProps {
  messages: ChatMessage[];
  onMessagesChange: (next: ChatMessage[]) => void;
  settings: CopilotSettings;
  backLabel: string;
  onBack: () => void;
  onOpenSettings: () => void;
  onStartMeeting?: () => void;
}

const STARTER_PROMPTS = [
  "Let's plan out my next call or project together.",
  'Help me think through a pricing or objection scenario.',
  'Roleplay a realistic client conversation with me.',
  'Explain an idea or help me write something clearly.',
];

interface SimpleSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: {results: ArrayLike<{0: {transcript: string}; isFinal: boolean}>; resultIndex: number}) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function renderInlineFormatted(text: string, keyPrefix: string) {
  // Safely parse **bold** and `code` into React elements (zero raw HTML)
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${i}`} className="font-semibold text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={`${keyPrefix}-c-${i}`}
          className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-slate-100"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <span key={`${keyPrefix}-t-${i}`}>{tok}</span>;
  });
}

function FormattedMessage({text}: {text: string}) {
  const lines = text.split('\n');
  return (
    <div className="space-y-2">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={`sp-${idx}`} className="h-1" />;

        if (trimmed.startsWith('### ')) {
          return (
            <h3 key={`h3-${idx}`} className="pt-1 text-sm font-semibold text-white">
              {renderInlineFormatted(trimmed.slice(4), `h3-${idx}`)}
            </h3>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={`h2-${idx}`} className="pt-1 text-[15px] font-semibold text-white">
              {renderInlineFormatted(trimmed.slice(3), `h2-${idx}`)}
            </h3>
          );
        }
        if (/^[-*]\s+/.test(trimmed)) {
          return (
            <div key={`li-${idx}`} className="flex items-start gap-2 pl-1">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
              <p className="flex-1 leading-relaxed">
                {renderInlineFormatted(trimmed.replace(/^[-*]\s+/, ''), `li-${idx}`)}
              </p>
            </div>
          );
        }
        const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={`ol-${idx}`} className="flex items-start gap-2 pl-1">
              <span className="shrink-0 font-mono text-xs text-slate-400 mt-0.5 tabular-nums">
                {numMatch[1]}
              </span>
              <p className="flex-1 leading-relaxed">
                {renderInlineFormatted(numMatch[2], `ol-${idx}`)}
              </p>
            </div>
          );
        }
        return (
          <p key={`p-${idx}`} className="leading-relaxed">
            {renderInlineFormatted(line, `p-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}

export function StandaloneAIChat({
  messages,
  onMessagesChange,
  settings,
  backLabel,
  onBack,
  onOpenSettings,
  onStartMeeting,
}: StandaloneAIChatProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const recognitionRef = useRef<SimpleSpeechRecognition | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages.length, sending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sending) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: clean,
      timestamp: Date.now(),
    };
    const nextWithUser = [...messagesRef.current, userMsg];
    messagesRef.current = nextWithUser;
    onMessagesChange(nextWithUser);
    setInput('');
    setSending(true);
    setConfirmClear(false);

    const result = await requestChatReply({
      messages: nextWithUser,
      settings,
    });

    const replyMsg: ChatMessage = {
      id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'assistant',
      text: result.reply,
      timestamp: Date.now(),
      source: result.source,
      fallbackReason: result.reason,
    };
    const finalMessages = [...messagesRef.current, replyMsg];
    messagesRef.current = finalMessages;
    onMessagesChange(finalMessages);
    setSending(false);
    textareaRef.current?.focus();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const copyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard errors
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const toggleDictation = () => {
    if (dictating && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setDictating(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SimpleSpeechRecognition;
      webkitSpeechRecognition?: new () => SimpleSpeechRecognition;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = navigator.language || 'en-US';
    rec.onresult = (event) => {
      let spoken = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          spoken += (spoken ? ' ' : '') + (event.results[i][0]?.transcript?.trim() ?? '');
        }
      }
      if (spoken) {
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
      }
    };
    rec.onerror = () => setDictating(false);
    rec.onend = () => setDictating(false);
    recognitionRef.current = rec;
    try {
      rec.start();
      setDictating(true);
    } catch {
      setDictating(false);
    }
  };

  const hasSpeechSupport =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as {SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown})
        .SpeechRecognition ||
        (window as unknown as {webkitSpeechRecognition?: unknown}).webkitSpeechRecognition,
    );

  const handleClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    messagesRef.current = [];
    onMessagesChange([]);
    setConfirmClear(false);
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#0B0D11]">
      {/* Header */}
      <header className="pt-safe flex items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0F1218] px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 hover:text-white whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{backLabel}</span>
          </button>
          <span className="hidden text-white/15 sm:inline" aria-hidden="true">
            |
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-white sm:text-base">
              AI Chat
            </h1>
            <p className="truncate text-[11px] text-slate-400">
              {settings.goal.trim()
                ? `${TONE_PRESET_LABELS[settings.tone]} · ${settings.goal.trim()}`
                : 'Chat, plan, brainstorm, or prep anything'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                confirmClear
                  ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30'
                  : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{confirmClear ? 'Tap to clear' : 'New chat'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Copilot settings"
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/10 bg-[#14181F] text-slate-200 transition-colors hover:bg-[#1B202A] hover:text-white"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
          {onStartMeeting && (
            <button
              type="button"
              onClick={onStartMeeting}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#4F7CFF] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#3F6DF5] whitespace-nowrap shrink-0"
            >
              <Video className="h-4 w-4" aria-hidden="true" />
              <span>Start call</span>
            </button>
          )}
        </div>
      </header>

      {/* Messages area */}
      <main className="scrollbar-subtle flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
          {messages.length === 0 ? (
            <div className="py-10 sm:py-16">
              <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                What do you want to talk about?
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-400">
                Chat freely about anything—plan your next call, brainstorm ideas, practice a conversation, or ask whatever is on your mind. It remembers the full chat.
              </p>

              <div className="mt-6 grid gap-2.5 sm:grid-cols-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="min-h-[56px] rounded-2xl border border-white/[0.08] bg-[#14181F] p-4 text-left text-sm leading-snug text-slate-200 transition-colors hover:border-white/20 hover:bg-[#1B202A] hover:text-white"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`group flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm sm:max-w-[82%] ${
                    msg.role === 'user'
                      ? 'bg-[#4F7CFF] text-white whitespace-pre-wrap leading-relaxed'
                      : 'border border-white/[0.08] bg-[#14181F] text-slate-100'
                  }`}
                >
                  {msg.role === 'user' ? (
                    msg.text
                  ) : (
                    <FormattedMessage text={msg.text} />
                  )}
                  {msg.role === 'assistant' && msg.source === 'fallback' && (
                    <p className="mt-2.5 text-[11px] text-amber-300/85">
                      Offline reply{msg.fallbackReason ? ` — ${msg.fallbackReason}` : ''}
                    </p>
                  )}
                </div>
                {msg.role === 'assistant' && (
                  <button
                    type="button"
                    onClick={() => void copyMessage(msg.id, msg.text)}
                    aria-label="Copy reply"
                    className="mt-1 inline-flex min-h-[28px] items-center gap-1 rounded-md px-2 text-[11px] text-slate-500 opacity-80 transition-colors hover:bg-white/5 hover:text-slate-200 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-[#14181F] px-4 py-3 text-sm text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-[#4F7CFF]" aria-hidden="true" />
                <span>Thinking…</span>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </main>

      {/* Input composer */}
      <footer className="pb-safe border-t border-white/[0.08] bg-[#0F1218] px-4 pt-3 sm:px-6">
        <form onSubmit={handleSubmit} className="mx-auto flex w-full max-w-2xl items-end gap-2">
          {hasSpeechSupport && (
            <button
              type="button"
              onClick={toggleDictation}
              aria-label={dictating ? 'Stop voice input' : 'Start voice input'}
              className={`flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border transition-colors shrink-0 ${
                dictating
                  ? 'border-red-500/40 bg-red-500/20 text-red-300'
                  : 'border-white/10 bg-[#14181F] text-slate-300 hover:bg-[#1B202A] hover:text-white'
              }`}
            >
              {dictating ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>
          )}
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder={dictating ? 'Listening…' : 'Message AI…'}
            className="max-h-40 min-h-[48px] flex-1 resize-none rounded-xl border border-white/10 bg-[#0B0D11] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-[#4F7CFF] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            aria-label="Send message"
            className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl bg-[#4F7CFF] text-white transition-colors hover:bg-[#3F6DF5] disabled:opacity-40 shrink-0"
          >
            <Send className="h-5 w-5" />
          </button>
        </form>
      </footer>
    </div>
  );
}
