import {useCallback, useEffect, useState} from 'react';
import {DEFAULT_COPILOT_SETTINGS, type CopilotSettings} from '../types';

const STORAGE_KEY = 'clearline_copilot_settings_v1';

function loadSettings(): CopilotSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_COPILOT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<CopilotSettings>;
    const validTones = new Set(['direct_closer', 'friendly', 'short_punchy', 'free_chat']);
    return {
      goal: typeof parsed.goal === 'string' ? parsed.goal : '',
      tone: parsed.tone && validTones.has(parsed.tone) ? parsed.tone : 'direct_closer',
      offerDetails: typeof parsed.offerDetails === 'string' ? parsed.offerDetails : '',
      commonObjections: typeof parsed.commonObjections === 'string' ? parsed.commonObjections : '',
    };
  } catch {
    return DEFAULT_COPILOT_SETTINGS;
  }
}

export function useCopilotSettings() {
  const [settings, setSettings] = useState<CopilotSettings>(loadSettings);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  const updateSettings = useCallback((next: CopilotSettings) => {
    setSettings(next);
  }, []);

  return {settings, updateSettings};
}
