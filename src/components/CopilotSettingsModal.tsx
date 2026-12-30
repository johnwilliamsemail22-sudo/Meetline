import {useEffect, useState} from 'react';
import {X} from 'lucide-react';
import {
  TONE_PRESET_DESCRIPTIONS,
  TONE_PRESET_LABELS,
  type CopilotSettings,
  type TonePreset,
} from '../types';

interface CopilotSettingsModalProps {
  open: boolean;
  settings: CopilotSettings;
  onSave: (next: CopilotSettings) => void;
  onClose: () => void;
}

const TONE_OPTIONS: TonePreset[] = ['direct_closer', 'friendly', 'short_punchy', 'free_chat'];

export function CopilotSettingsModal({open, settings, onSave, onClose}: CopilotSettingsModalProps) {
  const [draft, setDraft] = useState<CopilotSettings>(settings);

  useEffect(() => {
    if (open) {
      setDraft(settings);
    }
  }, [open, settings]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      goal: draft.goal.trim(),
      tone: draft.tone,
      offerDetails: draft.offerDetails.trim(),
      commonObjections: draft.commonObjections.trim(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="copilot-settings-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#14181F] shadow-2xl sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4 sm:px-6">
          <div>
            <h2 id="copilot-settings-title" className="text-lg font-semibold text-white">
              Copilot Settings
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Saved on this device only. Guests never see this.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="scrollbar-subtle flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          <div>
            <label htmlFor="setting-goal" className="block text-sm font-medium text-slate-200">
              Goal for the call
            </label>
            <textarea
              id="setting-goal"
              rows={2}
              value={draft.goal}
              onChange={(e) => setDraft({...draft, goal: e.target.value})}
              placeholder="e.g. Book a follow-up demo or confirm a monthly plan"
              className="mt-2 w-full resize-none rounded-xl border border-white/10 bg-[#0B0D11] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#4F7CFF] focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-200">Tone preset</span>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              {TONE_OPTIONS.map((tone) => {
                const active = draft.tone === tone;
                return (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => setDraft({...draft, tone})}
                    className={`flex min-h-[64px] flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-[#4F7CFF] bg-[#4F7CFF]/15 text-white'
                        : 'border-white/10 bg-[#0B0D11] text-slate-300 hover:border-white/20 hover:bg-[#10141C]'
                    }`}
                  >
                    <span className="text-sm font-semibold">{TONE_PRESET_LABELS[tone]}</span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-400">
                      {TONE_PRESET_DESCRIPTIONS[tone]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="setting-offer" className="block text-sm font-medium text-slate-200">
              Offer details <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <textarea
              id="setting-offer"
              rows={3}
              value={draft.offerDetails}
              onChange={(e) => setDraft({...draft, offerDetails: e.target.value})}
              placeholder="Pricing, timeline, what’s included, key benefit…"
              className="mt-2 w-full resize-none rounded-xl border border-white/10 bg-[#0B0D11] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#4F7CFF] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="setting-objections" className="block text-sm font-medium text-slate-200">
              Common objections <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <textarea
              id="setting-objections"
              rows={3}
              value={draft.commonObjections}
              onChange={(e) => setDraft({...draft, commonObjections: e.target.value})}
              placeholder="e.g. 'Too expensive', 'Need to think about it', 'Already using something else'"
              className="mt-2 w-full resize-none rounded-xl border border-white/10 bg-[#0B0D11] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#4F7CFF] focus:outline-none"
            />
          </div>
        </div>

        <div className="pb-safe flex items-center justify-end gap-2.5 border-t border-white/[0.08] px-5 py-4 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl px-4 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="min-h-[44px] rounded-xl bg-[#4F7CFF] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#3F6DF5]"
          >
            Save settings
          </button>
        </div>
      </form>
    </div>
  );
}
