import type {CopilotSettings, QuickActionType, TonePreset} from '../types';

function shorten(text: string): string {
  const clean = text.trim();
  const sentences = clean.split(/(?<=[.!?])\s+/);
  if (sentences.length <= 1) {
    const words = clean.split(/\s+/);
    if (words.length <= 16) return clean;
    return words.slice(0, 14).join(' ').replace(/[,;:\-]+$/, '') + '.';
  }
  return sentences[0];
}

function applyTone(line: string, tone: TonePreset): string {
  if (tone === 'short_punchy') return shorten(line);
  if (tone === 'friendly' && !line.startsWith('Totally') && !line.startsWith('I hear')) {
    return `Totally fair—${line.charAt(0).toLowerCase()}${line.slice(1)}`;
  }
  return line;
}

export function buildFallbackCoachReply(params: {
  text: string;
  mode: 'they_said' | 'ask_ai';
  action?: QuickActionType;
  previousReply?: string;
  settings: CopilotSettings;
}): string {
  const {text, mode, action, previousReply, settings} = params;
  const lower = `${text} ${previousReply ?? ''}`.toLowerCase();

  if (action === 'shorter' && previousReply) {
    return shorten(previousReply);
  }

  if (mode === 'ask_ai' && !action) {
    if (lower.includes('price') || lower.includes('expensive') || lower.includes('cost')) {
      return 'Anchor on the outcome first, then ask whether the timing or the budget itself is the main hesitation.';
    }
    if (lower.includes('close') || lower.includes('next step')) {
      return 'Suggest two specific times or a low-friction next step so saying yes feels simple and clear.';
    }
    return 'Keep it brief and calm: acknowledge what they just said in one clause, answer directly, and pause so they respond.';
  }

  if (action === 'close') {
    const goalHint = settings.goal.trim();
    const base = goalHint
      ? `If this feels like the right fit, the easiest next step is to move ahead today so we can get started toward ${goalHint.replace(/\.$/, '')}. Would you like to lock that in now?`
      : 'If this lines up with what you want, let’s lock in a simple next step today. Does starting this week work on your end?';
    return applyTone(base, settings.tone);
  }

  if (action === 'objection' || /expensive|price|cost|budget|too much|afford/.test(lower)) {
    const base =
      'That makes sense—nobody wants to spend without seeing the return. If we focus just on getting you past your main bottleneck first, would that make it an easy yes?';
    return applyTone(base, settings.tone);
  }

  if (/think about it|let me think|need time|not sure|talk to my/.test(lower)) {
    const base =
      'Of course, take a moment. Usually when folks pause here it’s either timing or a quick question we haven’t covered—which one is weighing on you most?';
    return applyTone(base, settings.tone);
  }

  if (/busy|no time|later|next month|bad time/.test(lower)) {
    const base =
      'I hear you—timing matters. Let’s keep it light: if I send a two-line recap now, what day next week works for a quick five-minute check-in?';
    return applyTone(base, settings.tone);
  }

  if (/already have|competitor|using something/.test(lower)) {
    const base =
      'Good to know you’ve already got something running. Most people who switch just keep what works and fix the one gap that’s slowing them down—what’s been the biggest friction so far?';
    return applyTone(base, settings.tone);
  }

  if (/\?$/.test(text.trim()) || /how does|what is|can you|when do/.test(lower)) {
    const offer = settings.offerDetails.trim();
    const base = offer
      ? `Here’s the short version: ${shorten(offer)} Happy to walk through the exact piece that matters most to you.`
      : 'Short answer: we keep the setup simple and handle the heavy lifting so you see results quickly without extra guesswork.';
    return applyTone(base, settings.tone);
  }

  const base =
    'I hear what you’re saying, and that’s exactly why we kept this straightforward. Does it make sense to walk through what starting would look like for you?';
  return applyTone(base, settings.tone);
}

export function buildFallbackChatReply(prompt: string, settings: CopilotSettings): string {
  const lower = prompt.toLowerCase();
  if (lower.includes('roleplay') || lower.includes('practice')) {
    return "Let's run a quick practice round. I'll play the other person.\n\n\"Honestly, this looks interesting, I'm just not sure the timing or price makes sense right now.\"\n\nHow would you respond? Keep it under two sentences.";
  }
  if (lower.includes('opener') || lower.includes('start the call')) {
    const goal = settings.goal.trim() || 'deciding on a clear next step';
    return `Here are two calm openers:\n\n1. "Thanks for jumping on—before we dive in, what would make this call a clear win for you?"\n2. "I’ll keep this tight. Let’s look at where you’re at now and see if ${goal} makes sense today."`;
  }
  if (lower.includes('objection') || lower.includes('too expensive') || lower.includes('price')) {
    return 'Try this calm two-step line:\n\n"Fair enough—nobody wants to overspend. If we set price aside for one second, do you feel like this actually solves the problem you described?"';
  }
  if (lower.includes('rewrite') || lower.includes('shorter')) {
    return 'Cut the wind-up and lead with the point. One clean option:\n\n"Totally fair. Let’s start small so it’s easy to test, and we can expand once you see it working."';
  }
  return 'Offline coaching mode is active right now, so here is a practical framework you can use:\n\n1. Acknowledge their exact words briefly.\n2. Give one direct, calm sentence with no fluff.\n3. Pause and let them respond before offering the next step.';
}
