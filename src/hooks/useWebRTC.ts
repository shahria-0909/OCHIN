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
export type WebRtcPhase = 'idle' | 'media' | 'signaling' | 'ice' | 'connected' | 'failed';

interface UseWebRTCOptions {
  enabled: boolean;
  roomId: string | null;
  isInitiator: boolean;
  sendSignal: (payload: Record<string, unknown>) => boolean;
}

function serializeSdp(desc: RTCSessionDescription | RTCSessionDescriptionInit | null): RTCSessionDescriptionInit | null {
  if (!desc || !desc.type || !desc.sdp) return null;
  return { type: desc.type, sdp: desc.sdp };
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
  const [connectionPhase, setConnectionPhase] = useState<WebRtcPhase>('idle');
  const [connectionSlow, setConnectionSlow] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [remoteTrackVersion, setRemoteTrackVersion] = useState(0);
  const [hasTurnServer, setHasTurnServer] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const activeRoomRef = useRef<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const inFlightMediaRef = useRef<Promise<MediaStream | null> | null>(null);
  const micEnabledRef = useRef(true);
  const camEnabledRef = useRef(true);
  const isInitiatorRef = useRef(isInitiator);
  const sendSignalRef = useRef(sendSignal);

  const pendingIceRef = useRef<Array<{ roomId: string; candidate: RTCIceCandidateInit }>>([]);
  const pendingOfferRef = useRef<{ roomId: string; sdp: RTCSessionDescriptionInit } | null>(null);
  const offerQueueRef = useRef<Promise<void>>(Promise.resolve());
  const remoteConnectedRef = useRef(false);
  const remoteHasVideoRef = useRef(false);
  const watchdogTimersRef = useRef<number[]>([]);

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
        'stun:stun.cloudflare.com:3478',
      ],
    },
  ]);
  const iceServersPromiseRef = useRef<Promise<void> | null>(null);

  micEnabledRef.current = micEnabled;
  camEnabledRef.current = camEnabled;
  isInitiatorRef.current = isInitiator;
  sendSignalRef.current = sendSignal;

  // Fetch STUN/TURN config from server
  useEffect(() => {
    const req = fetch(apiUrl('/api/ice-servers'), { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.iceServers && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers;
        }
        if (typeof data?.hasTurnServer === 'boolean') {
          setHasTurnServer(data.hasTurnServer);
        }
      })
      .catch(() => {});
    iceServersPromiseRef.current = req;
  }, []);

  const clearWatchdogs = useCallback(() => {
    for (const id of watchdogTimersRef.current) {
      window.clearTimeout(id);
    }
    watchdogTimersRef.current = [];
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

  // Deduplicated media request — prevents concurrent getUserMedia calls from locking the camera
  const requestMedia = useCallback(async (): Promise<MediaStream | null> => {
    const existing = localStreamRef.current;
    if (existing) {
      const hasLiveTrack = existing.getTracks().some((t) => t.readyState === 'live');
      if (hasLiveTrack) {
        return existing;
      }
      // All tracks died externally (e.g. OS revoked camera / sleep resume); clean up and re-acquire
      for (const t of existing.getTracks()) {
        t.stop();
      }
      localStreamRef.current = null;
      setLocalStream(null);
    }

    if (inFlightMediaRef.current) {
      return inFlightMediaRef.current;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPermissionState('unavailable');
      setPermissionError('Your browser does not support camera and microphone access.');
      return null;
    }

    const promise = (async (): Promise<MediaStream | null> => {
      setPermissionState('requesting');
      setPermissionError(null);

      const finalizeStream = (stream: MediaStream) => {
        const hasAudio = stream.getAudioTracks().length > 0;
        const hasVideo = stream.getVideoTracks().length > 0;
        // Preserve user's explicit mute/cam-off preferences on re-acquire
        for (const t of stream.getAudioTracks()) {
          t.enabled = micEnabledRef.current;
        }
        for (const t of stream.getVideoTracks()) {
          t.enabled = camEnabledRef.current;
        }
        localStreamRef.current = stream;
        setLocalStream(stream);
        setPermissionState('granted');
        setMicGranted(hasAudio);
        setCamGranted(hasVideo);
        if (!hasVideo) {
          setCamEnabled(false);
        }
        return stream;
      };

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
        return finalizeStream(stream);
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';

        // Some mobile/desktop cameras reject 720p/facingMode constraints with OverconstrainedError.
        // Retry with flexible constraints before falling back to audio-only.
        if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError' || name === 'TypeError') {
          try {
            const basicStream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: true,
            });
            return finalizeStream(basicStream);
          } catch {
            // Fall through to audio-only check
          }
        }

        if (
          name === 'NotFoundError' ||
          name === 'DevicesNotFoundError' ||
          name === 'OverconstrainedError' ||
          name === 'NotReadableError'
        ) {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            });
            setPermissionError(
              name === 'NotReadableError'
                ? 'Camera is busy in another app, so you joined with audio only. Close other apps and click Cam On to retry.'
                : 'Microphone access granted, but no camera was detected.'
            );
            return finalizeStream(audioOnly);
          } catch {
            // Fall through to permission error message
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
      } finally {
        inFlightMediaRef.current = null;
      }
    })();

    inFlightMediaRef.current = promise;
    return promise;
  }, []);

  const stopLocalMedia = useCallback(() => {
    inFlightMediaRef.current = null;
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
      setLocalStream(null);
    }
  }, []);

  const destroyPeerConnection = useCallback(() => {
    clearWatchdogs();
    activeRoomRef.current = null;
    pendingIceRef.current = [];
    pendingOfferRef.current = null;
    remoteConnectedRef.current = false;
    remoteHasVideoRef.current = false;
    setRemoteHasVideo(false);
    setConnectionSlow(false);

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteStreamRef.current = null;
    }
    setRemoteStream(null);
    setRtcState('idle');
    setConnectionPhase('idle');
  }, [clearWatchdogs]);

  useEffect(() => {
    if (enabled) {
      void requestMedia();
    } else {
      destroyPeerConnection();
      stopLocalMedia();
    }
  }, [enabled, requestMedia, destroyPeerConnection, stopLocalMedia]);

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription || pendingIceRef.current.length === 0) return;
    const currentRoom = activeRoomRef.current;
    const remaining: Array<{ roomId: string; candidate: RTCIceCandidateInit }> = [];
    const toApply: RTCIceCandidateInit[] = [];
    for (const item of pendingIceRef.current) {
      if (!currentRoom || item.roomId === currentRoom) {
        toApply.push(item.candidate);
      } else {
        remaining.push(item);
      }
    }
    pendingIceRef.current = remaining;
    for (const cand of toApply) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore stale or duplicate candidate
      }
    }
  }, []);

  const sendOffer = useCallback(async (pc: RTCPeerConnection, iceRestart = false) => {
    if (pc.signalingState === 'closed') return;
    try {
      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      await pc.setLocalDescription(offer);
      const serialized = serializeSdp(pc.localDescription);
      if (serialized) {
        sendSignalRef.current({
          type: 'webrtc:offer',
          payload: serialized,
        });
      }
    } catch {
      setRtcState('failed');
    }
  }, []);

  const applyOfferAndAnswer = useCallback(
    async (pc: RTCPeerConnection, sdp: RTCSessionDescriptionInit) => {
      if (pc.signalingState === 'closed') return;
      const incoming = serializeSdp(sdp);
      if (!incoming) return;

      // Ignore exact duplicate offer that was already applied (prevents InvalidStateError from re-send)
      if (pc.remoteDescription?.sdp && pc.remoteDescription.sdp === incoming.sdp) {
        // If we already created an answer for this offer, re-send it safely in case initiator missed it
        if (pc.signalingState === 'stable' && pc.localDescription?.type === 'answer') {
          const existingAnswer = serializeSdp(pc.localDescription);
          if (existingAnswer) {
            sendSignalRef.current({
              type: 'webrtc:answer',
              payload: existingAnswer,
            });
          }
        }
        return;
      }

      // Only accept remote offer when stable (initial or ICE restart) or rolling back our own local offer
      if (pc.signalingState !== 'stable' && pc.signalingState !== 'have-local-offer') {
        return;
      }

      try {
        await pc.setRemoteDescription(new RTCSessionDescription(incoming));
        setConnectionPhase('ice');
        await flushPendingIce(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        const serializedAnswer = serializeSdp(pc.localDescription);
        if (serializedAnswer) {
          sendSignalRef.current({
            type: 'webrtc:answer',
            payload: serializedAnswer,
          });
        }
      } catch {
        // Wait for watchdog / retry instead of leaving peer permanently dead
        setConnectionSlow(true);
      }
    },
    [flushPendingIce]
  );

  // Race-free WebRTC setup per matched room
  useEffect(() => {
    if (!enabled || !roomId) {
      destroyPeerConnection();
      return;
    }

    let cancelled = false;
    activeRoomRef.current = roomId;
    // Keep any offer or ICE candidates already buffered for this exact roomId
    // (on fast WS / HTTP polls, signaling can arrive on the same tick as match:found).
    pendingIceRef.current = pendingIceRef.current.filter((item) => item.roomId === roomId);
    if (pendingOfferRef.current && pendingOfferRef.current.roomId !== roomId) {
      pendingOfferRef.current = null;
    }
    remoteConnectedRef.current = false;
    remoteHasVideoRef.current = false;
    setRemoteHasVideo(false);
    setConnectionSlow(false);
    setConnectionPhase('media');
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteStreamRef.current = null;
    }
    setRemoteStream(null);

    const scheduleWatchdogs = (pc: RTCPeerConnection) => {
      clearWatchdogs();

      // 4.5s check: nudge signaling if peer missed the first offer/ready
      const t1 = window.setTimeout(() => {
        if (cancelled || activeRoomRef.current !== roomId || pc.signalingState === 'closed') return;
        if (remoteConnectedRef.current && remoteHasVideoRef.current) return;

        if (isInitiatorRef.current) {
          if (!pc.remoteDescription && pc.localDescription) {
            const serialized = serializeSdp(pc.localDescription);
            if (serialized) {
              sendSignalRef.current({ type: 'webrtc:offer', payload: serialized });
            }
          } else if (pc.connectionState !== 'connected' && pc.iceConnectionState !== 'connected') {
            void sendOffer(pc, true);
          }
        } else {
          if (!pc.remoteDescription) {
            sendSignalRef.current({ type: 'webrtc:ready' });
          } else if (pc.localDescription?.type === 'answer') {
            const serialized = serializeSdp(pc.localDescription);
            if (serialized) {
              sendSignalRef.current({ type: 'webrtc:answer', payload: serialized });
            }
          }
        }
      }, 4500);

      // 9.5s check: perform ICE restart and show Retry button if still stalled
      const t2 = window.setTimeout(() => {
        if (cancelled || activeRoomRef.current !== roomId || pc.signalingState === 'closed') return;
        if (remoteConnectedRef.current && remoteHasVideoRef.current) return;
        setConnectionSlow(true);
        if (isInitiatorRef.current && pc.connectionState !== 'connected' && pc.iceConnectionState !== 'connected') {
          void sendOffer(pc, true);
        } else if (!isInitiatorRef.current && !pc.remoteDescription) {
          sendSignalRef.current({ type: 'webrtc:ready' });
        }
      }, 9500);

      watchdogTimersRef.current = [t1, t2];
    };

    (async () => {
      const stream = await requestMedia();
      if (cancelled || activeRoomRef.current !== roomId) return;

      // Wait briefly for initial STUN/TURN fetch if still in flight
      if (iceServersPromiseRef.current) {
        await Promise.race([
          iceServersPromiseRef.current,
          new Promise<void>((resolve) => window.setTimeout(resolve, 1200)),
        ]);
        if (cancelled || activeRoomRef.current !== roomId) return;
      }

      // Close any stale pc from an older room only
      if (pcRef.current) {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
        pcRef.current = null;
      }

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 8,
      });
      pcRef.current = pc;
      setRtcState('connecting');
      setConnectionPhase('signaling');

      // Attach local tracks if available.
      // Only the initiator pre-adds recvonly transceivers for missing local tracks;
      // on the answerer, setRemoteDescription(offer) creates matching transceivers per Unified Plan.
      const hasLocalAudio = Boolean(stream && stream.getAudioTracks().length > 0);
      const hasLocalVideo = Boolean(stream && stream.getVideoTracks().length > 0);
      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      }
      if (isInitiator) {
        if (!hasLocalAudio) {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        }
        if (!hasLocalVideo) {
          pc.addTransceiver('video', { direction: 'recvonly' });
        }
      }

      // Keep one persistent MediaStream per room so adding a second track never resets <video>.srcObject
      const inboundStream = new MediaStream();
      remoteStreamRef.current = inboundStream;
      pc.ontrack = (event) => {
        if (cancelled || activeRoomRef.current !== roomId) return;
        const tracks = event.streams[0]?.getTracks() || [event.track];
        let added = false;
        let sawVideo = false;
        for (const t of tracks) {
          const alreadyPresent = inboundStream.getTracks().some((existing) => existing.id === t.id);
          if (!alreadyPresent) {
            inboundStream.addTrack(t);
            added = true;
          }
          if (t.kind === 'video') {
            sawVideo = true;
          }
        }
        if (sawVideo) {
          remoteHasVideoRef.current = true;
          setRemoteHasVideo(true);
        }
        setRemoteStream(inboundStream);
        if (added) {
          setRemoteTrackVersion((v) => v + 1);
        }
        if (remoteConnectedRef.current && remoteHasVideoRef.current) {
          setConnectionSlow(false);
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignalRef.current({
            type: 'webrtc:ice-candidate',
            payload: event.candidate.toJSON(),
          });
        }
      };

      const markConnected = () => {
        remoteConnectedRef.current = true;
        setRtcState('connected');
        setConnectionPhase('connected');
        if (remoteHasVideoRef.current) {
          setConnectionSlow(false);
        }
      };

      pc.oniceconnectionstatechange = () => {
        const ice = pc.iceConnectionState;
        if (ice === 'connected' || ice === 'completed') {
          markConnected();
        } else if (ice === 'checking') {
          if (!remoteConnectedRef.current) {
            setConnectionPhase('ice');
          }
        } else if (ice === 'disconnected') {
          setRtcState('reconnecting');
        } else if (ice === 'failed') {
          setRtcState('failed');
          setConnectionPhase('failed');
          setConnectionSlow(true);
          if (isInitiatorRef.current) {
            void sendOffer(pc, true);
          }
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          markConnected();
        } else if (state === 'connecting' || state === 'new') {
          if (!remoteConnectedRef.current) {
            setRtcState('connecting');
          }
        } else if (state === 'disconnected') {
          setRtcState('reconnecting');
        } else if (state === 'failed') {
          setRtcState('failed');
          setConnectionPhase('failed');
          setConnectionSlow(true);
          if (isInitiatorRef.current) {
            void sendOffer(pc, true);
          }
        } else if (state === 'closed') {
          setRtcState('closed');
        }
      };

      if (isInitiator) {
        await sendOffer(pc, false);
      } else {
        if (pendingOfferRef.current && pendingOfferRef.current.roomId === roomId) {
          const buffered = pendingOfferRef.current.sdp;
          pendingOfferRef.current = null;
          await applyOfferAndAnswer(pc, buffered);
        } else {
          sendSignalRef.current({ type: 'webrtc:ready' });
        }
      }

      scheduleWatchdogs(pc);
    })();

    return () => {
      cancelled = true;
      clearWatchdogs();
    };
  }, [enabled, roomId, isInitiator, requestMedia, destroyPeerConnection, applyOfferAndAnswer, sendOffer, clearWatchdogs]);

  const handlePeerReady = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !isInitiatorRef.current || pc.signalingState === 'closed') return;
    if (pc.localDescription && !pc.remoteDescription) {
      const serialized = serializeSdp(pc.localDescription);
      if (serialized) {
        sendSignalRef.current({
          type: 'webrtc:offer',
          payload: serialized,
        });
      }
    } else if (!pc.localDescription && pc.signalingState === 'stable') {
      await sendOffer(pc, false);
    } else if (
      pc.signalingState === 'stable' &&
      pc.connectionState !== 'connected' &&
      pc.iceConnectionState !== 'connected'
    ) {
      await sendOffer(pc, true);
    }
  }, [sendOffer]);

  const handleOffer = useCallback(
    async (sdp: RTCSessionDescriptionInit, signalRoomId?: string) => {
      const targetRoom = signalRoomId || activeRoomRef.current || '';
      const pc = pcRef.current;
      if (!pc) {
        if (targetRoom) {
          pendingOfferRef.current = { roomId: targetRoom, sdp };
        }
        return;
      }
      if (targetRoom && activeRoomRef.current && targetRoom !== activeRoomRef.current) {
        pendingOfferRef.current = { roomId: targetRoom, sdp };
        return;
      }
      offerQueueRef.current = offerQueueRef.current.then(() => applyOfferAndAnswer(pc, sdp));
      await offerQueueRef.current;
    },
    [applyOfferAndAnswer]
  );

  const handleAnswer = useCallback(
    async (sdp: RTCSessionDescriptionInit, signalRoomId?: string) => {
      if (signalRoomId && activeRoomRef.current && signalRoomId !== activeRoomRef.current) return;
      const pc = pcRef.current;
      if (!pc || pc.signalingState !== 'have-local-offer') return;
      const incoming = serializeSdp(sdp);
      if (!incoming) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(incoming));
        setConnectionPhase('ice');
        await flushPendingIce(pc);
      } catch {
        setConnectionSlow(true);
      }
    },
    [flushPendingIce]
  );

  const handleIceCandidate = useCallback(async (candidate: RTCIceCandidateInit, signalRoomId?: string) => {
    if (!candidate || typeof candidate.candidate !== 'string') return;
    const targetRoom = signalRoomId || activeRoomRef.current || '';
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription || (targetRoom && activeRoomRef.current && targetRoom !== activeRoomRef.current)) {
      if (targetRoom) {
        pendingIceRef.current.push({ roomId: targetRoom, candidate });
      }
      return;
    }
    try {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore stale ICE candidate
    }
  }, []);

  const retryConnection = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || pc.signalingState === 'closed') {
      return;
    }
    setConnectionSlow(false);
    setRtcState('connecting');
    if (isInitiatorRef.current) {
      await sendOffer(pc, true);
    } else {
      sendSignalRef.current({ type: 'webrtc:ready' });
    }
  }, [sendOffer]);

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
      let camStream: MediaStream;
      try {
        camStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: 'user',
          },
        });
      } catch {
        camStream = await navigator.mediaDevices.getUserMedia({ video: true });
      }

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
        setPermissionError(null);

        const pc = pcRef.current;
        if (pc && pc.signalingState !== 'closed') {
          const videoTransceiver = pc.getTransceivers().find(
            (tr) => tr.receiver.track?.kind === 'video' || tr.sender.track?.kind === 'video'
          );
          if (videoTransceiver) {
            await videoTransceiver.sender.replaceTrack(newVideoTrack);
            if (videoTransceiver.direction === 'recvonly') {
              videoTransceiver.direction = 'sendrecv';
              if (isInitiatorRef.current) {
                await sendOffer(pc, false);
              }
            }
          } else {
            pc.addTrack(newVideoTrack, updatedStream);
            if (isInitiatorRef.current) {
              await sendOffer(pc, false);
            }
          }
        }
      }
    } catch {
      setPermissionError('Unable to re-open camera. Please check browser camera permissions.');
    }
  }, [camEnabled, requestMedia, sendOffer]);

  return {
    permissionState,
    permissionError,
    micGranted,
    camGranted,
    micLevel,
    rtcState,
    connectionPhase,
    connectionSlow,
    micEnabled,
    camEnabled,
    localStream,
    remoteStream,
    remoteHasVideo,
    remoteTrackVersion,
    hasTurnServer,
    requestMedia,
    stopLocalMedia,
    toggleMic,
    toggleCam,
    retryConnection,
    handlePeerReady,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    destroyPeerConnection,
  };
}
