import {useEffect, useRef} from 'react';

export type CallSpeaker = 'host' | 'client';

interface UseRemoteClientCoachOptions {
  /** Remote WebRTC stream containing ONLY the client's voice. */
  remoteStream: MediaStream | null;
  /** Local WebRTC stream containing ONLY the host's voice. */
  localStream: MediaStream | null;
  /** When the host's call mic is muted, skip capturing localStream. */
  isHostMicMuted?: boolean;
  enabled: boolean;
  onUtterance: (speaker: CallSpeaker, audioBase64: string, mimeType: string) => void;
  onActiveSpeakerChange?: (speaker: CallSpeaker | null) => void;
}

const POLL_INTERVAL_MS = 120;
const SPEECH_RMS_THRESHOLD = 0.025;
const MIN_SPEECH_TICKS = 3; // ~360ms of real speech
const SILENCE_HANGOVER_MS = 750;
const MAX_CLIP_MS = 8500;
const MIN_BLOB_BYTES = 1500;
const MAX_BLOB_BYTES = 2_400_000;
const VOICE_PROFILE_KEY = 'clearline_host_voice_profile_v1';

interface HostVoiceProfile {
  samples: number;
  avgRms: number;
  avgZcr: number;
  updatedAt: number;
}

function updateSavedHostVoiceProfile(rms: number, zcr: number) {
  try {
    const raw = localStorage.getItem(VOICE_PROFILE_KEY);
    const prev: HostVoiceProfile = raw
      ? (JSON.parse(raw) as HostVoiceProfile)
      : {samples: 0, avgRms: rms, avgZcr: zcr, updatedAt: Date.now()};
    const weight = Math.min(prev.samples, 40);
    const next: HostVoiceProfile = {
      samples: Math.min(prev.samples + 1, 1000),
      avgRms: (prev.avgRms * weight + rms) / (weight + 1),
      avgZcr: (prev.avgZcr * weight + zcr) / (weight + 1),
      updatedAt: Date.now(),
    };
    localStorage.setItem(VOICE_PROFILE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function pickSupportedAudioMime(): {recorderMime: string; cleanMime: string} | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    {recorderMime: 'audio/webm;codecs=opus', cleanMime: 'audio/webm'},
    {recorderMime: 'audio/webm', cleanMime: 'audio/webm'},
    {recorderMime: 'audio/mp4', cleanMime: 'audio/mp4'},
    {recorderMime: 'audio/ogg;codecs=opus', cleanMime: 'audio/ogg'},
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.recorderMime)) {
        return c;
      }
    } catch {
      // try next candidate
    }
  }
  return {recorderMime: '', cleanMime: 'audio/webm'};
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read audio clip'));
    reader.readAsDataURL(blob);
  });
}

function computeAudioStats(buf: Uint8Array): {rms: number; zcr: number} {
  let sumSquares = 0;
  let crossings = 0;
  let prev = (buf[0] - 128) / 128;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    sumSquares += v * v;
    if ((v >= 0 && prev < 0) || (v < 0 && prev >= 0)) crossings += 1;
    prev = v;
  }
  return {
    rms: Math.sqrt(sumSquares / buf.length),
    zcr: crossings / buf.length,
  };
}

interface StreamMonitor {
  speaker: CallSpeaker;
  track: MediaStreamTrack;
  audioOnlyStream: MediaStream;
  sourceNode: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  sampleBuf: Uint8Array<ArrayBuffer>;
  recorder: MediaRecorder | null;
  chunks: BlobPart[];
  isRecording: boolean;
  speechTicks: number;
  loudTicks: number;
  startedAt: number;
  lastSpeechAt: number;
  isActiveNow: boolean;
}

/**
 * Passively monitors BOTH WebRTC streams separately (host on localStream, client on remoteStream).
 * Never connects AudioContext to destination (zero echo/screech) and never calls SpeechRecognition
 * or getUserMedia, so both voices are captured cleanly with zero speaker confusion and no toggle needed.
 */
export function useRemoteClientCoach({
  remoteStream,
  localStream,
  isHostMicMuted = false,
  enabled,
  onUtterance,
  onActiveSpeakerChange,
}: UseRemoteClientCoachOptions) {
  const onUtteranceRef = useRef(onUtterance);
  const onActiveSpeakerRef = useRef(onActiveSpeakerChange);
  const hostMutedRef = useRef(isHostMicMuted);

  onUtteranceRef.current = onUtterance;
  onActiveSpeakerRef.current = onActiveSpeakerChange;
  hostMutedRef.current = isHostMicMuted;

  useEffect(() => {
    if (!enabled) {
      onActiveSpeakerRef.current?.(null);
      return;
    }

    const mimeChoice = pickSupportedAudioMime();
    if (!mimeChoice) return;

    const Ctx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!Ctx) return;

    let audioCtx: AudioContext | null = null;
    try {
      audioCtx = new Ctx();
    } catch {
      return;
    }

    const resumeCtx = () => {
      if (audioCtx && audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }
    };
    resumeCtx();
    window.addEventListener('pointerdown', resumeCtx, {passive: true});
    window.addEventListener('touchstart', resumeCtx, {passive: true});
    window.addEventListener('keydown', resumeCtx);

    const monitors: StreamMonitor[] = [];

    const createMonitor = (speaker: CallSpeaker, stream: MediaStream | null) => {
      if (!stream || !audioCtx) return;
      const track = stream.getAudioTracks()[0];
      if (!track) return;
      try {
        const audioOnlyStream = new MediaStream([track]);
        const sourceNode = audioCtx.createMediaStreamSource(audioOnlyStream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        // Intentionally NEVER connect analyser to audioCtx.destination (prevents feedback/screech)
        sourceNode.connect(analyser);
        monitors.push({
          speaker,
          track,
          audioOnlyStream,
          sourceNode,
          analyser,
          sampleBuf: new Uint8Array(new ArrayBuffer(analyser.fftSize)),
          recorder: null,
          chunks: [],
          isRecording: false,
          speechTicks: 0,
          loudTicks: 0,
          startedAt: 0,
          lastSpeechAt: 0,
          isActiveNow: false,
        });
      } catch {
        // skip unavailable stream
      }
    };

    createMonitor('client', remoteStream);
    createMonitor('host', localStream);

    if (monitors.length === 0) {
      window.removeEventListener('pointerdown', resumeCtx);
      window.removeEventListener('touchstart', resumeCtx);
      window.removeEventListener('keydown', resumeCtx);
      void audioCtx.close().catch(() => {});
      return;
    }

    let disposed = false;
    let lastReportedSpeaker: CallSpeaker | null = null;

    const stopMonitorRecorder = (m: StreamMonitor) => {
      if (!m.recorder || m.recorder.state === 'inactive') return;
      try {
        m.recorder.stop();
      } catch {
        // ignore
      }
    };

    const startMonitorRecorder = (m: StreamMonitor) => {
      if (disposed || m.isRecording || m.track.readyState !== 'live') return;
      m.chunks = [];
      m.speechTicks = 1;
      m.startedAt = Date.now();
      m.lastSpeechAt = m.startedAt;
      m.isRecording = true;

      try {
        m.recorder = mimeChoice.recorderMime
          ? new MediaRecorder(m.audioOnlyStream, {
              mimeType: mimeChoice.recorderMime,
              audioBitsPerSecond: 28000,
            })
          : new MediaRecorder(m.audioOnlyStream, {audioBitsPerSecond: 28000});
      } catch {
        m.isRecording = false;
        m.recorder = null;
        return;
      }

      const activeRecorder = m.recorder;
      const recordedMime = activeRecorder.mimeType
        ? activeRecorder.mimeType.split(';')[0].trim()
        : mimeChoice.cleanMime;

      activeRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          m.chunks.push(ev.data);
        }
      };

      activeRecorder.onstop = () => {
        const hadEnoughSpeech = m.speechTicks >= MIN_SPEECH_TICKS;
        const capturedChunks = m.chunks;
        m.chunks = [];
        m.isRecording = false;
        m.recorder = null;

        if (disposed || !hadEnoughSpeech || capturedChunks.length === 0) return;

        const blob = new Blob(capturedChunks, {type: recordedMime || 'audio/webm'});
        if (blob.size < MIN_BLOB_BYTES || blob.size > MAX_BLOB_BYTES) return;

        void blobToBase64(blob)
          .then((b64) => {
            if (!disposed && b64) {
              onUtteranceRef.current(m.speaker, b64, recordedMime || 'audio/webm');
            }
          })
          .catch(() => {
            // ignore transient blob error
          });
      };

      try {
        activeRecorder.start();
      } catch {
        m.isRecording = false;
        m.recorder = null;
      }
    };

    let profileSaveCounter = 0;

    const timer = window.setInterval(() => {
      if (disposed || !audioCtx || audioCtx.state === 'suspended') return;
      const now = Date.now();
      let currentSpeaker: CallSpeaker | null = null;

      for (const m of monitors) {
        const muted = m.speaker === 'host' && (hostMutedRef.current || !m.track.enabled);
        if (muted || m.track.readyState !== 'live') {
          m.loudTicks = 0;
          m.isActiveNow = false;
          if (m.isRecording) stopMonitorRecorder(m);
          continue;
        }

        m.analyser.getByteTimeDomainData(m.sampleBuf);
        const {rms, zcr} = computeAudioStats(m.sampleBuf);

        if (rms >= SPEECH_RMS_THRESHOLD) {
          m.loudTicks += 1;
          m.lastSpeechAt = now;
          m.isActiveNow = true;
          if (m.speaker === 'host') {
            profileSaveCounter += 1;
            if (profileSaveCounter % 8 === 1) {
              updateSavedHostVoiceProfile(rms, zcr);
            }
          }
          if (m.isRecording) {
            m.speechTicks += 1;
          } else if (m.loudTicks >= 2) {
            startMonitorRecorder(m);
          }
        } else {
          m.loudTicks = 0;
          m.isActiveNow = m.isRecording && now - m.lastSpeechAt < 450;
        }

        if (m.isRecording) {
          const silentFor = now - m.lastSpeechAt;
          const duration = now - m.startedAt;
          if (silentFor >= SILENCE_HANGOVER_MS || duration >= MAX_CLIP_MS) {
            stopMonitorRecorder(m);
          }
        }

        if (m.isActiveNow) {
          currentSpeaker = m.speaker === 'client' ? 'client' : currentSpeaker ?? 'host';
        }
      }

      if (currentSpeaker !== lastReportedSpeaker) {
        lastReportedSpeaker = currentSpeaker;
        onActiveSpeakerRef.current?.(currentSpeaker);
      }
    }, POLL_INTERVAL_MS);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', resumeCtx);
      window.removeEventListener('touchstart', resumeCtx);
      window.removeEventListener('keydown', resumeCtx);
      for (const m of monitors) {
        if (m.recorder && m.recorder.state !== 'inactive') {
          try {
            m.recorder.ondataavailable = null;
            m.recorder.onstop = null;
            m.recorder.stop();
          } catch {
            // ignore
          }
        }
        try {
          m.sourceNode.disconnect();
          m.analyser.disconnect();
        } catch {
          // ignore
        }
      }
      onActiveSpeakerRef.current?.(null);
      try {
        void audioCtx.close();
      } catch {
        // ignore
      }
    };
  }, [remoteStream, localStream, enabled]);
}
