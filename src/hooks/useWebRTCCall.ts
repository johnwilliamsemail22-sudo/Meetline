import {useCallback, useEffect, useRef, useState} from 'react';

export type CallConnectionState = 'connecting' | 'waiting' | 'connected' | 'reconnecting' | 'room_full';

export interface RemoteMediaState {
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {urls: 'stun:stun.l.google.com:19302'},
    {urls: 'stun:stun1.l.google.com:19302'},
  ],
};

export function useWebRTCCall(roomCode: string | null) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connectionState, setConnectionState] = useState<CallConnectionState>('connecting');
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const [isVideoEnabled, setIsVideoEnabled] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [hasCamera, setHasCamera] = useState(true);
  const [hasMic, setHasMic] = useState(true);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [remoteMediaState, setRemoteMediaState] = useState<RemoteMediaState>({
    audioEnabled: true,
    videoEnabled: true,
    screenSharing: false,
  });
  const [callSeconds, setCallSeconds] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const remotePeerIdRef = useRef<string | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const mountedRef = useRef(true);
  const audioEnabledRef = useRef(true);
  const videoEnabledRef = useRef(true);
  const screenSharingRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);

  const sendSignal = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const broadcastMediaState = useCallback(() => {
    sendSignal({
      type: 'media-state',
      audioEnabled: audioEnabledRef.current,
      videoEnabled: videoEnabledRef.current,
      screenSharing: screenSharingRef.current,
    });
  }, [sendSignal]);

  const closePeerConnection = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    remotePeerIdRef.current = null;
    pendingCandidatesRef.current = [];
    if (mountedRef.current) {
      setRemoteStream(null);
    }
  }, []);

  const createPeerConnection = useCallback(
    (targetPeerId: string) => {
      closePeerConnection();
      remotePeerIdRef.current = targetPeerId;
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      }

      const incoming = new MediaStream();
      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          if (mountedRef.current) {
            setRemoteStream(event.streams[0]);
            setConnectionState('connected');
          }
        } else {
          incoming.addTrack(event.track);
          if (mountedRef.current) {
            setRemoteStream(new MediaStream(incoming.getTracks()));
            setConnectionState('connected');
          }
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && remotePeerIdRef.current) {
          sendSignal({
            type: 'signal',
            to: remotePeerIdRef.current,
            data: {candidate: event.candidate},
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (!mountedRef.current) return;
        if (pc.connectionState === 'connected') {
          setConnectionState('connected');
        } else if (pc.connectionState === 'disconnected') {
          setConnectionState('reconnecting');
        } else if (pc.connectionState === 'failed') {
          setConnectionState('waiting');
        }
      };

      return pc;
    },
    [closePeerConnection, sendSignal],
  );

  // Call timer runs from when room is active
  useEffect(() => {
    if (!roomCode) return;
    setCallSeconds(0);
    const id = window.setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [roomCode]);

  // Acquire local media & connect signaling WebSocket
  useEffect(() => {
    if (!roomCode) return;
    mountedRef.current = true;
    let activeStream: MediaStream | null = null;
    let closedByCleanup = false;

    const initLocalMedia = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setHasCamera(false);
        setHasMic(false);
        setIsVideoEnabled(false);
        setIsAudioEnabled(false);
        videoEnabledRef.current = false;
        audioEnabledRef.current = false;
        setMediaNotice('Camera and microphone are unavailable in this browser.');
        return null;
      }

      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: 'user', width: {ideal: 1280}, height: {ideal: 720}},
          audio: {echoCancellation: true, noiseSuppression: true},
        });
        return s;
      } catch {
        // Fallback: audio only
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
          if (mountedRef.current) {
            setHasCamera(false);
            setIsVideoEnabled(false);
            videoEnabledRef.current = false;
            setMediaNotice('Joined with microphone only (no camera detected).');
          }
          return audioOnly;
        } catch {
          if (mountedRef.current) {
            setHasCamera(false);
            setHasMic(false);
            setIsVideoEnabled(false);
            setIsAudioEnabled(false);
            videoEnabledRef.current = false;
            audioEnabledRef.current = false;
            setMediaNotice('Allow camera or microphone access to be seen and heard.');
          }
          return null;
        }
      }
    };

    const connectWS = () => {
      if (closedByCleanup) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (closedByCleanup) {
          ws.close();
          return;
        }
        ws.send(JSON.stringify({type: 'join', room: roomCode}));
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = msg.type as string;

        if (type === 'room-full') {
          if (mountedRef.current) setConnectionState('room_full');
          return;
        }

        if (type === 'joined') {
          const existing = Array.isArray(msg.existingPeers) ? (msg.existingPeers as string[]) : [];
          if (existing.length === 0) {
            if (mountedRef.current) setConnectionState('waiting');
          } else {
            const targetId = existing[0];
            const pc = createPeerConnection(targetId);
            broadcastMediaState();
            try {
              const offer = await pc.createOffer({offerToReceiveAudio: true, offerToReceiveVideo: true});
              await pc.setLocalDescription(offer);
              sendSignal({type: 'signal', to: targetId, data: {sdp: pc.localDescription}});
            } catch (err) {
              console.error('Offer error:', err);
            }
          }
          return;
        }

        if (type === 'peer-joined') {
          const newPeerId = msg.peerId as string;
          if (newPeerId) {
            createPeerConnection(newPeerId);
            broadcastMediaState();
            if (mountedRef.current) setConnectionState('connecting');
          }
          return;
        }

        if (type === 'peer-left') {
          closePeerConnection();
          if (mountedRef.current) {
            setRemoteMediaState({audioEnabled: true, videoEnabled: true, screenSharing: false});
            setConnectionState('waiting');
          }
          return;
        }

        if (type === 'media-state') {
          if (mountedRef.current) {
            setRemoteMediaState({
              audioEnabled: Boolean(msg.audioEnabled),
              videoEnabled: Boolean(msg.videoEnabled),
              screenSharing: Boolean(msg.screenSharing),
            });
          }
          return;
        }

        if (type === 'signal') {
          const from = msg.from as string;
          const data = msg.data as {sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit};
          if (!data || !from) return;

          let pc = pcRef.current;
          if (!pc || remotePeerIdRef.current !== from) {
            pc = createPeerConnection(from);
          }

          try {
            if (data.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
              // Flush any queued ICE candidates
              for (const cand of pendingCandidatesRef.current) {
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(cand));
                } catch {
                  // ignore stale candidate
                }
              }
              pendingCandidatesRef.current = [];

              if (data.sdp.type === 'offer') {
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                sendSignal({type: 'signal', to: from, data: {sdp: pc.localDescription}});
                broadcastMediaState();
              }
            } else if (data.candidate) {
              if (pc.remoteDescription && pc.remoteDescription.type) {
                await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
              } else {
                pendingCandidatesRef.current.push(data.candidate);
              }
            }
          } catch (err) {
            console.error('Signal error:', err);
          }
        }
      };

      ws.onclose = () => {
        if (closedByCleanup) return;
        if (mountedRef.current) {
          setConnectionState((prev) => (prev === 'room_full' ? prev : 'reconnecting'));
        }
        reconnectTimerRef.current = window.setTimeout(connectWS, 1800);
      };
    };

    void (async () => {
      activeStream = await initLocalMedia();
      if (closedByCleanup) {
        activeStream?.getTracks().forEach((t) => t.stop());
        return;
      }
      if (activeStream) {
        localStreamRef.current = activeStream;
        cameraTrackRef.current = activeStream.getVideoTracks()[0] ?? null;
        setLocalStream(activeStream);
      }
      connectWS();
    })();

    return () => {
      closedByCleanup = true;
      mountedRef.current = false;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({type: 'leave'}));
        }
        wsRef.current.close();
        wsRef.current = null;
      }
      closePeerConnection();
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      cameraTrackRef.current = null;
    };
  }, [roomCode, createPeerConnection, closePeerConnection, sendSignal, broadcastMediaState]);

  const toggleAudio = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const tracks = stream.getAudioTracks();
    if (tracks.length === 0) return;
    const next = !audioEnabledRef.current;
    tracks.forEach((t) => {
      t.enabled = next;
    });
    audioEnabledRef.current = next;
    setIsAudioEnabled(next);
    broadcastMediaState();
  }, [broadcastMediaState]);

  const toggleVideo = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const tracks = stream.getVideoTracks();
    if (tracks.length === 0) return;
    const next = !videoEnabledRef.current;
    tracks.forEach((t) => {
      t.enabled = next;
    });
    videoEnabledRef.current = next;
    setIsVideoEnabled(next);
    broadcastMediaState();
  }, [broadcastMediaState]);

  const flipCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || isScreenSharing) return;
    const nextMode: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: {ideal: nextMode}, width: {ideal: 1280}, height: {ideal: 720}},
        audio: false,
      });
      const newTrack = nextStream.getVideoTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = videoEnabledRef.current;

      const stream = localStreamRef.current;
      if (stream) {
        stream.getVideoTracks().forEach((t) => {
          stream.removeTrack(t);
          t.stop();
        });
        stream.addTrack(newTrack);
        setLocalStream(new MediaStream(stream.getTracks()));
      } else {
        localStreamRef.current = new MediaStream([newTrack]);
        setLocalStream(localStreamRef.current);
      }

      cameraTrackRef.current = newTrack;
      const pc = pcRef.current;
      if (pc) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newTrack);
        }
      }
      setFacingMode(nextMode);
      setHasCamera(true);
    } catch {
      setMediaNotice('Only one camera is available on this device.');
    }
  }, [facingMode, isScreenSharing]);

  const stopScreenShare = useCallback(async () => {
    const screen = screenStreamRef.current;
    if (screen) {
      screen.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    screenSharingRef.current = false;
    setIsScreenSharing(false);

    const camTrack = cameraTrackRef.current;
    const pc = pcRef.current;
    if (camTrack) {
      camTrack.enabled = videoEnabledRef.current;
      if (pc) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(camTrack);
        }
      }
      if (localStreamRef.current) {
        const s = new MediaStream([
          ...localStreamRef.current.getAudioTracks(),
          camTrack,
        ]);
        localStreamRef.current = s;
        setLocalStream(s);
      }
    }
    broadcastMediaState();
  }, [broadcastMediaState]);

  const toggleScreenShare = useCallback(async () => {
    if (isScreenSharing) {
      await stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaNotice('Screen sharing is not supported on this device or browser.');
      return;
    }
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({video: true, audio: false});
      const screenTrack = screen.getVideoTracks()[0];
      if (!screenTrack) return;

      screenStreamRef.current = screen;
      screenSharingRef.current = true;
      setIsScreenSharing(true);

      const pc = pcRef.current;
      if (pc) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(screenTrack);
        }
      }

      if (localStreamRef.current) {
        const combined = new MediaStream([
          ...localStreamRef.current.getAudioTracks(),
          screenTrack,
        ]);
        setLocalStream(combined);
      } else {
        setLocalStream(new MediaStream([screenTrack]));
      }

      screenTrack.onended = () => {
        void stopScreenShare();
      };
      broadcastMediaState();
    } catch {
      // User cancelled share picker
    }
  }, [isScreenSharing, stopScreenShare, broadcastMediaState]);

  const dismissNotice = useCallback(() => setMediaNotice(null), []);

  return {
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
    toggleAudio,
    toggleVideo,
    flipCamera,
    toggleScreenShare,
    dismissNotice,
  };
}
