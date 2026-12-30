import {useState} from 'react';
import {ArrowRight, MessageSquare, SlidersHorizontal, Video} from 'lucide-react';
import {normalizeMeetingCode} from '../lib/roomCode';
import {TONE_PRESET_LABELS, type CopilotSettings} from '../types';
import {PWAInstallButton} from './PWAInstallButton';

interface HostLobbyProps {
  settings: CopilotSettings;
  briefingCount?: number;
  onStartMeeting: () => void;
  onJoinMeeting: (code: string) => void;
  onOpenChat: () => void;
  onOpenSettings: () => void;
}

export function HostLobby({
  settings,
  briefingCount = 0,
  onStartMeeting,
  onJoinMeeting,
  onOpenChat,
  onOpenSettings,
}: HostLobbyProps) {
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeMeetingCode(joinInput);
    if (!code) {
      setJoinError('Enter a valid meeting code or invite link.');
      return;
    }
    setJoinError(null);
    onJoinMeeting(code);
  };

  return (
    <div className="flex min-h-full w-full flex-col bg-[#0B0D11]">
      {/* Clean single-row header */}
      <header className="pt-safe mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-5 py-4 sm:px-8 sm:py-6">
        <a
          href="/"
          className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          onClick={(e) => e.preventDefault()}
        >
          Meetline
        </a>

        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton variant="header" />
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/10 bg-[#14181F] px-3 py-1.5 text-sm font-medium text-slate-200 transition-colors hover:bg-[#1B202A] hover:text-white whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="h-4 w-4 text-slate-300" aria-hidden="true" />
            <span className="hidden sm:inline">AI Settings</span>
          </button>
        </div>
      </header>

      {/* Main content canvas — balanced 2-column desktop, thumb-friendly mobile */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-5 pb-10 pt-2 sm:px-8 sm:pb-14">
        <div className="grid items-stretch gap-6 lg:grid-cols-12 lg:gap-10">
          {/* Primary call actions */}
          <section className="flex flex-col justify-between rounded-3xl border border-white/[0.08] bg-[#14181F] p-6 sm:p-8 lg:col-span-7">
            <div>
              <h1
                className="text-3xl font-semibold tracking-tight text-white sm:text-4xl"
                style={{textWrap: 'balance'}}
              >
                Clean video calls with your private copilot
              </h1>
              <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-slate-400">
                No sign-up needed. Share a short invite link and guests join a normal, distraction-free call while your assistant stays visible only to you.
              </p>

              <button
                type="button"
                onClick={onStartMeeting}
                className="mt-7 inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#4F7CFF] px-6 py-3.5 text-base font-semibold text-white shadow-lg shadow-[#4F7CFF]/20 transition-colors hover:bg-[#3F6DF5] active:scale-[0.99] sm:w-auto sm:min-w-[240px]"
              >
                <Video className="h-5 w-5" aria-hidden="true" />
                <span>Start a new meeting</span>
              </button>
            </div>

            <div className="mt-8 border-t border-white/[0.07] pt-6">
              <form onSubmit={handleJoinSubmit} className="space-y-2.5">
                <label htmlFor="join-code-input" className="block text-sm font-medium text-slate-300">
                  Join with a code or link
                </label>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    id="join-code-input"
                    type="text"
                    value={joinInput}
                    onChange={(e) => {
                      setJoinInput(e.target.value);
                      if (joinError) setJoinError(null);
                    }}
                    placeholder="e.g. k7m-4px or paste invite link"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="min-h-[48px] flex-1 rounded-xl border border-white/10 bg-[#0B0D11] px-4 text-sm text-white placeholder:text-slate-500 focus:border-[#4F7CFF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#1B202A] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#252C3A] whitespace-nowrap shrink-0"
                  >
                    <span>Join call</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                {joinError && <p className="text-xs text-red-400">{joinError}</p>}
              </form>
            </div>
          </section>

          {/* Standalone AI Chat & saved copilot setup */}
          <aside className="flex flex-col justify-between rounded-3xl border border-white/[0.08] bg-[#14181F] p-6 sm:p-8 lg:col-span-5">
            <div>
              <h2 className="text-xl font-semibold text-white">AI Chat & Call Briefing</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Chat freely about anything—plan your pitch, brainstorm, roleplay objections, or brief your coach before you jump on a call.
              </p>

              <button
                type="button"
                onClick={onOpenChat}
                className="mt-6 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#1B202A] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#252C3A]"
              >
                <MessageSquare className="h-4 w-4 text-[#4F7CFF]" aria-hidden="true" />
                <span>{briefingCount > 0 ? 'Continue AI chat' : 'Open AI chat'}</span>
              </button>
            </div>

            <div className="mt-8 border-t border-white/[0.07] pt-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-200">Active coaching style</p>
                  <p className="mt-1 text-xs text-slate-400">
                    <span>{TONE_PRESET_LABELS[settings.tone]}</span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span>{settings.goal.trim() ? 'Goal saved' : 'No goal set'}</span>
                    {briefingCount > 0 && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span>Briefing saved</span>
                      </>
                    )}
                  </p>
                  {settings.goal.trim() && (
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-300">
                      {settings.goal}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="min-h-[36px] rounded-lg px-2.5 text-xs font-semibold text-[#4F7CFF] transition-colors hover:bg-[#4F7CFF]/10 whitespace-nowrap shrink-0"
                >
                  Edit
                </button>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
