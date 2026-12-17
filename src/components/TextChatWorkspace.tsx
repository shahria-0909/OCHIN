import React, { useEffect, useRef, useState } from 'react';
import { Ban, Flag, Globe, LogOut, RefreshCw, Send, SkipForward } from 'lucide-react';
import type { WorldwideSuggestion } from '../hooks/useOchinSession';
import type { EphemeralMessage, MatchPhase, RegionMode, ReportCategory } from '../types/ochin';
import { ConfirmNextModal } from './ConfirmNextModal';
import { ReportModal } from './ReportModal';

interface TextChatWorkspaceProps {
  region: RegionMode;
  matchPhase: MatchPhase;
  statusMessage: string;
  worldwideSuggestion: WorldwideSuggestion | null;
  onlineCount: number | null;
  messages: EphemeralMessage[];
  partnerTyping: boolean;
  chatWarning: string | null;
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

export const TextChatWorkspace: React.FC<TextChatWorkspaceProps> = ({
  region,
  matchPhase,
  statusMessage,
  worldwideSuggestion,
  onlineCount,
  messages,
  partnerTyping,
  chatWarning,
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
  const [draft, setDraft] = useState('');
  const [nextConfirmOpen, setNextConfirmOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, partnerTyping]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || matchPhase !== 'matched') return;
    onSendMessage(draft);
    setDraft('');
    onTyping(false);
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

  return (
    <div className="flex h-[100dvh] flex-col bg-[#0D0E12] text-slate-100">
      {/* Header */}
      <header className="border-b border-white/10 bg-[#12141B] px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap">
              Ochinn
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="truncate text-xs font-medium text-slate-400">
              {region === 'bangladesh' ? 'Bangladesh' : 'Worldwide'}
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs">
            {matchPhase === 'matched' ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                Connected
              </span>
            ) : matchPhase === 'searching' || matchPhase === 'waiting_extended' ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" aria-hidden="true" />
                Searching...
              </span>
            ) : (
              <span className="font-medium text-slate-400">Disconnected</span>
            )}

            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-300 whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              <span>{onlineCount !== null ? `${onlineCount} online` : 'Connecting...'}</span>
            </span>
          </div>
        </div>
      </header>

      {/* Main Message Feed */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 min-h-0 flex-col px-3 py-4 sm:px-6">
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#15171F]">
          <div className="border-b border-white/10 bg-[#11131A] px-4 py-2.5 text-center text-xs text-slate-400">
            Session-only anonymous chat · No chat history or transcripts are ever saved
          </div>

          <div className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-6">
            {(matchPhase === 'searching' || matchPhase === 'waiting_extended') && (
              <div className="flex h-full flex-col items-center justify-center text-center py-12">
                <div className="relative flex h-14 w-14 items-center justify-center">
                  <span className="absolute inset-0 rounded-full border-2 border-amber-400/40 animate-ping" />
                  <span className="h-3.5 w-3.5 rounded-full bg-amber-400" />
                </div>
                <h2 className="mt-4 font-display text-xl font-semibold text-white">
                  Searching for Stranger
                </h2>
                <p className="mt-1.5 max-w-sm text-sm text-slate-400">{statusMessage}</p>

                {worldwideSuggestion && (
                  <div className="mt-6 w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#11131A] p-5 text-left">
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
                        className="min-h-[42px] rounded-xl border border-white/15 bg-[#1A1C26] px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#232634] cursor-pointer"
                      >
                        Keep Waiting (Bangladesh)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {(matchPhase === 'timeout' || matchPhase === 'ended' || matchPhase === 'error') &&
              messages.length === 0 && (
                <div className="flex h-full flex-col items-center justify-center text-center py-12">
                  <p className="max-w-md text-sm font-medium text-slate-300">{statusMessage}</p>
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
                      className="min-h-[44px] rounded-xl border border-white/15 bg-[#1C1F2A] px-5 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-[#252938] cursor-pointer"
                    >
                      Return Home
                    </button>
                  </div>
                </div>
              )}

            {matchPhase === 'matched' && messages.length === 0 && (
              <div className="py-6 text-center text-sm text-slate-400">
                You are connected with a stranger. Say hello!
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.sender === 'you' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed break-words sm:max-w-[70%] ${
                    m.sender === 'you'
                      ? 'bg-amber-400 font-medium text-slate-950'
                      : 'border border-white/10 bg-[#1E212D] text-slate-100'
                  }`}
                >
                  {m.text}
                </div>
                <span className="mt-1 px-1 text-[11px] font-mono tabular-nums text-slate-500">
                  {m.sender === 'you' ? 'You' : 'Stranger'} · {formatTime(m.sentAt)}
                </span>
              </div>
            ))}

            {matchPhase === 'ended' && messages.length > 0 && (
              <div className="mt-4 rounded-xl border border-white/10 bg-[#11131A] p-4 text-center">
                <p className="text-sm font-medium text-slate-300">{statusMessage}</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={onRetrySearch}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    New Stranger
                  </button>
                  <button
                    type="button"
                    onClick={onLeave}
                    className="min-h-[40px] rounded-xl border border-white/15 bg-[#1C1F2A] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-[#252938] cursor-pointer"
                  >
                    Leave
                  </button>
                </div>
              </div>
            )}

            {partnerTyping && (
              <p className="text-xs italic text-slate-400">Stranger is typing...</p>
            )}

            {chatWarning && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-950/50 px-3.5 py-2 text-xs font-medium text-amber-200">
                {chatWarning}
              </p>
            )}

            <div ref={endRef} />
          </div>

          {/* Input & Safety Action Bar */}
          <div className="border-t border-white/10 bg-[#12141B] p-3 sm:p-4">
            <form onSubmit={handleSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                maxLength={1000}
                disabled={matchPhase !== 'matched'}
                onChange={(e) => {
                  setDraft(e.target.value);
                  onTyping(e.target.value.trim().length > 0);
                }}
                placeholder={
                  matchPhase === 'matched' ? 'Write a message...' : 'Waiting for connection...'
                }
                className="min-h-[46px] flex-1 rounded-xl border border-white/15 bg-[#0D0E12] px-4 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={matchPhase !== 'matched' || !draft.trim()}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300 disabled:opacity-40 cursor-pointer"
                aria-label="Send message"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleNextClick}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-1.5 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                  Next
                </button>
                <button
                  type="button"
                  onClick={onLeave}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#1A1C26] px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#232634] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Leave
                </button>
              </div>

              <div className="flex items-center gap-2">
                {matchPhase === 'matched' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setReportOpen(true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#1A1C26] px-3 py-1.5 text-xs font-semibold text-slate-300 transition-colors hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                    >
                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      Report User
                    </button>
                    <button
                      type="button"
                      onClick={onBlock}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#1A1C26] px-3 py-1.5 text-xs font-semibold text-slate-300 transition-colors hover:border-amber-500/40 hover:text-amber-300 cursor-pointer"
                    >
                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                      Block User
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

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
