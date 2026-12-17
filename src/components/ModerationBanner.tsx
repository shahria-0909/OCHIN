import React, { useState } from 'react';
import { ShieldAlert, Clock, CheckCircle2 } from 'lucide-react';
import type { ActivePage, RestrictionInfo } from '../types/ochin';

interface ModerationBannerProps {
  restriction: RestrictionInfo;
  remainingSeconds: number;
  onSubmitAppeal: (explanation: string) => Promise<{ ok: boolean; message: string; restored: boolean }>;
  onNavigatePolicy: (page: ActivePage) => void;
}

export const ModerationBanner: React.FC<ModerationBannerProps> = ({
  restriction,
  remainingSeconds,
  onSubmitAppeal,
  onNavigatePolicy,
}) => {
  const [appealOpen, setAppealOpen] = useState(false);
  const [explanation, setExplanation] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const minutes = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
  const seconds = String(remainingSeconds % 60).padStart(2, '0');

  const handleAppealSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (explanation.trim().length < 10) {
      setFeedback('Please write at least 10 characters explaining why this was a false positive.');
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    const res = await onSubmitAppeal(explanation.trim());
    setSubmitting(false);
    setFeedback(res.message);
  };

  return (
    <section
      className="mx-auto mt-6 max-w-3xl px-4 sm:px-6"
      role="alert"
      aria-live="polite"
    >
      <div className="rounded-2xl border border-amber-500/40 bg-amber-950/35 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-amber-400" aria-hidden="true" />
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Chat Access Temporarily Restricted
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-300">
                {restriction.reason}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                <span>Detected language: {restriction.languageDetected}</span>
                <span aria-hidden="true">·</span>
                <span>5-minute cooling period</span>
                <span aria-hidden="true">·</span>
                <span>Homepage and safety guides remain accessible</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start rounded-xl border border-amber-500/40 bg-[#0D0E12] px-4 py-2.5 shrink-0">
            <Clock className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <span className="font-mono text-lg font-semibold text-white tabular-nums">
              {minutes}:{seconds}
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-white/10 pt-4 text-sm">
          {!restriction.appeal && (
            <button
              type="button"
              onClick={() => setAppealOpen((v) => !v)}
              className="min-h-[40px] rounded-xl border border-white/15 bg-[#15171F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E212D] cursor-pointer"
            >
              {appealOpen ? 'Hide Appeal Form' : 'Appeal This Decision'}
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigatePolicy('guidelines')}
            className="text-xs font-medium text-amber-300 underline underline-offset-4 hover:text-amber-200 cursor-pointer"
          >
            Review Community Guidelines
          </button>

          <button
            type="button"
            onClick={() => onNavigatePolicy('safety')}
            className="text-xs font-medium text-amber-300 underline underline-offset-4 hover:text-amber-200 cursor-pointer"
          >
            Read Safety Guidelines
          </button>
        </div>

        {restriction.appeal && (
          <div className="mt-4 rounded-xl border border-white/10 bg-[#15171F] p-3.5 text-sm text-slate-200">
            <div className="flex items-center gap-2 font-medium text-white">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>Appeal status: {restriction.appeal.status}</span>
            </div>
            {restriction.appeal.reviewerNotes && (
              <p className="mt-1 text-xs text-slate-400">{restriction.appeal.reviewerNotes}</p>
            )}
          </div>
        )}

        {feedback && !restriction.appeal && (
          <p className="mt-3 text-xs font-medium text-amber-200">{feedback}</p>
        )}

        {appealOpen && !restriction.appeal && (
          <form onSubmit={handleAppealSubmit} className="mt-4 space-y-3 border-t border-white/10 pt-4">
            <label htmlFor="appeal-explanation" className="block text-xs font-semibold text-slate-200">
              Explain why this message was harmless context or a misunderstanding:
            </label>
            <textarea
              id="appeal-explanation"
              rows={2}
              maxLength={600}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="Example: I was joking with a friend using casual Bangla slang, not insulting anyone..."
              className="w-full rounded-xl border border-white/15 bg-[#0D0E12] px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <div className="flex items-center justify-end gap-3">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Reviewing...' : 'Submit Appeal'}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
};
