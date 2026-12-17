import React, { useState } from 'react';
import type { ReportCategory } from '../types/ochin';

interface ReportModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onSubmit: (category: ReportCategory, details: string) => void;
}

const CATEGORIES: Array<{ value: ReportCategory; label: string }> = [
  { value: 'harassment', label: 'Harassment or abusive language' },
  { value: 'hate_speech', label: 'Hate speech or discrimination' },
  { value: 'nudity_sexual', label: 'Unsolicited nudity or sexual content' },
  { value: 'threats', label: 'Threats of violence or doxxing' },
  { value: 'underage_concern', label: 'Suspected user under 18' },
  { value: 'spam_bot', label: 'Spam, scam, or automated bot' },
  { value: 'other', label: 'Other safety violation' },
];

export const ReportModal: React.FC<ReportModalProps> = ({ isOpen, onCancel, onSubmit }) => {
  const [category, setCategory] = useState<ReportCategory>('harassment');
  const [details, setDetails] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(category, details.trim());
    setDetails('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#15171F] p-6 shadow-2xl">
        <h2 id="report-modal-title" className="font-display text-xl font-semibold text-white">
          Report &amp; Disconnect
        </h2>
        <p className="mt-1.5 text-sm text-slate-400">
          Submitting a report immediately ends this conversation and blocks this user from matching
          with you again.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="report-category" className="block text-sm font-medium text-slate-200">
              Reason for report
            </label>
            <select
              id="report-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ReportCategory)}
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-white/15 bg-[#0D0E12] px-3.5 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="report-details" className="block text-sm font-medium text-slate-200">
              Additional context (optional)
            </label>
            <textarea
              id="report-details"
              rows={3}
              maxLength={400}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Briefly describe what happened..."
              className="mt-1.5 w-full rounded-xl border border-white/15 bg-[#0D0E12] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[44px] rounded-xl border border-white/15 bg-[#1C1F2A] px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:bg-[#252938] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-rose-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-700 cursor-pointer"
            >
              Submit Report &amp; Leave
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
