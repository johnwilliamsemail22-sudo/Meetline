import {useCallback, useRef, useState} from 'react';
import {MessageSquare} from 'lucide-react';
import {useSpeakerListening} from '../hooks/useSpeakerListening';
import {useWebRTCCall} from '../hooks/useWebRTCCall';
import {requestChatReply, requestCoachReply} from '../lib/aiClient';
import type {
  ChatMessage,
  CoachEntry,
  CopilotInputMode,
  CopilotPanelSize,
  CopilotSettings,
  QuickActionType,
  TranscriptEntry,
} from '../types';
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
  const [panelSize, setPanelSize] = useState<CopilotPanelSize>('compact');
  const [showFullChat, setShowFullChat] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [coachEntries, setCoachEntries] = useState<CoachEntry[]>([]);
  const [isCoachLoading, setIsCoachLoading] = useState(false);

  const transcriptRef = useRef<TranscriptEntry[]>([]);
  const coachEntriesRef = useRef<CoachEntry[]>([]);
  const settingsRef = useRef(settings);
  const briefingRef = useRef(chatMessages);

  transcriptRef.current = transcript;
  coachEntriesRef.current = coachEntries;
  settingsRef.current = settings;
  briefingRef.current = chatMessages;

  const call = useWebRTCCall(roomCode);

  const triggerCoach = useCallback(
    async (params: {text: string; mode: CopilotInputMode; action?: QuickActionType}) => {
      setIsCoachLoading(true);
      const prevReply = coachEntriesRef.current[coachEntriesRef.current.length - 1]?.reply;
      const result = await requestCoachReply({
        text: params.text,
        mode: params.mode,
        action: params.action,
        previousReply: prevReply,
        transcript: transcriptRef.current,
        briefing: briefingRef.current,
        settings: settingsRef.current,
      });

      const entry: CoachEntry = {
        id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: params.mode === 'ask_ai' && !params.action ? 'answer' : 'suggestion',
        prompt: params.text,
        reply: result.reply,
        timestamp: Date.now(),
        source: result.source,
        fallbackReason: result.reason,
        action: params.action,
      };
      setCoachEntries((prev) => [...prev.slice(-24), entry]);
      setIsCoachLoading(false);
    },
    [],
  );

  const handleOtherSpoke = useCallback(
    (text: string) => {
      const item: TranscriptEntry = {
        id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        speaker: 'them',
        text,
        timestamp: Date.now(),
      };
      setTranscript((prev) => {
        const next = [...prev.slice(-40), item];
        transcriptRef.current = next;
        return next;
      });
      void triggerCoach({text, mode: 'they_said'});
    },
    [triggerCoach],
  );

  const handleHostSpoke = useCallback((text: string) => {
    const item: TranscriptEntry = {
      id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      speaker: 'host',
      text,
      timestamp: Date.now(),
    };
    setTranscript((prev) => {
      const next = [...prev.slice(-40), item];
      transcriptRef.current = next;
      return next;
    });
  }, []);

  const listening = useSpeakerListening({
    enabled: Boolean(call.localStream && call.hasMic),
    isMicMuted: !call.isAudioEnabled,
    onOtherSpoke: handleOtherSpoke,
    onHostSpoke: handleHostSpoke,
  });

  const handleStatusClick = () => {
    if (listening.status === 'muted') {
      call.toggleAudio();
      return;
    }
    listening.togglePause();
  };

  const handleQuickAction = (action: QuickActionType) => {
    const lastThem = [...transcriptRef.current].reverse().find((t) => t.speaker === 'them')?.text ?? '';
    void triggerCoach({text: lastThem, mode: 'they_said', action});
  };

  const handleAskAI = useCallback(
    async (text: string) => {
      const userMsg: ChatMessage = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text,
        timestamp: Date.now(),
      };
      const withUser = [...briefingRef.current, userMsg];
      briefingRef.current = withUser;
      onChatMessagesChange(withUser);
      setIsCoachLoading(true);

      const recentCallContext = transcriptRef.current.slice(-6);
      const messagesForApi: ChatMessage[] =
        recentCallContext.length > 0 && withUser.length === 1
          ? [
              ...withUser.slice(0, -1),
              {
                id: 'call_ctx',
                role: 'user',
                text: `[Recent live call context:\n${recentCallContext
                  .map((t) => `${t.speaker === 'host' ? 'Me' : 'Client'}: ${t.text}`)
                  .join('\n')}]\n\n${text}`,
                timestamp: Date.now(),
              },
            ]
          : withUser;

      const result = await requestChatReply({
        messages: messagesForApi,
        settings: settingsRef.current,
      });

      const replyMsg: ChatMessage = {
        id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: result.reply,
        timestamp: Date.now(),
        source: result.source,
        fallbackReason: result.reason,
      };
      const finalChat = [...briefingRef.current, replyMsg];
      briefingRef.current = finalChat;
      onChatMessagesChange(finalChat);
      setIsCoachLoading(false);
    },
    [onChatMessagesChange],
  );

  const handleSubmitInput = (text: string, mode: CopilotInputMode) => {
    if (mode === 'ask_ai') {
      void handleAskAI(text);
      return;
    }
    const item: TranscriptEntry = {
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      speaker: 'them',
      text,
      timestamp: Date.now(),
    };
    setTranscript((prev) => {
      const next = [...prev.slice(-40), item];
      transcriptRef.current = next;
      return next;
    });
    void triggerCoach({text, mode});
  };

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#07090D] lg:flex-row">
      {/* Main video stage */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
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
      </div>

      {/* Private collapsible & resizable host copilot panel */}
      <HostCopilotPanel
        size={panelSize}
        onSizeChange={setPanelSize}
        listeningStatus={listening.status}
        isHolding={listening.isHolding}
        inGraceWindow={listening.inGraceWindow}
        interimText={listening.interimText}
        interimSpeaker={listening.interimSpeaker}
        isSpeechSupported={listening.isSupported}
        onStatusClick={handleStatusClick}
        onStartHold={listening.startHold}
        onEndHold={listening.endHold}
        coachEntries={coachEntries}
        chatMessages={chatMessages}
        transcript={transcript}
        isLoading={isCoachLoading}
        onQuickAction={handleQuickAction}
        onSubmitInput={handleSubmitInput}
        onOpenFullChat={() => setShowFullChat(true)}
        onOpenSettings={onOpenSettings}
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
