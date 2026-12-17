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
  onOffer: (sdp: RTCSessionDescriptionInit) => void;
  onAnswer: (sdp: RTCSessionDescriptionInit) => void;
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onRoomClosed: () => void;
}

export interface WorldwideSuggestion {
  message: string;
  worldwideWaitingCount: number;
}

export function useOchinSession(signalHandler?: SignalHandler) {
  const [wsConnected, setWsConnected] = useState(false);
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
  const deviceTokenRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const signalHandlerRef = useRef<SignalHandler | undefined>(signalHandler);
  signalHandlerRef.current = signalHandler;

  const clearConversationState = useCallback(() => {
    setMessages([]);
    setPartnerTyping(false);
    setChatWarning(null);
    setWorldwideSuggestion(null);
    setRoomId(null);
    setIsInitiator(false);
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

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    let disposed = false;
    let attempt = 0;

    async function init() {
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        const res = await fetch(apiUrl('/api/session/bootstrap'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ timezone: tz }),
        });
        if (res.ok) {
          const data = await res.json();
          if (disposed) return;
          deviceTokenRef.current = data.deviceToken;
          setGeo(data.geo);
          setOnlineCount(typeof data.onlineCount === 'number' ? data.onlineCount : null);
          if (data.restriction) {
            setRestriction(data.restriction);
          }
        }
      } catch {
        // WebSocket will sync initial state when connected
      }

      if (!disposed) {
        connectSocket();
      }
    }

    function connectSocket() {
      if (disposed) return;
      const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || '');
      const tokenParam = deviceTokenRef.current
        ? `&deviceId=${encodeURIComponent(deviceTokenRef.current)}`
        : '';

      const ws = new WebSocket(buildWsUrl(`tz=${tz}${tokenParam}`));
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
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
            setRoomId(typeof data.roomId === 'string' ? data.roomId : null);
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
              signalHandlerRef.current?.onOffer(data.payload as RTCSessionDescriptionInit);
            }
            break;
          }

          case 'webrtc:answer': {
            if (data.payload) {
              signalHandlerRef.current?.onAnswer(data.payload as RTCSessionDescriptionInit);
            }
            break;
          }

          case 'webrtc:ice-candidate': {
            if (data.payload) {
              signalHandlerRef.current?.onIceCandidate(data.payload as RTCIceCandidateInit);
            }
            break;
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (disposed) return;
        const delay = Math.min(1000 * Math.pow(1.5, attempt), 8000);
        attempt += 1;
        reconnectTimerRef.current = window.setTimeout(connectSocket, delay);
      };
    }

    init();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [clearConversationState]);

  const startChat = useCallback(
    (mode: ChatMode, region: RegionMode, ageConfirmed: boolean) => {
      if (restriction) return;
      clearConversationState();
      setActiveMode(mode);
      setActiveRegion(region);
      setMatchPhase('searching');
      setStatusMessage('Looking for a stranger to chat with...');
      sendWs({
        type: 'queue:join',
        mode,
        region,
        ageConfirmed,
      });
    },
    [clearConversationState, restriction, sendWs]
  );

  const acceptWorldwideSwitch = useCallback(() => {
    setWorldwideSuggestion(null);
    setActiveRegion('worldwide');
    setStatusMessage('Switching to Worldwide matching...');
    sendWs({ type: 'queue:switch_worldwide' });
  }, [sendWs]);

  const declineWorldwideSwitch = useCallback(() => {
    setWorldwideSuggestion(null);
  }, []);

  const confirmNextStranger = useCallback(() => {
    signalHandlerRef.current?.onRoomClosed();
    clearConversationState();
    setMatchPhase('searching');
    setStatusMessage('Looking for a new stranger...');
    sendWs({
      type: 'session:next',
      mode: activeMode || 'text',
      region: activeRegion,
    });
  }, [activeMode, activeRegion, clearConversationState, sendWs]);

  const leaveConversation = useCallback(() => {
    signalHandlerRef.current?.onRoomClosed();
    sendWs({ type: 'session:leave' });
    clearConversationState();
    setMatchPhase('idle');
    setActiveMode(null);
    setStatusMessage('');
  }, [clearConversationState, sendWs]);

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || matchPhase !== 'matched') return;
      sendWs({ type: 'chat:message', text: trimmed });
    },
    [matchPhase, sendWs]
  );

  const sendTyping = useCallback(
    (isTyping: boolean) => {
      if (matchPhase !== 'matched') return;
      sendWs({ type: 'chat:typing', isTyping });
    },
    [matchPhase, sendWs]
  );

  const blockStranger = useCallback(() => {
    signalHandlerRef.current?.onRoomClosed();
    clearConversationState();
    sendWs({ type: 'safety:block' });
  }, [clearConversationState, sendWs]);

  const reportStranger = useCallback(
    (category: ReportCategory, details: string) => {
      signalHandlerRef.current?.onRoomClosed();
      clearConversationState();
      sendWs({ type: 'safety:report', category, details });
    },
    [clearConversationState, sendWs]
  );

  const submitAppeal = useCallback(
    async (explanation: string): Promise<{ ok: boolean; message: string; restored: boolean }> => {
      if (!restriction) return { ok: false, message: 'No active restriction.', restored: false };
      try {
        const res = await fetch(apiUrl('/api/moderation/appeal'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            restrictionId: restriction.id,
            explanation,
            deviceToken: deviceTokenRef.current,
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
    wsConnected,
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
