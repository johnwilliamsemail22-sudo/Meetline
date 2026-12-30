import {useCallback, useEffect, useRef, useState} from 'react';
import Peer, {type DataConnection, type MediaConnection} from 'peerjs';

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
    {urls: 'stun:stun2.l.google.com:19302'},
    {urls: 'stun:stun.cloudflare.com:3478'},
  ],
};

function createEmptyReceiveStream(): MediaStream {
  try {
    const ctx = new AudioContext();
    const dst = ctx.createMediaStreamDestination();
    dst.stream.getAudioTracks().forEach((t) => {
      t.enabled = false;
    });
    return dst.stream;
  } catch {
    return new MediaStream();
  }
}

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
  const peerRef = useRef<Peer | null>(null);
  const mediaConnRef = useRef<MediaConnection | null>(null);
  const dataConnRef = useRef<DataConnection | null>(null);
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
  const wsFallbackTimerRef = useRef<number | null>(null);

  const sendSignal = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const broadcastMediaState = useCallback(() => {
    const statePayload = {
      type: 'media-state',
      audioEnabled: audioEnabledRef.current,
      videoEnabled: videoEnabledRef.current,
      screenSharing: screenSharingRef.current,
    };
    sendSignal(statePayload);
    const dc = dataConnRef.current;
    if (dc && dc.open) {
      dc.send(statePayload);
    }
  }, [sendSignal]);

  const closePeerConnection = useCallback(() => {
    if (mediaConnRef.current) {
      mediaConnRef.current.close();
      mediaConnRef.current = null;
    }
    if (dataConnRef.current) {
      dataConnRef.current.close();
      dataConnRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      try {
        pcRef.current.close();
      } catch {
        // ignore if already closed by PeerJS
      }
      pcRef.current = null;
    }
    remotePeerIdRef.current = null;
    pendingCandidatesRef.current = [];
    if (mountedRef.current) {
      setRemoteStream(null);
    }
  }, []);

  const createWSPeerConnection = useCallback(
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

  // Call timer runs while room is active
  useEffect(() => {
    if (!roomCode) return;
    setCallSeconds(0);
    const id = window.setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [roomCode]);

  // Acquire local media & connect signaling (WebSocket first, auto-fallback to PeerJS on Vercel/serverless)
  useEffect(() => {
    if (!roomCode) return;
    mountedRef.current = true;
    let activeStream: MediaStream | null = null;
    let closedByCleanup = false;
    let usingPeerJS = false;
    const normalizedCode = roomCode.toLowerCase().replace(/[^a-z0-9]/g, '');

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
        return await navigator.mediaDevices.getUserMedia({
          video: {facingMode: 'user', width: {ideal: 1280}, height: {ideal: 720}},
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: false,
          },
        });
      } catch {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: false,
            },
            video: false,
          });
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

    const wireDataConnection = (conn: DataConnection) => {
      dataConnRef.current = conn;
      conn.on('open', () => {
        broadcastMediaState();
      });
      conn.on('data', (raw) => {
        if (!raw || typeof raw !== 'object') return;
        const msg = raw as Record<string, unknown>;
        if (msg.type === 'media-state' && mountedRef.current) {
          setRemoteMediaState({
            audioEnabled: Boolean(msg.audioEnabled),
            videoEnabled: Boolean(msg.videoEnabled),
            screenSharing: Boolean(msg.screenSharing),
          });
        } else if (msg.type === 'leave' && mountedRef.current) {
          closePeerConnection();
          setRemoteMediaState({audioEnabled: true, videoEnabled: true, screenSharing: false});
          setConnectionState('waiting');
        }
      });
      conn.on('close', () => {
        if (dataConnRef.current === conn) dataConnRef.current = null;
      });
    };

    const wireMediaConnection = (conn: MediaConnection) => {
      mediaConnRef.current = conn;
      pcRef.current = conn.peerConnection ?? null;

      conn.on('stream', (incomingStream) => {
        if (mountedRef.current) {
          pcRef.current = conn.peerConnection ?? pcRef.current;
          // Only attach local audio if sender is missing or dead to avoid resetting live audio
          const localAudio = localStreamRef.current?.getAudioTracks()[0];
          if (localAudio && localAudio.readyState === 'live' && conn.peerConnection) {
            localAudio.enabled = audioEnabledRef.current;
            const audioSender = conn.peerConnection
              .getSenders()
              .find((s) => s.track?.kind === 'audio');
            if (audioSender && (!audioSender.track || audioSender.track.readyState !== 'live')) {
              void audioSender.replaceTrack(localAudio).catch(() => {});
            }
          }
          setRemoteStream(incomingStream);
          setConnectionState('connected');
          broadcastMediaState();
        }
      });

      conn.on('close', () => {
        if (!mountedRef.current || closedByCleanup) return;
        if (mediaConnRef.current === conn) {
          mediaConnRef.current = null;
          pcRef.current = null;
          setRemoteStream(null);
          setRemoteMediaState({audioEnabled: true, videoEnabled: true, screenSharing: false});
          setConnectionState('waiting');
        }
      });

      conn.on('error', () => {
        if (mountedRef.current && !closedByCleanup) {
          setConnectionState('reconnecting');
        }
      });
    };

    const startPeerJSSignaling = (slot: 'a' | 'b') => {
      if (closedByCleanup) return;
      usingPeerJS = true;

      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      if (peerRef.current) {
        peerRef.current.destroy();
        peerRef.current = null;
      }

      const myId = `ml-${normalizedCode}-${slot}`;
      const peer = new Peer(myId, {
        config: RTC_CONFIG,
        debug: 0,
      });
      peerRef.current = peer;

      peer.on('open', () => {
        if (closedByCleanup) return;
        if (slot === 'a') {
          if (mountedRef.current) setConnectionState('waiting');
        } else {
          const targetId = `ml-${normalizedCode}-a`;
          if (mountedRef.current) setConnectionState('connecting');
          const outgoingStream = localStreamRef.current ?? createEmptyReceiveStream();
          const dataConn = peer.connect(targetId, {reliable: true});
          wireDataConnection(dataConn);
          const mediaConn = peer.call(targetId, outgoingStream);
          if (mediaConn) {
            wireMediaConnection(mediaConn);
          }
        }
      });

      peer.on('connection', (conn) => {
        if (closedByCleanup) return;
        wireDataConnection(conn);
      });

      peer.on('call', (incomingCall) => {
        if (closedByCleanup) return;
        const answerStream = localStreamRef.current ?? createEmptyReceiveStream();
        incomingCall.answer(answerStream);
        wireMediaConnection(incomingCall);
      });

      peer.on('error', (err) => {
        if (closedByCleanup) return;
        if (err.type === 'unavailable-id') {
          peer.destroy();
          peerRef.current = null;
          if (slot === 'a') {
            startPeerJSSignaling('b');
          } else if (mountedRef.current) {
            setConnectionState('room_full');
          }
          return;
        }
        if (err.type === 'peer-unavailable' && slot === 'b') {
          // Slot A disconnected during join; become Slot A and wait cleanly
          peer.destroy();
          peerRef.current = null;
          startPeerJSSignaling('a');
          return;
        }
        if (mountedRef.current) {
          setConnectionState((prev) => (prev === 'connected' ? 'reconnecting' : prev));
        }
      });

      peer.on('disconnected', () => {
        if (!closedByCleanup && !peer.destroyed) {
          try {
            peer.reconnect();
          } catch {
            // ignore
          }
        }
      });
    };

    const connectWS = () => {
      if (closedByCleanup || usingPeerJS) return;

      const customWsUrl = import.meta.env.VITE_SIGNALING_WS_URL as string | undefined;
      const isVercelHost = /\.vercel\.app$/i.test(window.location.hostname);

      // On Vercel deployments without a custom WebSocket URL, go straight to serverless PeerJS signaling
      if (isVercelHost && !customWsUrl) {
        startPeerJSSignaling('a');
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = customWsUrl?.trim() || `${protocol}//${window.location.host}/ws`;
      let wsOpened = false;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      // If /ws doesn't open quickly (e.g. custom domain hosted on Vercel), fall back to PeerJS automatically
      wsFallbackTimerRef.current = window.setTimeout(() => {
        if (!wsOpened && !closedByCleanup && !usingPeerJS) {
          startPeerJSSignaling('a');
        }
      }, 2500);

      ws.onopen = () => {
        wsOpened = true;
        if (wsFallbackTimerRef.current) {
          window.clearTimeout(wsFallbackTimerRef.current);
          wsFallbackTimerRef.current = null;
        }
        if (closedByCleanup) {
          ws.close();
          return;
        }
        ws.send(JSON.stringify({type: 'join', room: normalizedCode}));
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
            const pc = createWSPeerConnection(targetId);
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
            createWSPeerConnection(newPeerId);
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
            pc = createWSPeerConnection(from);
          }

          try {
            if (data.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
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

      ws.onerror = () => {
        if (!wsOpened && !closedByCleanup && !usingPeerJS && !customWsUrl) {
          startPeerJSSignaling('a');
        }
      };

      ws.onclose = () => {
        if (closedByCleanup || usingPeerJS) return;
        if (!wsOpened && !customWsUrl) {
          startPeerJSSignaling('a');
          return;
        }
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
        activeStream.getAudioTracks().forEach((track) => {
          track.enabled = audioEnabledRef.current;
          track.onended = () => {
            if (closedByCleanup || !mountedRef.current) return;
            // Attempt automatic mic recovery if the OS or another tab ended the track
            void navigator.mediaDevices
              ?.getUserMedia({
                audio: {
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: false,
                },
                video: false,
              })
              .then((fresh) => {
                const newAudio = fresh.getAudioTracks()[0];
                if (!newAudio || closedByCleanup || !mountedRef.current) {
                  fresh.getTracks().forEach((t) => t.stop());
                  return;
                }
                newAudio.enabled = audioEnabledRef.current;
                const current = localStreamRef.current;
                if (current) {
                  current.getAudioTracks().forEach((t) => {
                    t.onended = null;
                    current.removeTrack(t);
                    t.stop();
                  });
                  current.addTrack(newAudio);
                  setLocalStream(new MediaStream(current.getTracks()));
                }
                const pc = mediaConnRef.current?.peerConnection ?? pcRef.current;
                const sender = pc?.getSenders().find((s) => s.track?.kind === 'audio');
                if (sender) {
                  void sender.replaceTrack(newAudio).catch(() => {});
                }
              })
              .catch(() => {
                if (mountedRef.current) {
                  setHasMic(false);
                  setIsAudioEnabled(false);
                  audioEnabledRef.current = false;
                  setMediaNotice('Microphone disconnected. Check your mic permissions or headset.');
                }
              });
          };
        });
        localStreamRef.current = activeStream;
        cameraTrackRef.current = activeStream.getVideoTracks()[0] ?? null;
        setLocalStream(activeStream);
      }
      connectWS();
    })();

    return () => {
      closedByCleanup = true;
      mountedRef.current = false;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsFallbackTimerRef.current) window.clearTimeout(wsFallbackTimerRef.current);
      if (dataConnRef.current?.open) {
        try {
          dataConnRef.current.send({type: 'leave'});
        } catch {
          // ignore
        }
      }
      if (wsRef.current) {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({type: 'leave'}));
        }
        wsRef.current.close();
        wsRef.current = null;
      }
      closePeerConnection();
      if (peerRef.current) {
        peerRef.current.destroy();
        peerRef.current = null;
      }
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      cameraTrackRef.current = null;
    };
  }, [roomCode, createWSPeerConnection, closePeerConnection, sendSignal, broadcastMediaState]);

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
      const pc = mediaConnRef.current?.peerConnection ?? pcRef.current;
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
    const pc = mediaConnRef.current?.peerConnection ?? pcRef.current;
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

      const pc = mediaConnRef.current?.peerConnection ?? pcRef.current;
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
