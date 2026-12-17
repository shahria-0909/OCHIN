import { useCallback, useEffect, useRef, useState } from 'react';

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
  previewActive?: boolean;
  roomId: string | null;
  isInitiator: boolean;
  sendSignal: (payload: Record<string, unknown>) => boolean;
}

export function useWebRTC({
  enabled,
  previewActive = false,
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
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ]);

  // Fetch STUN/TURN config from server
  useEffect(() => {
    fetch('/api/ice-servers')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.iceServers && Array.isArray(data.iceServers)) {
          iceServersRef.current = data.iceServers;
        }
      })
      .catch(() => {});
  }, []);

  // Inspect existing browser permissions on mount without triggering prompts prematurely
  useEffect(() => {
    if (!navigator.permissions?.query) return;
    Promise.all([
      navigator.permissions.query({ name: 'microphone' as PermissionName }).catch(() => null),
      navigator.permissions.query({ name: 'camera' as PermissionName }).catch(() => null),
    ]).then(([micPerm, camPerm]) => {
      if (micPerm?.state === 'granted') setMicGranted(true);
      if (camPerm?.state === 'granted') setCamGranted(true);
      if (micPerm?.state === 'granted' && camPerm?.state === 'granted') {
        setPermissionState('granted');
      } else if (micPerm?.state === 'denied' && camPerm?.state === 'denied') {
        setPermissionState('denied');
      }
    });
  }, []);

  // Real-time microphone level meter for visual mic verification
  useEffect(() => {
    if (!localStream || !micEnabled || localStream.getAudioTracks().length === 0) {
      setMicLevel(0);
      return;
    }

    let cancelled = false;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
      setCamEnabled(true);
      return stream;
    } catch (err) {
      // If full audio+video fails because no camera is attached, try requesting microphone rights alone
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
          // Fall through to error handling below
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
    pendingIceRef.current = [];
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

  // Acquire media when Video mode or landing preview becomes active; release when both are off
  useEffect(() => {
    if (enabled || previewActive) {
      requestMedia();
    } else {
      destroyPeerConnection();
      stopLocalMedia();
    }
  }, [enabled, previewActive, requestMedia, destroyPeerConnection, stopLocalMedia]);

  const createPeerConnection = useCallback(async () => {
    destroyPeerConnection();
    const stream = await requestMedia();

    const pc = new RTCPeerConnection({
      iceServers: iceServersRef.current,
      iceCandidatePoolSize: 4,
    });
    pcRef.current = pc;
    setRtcState('connecting');

    if (stream) {
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }
    }

    const inboundStream = new MediaStream();
    pc.ontrack = (event) => {
      const sourceStream = event.streams[0];
      if (sourceStream) {
        setRemoteStream(sourceStream);
      } else {
        inboundStream.addTrack(event.track);
        setRemoteStream(inboundStream);
      }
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

    return pc;
  }, [destroyPeerConnection, isInitiator, requestMedia, sendSignal]);

  // Automatically start WebRTC handshake when matched in a Video room
  useEffect(() => {
    if (!enabled || !roomId) {
      destroyPeerConnection();
      return;
    }

    let cancelled = false;
    (async () => {
      const pc = await createPeerConnection();
      if (cancelled) return;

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
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, roomId, isInitiator, createPeerConnection, destroyPeerConnection, sendSignal]);

  const handleOffer = useCallback(
    async (sdp: RTCSessionDescriptionInit) => {
      let pc = pcRef.current;
      if (!pc) {
        pc = await createPeerConnection();
      }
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
    [createPeerConnection, sendSignal]
  );

  const handleAnswer = useCallback(async (sdp: RTCSessionDescriptionInit) => {
    const pc = pcRef.current;
    if (!pc) return;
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

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !camEnabled;
    for (const track of stream.getVideoTracks()) {
      track.enabled = next;
    }
    setCamEnabled(next);
  }, [camEnabled]);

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
    toggleCamera,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    destroyPeerConnection,
  };
}
