import type {ChatMessage, CopilotSettings, QuickActionType, TranscriptEntry} from '../types';
import {buildFallbackChatReply, buildFallbackCoachReply} from './fallbackCoach';

export interface CoachResult {
  reply: string;
  source: 'ai' | 'fallback';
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
    };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 14000);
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

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as {reply?: string; source?: 'ai' | 'fallback'};
    if (data.reply && data.reply.trim()) {
      return {
        reply: data.reply.trim(),
        source: data.source === 'ai' ? 'ai' : 'fallback',
      };
    }
    throw new Error('Empty reply');
  } catch {
    return {
      reply: buildFallbackCoachReply(params),
      source: 'fallback',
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
    };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        messages: params.messages.slice(-20).map((m) => ({role: m.role, text: m.text})),
        settings: params.settings,
      }),
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as {reply?: string; source?: 'ai' | 'fallback'};
    if (data.reply && data.reply.trim()) {
      return {
        reply: data.reply.trim(),
        source: data.source === 'ai' ? 'ai' : 'fallback',
      };
    }
    throw new Error('Empty reply');
  } catch {
    return {
      reply: buildFallbackChatReply(lastUser?.text ?? '', params.settings),
      source: 'fallback',
    };
  }
}
