import {useEffect, useRef, useState} from 'react';
import {ArrowLeft, Loader2, Mic, MicOff, Send, SlidersHorizontal, Trash2, Video} from 'lucide-react';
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
  'Here is what I am offering and my goal for this call…',
  'Roleplay with me: act skeptical about the price.',
  'How do I answer "I need to think about it"?',
  'Give me a calm 2-line opener that keeps control.',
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
  const recognitionRef = useRef<SimpleSpeechRecognition | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages.length, sending]);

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
    const nextWithUser = [...messages, userMsg];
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
    };
    onMessagesChange([...nextWithUser, replyMsg]);
    setSending(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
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
          <span className="text-white/15 hidden sm:inline" aria-hidden="true">
            |
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-white sm:text-base">
              {onStartMeeting ? 'Pre-Call Briefing' : 'AI Sales Coach'}
            </h1>
            <p className="truncate text-[11px] text-slate-400">
              {TONE_PRESET_LABELS[settings.tone]}
              {settings.goal.trim() ? ` · ${settings.goal.trim()}` : ''}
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
              <span className="hidden sm:inline">{confirmClear ? 'Tap to clear' : 'Clear'}</span>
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
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
          {messages.length === 0 ? (
            <div className="py-8 sm:py-12">
              <h2 className="text-2xl font-semibold tracking-tight text-white">
                Brief your coach before the call
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-400">
                Explain your goal, what you are offering, how you want the coach to behave, and any objections you expect—everything you share here guides your live suggestions.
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
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap sm:max-w-[80%] ${
                    msg.role === 'user'
                      ? 'bg-[#4F7CFF] text-white'
                      : 'border border-white/[0.08] bg-[#14181F] text-slate-100'
                  }`}
                >
                  <div>{msg.text}</div>
                  {msg.role === 'assistant' && msg.source === 'fallback' && (
                    <p className="mt-2 text-[11px] text-slate-400">Built-in offline suggestion</p>
                  )}
                </div>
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
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder={dictating ? 'Listening…' : 'Ask anything for your call…'}
            className="max-h-32 min-h-[48px] flex-1 resize-none rounded-xl border border-white/10 bg-[#0B0D11] px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-[#4F7CFF] focus:outline-none"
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
