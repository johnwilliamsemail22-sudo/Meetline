import {useEffect, useRef, useState} from 'react';
import {
  Check,
  Copy,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  RefreshCw,
  Share2,
  User,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import type {CallConnectionState, RemoteMediaState} from '../hooks/useWebRTCCall';
import {buildInviteUrl, formatCallDuration, formatMeetingCode} from '../lib/roomCode';

interface VideoCallStageProps {
  roomCode: string;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  connectionState: CallConnectionState;
  isAudioEnabled: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  facingMode: 'user' | 'environment';
  hasCamera: boolean;
  hasMic: boolean;
  mediaNotice: string | null;
  remoteMediaState: RemoteMediaState;
  callSeconds: number;
  onToggleAudio: () => void;
  onToggleVideo: () => void;
  onFlipCamera: () => void;
  onToggleScreenShare: () => void;
  onEndCall: () => void;
  onDismissNotice: () => void;
  /** Optional private extra control rendered only when explicitly supplied by the host view. */
  extraTopControl?: React.ReactNode;
  extraBottomControl?: React.ReactNode;
}

export function VideoCallStage({
  roomCode,
  localStream,
  remoteStream,
  connectionState,
  isAudioEnabled,
  isVideoEnabled,
  isScreenSharing,
  facingMode,
  hasCamera,
  hasMic,
  mediaNotice,
  remoteMediaState,
  callSeconds,
  onToggleAudio,
  onToggleVideo,
  onFlipCamera,
  onToggleScreenShare,
  onEndCall,
  onDismissNotice,
  extraTopControl,
  extraBottomControl,
}: VideoCallStageProps) {
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const formattedCode = formatMeetingCode(roomCode);
  const inviteUrl = buildInviteUrl(roomCode);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el) return;
    if (el.srcObject !== remoteStream) {
      el.srcObject = remoteStream;
    }
    el.muted = false;
    el.volume = 1;

    if (!remoteStream) {
      setAudioBlocked(false);
      return;
    }

    const tryPlay = () => {
      const promise = el.play();
      if (promise && typeof promise.then === 'function') {
        promise
          .then(() => setAudioBlocked(false))
          .catch(() => {
            // Browser blocked unmuted autoplay until user interacts with the page
            setAudioBlocked(true);
          });
      }
    };

    tryPlay();

    const onAddTrack = () => tryPlay();
    remoteStream.addEventListener('addtrack', onAddTrack);

    const onUserGesture = () => {
      if (el.paused) {
        tryPlay();
      } else {
        setAudioBlocked(false);
      }
    };
    window.addEventListener('pointerdown', onUserGesture, {passive: true});
    window.addEventListener('keydown', onUserGesture);

    return () => {
      remoteStream.removeEventListener('addtrack', onAddTrack);
      window.removeEventListener('pointerdown', onUserGesture);
      window.removeEventListener('keydown', onUserGesture);
    };
  }, [remoteStream, connectionState]);

  const unlockRemoteAudio = () => {
    const el = remoteVideoRef.current;
    if (!el) return;
    el.muted = false;
    el.volume = 1;
    el.play()
      .then(() => setAudioBlocked(false))
      .catch(() => setAudioBlocked(true));
  };

  useEffect(() => {
    const el = localVideoRef.current;
    if (el) {
      el.srcObject = localStream;
    }
  }, [localStream]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = inviteUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } catch {
        // ignore
      }
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const shareLink = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Join my video call',
          text: `Join the meeting with code ${formattedCode}`,
          url: inviteUrl,
        });
        return;
      } catch {
        // User dismissed or share unavailable
      }
    }
    await copyLink();
  };

  const hasRemoteVideo =
    Boolean(remoteStream && remoteStream.getVideoTracks().length > 0) &&
    remoteMediaState.videoEnabled;

  return (
    <div className="relative flex h-full w-full flex-1 flex-col overflow-hidden bg-[#07090D]">
      {/* Full-bleed remote video stage */}
      <div className="relative flex-1 overflow-hidden">
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`h-full w-full object-cover transition-opacity duration-200 ${
            connectionState === 'connected' && hasRemoteVideo ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Waiting / connecting / audio-only / room full center stage */}
        {(connectionState !== 'connected' || !hasRemoteVideo) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_center,_#161D2A_0%,_#0B0D11_70%)] px-6 text-center">
            {connectionState === 'room_full' ? (
              <div className="max-w-sm">
                <h2 className="text-xl font-semibold text-white">This meeting is full</h2>
                <p className="mt-2 text-sm text-slate-400">
                  Two people are already on this call. Try again in a moment or start a different meeting.
                </p>
                <button
                  type="button"
                  onClick={onEndCall}
                  className="mt-6 min-h-[44px] rounded-xl bg-[#4F7CFF] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3F6DF5]"
                >
                  Leave
                </button>
              </div>
            ) : connectionState === 'connected' ? (
              <div className="flex flex-col items-center">
                <div className="flex h-24 w-24 items-center justify-center rounded-full border border-white/10 bg-[#14181F]">
                  <User className="h-10 w-10 text-slate-400" aria-hidden="true" />
                </div>
                <p className="mt-4 text-sm font-medium text-slate-300">Camera turned off</p>
                {!remoteMediaState.audioEnabled && (
                  <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-400">
                    <MicOff className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
                    Muted
                  </p>
                )}
              </div>
            ) : (
              <div className="max-w-sm">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-[#14181F]">
                  <Video className="h-7 w-7 text-[#4F7CFF]" aria-hidden="true" />
                </div>
                <p className="mt-5 font-mono text-2xl font-medium tracking-wider text-white tabular-nums">
                  {formattedCode}
                </p>
                <p className="mt-2 text-sm text-slate-400">
                  {connectionState === 'reconnecting'
                    ? 'Reconnecting to call…'
                    : connectionState === 'connecting'
                      ? 'Joining call…'
                      : 'Waiting for the other person to join'}
                </p>
                <div className="mt-6 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => void copyLink()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/10 bg-[#14181F] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1B202A] whitespace-nowrap shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-slate-300" aria-hidden="true" />
                        <span>Copy link</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareLink()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#4F7CFF] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#3F6DF5] whitespace-nowrap shrink-0"
                  >
                    <Share2 className="h-4 w-4" aria-hidden="true" />
                    <span>Share</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Remote muted indicator while video is on */}
        {connectionState === 'connected' && hasRemoteVideo && !remoteMediaState.audioEnabled && (
          <div className="pointer-events-none absolute left-4 bottom-24 z-10 inline-flex items-center gap-1.5 rounded-lg bg-black/65 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur-md">
            <MicOff className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
            <span>Muted</span>
          </div>
        )}

        {/* Subtle top gradient scrim for contrast */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/75 via-black/35 to-transparent" />

        {/* Subtle bottom gradient scrim for contrast */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />

        {/* Top bar */}
        <header className="pt-safe absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 px-3 pb-2 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5 rounded-xl bg-black/45 px-3 py-2 backdrop-blur-md">
            <span className="font-mono text-sm font-medium tracking-wide text-white tabular-nums whitespace-nowrap shrink-0">
              {formattedCode}
            </span>
            <span className="text-white/25" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap shrink-0">
              {formatCallDuration(callSeconds)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {extraTopControl}
            <button
              type="button"
              onClick={() => void copyLink()}
              aria-label="Copy invite link"
              title="Copy invite link"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-black/45 px-3 text-sm font-medium text-white backdrop-blur-md transition-colors hover:bg-black/65 whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span className="hidden sm:inline text-xs text-emerald-300">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline text-xs">Copy</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void shareLink()}
              aria-label="Share invite link"
              title="Share invite link"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-black/65 shrink-0"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Remote audio autoplay unlock prompt (shown only if browser blocked sound) */}
        {audioBlocked && connectionState === 'connected' && (
          <button
            type="button"
            onClick={unlockRemoteAudio}
            className="absolute left-1/2 top-20 z-30 inline-flex min-h-[44px] -translate-x-1/2 items-center gap-2 rounded-xl bg-[#4F7CFF] px-4 py-2.5 text-sm font-semibold text-white shadow-2xl transition-colors hover:bg-[#3F6DF5] active:scale-[0.98] whitespace-nowrap"
          >
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            <span>Tap to turn on sound</span>
          </button>
        )}

        {/* Media hardware notice */}
        {mediaNotice && (
          <div
            className={`absolute left-1/2 z-20 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#14181F]/95 px-3.5 py-2.5 text-xs text-slate-200 shadow-lg backdrop-blur-md ${
              audioBlocked && connectionState === 'connected' ? 'top-36' : 'top-20'
            }`}
          >
            <span>{mediaNotice}</span>
            <button
              type="button"
              onClick={onDismissNotice}
              aria-label="Dismiss notice"
              className="flex min-h-[28px] min-w-[28px] items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Floating self-view camera preview — tap to flip front/rear */}
        <button
          type="button"
          onClick={() => void onFlipCamera()}
          aria-label={`Your camera preview (${facingMode === 'user' ? 'front' : 'rear'}). Tap to flip camera.`}
          title="Tap to flip camera"
          className="group absolute right-3 bottom-24 z-20 h-36 w-26 overflow-hidden rounded-2xl border border-white/20 bg-[#14181F] shadow-2xl transition-transform active:scale-[0.97] sm:right-5 sm:bottom-24 sm:h-40 sm:w-28"
        >
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`h-full w-full object-cover ${
              facingMode === 'user' && !isScreenSharing ? '-scale-x-100' : ''
            } ${localStream && isVideoEnabled && hasCamera ? 'opacity-100' : 'opacity-0'}`}
          />
          {(!localStream || !isVideoEnabled || !hasCamera) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#14181F] text-slate-400">
              <VideoOff className="h-5 w-5" aria-hidden="true" />
              <span className="mt-1 text-[11px] font-medium">You</span>
            </div>
          )}
          <span className="absolute bottom-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white/90 backdrop-blur-sm transition-colors group-hover:bg-black/80">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </button>

        {/* Bottom control bar */}
        <nav
          aria-label="Call controls"
          className="pb-safe absolute inset-x-0 bottom-0 z-20 flex items-center justify-center px-3 pt-2"
        >
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-[#101319]/85 p-2 shadow-2xl backdrop-blur-xl sm:gap-3">
            <button
              type="button"
              onClick={onToggleAudio}
              disabled={!hasMic}
              aria-label={isAudioEnabled ? 'Mute microphone' : 'Unmute microphone'}
              aria-pressed={!isAudioEnabled}
              className={`flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl transition-colors disabled:opacity-40 sm:min-w-[52px] ${
                isAudioEnabled
                  ? 'bg-[#1D222D] text-white hover:bg-[#272E3C]'
                  : 'bg-red-500/90 text-white hover:bg-red-500'
              }`}
            >
              {isAudioEnabled ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={onToggleVideo}
              disabled={!hasCamera}
              aria-label={isVideoEnabled ? 'Turn off camera' : 'Turn on camera'}
              aria-pressed={!isVideoEnabled}
              className={`flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl transition-colors disabled:opacity-40 sm:min-w-[52px] ${
                isVideoEnabled
                  ? 'bg-[#1D222D] text-white hover:bg-[#272E3C]'
                  : 'bg-red-500/90 text-white hover:bg-red-500'
              }`}
            >
              {isVideoEnabled ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
            </button>

            <button
              type="button"
              onClick={() => void onToggleScreenShare()}
              aria-label={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
              aria-pressed={isScreenSharing}
              className={`flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl transition-colors sm:min-w-[52px] ${
                isScreenSharing
                  ? 'bg-[#4F7CFF] text-white hover:bg-[#3F6DF5]'
                  : 'bg-[#1D222D] text-white hover:bg-[#272E3C]'
              }`}
            >
              <MonitorUp className="h-5 w-5" />
            </button>

            {extraBottomControl}

            <button
              type="button"
              onClick={onEndCall}
              aria-label="End call"
              className="flex min-h-[48px] min-w-[56px] items-center justify-center rounded-xl bg-red-600 px-4 text-white transition-colors hover:bg-red-500 active:scale-[0.98]"
            >
              <PhoneOff className="h-5 w-5" />
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}
