import {useCallback, useEffect, useRef, useState} from 'react';
import {MessageSquare} from 'lucide-react';
import {type CallSpeaker, useRemoteClientCoach} from '../hooks/useRemoteClientCoach';
import {useWebRTCCall} from '../hooks/useWebRTCCall';
import {requestAudioCoachReply} from '../lib/aiClient';
import type {ChatMessage, CopilotSettings, TranscriptEntry} from '../types';
import {HostCopilotPanel} from './HostCopilotPanel';
import {StandaloneAIChat} from './StandaloneAIChat';
import {VideoCallStage} from './VideoCallStage';

interface HostCallViewProps {
  roomCode: string;
  settings: CopilotSettings;
  chatMessages: ChatMessage[];
  onChatMessagesChange: (next: ChatMessage[]) => void;
  onOpenSettings: () => void;
  onLeaveCall: () => void;
}

export function HostCallView({
  roomCode,
  settings,
  chatMessages,
  onChatMessagesChange,
  onOpenSettings,
  onLeaveCall,
}: HostCallViewProps) {
  const [showFullChat, setShowFullChat] = useState(false);
  const [suggestion, setSuggestion] = useState<{id: string; text: string} | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeSpeaker, setActiveSpeaker] = useState<CallSpeaker | null>(null);

  const settingsRef = useRef(settings);
  const briefingRef = useRef(chatMessages);
  const conversationRef = useRef<TranscriptEntry[]>([]);
  const lastReplyRef = useRef('');
  const clientAbortRef = useRef<AbortController | null>(null);
  const hostAbortRef = useRef<AbortController | null>(null);

  settingsRef.current = settings;
  briefingRef.current = chatMessages;

  const call = useWebRTCCall(roomCode);

  useEffect(() => {
    return () => {
      clientAbortRef.current?.abort();
      hostAbortRef.current?.abort();
    };
  }, []);

  const appendConversation = useCallback((speaker: CallSpeaker, text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const entry: TranscriptEntry = {
      id: `${speaker}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      speaker: speaker === 'host' ? 'host' : 'them',
      text: clean,
      timestamp: Date.now(),
    };
    conversationRef.current = [...conversationRef.current.slice(-20), entry];
  }, []);

  // Passively listens to BOTH streams separately (host on localStream, client on remoteStream).
  // Never touches SpeechRecognition or AudioContext.destination, so zero screech and zero speaker mix-ups.
  const handleUtterance = useCallback(
    async (speaker: CallSpeaker, audioBase64: string, mimeType: string) => {
      if (speaker === 'host') {
        hostAbortRef.current?.abort();
        const controller = new AbortController();
        hostAbortRef.current = controller;

        const result = await requestAudioCoachReply({
          speaker: 'host',
          audioBase64,
          mimeType,
          conversation: conversationRef.current,
          briefing: briefingRef.current,
          settings: settingsRef.current,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;
        if (result.transcript) {
          appendConversation('host', result.transcript);
        }
        return;
      }

      // Client spoke: cancel any stale client request and generate one fresh suggested reply
      clientAbortRef.current?.abort();
      const controller = new AbortController();
      clientAbortRef.current = controller;

      setIsLoading(true);
      setErrorMessage(null);

      const result = await requestAudioCoachReply({
        speaker: 'client',
        audioBase64,
        mimeType,
        previousReply: lastReplyRef.current || undefined,
        conversation: conversationRef.current,
        briefing: briefingRef.current,
        settings: settingsRef.current,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;
      setIsLoading(false);

      if (result.transcript) {
        appendConversation('client', result.transcript);
      }

      if (result.silent) {
        return;
      }

      if (result.source === 'ai' && result.reply) {
        lastReplyRef.current = result.reply;
        setSuggestion({
          id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          text: result.reply,
        });
        setErrorMessage(null);
      } else if (result.reason) {
        setErrorMessage(result.reason);
      }
    },
    [appendConversation],
  );

  useRemoteClientCoach({
    remoteStream: call.remoteStream,
    localStream: call.localStream,
    isHostMicMuted: !call.isAudioEnabled,
    enabled: call.connectionState === 'connected',
    onUtterance: (speaker, b64, mime) => {
      void handleUtterance(speaker, b64, mime);
    },
    onActiveSpeakerChange: setActiveSpeaker,
  });

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#07090D]">
      {/* Full-bleed video stage */}
      <VideoCallStage
        roomCode={roomCode}
        localStream={call.localStream}
        remoteStream={call.remoteStream}
        connectionState={call.connectionState}
        isAudioEnabled={call.isAudioEnabled}
        isVideoEnabled={call.isVideoEnabled}
        isScreenSharing={call.isScreenSharing}
        facingMode={call.facingMode}
        hasCamera={call.hasCamera}
        hasMic={call.hasMic}
        mediaNotice={call.mediaNotice}
        remoteMediaState={call.remoteMediaState}
        callSeconds={call.callSeconds}
        onToggleAudio={call.toggleAudio}
        onToggleVideo={call.toggleVideo}
        onFlipCamera={call.flipCamera}
        onToggleScreenShare={call.toggleScreenShare}
        onEndCall={onLeaveCall}
        onDismissNotice={call.dismissNotice}
        extraBottomControl={
          <button
            type="button"
            onClick={() => setShowFullChat(true)}
            aria-label="Open full-screen AI chat"
            title="Open full-screen AI chat"
            className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl bg-[#1D222D] text-[#8FB0FF] transition-colors hover:bg-[#272E3C] hover:text-white sm:min-w-[52px]"
          >
            <MessageSquare className="h-5 w-5" />
          </button>
        }
      />

      {/* Minimal display-only floating Liquid Glass AI reply card */}
      <HostCopilotPanel
        suggestion={suggestion}
        errorMessage={errorMessage}
        isLoading={isLoading}
        isConnected={call.connectionState === 'connected'}
        activeSpeaker={activeSpeaker}
      />

      {/* Full-screen AI chat overlay (keeps live video call & WebRTC running seamlessly) */}
      {showFullChat && (
        <div className="fixed inset-0 z-40 bg-[#0B0D11]">
          <StandaloneAIChat
            messages={chatMessages}
            onMessagesChange={onChatMessagesChange}
            settings={settings}
            backLabel="Back to call"
            onBack={() => setShowFullChat(false)}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}
    </div>
  );
}
