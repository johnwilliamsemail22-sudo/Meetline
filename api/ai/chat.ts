import {GoogleGenAI} from '@google/genai';

type TonePreset = 'direct_closer' | 'friendly' | 'short_punchy' | 'free_chat';

interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

interface CopilotSettingsPayload {
  goal?: string;
  tone?: TonePreset;
  offerDetails?: string;
  commonObjections?: string;
}

const VALID_TONES = new Set<TonePreset>(['direct_closer', 'friendly', 'short_punchy', 'free_chat']);

function safeString(value: unknown, maxLen = 2000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function classifyApiError(err: unknown): {code: string; detail: string} {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401')) {
    return {code: 'invalid_key', detail: 'GEMINI_API_KEY was rejected. Check the key in Vercel Environment Variables and redeploy.'};
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return {code: 'permission_denied', detail: 'API key does not have permission for this model.'};
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {code: 'rate_limited', detail: 'API quota reached. Try again shortly or check your billing tier.'};
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {code: 'model_not_found', detail: 'Configured AI model was not found for this key.'};
  }
  return {code: 'upstream_error', detail: 'Live AI request failed. Using a built-in suggestion.'};
}

function parseBody(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

function normalizeSettings(raw: unknown): Required<CopilotSettingsPayload> {
  const s = (raw && typeof raw === 'object' ? raw : {}) as CopilotSettingsPayload;
  const tone: TonePreset = s.tone && VALID_TONES.has(s.tone) ? s.tone : 'free_chat';
  return {
    goal: safeString(s.goal, 400),
    tone,
    offerDetails: safeString(s.offerDetails, 1000),
    commonObjections: safeString(s.commonObjections, 1000),
  };
}

function buildChatSystemPrompt(settings: Required<CopilotSettingsPayload>): string {
  const parts = [
    'You are a natural, smart, conversational AI assistant—just like chatting freely with a thoughtful partner.',
    'You can talk about anything: casual conversation, brainstorming, planning, writing, explaining ideas, strategy, call prep, roleplay, or quick questions.',
    'Match the user’s vibe and depth naturally. Do NOT force rigid numbered scripts, sales jargon, or short robotic replies unless the user asks for them.',
    'When planning or brainstorming, engage back and forth naturally—remember everything earlier in the conversation and build on it.',
  ];

  const hasSavedContext = Boolean(settings.goal || settings.offerDetails || settings.commonObjections);
  if (hasSavedContext) {
    parts.push(
      'Background notes the user saved (only bring these up when relevant to calls, sales, pitching, or planning—ignore them when chatting about unrelated topics):',
    );
    if (settings.goal) parts.push(`- Call goal: ${settings.goal}`);
    if (settings.offerDetails) parts.push(`- Offer / context: ${settings.offerDetails}`);
    if (settings.commonObjections) parts.push(`- Expected objections: ${settings.commonObjections}`);
  }
  return parts.join('\n');
}

function localFallbackChat(prompt: string, turnCount: number): string {
  const lower = prompt.toLowerCase();
  if (/^(hi|hey|hello|yo|sup|what's up|how are you)/.test(lower.trim())) {
    return "Hey! Good to talk with you. Note that the live AI key isn't connected on the server yet, so once GEMINI_API_KEY is active in Vercel I'll be able to chat freely about anything with you.";
  }
  if (lower.includes('roleplay') || lower.includes('practice')) {
    return "I'd love to roleplay with you. Once the live AI connection is active, we can go back and forth naturally—tell me who I should play and how tough to be.";
  }
  if (turnCount > 2) {
    return "I hear you, though I'm currently falling back to offline mode because the live AI request didn't complete. Check the note below this message to see why.";
  }
  return "I'm currently in offline fallback mode because the live AI key wasn't reached on the server. Once connected, we can chat, plan, and brainstorm naturally about anything.";
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({error: 'Method not allowed'});
    return;
  }

  const body = parseBody(req.body);
  const settings = normalizeSettings(body.settings);
  const rawMessages: unknown[] = Array.isArray(body.messages) ? body.messages : [];
  const messages: Array<{role: 'user' | 'assistant'; text: string}> = rawMessages
    .slice(-30)
    .map((m: unknown) => {
      if (!m || typeof m !== 'object') return null;
      const msg = m as {role?: unknown; text?: unknown};
      const role: 'user' | 'assistant' = msg.role === 'assistant' ? 'assistant' : 'user';
      const text = safeString(msg.text, 4000);
      return text ? {role, text} : null;
    })
    .filter((m: {role: 'user' | 'assistant'; text: string} | null): m is {role: 'user' | 'assistant'; text: string} => Boolean(m));

  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  if (!lastUser) {
    res.status(400).json({error: 'Message is required.'});
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(200).json({
      reply: localFallbackChat(lastUser.text, messages.length),
      source: 'fallback',
      reason: 'GEMINI_API_KEY not found on server (add it in Vercel Settings and redeploy).',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });

    const input = messages.map((m: {role: 'user' | 'assistant'; text: string}) =>
      m.role === 'user'
        ? {type: 'user_input' as const, content: [{type: 'text' as const, text: m.text}]}
        : {type: 'model_output' as const, content: [{type: 'text' as const, text: m.text}]},
    );

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input,
      system_instruction: buildChatSystemPrompt(settings),
      generation_config: {thinking_level: 'minimal'},
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      res.status(200).json({
        reply: localFallbackChat(lastUser.text, messages.length),
        source: 'fallback',
        reason: 'AI returned an empty response.',
      });
      return;
    }

    res.status(200).json({reply, source: 'ai'});
  } catch (err) {
    const classified = classifyApiError(err);
    console.error('Chat API error:', classified.code);
    res.status(200).json({
      reply: localFallbackChat(lastUser.text, messages.length),
      source: 'fallback',
      reason: classified.detail,
    });
  }
}
