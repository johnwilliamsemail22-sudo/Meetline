import {GoogleGenAI} from '@google/genai';

type TonePreset = 'direct_closer' | 'friendly' | 'short_punchy' | 'free_chat';
type QuickActionType = 'answer' | 'close' | 'objection' | 'shorter';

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
const VALID_ACTIONS = new Set<QuickActionType>(['answer', 'close', 'objection', 'shorter']);

function safeString(value: unknown, maxLen = 2000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function stripOuterQuotes(s: string): string {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith('“') && t.endsWith('”'))) {
    return t.slice(1, -1).trim();
  }
  return t;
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
  const tone: TonePreset = s.tone && VALID_TONES.has(s.tone) ? s.tone : 'direct_closer';
  return {
    goal: safeString(s.goal, 400),
    tone,
    offerDetails: safeString(s.offerDetails, 1000),
    commonObjections: safeString(s.commonObjections, 1000),
  };
}

function buildToneGuidance(tone: TonePreset): string {
  switch (tone) {
    case 'direct_closer':
      return 'Tone: Direct Closer — calm, grounded, confident, naturally guiding toward a clear yes or next step without being pushy.';
    case 'friendly':
      return 'Tone: Friendly — warm, easygoing, natural spoken phrasing that builds trust and rapport.';
    case 'short_punchy':
      return 'Tone: Short & Punchy — ultra-concise, crisp 1-sentence spoken line (under 18 words when possible).';
    case 'free_chat':
      return 'Tone: Free Chat — helpful, natural, adaptable to whatever the host needs right now.';
  }
}

function buildCoachSystemPrompt(
  settings: Required<CopilotSettingsPayload>,
  mode: 'they_said' | 'ask_ai',
  action?: QuickActionType,
): string {
  const parts = [
    'You are a private, fast, real-time call copilot whispering to the host during a live video call.',
    buildToneGuidance(settings.tone),
  ];

  if (settings.goal) parts.push(`Host goal: ${settings.goal}`);
  if (settings.offerDetails) parts.push(`Offer / context: ${settings.offerDetails}`);
  if (settings.commonObjections) parts.push(`Common objections & notes: ${settings.commonObjections}`);

  if (mode === 'they_said' || action) {
    parts.push(
      'Give ONLY the exact natural words the host can say out loud next.',
      'Keep it 1–2 short, conversational sentences. Do NOT include quotes, preamble, stage directions, or bullet lists.',
      'Do NOT end with a barrage of questions; avoid asking constant questions. Handle objections calmly and steer naturally toward the goal.',
    );
    if (action === 'close') {
      parts.push('Special instruction: Transition calmly and naturally to asking for the close or confirming the next step right now.');
    } else if (action === 'objection') {
      parts.push('Special instruction: Calmly validate the hesitation, reframe with clarity, and offer one easy path forward.');
    } else if (action === 'shorter') {
      parts.push('Special instruction: Rewrite the previous reply to be much shorter—ideally one punchy sentence under 14 words.');
    } else if (action === 'answer') {
      parts.push('Special instruction: Directly answer what the client just said with natural spoken poise.');
    }
  } else {
    parts.push(
      'The host is asking you a private question mid-call or chatting with you directly.',
      'Respond naturally and helpfully—short when it is a quick question, more detailed if they ask you to plan, explain, or brainstorm.',
    );
  }

  return parts.join('\n');
}

function localFallbackCoach(
  text: string,
  mode: 'they_said' | 'ask_ai',
  settings: Required<CopilotSettingsPayload>,
  action?: QuickActionType,
  previousReply?: string,
): string {
  const shorten = (s: string) => {
    const clean = s.trim();
    const first = clean.split(/(?<=[.!?])\s+/)[0] || clean;
    const words = first.split(/\s+/);
    return words.length <= 15 ? first : words.slice(0, 14).join(' ').replace(/[,;:\-]+$/, '') + '.';
  };
  if (action === 'shorter' && previousReply) return shorten(previousReply);
  const lower = `${text} ${previousReply ?? ''}`.toLowerCase();
  if (mode === 'ask_ai' && !action) {
    if (/price|cost|expensive/.test(lower)) {
      return 'Validate the cost concern calmly, reconnect to the result they want, and confirm whether timing or budget is the main blocker.';
    }
    return 'Acknowledge what they said briefly, give one direct calm line, and pause so they fill the space.';
  }
  if (action === 'close') {
    const goalPart = settings.goal ? ` so we can move toward ${settings.goal.replace(/\.$/, '')}` : '';
    const line = `If this feels like a fit, let’s lock in the next step today${goalPart}. Would you like to get started?`;
    return settings.tone === 'short_punchy' ? shorten(line) : line;
  }
  if (action === 'objection' || /expensive|price|cost|budget|afford/.test(lower)) {
    const line =
      'Totally fair—nobody wants to spend without feeling sure about the return. If we keep the first step focused on your main priority, would that feel comfortable?';
    return settings.tone === 'short_punchy' ? shorten(line) : line;
  }
  if (/think|time|later|not sure/.test(lower)) {
    return settings.tone === 'short_punchy'
      ? 'Take a moment—is it timing or a quick question we missed?'
      : 'Of course, take a moment. Usually when people pause here it’s either timing or a detail we haven’t cleared up yet—which one is it for you?';
  }
  const line = 'I hear what you mean, and that’s why we kept this simple. Does it feel right to look at what getting started would take?';
  return settings.tone === 'short_punchy' ? shorten(line) : line;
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
  const mode: 'they_said' | 'ask_ai' = body.mode === 'ask_ai' ? 'ask_ai' : 'they_said';
  const text = safeString(body.text, 2000);
  const previousReply = safeString(body.previousReply, 1000);
  const rawAction = typeof body.action === 'string' ? (body.action as QuickActionType) : undefined;
  const action = rawAction && VALID_ACTIONS.has(rawAction) ? rawAction : undefined;
  const settings = normalizeSettings(body.settings);

  const rawTranscript: unknown[] = Array.isArray(body.transcript) ? body.transcript : [];
  const transcriptLines: string[] = rawTranscript
    .slice(-10)
    .map((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return null;
      const e = entry as {speaker?: unknown; text?: unknown};
      const speaker = e.speaker === 'host' ? 'Host' : 'Client';
      const line = safeString(e.text, 400);
      return line ? `${speaker}: ${line}` : null;
    })
    .filter((line: string | null): line is string => Boolean(line));

  const rawBriefing: unknown[] = Array.isArray(body.briefing) ? body.briefing : [];
  const briefingLines: string[] = rawBriefing
    .slice(-12)
    .map((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return null;
      const e = entry as {role?: unknown; text?: unknown};
      const role = e.role === 'assistant' ? 'Coach' : 'Host';
      const line = safeString(e.text, 500);
      return line ? `${role}: ${line}` : null;
    })
    .filter((line: string | null): line is string => Boolean(line));

  if (!text && !action && transcriptLines.length === 0) {
    res.status(400).json({error: 'Please provide text or an action.'});
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(200).json({
      reply: localFallbackCoach(text, mode, settings, action, previousReply),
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

    const briefingBlock = briefingLines.length
      ? `Pre-call briefing notes between Host and Coach:\n${briefingLines.join('\n')}\n\n`
      : '';
    const contextBlock = transcriptLines.length
      ? `Recent call transcript:\n${transcriptLines.join('\n')}\n\n`
      : '';

    let userPrompt = '';
    if (action === 'shorter' && previousReply) {
      userPrompt = `${briefingBlock}${contextBlock}Previous suggested reply: "${previousReply}"\nShorten this to be punchier and easier to say out loud.`;
    } else if (action) {
      const target = text || transcriptLines[transcriptLines.length - 1] || 'the conversation so far';
      userPrompt = `${briefingBlock}${contextBlock}Latest context: ${target}\nAction requested: ${action}.`;
    } else if (mode === 'ask_ai') {
      userPrompt = `${briefingBlock}${contextBlock}Host question: ${text}`;
    } else {
      userPrompt = `${briefingBlock}${contextBlock}The client just said: "${text}"\nGive me the best natural reply to say out loud.`;
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: userPrompt,
      system_instruction: buildCoachSystemPrompt(settings, mode, action),
      generation_config: {thinking_level: 'minimal'},
      store: false,
    });

    const reply = interaction.output_text ? stripOuterQuotes(interaction.output_text) : '';
    if (!reply) {
      res.status(200).json({
        reply: localFallbackCoach(text, mode, settings, action, previousReply),
        source: 'fallback',
        reason: 'AI returned an empty response.',
      });
      return;
    }

    res.status(200).json({reply, source: 'ai'});
  } catch (err) {
    const classified = classifyApiError(err);
    console.error('Coach API error:', classified.code);
    res.status(200).json({
      reply: localFallbackCoach(text, mode, settings, action, previousReply),
      source: 'fallback',
      reason: classified.detail,
    });
  }
}
