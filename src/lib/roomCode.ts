const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

export function generateMeetingCode(): string {
  let raw = '';
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 6; i++) {
      raw += CODE_CHARS[bytes[i] % CODE_CHARS.length];
    }
  } else {
    for (let i = 0; i < 6; i++) {
      raw += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
  }
  return raw;
}

export function normalizeMeetingCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Extract from invite URL like https://host/j/abc-def or ?room=abcdef
  let candidate = trimmed;
  try {
    if (/^https?:\/\//i.test(trimmed) || trimmed.includes('/j/') || trimmed.includes('/call/') || trimmed.includes('room=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://example.com/${trimmed.replace(/^\/+/, '')}`);
      const roomParam = url.searchParams.get('room');
      if (roomParam) {
        candidate = roomParam;
      } else {
        const match = url.pathname.match(/\/(?:j|call)\/([^/?#]+)/i);
        if (match) {
          candidate = match[1];
        } else {
          const rootMatch = url.pathname.match(/^\/([a-z0-9]{3}-[a-z0-9]{3})\/?$/i);
          if (rootMatch) candidate = rootMatch[1];
        }
      }
    }
  } catch {
    // Fall back to direct string cleanup
  }

  const cleaned = candidate.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 12) return null;
  return cleaned;
}

export function formatMeetingCode(code: string): string {
  const clean = code.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (clean.length === 6) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

export function buildInviteUrl(code: string): string {
  const formatted = formatMeetingCode(code);
  return `${window.location.origin}/${formatted}`;
}

export function formatCallDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}
