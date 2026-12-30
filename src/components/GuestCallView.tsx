import {useState} from 'react';
import {useWebRTCCall} from '../hooks/useWebRTCCall';
import {GuestLeftScreen} from './GuestLeftScreen';
import {VideoCallStage} from './VideoCallStage';

interface GuestCallViewProps {
  roomCode: string;
}

export function GuestCallView({roomCode}: GuestCallViewProps) {
  const [hasLeft, setHasLeft] = useState(false);

  const call = useWebRTCCall(hasLeft ? null : roomCode);

  if (hasLeft) {
    return <GuestLeftScreen onRejoin={() => setHasLeft(false)} />;
  }

  return (
    <div className="h-dvh w-full overflow-hidden bg-[#07090D]">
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
        onEndCall={() => setHasLeft(true)}
        onDismissNotice={call.dismissNotice}
      />
    </div>
  );
}
