import { useCallback, useEffect, useRef, useState } from 'react';
import { apiUrl } from '../config/api';

export type MediaPermissionState = 'idle' | 'requesting' | 'granted' | 'denied' | 'unavailable';
export type WebRtcConnectionState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'closed';

interface UseWebRTCOptions {
  enabled: boolean;
  roomId: string | null;
  isInitiator: boolean;
  sendSignal: (payload: Record<string, unknown>) => boolean;
}

export function useWebRTC({
  enabled,
  roomId,
  isInitiator,
  sendSignal,
}: UseWebRTCOptions) {
  const [permissionState, setPermissionState] = useState<MediaPermissionState>('idle');
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [micGranted, setMicGranted] = useState(false);
  const [camGranted, setCamGranted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [rtcState, setRtcState] = useState<WebRtcConnectionState>('idle');
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const activeRoomRef = useRef<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
        'stun:stun3.l.google.com:19302',
        'stun:stun4.l.google.com:19302',
      ],
    },
  ]);

  // Fetch STUN/TURN config from server
  useEffect(() => {
    fetch(apiUrl('/api/ice-servers'), { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.iceServers && Array.isArray(data.iceServers)) {
          iceServersRef.current = data.iceServers;
        }
      })
      .catch(() => {});
  }, []);

  // Real-time microphone level meter
  useEffect(() => {
    if (!localStream || !micEnabled || localStream.getAudioTracks().length === 0) {
      setMicLevel(0);
      return;
    }

    let cancelled = false;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(localStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (cancelled) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
        meterRafRef.current = window.requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setMicLevel(0);
    }

    return () => {
      cancelled = true;
      if (meterRafRef.current) window.cancelAnimationFrame(meterRafRef.current);
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [localStream, micEnabled]);

  const requestMedia = useCallback(async (): Promise<MediaStream | null> => {
    if (localStreamRef.current) {
      return localStreamRef.current;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPermissionState('unavailable');
      setPermissionError('Your browser does not support camera and microphone access.');
      return null;
    }

    setPermissionState('requesting');
    setPermissionError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      setPermissionState('granted');
      setMicGranted(stream.getAudioTracks().length > 0);
      setCamGranted(stream.getVideoTracks().length > 0);
      setMicEnabled(true);
      setCamEnabled(stream.getVideoTracks().length > 0);
      return stream;
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          localStreamRef.current = audioOnly;
          setLocalStream(audioOnly);
          setPermissionState('granted');
          setMicGranted(true);
          setCamGranted(false);
          setMicEnabled(true);
          setCamEnabled(false);
          setPermissionError('Microphone access granted, but no camera was detected.');
          return audioOnly;
        } catch {
          // Fall through
        }
      }

      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setPermissionState('denied');
        setPermissionError(
          'Microphone and camera access were denied. Please allow permissions in your browser address bar and try again.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setPermissionState('unavailable');
        setPermissionError(
          'No microphone or camera was detected on this device. Connect audio/video hardware or use Text Chat.'
        );
      } else {
        setPermissionState('unavailable');
        setPermissionError(
          'Your microphone or camera is currently busy in another app. Close other apps and retry.'
        );
      }
      return null;
    }
  }, []);

  const stopLocalMedia = useCallback(() => {
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
      setLocalStream(null);
    }
  }, []);

  const destroyPeerConnection = useCallback(() => {
    activeRoomRef.current = null;
    pendingIceRef.current = [];
    pendingOfferRef.current = null;
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    setRemoteStream((prev) => {
      if (prev) {
        prev.getTracks().forEach((t) => t.stop());
      }
      return null;
    });
    setRtcState('idle');
  }, []);

  useEffect(() => {
    if (enabled) {
      requestMedia();
    } else {
      destroyPeerConnection();
      stopLocalMedia();
    }
  }, [enabled, requestMedia, destroyPeerConnection, stopLocalMedia]);

  const applyOfferAndAnswer = useCallback(
    async (pc: RTCPeerConnection, sdp: RTCSessionDescriptionInit) => {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        for (const cand of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        }
        pendingIceRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal({
          type: 'webrtc:answer',
          payload: pc.localDescription,
        });
      } catch {
        setRtcState('failed');
      }
    },
    [sendSignal]
  );

  // Race-free WebRTC setup per matched room
  useEffect(() => {
    if (!enabled || !roomId) {
      destroyPeerConnection();
      return;
    }

    let cancelled = false;
    activeRoomRef.current = roomId;

    (async () => {
      const stream = await requestMedia();
      if (cancelled || activeRoomRef.current !== roomId) return;

      // Close any stale pc from an older room only
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 8,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });
      pcRef.current = pc;
      setRtcState('connecting');

      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      }

      const inboundTracks = new Map<string, MediaStreamTrack>();
      pc.ontrack = (event) => {
        const tracks = event.streams[0]?.getTracks() || [event.track];
        for (const t of tracks) {
          inboundTracks.set(t.id, t);
        }
        setRemoteStream(new MediaStream(Array.from(inboundTracks.values())));
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal({
            type: 'webrtc:ice-candidate',
            payload: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          setRtcState('connected');
        } else if (state === 'connecting' || state === 'new') {
          setRtcState('connecting');
        } else if (state === 'disconnected') {
          setRtcState('reconnecting');
        } else if (state === 'failed') {
          setRtcState('failed');
          if (isInitiator) {
            pc.restartIce();
          }
        } else if (state === 'closed') {
          setRtcState('closed');
        }
      };

      if (isInitiator) {
        try {
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: true,
          });
          await pc.setLocalDescription(offer);
          sendSignal({
            type: 'webrtc:offer',
            payload: pc.localDescription,
          });
        } catch {
          setRtcState('failed');
        }
      } else {
        // If offer already arrived while local stream was warming up, answer immediately
        if (pendingOfferRef.current) {
          const buffered = pendingOfferRef.current;
          pendingOfferRef.current = null;
          await applyOfferAndAnswer(pc, buffered);
        } else {
          // Signal initiator that our PeerConnection is ready to receive offer immediately
          sendSignal({ type: 'webrtc:ready' });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, roomId, isInitiator, requestMedia, destroyPeerConnection, sendSignal, applyOfferAndAnswer]);

  const handlePeerReady = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !isInitiator) return;
    if (
      pc.localDescription &&
      !pc.remoteDescription &&
      (pc.signalingState === 'have-local-offer' || pc.signalingState === 'stable')
    ) {
      // Re-send local offer cleanly in case peer was still initializing when first offer fired
      sendSignal({
        type: 'webrtc:offer',
        payload: pc.localDescription,
      });
    }
  }, [isInitiator, sendSignal]);

  const handleOffer = useCallback(
    async (sdp: RTCSessionDescriptionInit) => {
      const pc = pcRef.current;
      if (!pc) {
        // Buffer offer until room PeerConnection finishes creating (prevents race condition!)
        pendingOfferRef.current = sdp;
        return;
      }
      await applyOfferAndAnswer(pc, sdp);
    },
    [applyOfferAndAnswer]
  );

  const handleAnswer = useCallback(async (sdp: RTCSessionDescriptionInit) => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState !== 'have-local-offer') return;
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      for (const cand of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      }
      pendingIceRef.current = [];
    } catch {
      setRtcState('failed');
    }
  }, []);

  const handleIceCandidate = useCallback(async (candidate: RTCIceCandidateInit) => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) {
      pendingIceRef.current.push(candidate);
      return;
    }
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore stale ICE candidate
    }
  }, []);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    for (const track of stream.getAudioTracks()) {
      track.enabled = next;
    }
    setMicEnabled(next);
  }, [micEnabled]);

  const toggleCam = useCallback(async () => {
    const stream = localStreamRef.current;
    if (!stream) {
      await requestMedia();
      return;
    }

    const next = !camEnabled;
    if (!next) {
      for (const track of stream.getVideoTracks()) {
        track.enabled = false;
      }
      setCamEnabled(false);
      return;
    }

    const liveVideoTracks = stream.getVideoTracks().filter((t) => t.readyState === 'live');
    if (liveVideoTracks.length > 0) {
      for (const track of liveVideoTracks) {
        track.enabled = true;
      }
      setCamEnabled(true);
      return;
    }

    // Re-acquire camera track if previous track ended or wasn't present
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
      });
      const newVideoTrack = camStream.getVideoTracks()[0];
      if (newVideoTrack) {
        const updatedStream = new MediaStream([
          ...stream.getAudioTracks(),
          newVideoTrack,
        ]);
        localStreamRef.current = updatedStream;
        setLocalStream(updatedStream);
        setCamGranted(true);
        setCamEnabled(true);

        const pc = pcRef.current;
        if (pc) {
          const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (videoSender) {
            await videoSender.replaceTrack(newVideoTrack);
          } else {
            pc.addTrack(newVideoTrack, updatedStream);
          }
        }
      }
    } catch {
      setPermissionError('Unable to re-open camera. Please check browser camera permissions.');
    }
  }, [camEnabled, requestMedia]);

  return {
    permissionState,
    permissionError,
    micGranted,
    camGranted,
    micLevel,
    rtcState,
    micEnabled,
    camEnabled,
    localStream,
    remoteStream,
    requestMedia,
    stopLocalMedia,
    toggleMic,
    toggleCam,
    handlePeerReady,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    destroyPeerConnection,
  };
}
