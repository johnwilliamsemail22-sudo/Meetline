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
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/aac',
]);

function safeString(value: unknown, maxLen = 1000): string {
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

function classifyApiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401')) {
    return 'GEMINI_API_KEY was rejected. Check your Vercel Environment Variables.';
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return 'API key lacks permission for this model.';
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return 'API quota reached. Try again shortly.';
  }
  return 'Could not generate a live suggestion right now.';
}

function buildToneGuidance(tone: TonePreset): string {
  switch (tone) {
    case 'direct_closer':
      return 'Tone: Direct Closer — calm, confident, moving smoothly toward a clear yes.';
    case 'friendly':
      return 'Tone: Friendly — warm, easygoing, natural spoken phrasing.';
    case 'short_punchy':
      return 'Tone: Short & Punchy — crisp one-liner under 16 words.';
    case 'free_chat':
      return 'Tone: Natural, helpful, conversational.';
  }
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
  const speaker: 'host' | 'client' = body.speaker === 'host' ? 'host' : 'client';
  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
  const rawMime = typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
  const mimeType = ALLOWED_AUDIO_MIMES.has(rawMime) ? rawMime : 'audio/webm';
  const previousReply = safeString(body.previousReply, 600);

  if (!audioBase64 || audioBase64.length > 3_500_000) {
    res.status(400).json({error: 'Invalid audio payload.'});
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(200).json({
      silent: false,
      speaker,
      source: 'error',
      reason: 'GEMINI_API_KEY is not set in Vercel Environment Variables.',
    });
    return;
  }

  const rawSettings = (body.settings && typeof body.settings === 'object' ? body.settings : {}) as CopilotSettingsPayload;
  const tone: TonePreset = rawSettings.tone && VALID_TONES.has(rawSettings.tone) ? rawSettings.tone : 'direct_closer';
  const goal = safeString(rawSettings.goal, 400);
  const offerDetails = safeString(rawSettings.offerDetails, 900);
  const commonObjections = safeString(rawSettings.commonObjections, 900);

  const rawConversation: unknown[] = Array.isArray(body.conversation) ? body.conversation : [];
  const conversationLines: string[] = rawConversation
    .slice(-12)
    .map((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return null;
      const e = entry as {speaker?: unknown; text?: unknown};
      const label = e.speaker === 'host' ? 'Host (me)' : 'Client';
      const line = safeString(e.text, 400);
      return line ? `${label}: ${line}` : null;
    })
    .filter((line: string | null): line is string => Boolean(line));

  const rawBriefing: unknown[] = Array.isArray(body.briefing) ? body.briefing : [];
  const briefingLines: string[] = rawBriefing
    .slice(-8)
    .map((entry: unknown) => {
      if (!entry || typeof entry !== 'object') return null;
      const e = entry as {role?: unknown; text?: unknown};
      const role = e.role === 'assistant' ? 'Coach' : 'Host';
      const line = safeString(e.text, 350);
      return line ? `${role}: ${line}` : null;
    })
    .filter((line: string | null): line is string => Boolean(line));

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });

    if (speaker === 'host') {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: [
          {type: 'audio', mime_type: mimeType, data: audioBase64},
          {
            type: 'text',
            text: 'Transcribe concisely what the HOST just said in this clip. If it is silence, noise, or meaningless filler, reply with exactly: [SILENT]',
          },
        ],
        system_instruction:
          'Output ONLY the spoken words verbatim (no labels, no quotes, no commentary). If silent/noise/unintelligible, output exactly: [SILENT]',
        generation_config: {thinking_level: 'minimal'},
        store: false,
      });

      const transcript = interaction.output_text ? stripOuterQuotes(interaction.output_text) : '';
      if (!transcript || /^\[?\s*silent\s*\]?\.?$/i.test(transcript)) {
        res.status(200).json({silent: true, speaker: 'host', source: 'ai'});
        return;
      }

      res.status(200).json({silent: true, speaker: 'host', transcript, source: 'ai'});
      return;
    }

    const systemParts = [
      'You are a fast private live-call teleprompter whispering to the host.',
      'The audio clip contains ONLY the CLIENT speaking right now.',
      'You also receive what the Host (me) and Client said earlier so your suggested reply continues naturally and never repeats what the host already said.',
      'If the clip is silence, noise, coughing, breathing, or just a meaningless sound ("uh", "mm", "yeah"), return {"silent": true, "transcript": "", "reply": ""}.',
      'Otherwise return {"silent": false, "transcript": "<short summary of what client said>", "reply": "<ONLY the exact natural words the host should say out loud next, 1 short sentence or 2 very short sentences max, no quotes, no labels>"}.',
      buildToneGuidance(tone),
    ];
    if (goal) systemParts.push(`Host goal: ${goal}`);
    if (offerDetails) systemParts.push(`Offer / context: ${offerDetails}`);
    if (commonObjections) systemParts.push(`Common objections: ${commonObjections}`);

    const promptLines: string[] = [];
    if (briefingLines.length > 0) {
      promptLines.push(`Briefing notes:\n${briefingLines.join('\n')}`);
    }
    if (conversationLines.length > 0) {
      promptLines.push(`Conversation so far:\n${conversationLines.join('\n')}`);
    }
    if (previousReply) {
      promptLines.push(`Last suggested line: "${previousReply}"`);
    }
    promptLines.push('Analyze the client clip and return JSON.');

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: [
        {type: 'audio', mime_type: mimeType, data: audioBase64},
        {type: 'text', text: promptLines.join('\n\n')},
      ],
      system_instruction: systemParts.join('\n'),
      generation_config: {thinking_level: 'minimal'},
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            silent: {type: 'boolean'},
            transcript: {type: 'string'},
            reply: {type: 'string'},
          },
          required: ['silent', 'transcript', 'reply'],
        },
      },
      store: false,
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) {
      res.status(200).json({silent: true, speaker: 'client', source: 'ai'});
      return;
    }

    const parsed = JSON.parse(jsonText) as {silent?: boolean; transcript?: string; reply?: string};
    const reply = parsed.reply ? stripOuterQuotes(parsed.reply) : '';
    const transcript = parsed.transcript ? safeString(parsed.transcript, 400) : '';

    if (parsed.silent || !reply || /^\[?\s*silent\s*\]?\.?$/i.test(reply)) {
      res.status(200).json({silent: true, speaker: 'client', transcript: transcript || undefined, source: 'ai'});
      return;
    }

    res.status(200).json({
      silent: false,
      speaker: 'client',
      transcript: transcript || undefined,
      reply,
      source: 'ai',
    });
  } catch (err) {
    console.error('Coach audio API error:', err instanceof Error ? err.message : String(err));
    res.status(200).json({
      silent: false,
      speaker,
      source: 'error',
      reason: classifyApiError(err),
    });
  }
}
