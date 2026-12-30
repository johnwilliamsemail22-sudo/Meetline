import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {WebSocketServer, WebSocket} from 'ws';
import {GoogleGenAI} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const apiKey = process.env.GEMINI_API_KEY?.trim();
const ai = apiKey
  ? new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    })
  : null;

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
    return {code: 'invalid_key', detail: 'GEMINI_API_KEY was rejected. Check your key and restart.'};
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return {code: 'permission_denied', detail: 'API key does not have permission for this model.'};
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {code: 'rate_limited', detail: 'API quota reached. Try again shortly.'};
  }
  return {code: 'upstream_error', detail: 'Live AI request failed. Using a built-in suggestion.'};
}

type TonePreset = 'direct_closer' | 'friendly' | 'short_punchy' | 'free_chat';
type QuickActionType = 'answer' | 'close' | 'objection' | 'shorter';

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

function buildCoachSystemPrompt(settings: Required<CopilotSettingsPayload>, mode: 'they_said' | 'ask_ai', action?: QuickActionType): string {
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
      parts.push('Special instruction: Directly answer what the other person just said with natural spoken poise.');
    }
  } else {
    parts.push(
      'The host is asking you a private question mid-call or chatting with you directly.',
      'Respond naturally and helpfully—short when it is a quick question, more detailed if they ask you to plan, explain, or brainstorm.',
    );
  }

  return parts.join('\n');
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

function localFallbackCoach(text: string, mode: 'they_said' | 'ask_ai', settings: Required<CopilotSettingsPayload>, action?: QuickActionType, previousReply?: string): string {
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
    const line = 'Totally fair—nobody wants to spend without feeling sure about the return. If we keep the first step focused on your main priority, would that feel comfortable?';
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

function localFallbackChat(prompt: string, turnCount = 1): string {
  const lower = prompt.toLowerCase();
  if (/^(hi|hey|hello|yo|sup|what's up|how are you)/.test(lower.trim())) {
    return "Hey! Good to talk with you. Note that the live AI key isn't connected right now, so once it is active I'll chat freely about anything with you.";
  }
  if (lower.includes('roleplay') || lower.includes('practice')) {
    return "I'd love to roleplay with you. Once the live AI connection is active, we can go back and forth naturally—tell me who I should play and how tough to be.";
  }
  if (turnCount > 2) {
    return "I'm currently in offline fallback mode because the live AI request didn't complete. Check the note below this message for the reason.";
  }
  return "I'm currently in offline fallback mode because the live AI key wasn't reached on the server. Once connected, we can chat, plan, and brainstorm naturally about anything.";
}

const app = express();
app.use(express.json({limit: '256kb'}));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
    model: 'gemini-3.5-flash-lite',
  });
});

app.post('/api/ai/coach', async (req, res) => {
  const mode: 'they_said' | 'ask_ai' = req.body?.mode === 'ask_ai' ? 'ask_ai' : 'they_said';
  const text = safeString(req.body?.text, 2000);
  const previousReply = safeString(req.body?.previousReply, 1000);
  const rawAction = typeof req.body?.action === 'string' ? (req.body.action as QuickActionType) : undefined;
  const action = rawAction && VALID_ACTIONS.has(rawAction) ? rawAction : undefined;
  const settings = normalizeSettings(req.body?.settings);

  const rawTranscript: unknown[] = Array.isArray(req.body?.transcript) ? req.body.transcript : [];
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

  const rawBriefing: unknown[] = Array.isArray(req.body?.briefing) ? req.body.briefing : [];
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

  if (!ai) {
    res.json({
      reply: localFallbackCoach(text, mode, settings, action, previousReply),
      source: 'fallback',
      reason: 'GEMINI_API_KEY not found on server.',
    });
    return;
  }

  try {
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
      res.json({
        reply: localFallbackCoach(text, mode, settings, action, previousReply),
        source: 'fallback',
        reason: 'AI returned an empty response.',
      });
      return;
    }

    res.json({reply, source: 'ai'});
  } catch (err) {
    const classified = classifyApiError(err);
    console.error('Coach API error:', classified.code);
    res.json({
      reply: localFallbackCoach(text, mode, settings, action, previousReply),
      source: 'fallback',
      reason: classified.detail,
    });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  const settings = normalizeSettings(req.body?.settings);
  const rawMessages: unknown[] = Array.isArray(req.body?.messages) ? req.body.messages : [];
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

  if (!ai) {
    res.json({
      reply: localFallbackChat(lastUser.text, messages.length),
      source: 'fallback',
      reason: 'GEMINI_API_KEY not found on server.',
    });
    return;
  }

  try {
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
      res.json({
        reply: localFallbackChat(lastUser.text, messages.length),
        source: 'fallback',
        reason: 'AI returned an empty response.',
      });
      return;
    }

    res.json({reply, source: 'ai'});
  } catch (err) {
    const classified = classifyApiError(err);
    console.error('Chat API error:', classified.code);
    res.json({
      reply: localFallbackChat(lastUser.text, messages.length),
      source: 'fallback',
      reason: classified.detail,
    });
  }
});

// Create HTTP server & attach WebSocket signaling for real peer-to-peer WebRTC calls
const server = http.createServer(app);
const wss = new WebSocketServer({server, path: '/ws', maxPayload: 128 * 1024});

interface PeerInfo {
  id: string;
  ws: WebSocket;
  room: string;
}

const rooms = new Map<string, Map<string, PeerInfo>>();

function sanitizeRoomCode(code: unknown): string | null {
  if (typeof code !== 'string') return null;
  const cleaned = code.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 12) return null;
  return cleaned;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function leaveRoom(peer: PeerInfo | null) {
  if (!peer) return;
  const roomPeers = rooms.get(peer.room);
  if (!roomPeers) return;
  roomPeers.delete(peer.id);
  for (const other of roomPeers.values()) {
    sendJson(other.ws, {type: 'peer-left', peerId: peer.id});
  }
  if (roomPeers.size === 0) {
    rooms.delete(peer.room);
  }
}

wss.on('connection', (ws) => {
  const peerId = `p_${Math.random().toString(36).slice(2, 10)}`;
  let currentPeer: PeerInfo | null = null;

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'join') {
      const roomCode = sanitizeRoomCode(msg.room);
      if (!roomCode) {
        sendJson(ws, {type: 'error', message: 'Invalid room code'});
        return;
      }

      if (currentPeer) {
        leaveRoom(currentPeer);
      }

      let roomPeers = rooms.get(roomCode);
      if (!roomPeers) {
        roomPeers = new Map();
        rooms.set(roomCode, roomPeers);
      }

      // Limit room to 2 peers for clean 1-on-1 video calls
      if (roomPeers.size >= 2) {
        sendJson(ws, {type: 'room-full'});
        return;
      }

      const existingPeers = Array.from(roomPeers.keys());
      currentPeer = {id: peerId, ws, room: roomCode};
      roomPeers.set(peerId, currentPeer);

      sendJson(ws, {
        type: 'joined',
        peerId,
        room: roomCode,
        existingPeers,
      });

      for (const other of roomPeers.values()) {
        if (other.id !== peerId) {
          sendJson(other.ws, {type: 'peer-joined', peerId});
        }
      }
      return;
    }

    if (type === 'leave') {
      leaveRoom(currentPeer);
      currentPeer = null;
      return;
    }

    if (type === 'signal' && currentPeer) {
      const roomPeers = rooms.get(currentPeer.room);
      if (!roomPeers) return;
      const targetId = typeof msg.to === 'string' ? msg.to : '';
      const target = roomPeers.get(targetId);
      if (target) {
        sendJson(target.ws, {
          type: 'signal',
          from: currentPeer.id,
          data: msg.data,
        });
      }
      return;
    }

    if (type === 'media-state' && currentPeer) {
      const roomPeers = rooms.get(currentPeer.room);
      if (!roomPeers) return;
      for (const other of roomPeers.values()) {
        if (other.id !== currentPeer.id) {
          sendJson(other.ws, {
            type: 'media-state',
            peerId: currentPeer.id,
            audioEnabled: Boolean(msg.audioEnabled),
            videoEnabled: Boolean(msg.videoEnabled),
            screenSharing: Boolean(msg.screenSharing),
          });
        }
      }
      return;
    }

    if (type === 'ping') {
      sendJson(ws, {type: 'pong'});
    }
  });

  ws.on('close', () => {
    leaveRoom(currentPeer);
    currentPeer = null;
  });

  ws.on('error', () => {
    leaveRoom(currentPeer);
    currentPeer = null;
  });
});

async function start() {
  if (!IS_PROD) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Meetline server running on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
