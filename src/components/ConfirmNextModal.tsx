import React from 'react';

interface ConfirmNextModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmNextModal: React.FC<ConfirmNextModalProps> = ({
  isOpen,
  onCancel,
  onConfirm,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-next-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#15171F] p-6 shadow-2xl">
        <h2
          id="confirm-next-title"
          className="font-display text-xl font-semibold text-white text-balance"
        >
          Are you sure you want to leave this conversation?
        </h2>
        <p className="mt-2.5 text-sm leading-relaxed text-slate-400">
          Leaving ends the current session immediately and clears all messages from your screen. You
          cannot return to this stranger afterward.
        </p>

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-white/15 bg-[#1C1F2A] px-5 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-[#252938] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[44px] rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Yes, I’m Sure
          </button>
        </div>
      </div>
    </div>
  );
};
