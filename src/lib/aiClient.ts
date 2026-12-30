import type {ChatMessage, CopilotSettings, QuickActionType, TranscriptEntry} from '../types';
import {buildFallbackChatReply, buildFallbackCoachReply} from './fallbackCoach';

export interface CoachResult {
  reply: string;
  source: 'ai' | 'fallback';
  reason?: string;
}

export async function requestCoachReply(params: {
  text: string;
  mode: 'they_said' | 'ask_ai';
  action?: QuickActionType;
  previousReply?: string;
  transcript: TranscriptEntry[];
  briefing?: ChatMessage[];
  settings: CopilotSettings;
}): Promise<CoachResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      reply: buildFallbackCoachReply(params),
      source: 'fallback',
      reason: 'You are currently offline.',
    };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 18000);
    const res = await fetch('/api/ai/coach', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        text: params.text,
        mode: params.mode,
        action: params.action,
        previousReply: params.previousReply,
        transcript: params.transcript.slice(-10).map((t) => ({speaker: t.speaker, text: t.text})),
        briefing: (params.briefing ?? []).slice(-12).map((m) => ({role: m.role, text: m.text})),
        settings: params.settings,
      }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      throw new Error(`Server returned HTTP ${res.status}.`);
    }
    if (!contentType.includes('application/json')) {
      throw new Error('AI endpoint returned HTML instead of JSON (check Vercel deployment routes).');
    }
    const data = (await res.json()) as {reply?: string; source?: 'ai' | 'fallback'; reason?: string};
    if (data.reply && data.reply.trim()) {
      return {
        reply: data.reply.trim(),
        source: data.source === 'ai' ? 'ai' : 'fallback',
        reason: data.reason,
      };
    }
    throw new Error('Empty reply from AI endpoint.');
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'AI request timed out.'
          : err.message
        : 'Could not reach AI endpoint.';
    return {
      reply: buildFallbackCoachReply(params),
      source: 'fallback',
      reason: msg,
    };
  }
}

export async function requestChatReply(params: {
  messages: ChatMessage[];
  settings: CopilotSettings;
}): Promise<CoachResult> {
  const lastUser = [...params.messages].reverse().find((m) => m.role === 'user');
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      reply: buildFallbackChatReply(lastUser?.text ?? '', params.settings),
      source: 'fallback',
      reason: 'You are currently offline.',
    };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 22000);
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        messages: params.messages.slice(-30).map((m) => ({role: m.role, text: m.text})),
        settings: params.settings,
      }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      throw new Error(`Server returned HTTP ${res.status}.`);
    }
    if (!contentType.includes('application/json')) {
      throw new Error('AI endpoint returned HTML instead of JSON (check Vercel deployment routes).');
    }
    const data = (await res.json()) as {reply?: string; source?: 'ai' | 'fallback'; reason?: string};
    if (data.reply && data.reply.trim()) {
      return {
        reply: data.reply.trim(),
        source: data.source === 'ai' ? 'ai' : 'fallback',
        reason: data.reason,
      };
    }
    throw new Error('Empty reply from AI endpoint.');
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'AI request timed out.'
          : err.message
        : 'Could not reach AI endpoint.';
    return {
      reply: buildFallbackChatReply(lastUser?.text ?? '', params.settings),
      source: 'fallback',
      reason: msg,
    };
  }
}

export interface AudioCoachResult {
  silent: boolean;
  speaker?: 'host' | 'client';
  transcript?: string;
  reply?: string;
  source: 'ai' | 'error';
  reason?: string;
}

export async function requestAudioCoachReply(params: {
  speaker: 'host' | 'client';
  audioBase64: string;
  mimeType: string;
  previousReply?: string;
  conversation?: TranscriptEntry[];
  briefing?: ChatMessage[];
  settings: CopilotSettings;
  signal?: AbortSignal;
}): Promise<AudioCoachResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {silent: false, speaker: params.speaker, source: 'error', reason: 'Offline — live AI paused.'};
  }

  try {
    const res = await fetch('/api/ai/coach-audio', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        speaker: params.speaker,
        audioBase64: params.audioBase64,
        mimeType: params.mimeType,
        previousReply: params.previousReply,
        conversation: (params.conversation ?? []).slice(-12).map((t) => ({
          speaker: t.speaker,
          text: t.text,
        })),
        briefing: (params.briefing ?? []).slice(-10).map((m) => ({role: m.role, text: m.text})),
        settings: params.settings,
      }),
      signal: params.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    if (!contentType.includes('application/json')) {
      throw new Error('AI endpoint unavailable');
    }

    const data = (await res.json()) as {
      silent?: boolean;
      speaker?: 'host' | 'client';
      transcript?: string;
      reply?: string;
      source?: 'ai' | 'error';
      reason?: string;
    };

    if (data.silent) {
      return {
        silent: true,
        speaker: data.speaker ?? params.speaker,
        transcript: data.transcript?.trim() || undefined,
        source: 'ai',
      };
    }
    if (data.source === 'ai' && data.reply && data.reply.trim()) {
      return {
        silent: false,
        speaker: data.speaker ?? params.speaker,
        transcript: data.transcript?.trim() || undefined,
        reply: data.reply.trim(),
        source: 'ai',
      };
    }
    return {
      silent: false,
      speaker: params.speaker,
      source: 'error',
      reason: data.reason || 'Could not generate a suggestion.',
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {silent: true, speaker: params.speaker, source: 'ai'};
    }
    return {
      silent: false,
      speaker: params.speaker,
      source: 'error',
      reason: err instanceof Error ? err.message : 'Could not reach AI.',
    };
  }
}

