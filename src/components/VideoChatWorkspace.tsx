import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Camera,
  CameraOff,
  Flag,
  Globe,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  SkipForward,
  Volume2,
  X,
} from 'lucide-react';
import type {
  EphemeralMessage,
  MatchPhase,
  RegionMode,
  ReportCategory,
} from '../types/ochin';
import type { WorldwideSuggestion } from '../hooks/useOchinSession';
import type { MediaPermissionState, WebRtcConnectionState, WebRtcPhase } from '../hooks/useWebRTC';
import { ConfirmNextModal } from './ConfirmNextModal';
import { ReportModal } from './ReportModal';

interface VideoChatWorkspaceProps {
  region: RegionMode;
  matchPhase: MatchPhase;
  statusMessage: string;
  worldwideSuggestion: WorldwideSuggestion | null;
  onlineCount: number | null;
  messages: EphemeralMessage[];
  partnerTyping: boolean;
  chatWarning: string | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  remoteHasVideo: boolean;
  remoteTrackVersion: number;
  hasTurnServer: boolean;
  permissionState: MediaPermissionState;
  permissionError: string | null;
  rtcState: WebRtcConnectionState;
  connectionPhase: WebRtcPhase;
  connectionSlow: boolean;
  micEnabled: boolean;
  camEnabled: boolean;
  micLevel: number;
  onRetryPermissions: () => void;
  onRetryConnection: () => void;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onAcceptWorldwideSwitch: () => void;
  onDeclineWorldwideSwitch: () => void;
  onSendMessage: (text: string) => void;
  onTyping: (isTyping: boolean) => void;
  onConfirmNext: () => void;
  onRetrySearch: () => void;
  onBlock: () => void;
  onReport: (category: ReportCategory, details: string) => void;
  onLeave: () => void;
}

export const VideoChatWorkspace: React.FC<VideoChatWorkspaceProps> = ({
  region,
  matchPhase,
  statusMessage,
  worldwideSuggestion,
  onlineCount,
  messages,
  partnerTyping,
  chatWarning,
  localStream,
  remoteStream,
  remoteHasVideo,
  remoteTrackVersion,
  hasTurnServer,
  permissionState,
  permissionError,
  rtcState,
  connectionPhase,
  connectionSlow,
  micEnabled,
  camEnabled,
  micLevel,
  onRetryPermissions,
  onRetryConnection,
  onToggleMic,
  onToggleCam,
  onAcceptWorldwideSwitch,
  onDeclineWorldwideSwitch,
  onSendMessage,
  onTyping,
  onConfirmNext,
  onRetrySearch,
  onBlock,
  onReport,
  onLeave,
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const [draft, setDraft] = useState('');
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [nextConfirmOpen, setNextConfirmOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [incomingPreview, setIncomingPreview] = useState<string | null>(null);
  const [remoteAudioMutedByAutoplay, setRemoteAudioMutedByAutoplay] = useState(false);
  const [remoteHasFrame, setRemoteHasFrame] = useState(false);
  const lastSeenStrangerMsgIdRef = useRef<string | null>(null);

  const tryPlayRemoteVideo = (el: HTMLVideoElement | null) => {
    if (!el || !el.srcObject) return;
    el.play()
      .then(() => {
        if (!el.muted) {
          setRemoteAudioMutedByAutoplay(false);
        }
      })
      .catch((err: unknown) => {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' && !el.muted) {
          el.muted = true;
          setRemoteAudioMutedByAutoplay(true);
          el.play().catch(() => {});
        }
      });
  };

  useEffect(() => {
    const el = localVideoRef.current;
    if (el) {
      el.srcObject = localStream;
      if (localStream && camEnabled) {
        el.play().catch(() => {});
      }
    }
  }, [localStream, camEnabled]);

  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el) return;
    if (el.srcObject !== remoteStream) {
      el.srcObject = remoteStream;
    }
    if (!remoteStream) {
      setRemoteAudioMutedByAutoplay(false);
      setRemoteHasFrame(false);
      return;
    }

    el.muted = false;
    setRemoteAudioMutedByAutoplay(false);
    tryPlayRemoteVideo(el);

    const handleTrackUnmute = () => {
      tryPlayRemoteVideo(el);
      if (el.readyState >= 2) {
        setRemoteHasFrame(true);
      }
    };

    const videoTracks = remoteStream.getVideoTracks();
    for (const track of videoTracks) {
      track.addEventListener('unmute', handleTrackUnmute);
    }

    return () => {
      for (const track of videoTracks) {
        track.removeEventListener('unmute', handleTrackUnmute);
      }
    };
  }, [remoteStream, remoteTrackVersion]);

  useEffect(() => {
    if (matchPhase !== 'matched') {
      setRemoteHasFrame(false);
    }
  }, [matchPhase]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    const latest = messages[messages.length - 1];
    if (latest && latest.sender === 'stranger' && latest.id !== lastSeenStrangerMsgIdRef.current) {
      lastSeenStrangerMsgIdRef.current = latest.id;
      if (!mobileChatOpen) {
        setIncomingPreview(latest.text);
        const t = window.setTimeout(() => setIncomingPreview(null), 5000);
        return () => window.clearTimeout(t);
      }
    }
  }, [messages, partnerTyping, mobileChatOpen]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || matchPhase !== 'matched') return;
    onSendMessage(draft);
    setDraft('');
  };

  const handleNextClick = () => {
    if (matchPhase === 'matched') {
      setNextConfirmOpen(true);
    } else {
      onConfirmNext();
    }
  };

  const formatTime = (ts: number) =>
    new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const isConnected = matchPhase === 'matched' && rtcState === 'connected';
  const showRemoteVideo =
    matchPhase === 'matched' && remoteHasVideo && (remoteHasFrame || rtcState === 'connected');
  const isInAppBrowser =
    typeof navigator !== 'undefined' &&
    /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|MicroMessenger/i.test(navigator.userAgent || '');

  return (
    <div className="flex h-[100dvh] flex-col bg-[#0B0F14] text-slate-100">
      {/* Studio Top Status Bar: Cam Off at Top-Left Corner, Online Count + Mute at Top-Right Corner */}
      <header className="flex items-center justify-between gap-3 border-b border-slate-800 bg-[#0F141B] px-3 py-2.5 sm:px-6">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onToggleCam}
            className={`inline-flex min-h-[38px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              camEnabled
                ? 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                : 'bg-rose-600 text-white hover:bg-rose-700'
            }`}
            aria-label={camEnabled ? 'Turn camera off' : 'Turn camera on'}
          >
            {camEnabled ? <Camera className="h-4 w-4" /> : <CameraOff className="h-4 w-4" />}
            <span>{camEnabled ? 'Cam Off' : 'Cam On'}</span>
          </button>

          <span className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap">
            Ochinn
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="truncate text-xs font-medium text-slate-300">
            {region === 'bangladesh' ? 'Bangladesh' : 'Worldwide'}
          </span>
          <span className="hidden sm:inline text-slate-600" aria-hidden="true">·</span>
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs">
            {matchPhase === 'matched' ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
                <span
                  className={`h-2 w-2 rounded-full ${isConnected ? 'bg-emerald-400' : 'bg-amber-400'}`}
                  aria-hidden="true"
                />
                {isConnected ? 'Connected' : rtcState === 'reconnecting' ? 'Reconnecting...' : 'Connecting video...'}
              </span>
            ) : matchPhase === 'searching' || matchPhase === 'waiting_extended' ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" aria-hidden="true" />
                Searching
              </span>
            ) : (
              <span className="text-slate-400">
                {matchPhase === 'ended' ? 'Disconnected' : matchPhase === 'error' ? 'Offline' : 'Ready'}
              </span>
            )}
          </span>
        </div>

        {/* Top-Right Corner: Live Online Count + Mute Option */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] sm:text-xs tabular-nums text-slate-300 whitespace-nowrap">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            <span>{onlineCount !== null ? `${onlineCount} online` : 'Connecting...'}</span>
          </span>

          <button
            type="button"
            onClick={onToggleMic}
            className={`inline-flex min-h-[38px] sm:min-h-[40px] items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-2.5 sm:px-3.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              micEnabled
                ? 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                : 'bg-rose-600 text-white hover:bg-rose-700'
            }`}
            aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
          >
            {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
            <span>{micEnabled ? 'Mute' : 'Unmute'}</span>
          </button>
        </div>
      </header>

      {/* Main Split: Video Stage + Desktop Side Chat */}
      <div className="relative flex flex-1 min-h-0 flex-col lg:flex-row">
        {/* Video Stage */}
        <div className="relative flex flex-1 min-h-0 flex-col items-center justify-center bg-[#080B0F] p-2 sm:p-4">
          <div className="relative h-full w-full overflow-hidden rounded-2xl border border-slate-800 bg-slate-950">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              onLoadedMetadata={(e) => tryPlayRemoteVideo(e.currentTarget)}
              onCanPlay={(e) => tryPlayRemoteVideo(e.currentTarget)}
              onLoadedData={() => setRemoteHasFrame(true)}
              onPlaying={() => setRemoteHasFrame(true)}
              className={`h-full w-full object-cover ${
                showRemoteVideo ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {matchPhase === 'matched' && remoteStream && remoteAudioMutedByAutoplay && (
              <button
                type="button"
                onClick={() => {
                  const el = remoteVideoRef.current;
                  if (el) {
                    el.muted = false;
                    el.play().catch(() => {});
                  }
                  setRemoteAudioMutedByAutoplay(false);
                }}
                className="absolute left-3 top-3 z-10 inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-amber-400/50 bg-slate-950/90 px-3.5 py-2 text-xs font-semibold text-amber-300 shadow-lg backdrop-blur-md hover:bg-slate-900 cursor-pointer"
              >
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                <span>Tap for Sound</span>
              </button>
            )}

            {/* Searching / Worldwide Prompt / Disconnected / Error States */}
            {!showRemoteVideo && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                {(matchPhase === 'searching' || matchPhase === 'waiting_extended') && (
                  <>
                    <div className="relative flex h-16 w-16 items-center justify-center">
                      <span className="absolute inset-0 rounded-full border-2 border-amber-400/40 animate-ping" />
                      <span className="h-4 w-4 rounded-full bg-amber-400" />
                    </div>
                    <h2 className="mt-5 font-display text-xl font-semibold text-white">
                      Searching for Stranger
                    </h2>
                    <p className="mt-2 max-w-sm text-sm text-slate-400">{statusMessage}</p>

                    {worldwideSuggestion && (
                      <div className="mt-6 w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#15171F]/95 p-5 text-left shadow-xl backdrop-blur-md">
                        <div className="flex items-start gap-3">
                          <Globe className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
                          <div>
                            <h3 className="font-display text-base font-semibold text-white">
                              No Bangladesh users available right now
                            </h3>
                            <p className="mt-1 text-xs leading-relaxed text-slate-300">
                              {worldwideSuggestion.message}
                            </p>
                          </div>
                        </div>
                        <div className="mt-4 flex flex-wrap gap-2.5">
                          <button
                            type="button"
                            onClick={onAcceptWorldwideSwitch}
                            className="min-h-[42px] rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300 cursor-pointer"
                          >
                            Switch to Worldwide
                          </button>
                          <button
                            type="button"
                            onClick={onDeclineWorldwideSwitch}
                            className="min-h-[42px] rounded-xl border border-white/15 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 cursor-pointer"
                          >
                            Keep Waiting (Bangladesh)
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {matchPhase === 'matched' && !showRemoteVideo && (
                  <>
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
                    <p className="mt-4 text-sm font-medium text-slate-200">
                      {connectionSlow || rtcState === 'failed'
                        ? connectionPhase === 'signaling'
                          ? 'Waiting for stranger’s video signal...'
                          : 'Video is taking longer than expected. Retrying connection...'
                        : 'Establishing encrypted peer-to-peer video...'}
                    </p>
                    {(connectionSlow || rtcState === 'failed') &&
                      !hasTurnServer &&
                      connectionPhase !== 'signaling' && (
                        <p className="mt-2 max-w-sm text-xs leading-relaxed text-amber-200/80">
                          Direct video is blocked between these networks (strict WiFi or mobile data NAT). A TURN relay server is needed for reliable connections across different networks.
                        </p>
                      )}
                    {(connectionSlow || rtcState === 'failed') && isInAppBrowser && (
                      <p className="mt-2 max-w-sm text-xs leading-relaxed text-slate-300">
                        You appear to be inside Messenger or an in-app browser, which can restrict live video. Tap the menu (•••) and open in Chrome or Safari.
                      </p>
                    )}
                    {(connectionSlow || rtcState === 'failed') && (
                      <button
                        type="button"
                        onClick={onRetryConnection}
                        className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-amber-400/50 bg-slate-900 px-4 py-2 text-xs font-semibold text-amber-300 transition-colors hover:bg-slate-800 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Retry Video
                      </button>
                    )}
                  </>
                )}

                {(matchPhase === 'timeout' || matchPhase === 'ended' || matchPhase === 'error') && (
                  <>
                    <p className="max-w-md text-base font-medium text-slate-200">{statusMessage}</p>
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={onRetrySearch}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300 cursor-pointer"
                      >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Find New Stranger
                      </button>
                      <button
                        type="button"
                        onClick={onLeave}
                        className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-800 cursor-pointer"
                      >
                        Return Home
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Local Self-Preview PiP */}
            <div className="absolute bottom-3 right-3 h-32 w-24 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-lg sm:h-40 sm:w-56">
              {localStream && localStream.getVideoTracks().length > 0 && (
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={
                    camEnabled
                      ? 'h-full w-full -scale-x-100 object-cover'
                      : 'hidden'
                  }
                />
              )}
              {(!localStream || !camEnabled || localStream.getVideoTracks().length === 0) && (
                <div className="flex h-full w-full flex-col items-center justify-center p-2 text-center text-xs text-slate-400">
                  <CameraOff className="h-5 w-5 text-slate-500" aria-hidden="true" />
                  <span className="mt-1">
                    {!camEnabled ? 'Camera Off' : permissionState === 'denied' ? 'Blocked' : 'No Camera'}
                  </span>
                </div>
              )}
              <div className="absolute bottom-1.5 left-2 flex items-center gap-1.5 rounded bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white">
                <span>You</span>
                {micEnabled ? (
                  <span className="inline-flex h-2 w-6 items-center overflow-hidden rounded-full bg-white/20">
                    <span
                      className="h-full bg-emerald-400 transition-all duration-75"
                      style={{ width: `${Math.max(10, micLevel)}%` }}
                    />
                  </span>
                ) : (
                  <span className="text-rose-300">Muted</span>
                )}
              </div>
            </div>

            {/* Permission Denied / Hardware Warning Overlay */}
            {permissionError && (
              <div className="absolute left-3 top-3 right-3 max-w-md rounded-xl border border-rose-500/40 bg-rose-950/90 p-3.5 text-xs text-rose-100 backdrop-blur-md">
                <p className="font-semibold">Camera / Microphone Notice</p>
                <p className="mt-1 leading-relaxed text-rose-200">{permissionError}</p>
                <button
                  type="button"
                  onClick={onRetryPermissions}
                  className="mt-2.5 min-h-[36px] rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-rose-950 hover:bg-rose-50 cursor-pointer"
                >
                  Retry Camera &amp; Mic
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Desktop Side Text Chat + Mobile Slide-Up Sheet */}
        <aside
          className={`${
            mobileChatOpen
              ? 'fixed inset-x-0 bottom-16 top-20 z-30 flex'
              : 'hidden lg:flex'
          } w-full flex-col border-t border-slate-800 bg-[#0F141B] lg:static lg:w-96 lg:border-l lg:border-t-0`}
          aria-label="In-call text chat"
        >
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Session Chat</h3>
              <p className="text-[11px] text-slate-400">Cleared automatically when you leave</p>
            </div>
            <button
              type="button"
              onClick={() => setMobileChatOpen(false)}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden cursor-pointer"
              aria-label="Close chat drawer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.length === 0 && (
              <p className="text-center text-xs text-slate-500 py-8">
                {matchPhase === 'matched'
                  ? 'Say hello to start chatting. Messages are never saved.'
                  : 'Waiting for a stranger to connect...'}
              </p>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.sender === 'you' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words ${
                    m.sender === 'you'
                      ? 'bg-amber-400 font-medium text-slate-950'
                      : 'bg-slate-800 text-slate-100'
                  }`}
                >
                  {m.text}
                </div>
                <span className="mt-1 px-1 text-[10px] font-mono tabular-nums text-slate-500">
                  {m.sender === 'you' ? 'You' : 'Stranger'} · {formatTime(m.sentAt)}
                </span>
              </div>
            ))}

            {partnerTyping && (
              <p className="text-xs italic text-slate-400">Stranger is typing...</p>
            )}

            {chatWarning && (
              <p className="rounded-lg bg-amber-950/70 px-3 py-2 text-xs text-amber-200">
                {chatWarning}
              </p>
            )}
            <div ref={messagesEndRef} />
          </div>

          <form onSubmit={handleSend} className="border-t border-slate-800 p-3">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                maxLength={1000}
                disabled={matchPhase !== 'matched'}
                onChange={(e) => {
                  setDraft(e.target.value);
                  onTyping(e.target.value.trim().length > 0);
                }}
                placeholder={matchPhase === 'matched' ? 'Type a message...' : 'Waiting for match...'}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={matchPhase !== 'matched' || !draft.trim()}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-amber-400 text-slate-950 transition-colors hover:bg-amber-300 disabled:opacity-40 cursor-pointer"
                aria-label="Send message"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        </aside>
      </div>

      {/* Incoming Mobile Chat Preview Banner */}
      {incomingPreview && !mobileChatOpen && (
        <div className="px-3 pb-2 lg:hidden">
          <button
            type="button"
            onClick={() => {
              setIncomingPreview(null);
              setMobileChatOpen(true);
            }}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-[#15171F]/95 px-3.5 py-2 text-left text-xs text-slate-100 shadow-lg cursor-pointer"
          >
            <span className="truncate">
              <strong className="text-amber-300">Stranger:</strong> {incomingPreview}
            </span>
            <span className="shrink-0 font-semibold text-amber-300">Open</span>
          </button>
        </div>
      )}

      {/* Bottom Dock: Next + Leave + Chat on left; Report / Block on right */}
      <footer className="border-t border-slate-800 bg-[#0F141B] px-3 py-2.5 sm:px-6">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
          {/* Left: Next, Leave, and Chat */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNextClick}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
              <span>Next</span>
            </button>

            <button
              type="button"
              onClick={onLeave}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Leave</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIncomingPreview(null);
                setMobileChatOpen((v) => !v);
              }}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 lg:hidden cursor-pointer ${
                mobileChatOpen
                  ? 'border-amber-400/60 bg-slate-800 text-white'
                  : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
              }`}
              aria-label="Toggle text chat"
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>Chat</span>
              {messages.length > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-amber-300">
                  ({messages.length})
                </span>
              )}
            </button>
          </div>

          {/* Right: Report / Block */}
          <div className="flex items-center gap-2">

            {matchPhase === 'matched' && (
              <>
                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-rose-500/60 hover:text-rose-300 cursor-pointer"
                >
                  <Flag className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Report</span>
                </button>

                <button
                  type="button"
                  onClick={onBlock}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-500/60 hover:text-amber-300 cursor-pointer"
                >
                  <Ban className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Block</span>
                </button>
              </>
            )}
          </div>
        </div>
      </footer>

      <ConfirmNextModal
        isOpen={nextConfirmOpen}
        onCancel={() => setNextConfirmOpen(false)}
        onConfirm={() => {
          setNextConfirmOpen(false);
          onConfirmNext();
        }}
      />

      <ReportModal
        isOpen={reportOpen}
        onCancel={() => setReportOpen(false)}
        onSubmit={(cat, details) => {
          setReportOpen(false);
          onReport(cat, details);
        }}
      />
    </div>
  );
};
