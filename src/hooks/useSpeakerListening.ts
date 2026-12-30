import {useCallback, useEffect, useRef, useState} from 'react';
import type {ListeningStatus} from '../types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const HOST_GRACE_WINDOW_MS = 1200;

function isLikelyMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

interface UseSpeakerListeningOptions {
  enabled: boolean;
  isMicMuted: boolean;
  onOtherSpoke: (text: string) => void;
  onHostSpoke: (text: string) => void;
}

export function useSpeakerListening({
  enabled,
  isMicMuted,
  onOtherSpoke,
  onHostSpoke,
}: UseSpeakerListeningOptions) {
  const [isSupported] = useState(() => Boolean(getSpeechRecognitionCtor()));
  // On mobile browsers, SpeechRecognition competes with WebRTC for the hardware mic
  // and can silently mute outbound call audio. Default paused on mobile so the caller
  // is always heard clearly; hosts can tap the status pill to opt in manually.
  const [isPaused, setIsPaused] = useState(() => isLikelyMobileDevice());
  const [isHolding, setIsHolding] = useState(false);
  const [inGraceWindow, setInGraceWindow] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [interimSpeaker, setInterimSpeaker] = useState<'host' | 'them'>('them');

  const isHoldingRef = useRef(false);
  const inGraceRef = useRef(false);
  const graceTimerRef = useRef<number | null>(null);
  const isPausedRef = useRef(false);
  const enabledRef = useRef(enabled);
  const mutedRef = useRef(isMicMuted);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const onOtherSpokeRef = useRef(onOtherSpoke);
  const onHostSpokeRef = useRef(onHostSpoke);

  enabledRef.current = enabled;
  mutedRef.current = isMicMuted;
  isPausedRef.current = isPaused;
  onOtherSpokeRef.current = onOtherSpoke;
  onHostSpokeRef.current = onHostSpoke;

  const startHold = useCallback(() => {
    if (graceTimerRef.current) {
      window.clearTimeout(graceTimerRef.current);
      graceTimerRef.current = null;
    }
    isHoldingRef.current = true;
    inGraceRef.current = false;
    setIsHolding(true);
    setInGraceWindow(false);
  }, []);

  const endHold = useCallback(() => {
    if (!isHoldingRef.current) return;
    isHoldingRef.current = false;
    setIsHolding(false);
    inGraceRef.current = true;
    setInGraceWindow(true);
    if (graceTimerRef.current) window.clearTimeout(graceTimerRef.current);
    graceTimerRef.current = window.setTimeout(() => {
      inGraceRef.current = false;
      setInGraceWindow(false);
      graceTimerRef.current = null;
    }, HOST_GRACE_WINDOW_MS);
  }, []);

  const safeStart = useCallback(() => {
    const rec = recognitionRef.current;
    if (!rec) return;
    if (!enabledRef.current || mutedRef.current || isPausedRef.current) return;
    try {
      rec.start();
    } catch {
      // Already started or busy
    }
  }, []);

  const togglePause = useCallback(() => {
    setIsPaused((prev) => {
      const next = !prev;
      isPausedRef.current = next;
      const rec = recognitionRef.current;
      if (next) {
        try {
          rec?.abort();
        } catch {
          // ignore
        }
        setInterimText('');
      } else {
        window.setTimeout(safeStart, 80);
      }
      return next;
    });
  }, [safeStart]);

  const resume = useCallback(() => {
    isPausedRef.current = false;
    setIsPaused(false);
    window.setTimeout(safeStart, 80);
  }, [safeStart]);

  // Spacebar push-to-hold when not focused in a text input
  useEffect(() => {
    if (!enabled) return;
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName.toLowerCase();
      return tag === 'input' || tag === 'textarea' || target.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !isEditable(e.target)) {
        e.preventDefault();
        startHold();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isEditable(e.target)) {
        e.preventDefault();
        endHold();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [enabled, startHold, endHold]);

  // SpeechRecognition lifecycle with automatic restart
  useEffect(() => {
    if (!enabled || !isSupported) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || 'en-US';
    recognitionRef.current = rec;

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript?.trim() ?? '';
        if (!transcript) continue;
        const speakerIsHost = isHoldingRef.current || inGraceRef.current;

        if (res.isFinal) {
          setInterimText('');
          if (speakerIsHost) {
            onHostSpokeRef.current(transcript);
          } else {
            onOtherSpokeRef.current(transcript);
          }
        } else {
          interim += (interim ? ' ' : '') + transcript;
          setInterimSpeaker(speakerIsHost ? 'host' : 'them');
        }
      }
      if (interim) {
        setInterimText(interim);
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        isPausedRef.current = true;
        setIsPaused(true);
      }
    };

    rec.onend = () => {
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      if (enabledRef.current && !mutedRef.current && !isPausedRef.current) {
        restartTimerRef.current = window.setTimeout(safeStart, 250);
      }
    };

    if (!mutedRef.current && !isPausedRef.current) {
      safeStart();
    }

    return () => {
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      if (graceTimerRef.current) window.clearTimeout(graceTimerRef.current);
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    };
  }, [enabled, isSupported, safeStart]);

  // Pause/restart when call mic mute toggles
  useEffect(() => {
    const rec = recognitionRef.current;
    if (!rec) return;
    if (isMicMuted) {
      try {
        rec.abort();
      } catch {
        // ignore
      }
      setInterimText('');
    } else if (enabled && !isPaused) {
      window.setTimeout(safeStart, 120);
    }
  }, [isMicMuted, enabled, isPaused, safeStart]);

  let status: ListeningStatus = 'listening';
  if (isMicMuted) {
    status = 'muted';
  } else if (isPaused || !isSupported) {
    status = 'paused';
  } else if (isHolding || inGraceWindow) {
    status = 'host_speaking';
  }

  return {
    isSupported,
    status,
    isHolding,
    inGraceWindow,
    interimText,
    interimSpeaker,
    startHold,
    endHold,
    togglePause,
    resume,
  };
}
