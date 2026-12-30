export type TonePreset = 'direct_closer' | 'friendly' | 'short_punchy' | 'free_chat';

export type QuickActionType = 'answer' | 'close' | 'objection' | 'shorter';

export type CopilotInputMode = 'they_said' | 'ask_ai';

export type CopilotPanelSize = 'collapsed' | 'compact' | 'expanded';

export type ListeningStatus = 'listening' | 'host_speaking' | 'muted' | 'paused';

export interface CopilotSettings {
  goal: string;
  tone: TonePreset;
  offerDetails: string;
  commonObjections: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  source?: 'ai' | 'fallback';
  fallbackReason?: string;
}

export interface TranscriptEntry {
  id: string;
  speaker: 'them' | 'host';
  text: string;
  timestamp: number;
}

export interface CoachEntry {
  id: string;
  kind: 'suggestion' | 'answer';
  prompt: string;
  reply: string;
  timestamp: number;
  source: 'ai' | 'fallback';
  fallbackReason?: string;
  action?: QuickActionType;
}

export const TONE_PRESET_LABELS: Record<TonePreset, string> = {
  direct_closer: 'Direct Closer',
  friendly: 'Friendly',
  short_punchy: 'Short & Punchy',
  free_chat: 'Free Chat',
};

export const TONE_PRESET_DESCRIPTIONS: Record<TonePreset, string> = {
  direct_closer: 'Calm, confident lines that guide toward a clear next step.',
  friendly: 'Warm, conversational replies that build easy rapport.',
  short_punchy: 'Crisp one-liners you can glance at and say right away.',
  free_chat: 'Open-ended coaching tailored to whatever comes up.',
};

export const DEFAULT_COPILOT_SETTINGS: CopilotSettings = {
  goal: '',
  tone: 'direct_closer',
  offerDetails: '',
  commonObjections: '',
};
