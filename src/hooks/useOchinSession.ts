import { useCallback, useEffect, useRef, useState } from 'react';
import { apiUrl, buildWsUrl } from '../config/api';
import type {
  ChatMode,
  EphemeralMessage,
  GeoInfo,
  MatchPhase,
  RegionMode,
  ReportCategory,
  RestrictionInfo,
} from '../types/ochin';

interface SignalHandler {
  onPeerReady?: () => void;
  onOffer: (sdp: RTCSessionDescriptionInit, roomId?: string) => void;
  onAnswer: (sdp: RTCSessionDescriptionInit, roomId?: string) => void;
  onIceCandidate: (candidate: RTCIceCandidateInit, roomId?: string) => void;
  onRoomClosed: () => void;
}

export interface WorldwideSuggestion {
  message: string;
  worldwideWaitingCount: number;
}

type TransportMode = 'connecting' | 'ws' | 'http' | 'offline';

function getOrCreateTabId(): string {
  try {
    const existing = window.sessionStorage.getItem('ochinn_tab_id');
    if (existing) return existing;
    const created = crypto.randomUUID();
    window.sessionStorage.setItem('ochinn_tab_id', created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function getStoredDeviceToken(): string | null {
  try {
    return window.localStorage.getItem('ochinn_device_token');
  } catch {
    return null;
  }
}

function storeDeviceToken(token: string): void {
  try {
    window.localStorage.setItem('ochinn_device_token', token);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function useOchinSession(signalHandler?: SignalHandler) {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [wsConnected, setWsConnected] = useState(false);
  const [transport, setTransport] = useState<TransportMode>('connecting');
  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const [geo, setGeo] = useState<GeoInfo | null>(null);
  const [restriction, setRestriction] = useState<RestrictionInfo | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const [activeMode, setActiveMode] = useState<ChatMode | null>(null);
  const [activeRegion, setActiveRegion] = useState<RegionMode>('bangladesh');
  const [matchPhase, setMatchPhase] = useState<MatchPhase>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [worldwideSuggestion, setWorldwideSuggestion] = useState<WorldwideSuggestion | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [isInitiator, setIsInitiator] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [messages, setMessages] = useState<EphemeralMessage[]>([]);
  const [chatWarning, setChatWarning] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const transportRef = useRef<TransportMode>('connecting');
  const detectedRuntimeRef = useRef<'node-ws' | 'netlify-functions' | null>(null);
  const isOnlineRef = useRef<boolean>(isOnline);
  const wsConnectedRef = useRef<boolean>(wsConnected);
  const tabIdRef = useRef<string>(getOrCreateTabId());
  const deviceTokenRef = useRef<string | null>(getStoredDeviceToken());
  const reconnectTimerRef = useRef<number | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const httpCursorRef = useRef<number>(0);
  const httpCursorRoomRef = useRef<string | null>(null);
  const httpSignalQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pendingHttpIceRef = useRef<Array<{ roomId: string; candidate: unknown }>>([]);
  const httpIceTimerRef = useRef<number | null>(null);
  const roomIdRef = useRef<string | null>(null);
  const matchPhaseRef = useRef<MatchPhase>('idle');
  const activeModeRef = useRef<ChatMode | null>(null);
  const activeRegionRef = useRef<RegionMode>('bangladesh');
  const lastTypingSentRef = useRef<{ val: boolean; at: number }>({ val: false, at: 0 });
  const pendingJoinRef = useRef<{ mode: ChatMode; region: RegionMode; ageConfirmed: boolean } | null>(null);

  const signalHandlerRef = useRef<SignalHandler | undefined>(signalHandler);
  signalHandlerRef.current = signalHandler;
  roomIdRef.current = roomId;
  matchPhaseRef.current = matchPhase;
  activeModeRef.current = activeMode;
  activeRegionRef.current = activeRegion;
  isOnlineRef.current = isOnline;
  wsConnectedRef.current = wsConnected;

  const clearConversationState = useCallback(() => {
    setMessages([]);
    setPartnerTyping(false);
    setChatWarning(null);
    setWorldwideSuggestion(null);
    setRoomId(null);
    roomIdRef.current = null;
    setIsInitiator(false);
    httpCursorRef.current = 0;
    httpCursorRoomRef.current = null;
    pendingHttpIceRef.current = [];
    if (httpIceTimerRef.current) {
      window.clearTimeout(httpIceTimerRef.current);
      httpIceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!restriction) {
      setRemainingSeconds(0);
      return;
    }

    const updateTimer = () => {
      const diff = Math.max(0, Math.ceil((restriction.endsAt - Date.now()) / 1000));
      setRemainingSeconds(diff);
      if (diff <= 0) {
        setRestriction(null);
      }
    };

    updateTimer();
    const timer = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(timer);
  }, [restriction]);

  const postRt = useCallback(async (endpoint: string, body: Record<string, unknown>) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('OFFLINE');
    }
    const res = await fetch(apiUrl(`/api/rt${endpoint}`), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: tabIdRef.current,
        deviceToken: deviceTokenRef.current || tabIdRef.current,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        ...body,
      }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error('SIGNALLING_UNAVAILABLE');
    }
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(typeof data.error === 'string' ? data.error : 'Server error');
    }
    return data;
  }, []);

  const enqueueHttpSignal = useCallback(
    (body: { roomId: string; type: string; payload?: unknown; isTyping?: boolean }) => {
      httpSignalQueueRef.current = httpSignalQueueRef.current.then(async () => {
        if (roomIdRef.current !== body.roomId || !navigator.onLine) return;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await postRt('/signal', body);
            return;
          } catch {
            if (attempt === 0 && roomIdRef.current === body.roomId && navigator.onLine) {
              await new Promise((r) => setTimeout(r, 150));
            }
          }
        }
      });
    },
    [postRt]
  );

  const flushHttpIceCandidates = useCallback(() => {
    if (httpIceTimerRef.current) {
      window.clearTimeout(httpIceTimerRef.current);
      httpIceTimerRef.current = null;
    }
    const items = pendingHttpIceRef.current.splice(0, pendingHttpIceRef.current.length);
    if (items.length === 0) return;

    const rid = roomIdRef.current;
    if (!rid) return;
    const candidates = items.filter((i) => i.roomId === rid).map((i) => i.candidate);
    if (candidates.length === 0) return;

    enqueueHttpSignal({
      roomId: rid,
      type: 'webrtc:ice-candidates',
      payload: candidates,
    });
  }, [enqueueHttpSignal]);

  const sendWs = useCallback(
    (payload: Record<string, unknown>) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return false;
      }
      if (transportRef.current === 'http') {
        const type = typeof payload.type === 'string' ? payload.type : '';
        const rid = roomIdRef.current;
        if (!rid) return false;

        if (type === 'webrtc:ice-candidate' && payload.payload) {
          pendingHttpIceRef.current.push({ roomId: rid, candidate: payload.payload });
          if (pendingHttpIceRef.current.length >= 12) {
            flushHttpIceCandidates();
          } else if (!httpIceTimerRef.current) {
            httpIceTimerRef.current = window.setTimeout(flushHttpIceCandidates, 120);
          }
          return true;
        }

        if (['webrtc:ready', 'webrtc:offer', 'webrtc:answer', 'chat:typing'].includes(type)) {
          enqueueHttpSignal({
            roomId: rid,
            type,
            payload: payload.payload,
            isTyping: typeof payload.isTyping === 'boolean' ? payload.isTyping : undefined,
          });
          return true;
        }
        return false;
      }

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
        return true;
      }
      return false;
    },
    [enqueueHttpSignal, flushHttpIceCandidates]
  );

  const flushPendingJoin = useCallback(
    async (modeNow: TransportMode) => {
      const pending = pendingJoinRef.current;
      if (!pending) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        pendingJoinRef.current = null;
        return;
      }
      pendingJoinRef.current = null;

      if (modeNow === 'ws') {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'queue:join', ...pending }));
        } else {
          pendingJoinRef.current = pending;
        }
        return;
      }

      if (modeNow === 'http') {
        try {
          const data = await postRt('/join', pending);
          if (typeof data.onlineCount === 'number') setOnlineCount(data.onlineCount);
          if (data.restricted) {
            setRestriction(data.restricted as RestrictionInfo);
            setActiveMode(null);
            setMatchPhase('idle');
            return;
          }
          if (data.matched && typeof data.roomId === 'string') {
            clearConversationState();
            setRoomId(data.roomId);
            roomIdRef.current = data.roomId;
            httpCursorRoomRef.current = data.roomId;
            setIsInitiator(Boolean(data.initiator));
            setMatchPhase('matched');
            setStatusMessage('You are now connected with a stranger.');
          } else if (data.suggestWorldwide) {
            setWorldwideSuggestion({
              message:
                'No users are available in Bangladesh mode right now. Would you like to switch to Worldwide to connect with someone right away?',
              worldwideWaitingCount:
                typeof data.worldwideWaitingCount === 'number' ? data.worldwideWaitingCount : 1,
            });
          }
        } catch (err) {
          setMatchPhase('error');
          setStatusMessage(
            err instanceof Error && err.message === 'SIGNALLING_UNAVAILABLE'
              ? 'Real-time signaling service is unavailable on static-only hosting. Deploy with Netlify Functions or set VITE_API_URL / VITE_WS_URL.'
              : 'No internet connection or signaling server is unreachable. Please check your connection.'
          );
        }
      }
    },
    [clearConversationState, postRt]
  );

  // Monitor browser online/offline state immediately
  useEffect(() => {
    const handleOffline = () => {
      isOnlineRef.current = false;
      setIsOnline(false);
      setWsConnected(false);
      setOnlineCount(null);
      transportRef.current = 'offline';
      setTransport('offline');
      pendingJoinRef.current = null;

      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pollTimerRef.current) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }

      if (activeModeRef.current !== null || matchPhaseRef.current !== 'idle') {
        signalHandlerRef.current?.onRoomClosed();
        clearConversationState();
        setMatchPhase('error');
        setStatusMessage(
          'Internet connection lost. Please reconnect to the internet to match and chat with strangers.'
        );
      }
    };

    const handleOnline = () => {
      isOnlineRef.current = true;
      setIsOnline(true);
      transportRef.current = 'connecting';
      setTransport('connecting');
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [clearConversationState]);

  // Primary connection bootstrap + automatic WS -> HTTP Serverless fallback (for Netlify)
  useEffect(() => {
    if (!isOnline) {
      return;
    }

    let disposed = false;
    let wsAttempt = 0;

    const explicitWs = Boolean(import.meta.env.VITE_WS_URL || import.meta.env.VITE_API_URL);
    const isNetlifyHost =
      typeof window !== 'undefined' &&
      !explicitWs &&
      window.location.hostname.endsWith('.netlify.app');

    async function activateHttpFallback() {
      if (
        disposed ||
        transportRef.current === 'http' ||
        detectedRuntimeRef.current === 'node-ws' ||
        !navigator.onLine
      ) {
        return;
      }
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }

      try {
        const hb = await postRt('/heartbeat', {});
        if (disposed || !navigator.onLine) return;
        transportRef.current = 'http';
        setTransport('http');
        setWsConnected(true);
        if (typeof hb.onlineCount === 'number') setOnlineCount(hb.onlineCount);
        if (hb.geo) setGeo(hb.geo as GeoInfo);
        if (hb.restriction) setRestriction(hb.restriction as RestrictionInfo);
        void flushPendingJoin('http');
      } catch {
        if (!disposed) {
          setWsConnected(false);
          setOnlineCount(null);
          transportRef.current = 'offline';
          setTransport('offline');
          if (pendingJoinRef.current) {
            pendingJoinRef.current = null;
            setMatchPhase('error');
            setStatusMessage(
              'Unable to connect to Ochinn signaling backend. Check your internet connection.'
            );
          }
        }
      }
    }

    async function initBootstrap() {
      if (!navigator.onLine) return;
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        const res = await fetch(apiUrl('/api/session/bootstrap'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            timezone: tz,
            clientId: tabIdRef.current,
            existingDeviceToken: deviceTokenRef.current,
          }),
        });
        if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
          const data = await res.json();
          if (disposed) return;
          if (typeof data.deviceToken === 'string') {
            deviceTokenRef.current = data.deviceToken;
            storeDeviceToken(data.deviceToken);
          }
          setGeo(data.geo);
          setOnlineCount(typeof data.onlineCount === 'number' ? data.onlineCount : null);
          if (data.restriction) {
            setRestriction(data.restriction);
          }
          if (data.runtime === 'node-ws') {
            detectedRuntimeRef.current = 'node-ws';
          } else if (data.runtime === 'netlify-functions') {
            detectedRuntimeRef.current = 'netlify-functions';
            void activateHttpFallback();
          }
        }
      } catch {
        // Transport fallback handles initial sync
      }
    }

    function connectSocket() {
      if (disposed || transportRef.current === 'http' || !navigator.onLine) return;

      const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || '');
      const tokenParam = deviceTokenRef.current
        ? `&deviceId=${encodeURIComponent(deviceTokenRef.current)}`
        : '';
      const tabParam = `&tabId=${encodeURIComponent(tabIdRef.current)}`;

      const ws = new WebSocket(buildWsUrl(`tz=${tz}${tokenParam}${tabParam}`));
      wsRef.current = ws;

      let opened = false;
      const fallbackTimer = window.setTimeout(() => {
        if (!opened && !disposed && !explicitWs && detectedRuntimeRef.current !== 'node-ws') {
          void activateHttpFallback();
        }
      }, 5000);

      ws.onopen = () => {
        opened = true;
        window.clearTimeout(fallbackTimer);
        wsAttempt = 0;
        transportRef.current = 'ws';
        setTransport('ws');
        setWsConnected(true);
        void flushPendingJoin('ws');
      };

      ws.onmessage = (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        switch (data.type) {
          case 'connection:ready': {
            if (typeof data.onlineCount === 'number') setOnlineCount(data.onlineCount);
            if (data.geo) setGeo(data.geo as GeoInfo);
            if (data.restriction) {
              setRestriction(data.restriction as RestrictionInfo);
            }
            break;
          }

          case 'stats:online': {
            if (typeof data.onlineCount === 'number') setOnlineCount(data.onlineCount);
            break;
          }

          case 'match:searching': {
            clearConversationState();
            if (data.region === 'worldwide' || data.region === 'bangladesh') {
              setActiveRegion(data.region);
            }
            setMatchPhase('searching');
            setStatusMessage('Looking for a stranger to chat with...');
            break;
          }

          case 'match:suggest_worldwide': {
            setWorldwideSuggestion({
              message:
                typeof data.message === 'string'
                  ? data.message
                  : 'No users are available in Bangladesh mode right now. Would you like to switch to Worldwide?',
              worldwideWaitingCount:
                typeof data.worldwideWaitingCount === 'number' ? data.worldwideWaitingCount : 0,
            });
            break;
          }

          case 'match:waiting_extended': {
            setMatchPhase('waiting_extended');
            setStatusMessage(
              typeof data.message === 'string'
                ? data.message
                : 'Still searching for an available stranger...'
            );
            break;
          }

          case 'match:timeout': {
            setWorldwideSuggestion(null);
            setMatchPhase('timeout');
            setStatusMessage(
              typeof data.message === 'string'
                ? data.message
                : 'No match available right now. Please try again.'
            );
            break;
          }

          case 'match:error':
          case 'error': {
            setWorldwideSuggestion(null);
            setMatchPhase('error');
            setStatusMessage(typeof data.message === 'string' ? data.message : 'Unable to start chat.');
            break;
          }

          case 'match:found': {
            clearConversationState();
            if (data.region === 'worldwide' || data.region === 'bangladesh') {
              setActiveRegion(data.region);
            }
            const nextRoomId = typeof data.roomId === 'string' ? data.roomId : null;
            setRoomId(nextRoomId);
            roomIdRef.current = nextRoomId;
            setIsInitiator(Boolean(data.initiator));
            setMatchPhase('matched');
            setStatusMessage('You are now connected with a stranger.');
            break;
          }

          case 'session:ended': {
            signalHandlerRef.current?.onRoomClosed();
            setPartnerTyping(false);
            setWorldwideSuggestion(null);
            setRoomId(null);
            roomIdRef.current = null;
            setIsInitiator(false);
            setMatchPhase('ended');
            setStatusMessage(
              typeof data.message === 'string'
                ? data.message
                : 'Stranger has disconnected from the conversation.'
            );
            break;
          }

          case 'session:left': {
            signalHandlerRef.current?.onRoomClosed();
            clearConversationState();
            setMatchPhase('idle');
            setActiveMode(null);
            setStatusMessage('');
            break;
          }

          case 'chat:typing': {
            setPartnerTyping(Boolean(data.isTyping));
            break;
          }

          case 'chat:message': {
            if (typeof data.text === 'string' && typeof data.id === 'string') {
              const newMsg: EphemeralMessage = {
                id: data.id,
                sender: data.sender === 'you' ? 'you' : 'stranger',
                text: data.text,
                sentAt: typeof data.sentAt === 'number' ? data.sentAt : Date.now(),
              };
              setMessages((prev) => [...prev, newMsg]);
              if (newMsg.sender === 'stranger') {
                setPartnerTyping(false);
              }
            }
            break;
          }

          case 'chat:warning': {
            if (typeof data.message === 'string') {
              setChatWarning(data.message);
              window.setTimeout(() => setChatWarning(null), 5000);
            }
            break;
          }

          case 'moderation:restricted': {
            signalHandlerRef.current?.onRoomClosed();
            clearConversationState();
            setActiveMode(null);
            setMatchPhase('idle');
            if (data.restriction) {
              setRestriction(data.restriction as RestrictionInfo);
            }
            break;
          }

          case 'safety:blocked':
          case 'safety:reported': {
            signalHandlerRef.current?.onRoomClosed();
            clearConversationState();
            setMatchPhase('ended');
            setStatusMessage(
              typeof data.message === 'string' ? data.message : 'User disconnected and blocked.'
            );
            break;
          }

          case 'webrtc:ready': {
            signalHandlerRef.current?.onPeerReady?.();
            break;
          }

          case 'webrtc:offer': {
            if (data.payload) {
              signalHandlerRef.current?.onOffer(
                data.payload as RTCSessionDescriptionInit,
                roomIdRef.current || undefined
              );
            }
            break;
          }

          case 'webrtc:answer': {
            if (data.payload) {
              signalHandlerRef.current?.onAnswer(
                data.payload as RTCSessionDescriptionInit,
                roomIdRef.current || undefined
              );
            }
            break;
          }

          case 'webrtc:ice-candidate': {
            if (data.payload) {
              signalHandlerRef.current?.onIceCandidate(
                data.payload as RTCIceCandidateInit,
                roomIdRef.current || undefined
              );
            }
            break;
          }

          case 'webrtc:ice-candidates': {
            if (Array.isArray(data.payload)) {
              for (const cand of data.payload) {
                signalHandlerRef.current?.onIceCandidate(
                  cand as RTCIceCandidateInit,
                  roomIdRef.current || undefined
                );
              }
            }
            break;
          }
        }
      };

      ws.onclose = () => {
        window.clearTimeout(fallbackTimer);
        if (disposed || transportRef.current === 'http') return;
        setWsConnected(false);

        if (!navigator.onLine) {
          setOnlineCount(null);
          return;
        }

        if (!opened && !explicitWs && detectedRuntimeRef.current !== 'node-ws') {
          void activateHttpFallback();
          return;
        }

        if (activeModeRef.current !== null && (matchPhaseRef.current === 'searching' || matchPhaseRef.current === 'waiting_extended')) {
          setMatchPhase('error');
          setStatusMessage('Connection to the Ochinn server was lost. Check your internet and try again.');
        }

        const delay = Math.min(1000 * Math.pow(1.5, wsAttempt), 8000);
        wsAttempt += 1;
        reconnectTimerRef.current = window.setTimeout(connectSocket, delay);
      };
    }

    void initBootstrap();
    if (isNetlifyHost) {
      void activateHttpFallback();
    } else {
      connectSocket();
    }

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [isOnline, clearConversationState, flushPendingJoin, postRt]);

  // Adaptive HTTP polling loop when running in Netlify Serverless mode
  useEffect(() => {
    if (transport !== 'http' || !isOnline) return;
    let disposed = false;
    let consecutiveFailures = 0;

    const scheduleNext = (delayMs: number) => {
      if (disposed) return;
      pollTimerRef.current = window.setTimeout(runPoll, delayMs);
    };

    const runPoll = async () => {
      if (disposed) return;
      if (!navigator.onLine) {
        setWsConnected(false);
        setOnlineCount(null);
        return;
      }
      try {
        const pollRoomId = roomIdRef.current;
        const pollCursor = httpCursorRoomRef.current === pollRoomId ? httpCursorRef.current : 0;
        const data = await postRt('/poll', { cursor: pollCursor });
        if (disposed) return;
        consecutiveFailures = 0;
        setWsConnected(true);

        if (typeof data.onlineCount === 'number') setOnlineCount(data.onlineCount);

        if (data.restriction) {
          signalHandlerRef.current?.onRoomClosed();
          clearConversationState();
          setActiveMode(null);
          setMatchPhase('idle');
          setRestriction(data.restriction as RestrictionInfo);
          scheduleNext(4000);
          return;
        }

        if (data.status === 'searching') {
          if (data.suggestWorldwide) {
            setWorldwideSuggestion({
              message:
                'No users are available in Bangladesh mode right now. Would you like to switch to Worldwide to connect with strangers globally?',
              worldwideWaitingCount:
                typeof data.worldwideWaitingCount === 'number' ? data.worldwideWaitingCount : 0,
            });
          }
          scheduleNext(500);
          return;
        }

        if (data.status === 'timeout') {
          setWorldwideSuggestion(null);
          setMatchPhase('timeout');
          setStatusMessage(
            typeof data.message === 'string'
              ? data.message
              : 'No match available right now. Please try again.'
          );
          scheduleNext(4000);
          return;
        }

        if (data.status === 'matched' && typeof data.roomId === 'string') {
          if (roomIdRef.current !== data.roomId) {
            clearConversationState();
            if (data.region === 'worldwide' || data.region === 'bangladesh') {
              setActiveRegion(data.region);
            }
            setRoomId(data.roomId);
            roomIdRef.current = data.roomId;
            httpCursorRoomRef.current = data.roomId;
            setIsInitiator(Boolean(data.initiator));
            setMatchPhase('matched');
            setStatusMessage('You are now connected with a stranger.');
          } else if (httpCursorRoomRef.current !== data.roomId) {
            httpCursorRoomRef.current = data.roomId;
          }

          if (typeof data.nextCursor === 'number' && data.roomId === roomIdRef.current) {
            httpCursorRef.current = data.nextCursor;
          }

          if (Array.isArray(data.events)) {
            for (const ev of data.events as Array<Record<string, unknown>>) {
              switch (ev.type) {
                case 'webrtc:ready':
                  signalHandlerRef.current?.onPeerReady?.();
                  break;
                case 'webrtc:offer':
                  if (ev.payload) {
                    signalHandlerRef.current?.onOffer(
                      ev.payload as RTCSessionDescriptionInit,
                      data.roomId as string
                    );
                  }
                  break;
                case 'webrtc:answer':
                  if (ev.payload) {
                    signalHandlerRef.current?.onAnswer(
                      ev.payload as RTCSessionDescriptionInit,
                      data.roomId as string
                    );
                  }
                  break;
                case 'webrtc:ice-candidate':
                  if (ev.payload) {
                    signalHandlerRef.current?.onIceCandidate(
                      ev.payload as RTCIceCandidateInit,
                      data.roomId as string
                    );
                  }
                  break;
                case 'webrtc:ice-candidates':
                  if (Array.isArray(ev.payload)) {
                    for (const cand of ev.payload) {
                      signalHandlerRef.current?.onIceCandidate(
                        cand as RTCIceCandidateInit,
                        data.roomId as string
                      );
                    }
                  }
                  break;
                case 'chat:typing':
                  setPartnerTyping(Boolean(ev.isTyping));
                  break;
                case 'chat:message':
                  if (typeof ev.text === 'string' && typeof ev.id === 'string') {
                    setMessages((prev) => {
                      if (prev.some((m) => m.id === ev.id)) return prev;
                      return [
                        ...prev,
                        {
                          id: ev.id as string,
                          sender: 'stranger',
                          text: ev.text as string,
                          sentAt: typeof ev.sentAt === 'number' ? ev.sentAt : Date.now(),
                        },
                      ];
                    });
                    setPartnerTyping(false);
                  }
                  break;
              }
            }
          }

          scheduleNext(300);
          return;
        }

        if (data.status === 'ended') {
          if (matchPhaseRef.current === 'matched') {
            signalHandlerRef.current?.onRoomClosed();
            setPartnerTyping(false);
            setWorldwideSuggestion(null);
            setRoomId(null);
            roomIdRef.current = null;
            setIsInitiator(false);
            setMatchPhase('ended');
            setStatusMessage(
              typeof data.message === 'string'
                ? data.message
                : 'Stranger has disconnected from the conversation.'
            );
          }
          scheduleNext(3000);
          return;
        }

        scheduleNext(3500);
      } catch {
        consecutiveFailures += 1;
        if (!navigator.onLine || consecutiveFailures >= 2) {
          setWsConnected(false);
          setOnlineCount(null);
          if (matchPhaseRef.current === 'searching' || matchPhaseRef.current === 'waiting_extended') {
            signalHandlerRef.current?.onRoomClosed();
            setMatchPhase('error');
            setStatusMessage(
              'Internet connection lost. Reconnect to the internet to find and chat with strangers.'
            );
          }
        }
        scheduleNext(2000);
      }
    };

    runPoll();

    return () => {
      disposed = true;
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    };
  }, [transport, isOnline, clearConversationState, postRt]);

  const startChat = useCallback(
    (mode: ChatMode, region: RegionMode, ageConfirmed: boolean) => {
      if (restriction) return;
      if (!navigator.onLine || !isOnlineRef.current || !wsConnectedRef.current) {
        if (activeModeRef.current !== null) {
          setMatchPhase('error');
          setStatusMessage(
            'No internet connection. Please connect to the internet before searching for a stranger.'
          );
        }
        return;
      }

      clearConversationState();
      setActiveMode(mode);
      setActiveRegion(region);
      setMatchPhase('searching');
      setStatusMessage('Looking for a stranger to chat with...');

      if (transportRef.current === 'http') {
        pendingJoinRef.current = { mode, region, ageConfirmed };
        void flushPendingJoin('http');
        return;
      }

      const sent = sendWs({
        type: 'queue:join',
        mode,
        region,
        ageConfirmed,
      });
      if (!sent) {
        pendingJoinRef.current = { mode, region, ageConfirmed };
      }
    },
    [clearConversationState, flushPendingJoin, restriction, sendWs]
  );

  const acceptWorldwideSwitch = useCallback(() => {
    if (!navigator.onLine || !isOnlineRef.current) return;
    setWorldwideSuggestion(null);
    setActiveRegion('worldwide');
    setStatusMessage('Switching to Worldwide matching...');
    if (transportRef.current === 'http') {
      void postRt('/switch-worldwide', {})
        .then((data) => {
          if (typeof data.onlineCount === 'number') setOnlineCount(data.onlineCount);
          if (data.matched && typeof data.roomId === 'string') {
            clearConversationState();
            setRoomId(data.roomId);
            roomIdRef.current = data.roomId;
            httpCursorRoomRef.current = data.roomId;
            setIsInitiator(Boolean(data.initiator));
            setMatchPhase('matched');
            setStatusMessage('You are now connected with a stranger.');
          }
        })
        .catch(() => {});
      return;
    }
    sendWs({ type: 'queue:switch_worldwide' });
  }, [clearConversationState, postRt, sendWs]);

  const declineWorldwideSwitch = useCallback(() => {
    setWorldwideSuggestion(null);
  }, []);

  const confirmNextStranger = useCallback(() => {
    if (!navigator.onLine || !isOnlineRef.current || !wsConnectedRef.current) {
      signalHandlerRef.current?.onRoomClosed();
      clearConversationState();
      setMatchPhase('error');
      setStatusMessage('Internet connection required. Reconnect to find a new stranger.');
      return;
    }

    const prevRoomId = roomIdRef.current;
    signalHandlerRef.current?.onRoomClosed();
    clearConversationState();
    setMatchPhase('searching');
    setStatusMessage('Looking for a new stranger...');

    if (transportRef.current === 'http') {
      void postRt('/next', {
        roomId: prevRoomId,
        mode: activeModeRef.current || 'text',
        region: activeRegionRef.current,
      })
        .then((data) => {
          if (typeof data.onlineCount === 'number') setOnlineCount(data.onlineCount);
          if (data.matched && typeof data.roomId === 'string') {
            setRoomId(data.roomId);
            roomIdRef.current = data.roomId;
            httpCursorRoomRef.current = data.roomId;
            setIsInitiator(Boolean(data.initiator));
            setMatchPhase('matched');
            setStatusMessage('You are now connected with a stranger.');
          } else if (data.suggestWorldwide) {
            setWorldwideSuggestion({
              message:
                'No users are available in Bangladesh mode right now. Would you like to switch to Worldwide?',
              worldwideWaitingCount:
                typeof data.worldwideWaitingCount === 'number' ? data.worldwideWaitingCount : 1,
            });
          }
        })
        .catch(() => {
          setMatchPhase('error');
          setStatusMessage('Internet connection lost. Please reconnect and try again.');
        });
      return;
    }

    sendWs({
      type: 'session:next',
      mode: activeMode || 'text',
      region: activeRegion,
    });
  }, [activeMode, activeRegion, clearConversationState, postRt, sendWs]);

  const leaveConversation = useCallback(() => {
    const prevRoomId = roomIdRef.current;
    pendingJoinRef.current = null;
    signalHandlerRef.current?.onRoomClosed();
    if (transportRef.current === 'http' && navigator.onLine) {
      void postRt('/leave', { roomId: prevRoomId }).catch(() => {});
    } else if (navigator.onLine) {
      sendWs({ type: 'session:leave' });
    }
    clearConversationState();
    setMatchPhase('idle');
    setActiveMode(null);
    setStatusMessage('');
  }, [clearConversationState, postRt, sendWs]);

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || matchPhaseRef.current !== 'matched' || !navigator.onLine) return;
      lastTypingSentRef.current = { val: false, at: Date.now() };
      if (transportRef.current === 'http') {
        const rid = roomIdRef.current;
        if (!rid) return;
        void postRt('/message', { roomId: rid, text: trimmed })
          .then((data) => {
            if (data.restricted) {
              signalHandlerRef.current?.onRoomClosed();
              clearConversationState();
              setActiveMode(null);
              setMatchPhase('idle');
              setRestriction(data.restricted as RestrictionInfo);
              return;
            }
            if (data.message && typeof data.message === 'object') {
              const m = data.message as EphemeralMessage;
              setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
            }
          })
          .catch(() => {
            setChatWarning('Could not deliver message. Please check your connection and try again.');
            window.setTimeout(() => setChatWarning(null), 4000);
          });
        return;
      }
      sendWs({ type: 'chat:message', text: trimmed });
    },
    [clearConversationState, postRt, sendWs]
  );

  const sendTyping = useCallback(
    (isTyping: boolean) => {
      if (matchPhaseRef.current !== 'matched' || !navigator.onLine) return;
      if (transportRef.current === 'http') {
        const now = Date.now();
        if (lastTypingSentRef.current.val === isTyping && now - lastTypingSentRef.current.at < 2000) {
          return;
        }
        lastTypingSentRef.current = { val: isTyping, at: now };
      }
      sendWs({ type: 'chat:typing', isTyping });
    },
    [sendWs]
  );

  const blockStranger = useCallback(() => {
    const prevRoomId = roomIdRef.current;
    signalHandlerRef.current?.onRoomClosed();
    clearConversationState();
    if (transportRef.current === 'http') {
      void postRt('/safety', { action: 'block', roomId: prevRoomId })
        .then((data) => {
          setMatchPhase('ended');
          setStatusMessage(
            typeof data.message === 'string' ? data.message : 'User disconnected and blocked.'
          );
        })
        .catch(() => {});
      return;
    }
    sendWs({ type: 'safety:block' });
  }, [clearConversationState, postRt, sendWs]);

  const reportStranger = useCallback(
    (category: ReportCategory, details: string) => {
      const prevRoomId = roomIdRef.current;
      signalHandlerRef.current?.onRoomClosed();
      clearConversationState();
      if (transportRef.current === 'http') {
        void postRt('/safety', { action: 'report', roomId: prevRoomId, category, details })
          .then((data) => {
            setMatchPhase('ended');
            setStatusMessage(
              typeof data.message === 'string' ? data.message : 'Report submitted and user disconnected.'
            );
          })
          .catch(() => {});
        return;
      }
      sendWs({ type: 'safety:report', category, details });
    },
    [clearConversationState, postRt, sendWs]
  );

  const submitAppeal = useCallback(
    async (explanation: string): Promise<{ ok: boolean; message: string; restored: boolean }> => {
      if (!restriction) return { ok: false, message: 'No active restriction.', restored: false };
      if (!navigator.onLine) {
        return { ok: false, message: 'Internet connection required to submit an appeal.', restored: false };
      }
      try {
        const res = await fetch(apiUrl('/api/moderation/appeal'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            restrictionId: restriction.id,
            explanation,
            clientId: tabIdRef.current,
            deviceToken: deviceTokenRef.current || tabIdRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.appeal) {
            setRestriction((prev) => (prev ? { ...prev, appeal: data.appeal } : null));
          }
          return { ok: false, message: data.error || 'Could not submit appeal.', restored: false };
        }
        if (data.restored) {
          setRestriction(null);
          return {
            ok: true,
            message: data.appeal?.reviewerNotes || 'Appeal approved. Access restored.',
            restored: true,
          };
        }
        setRestriction((prev) => (prev ? { ...prev, appeal: data.appeal } : null));
        return {
          ok: true,
          message: data.appeal?.reviewerNotes || 'Appeal reviewed.',
          restored: false,
        };
      } catch {
        return { ok: false, message: 'Network error submitting appeal.', restored: false };
      }
    },
    [restriction]
  );

  return {
    isOnline,
    wsConnected,
    transport,
    onlineCount,
    geo,
    restriction,
    remainingSeconds,
    activeMode,
    activeRegion,
    matchPhase,
    statusMessage,
    worldwideSuggestion,
    roomId,
    isInitiator,
    partnerTyping,
    messages,
    chatWarning,
    sendWs,
    startChat,
    acceptWorldwideSwitch,
    declineWorldwideSwitch,
    confirmNextStranger,
    leaveConversation,
    sendMessage,
    sendTyping,
    blockStranger,
    reportStranger,
    submitAppeal,
  };
}
