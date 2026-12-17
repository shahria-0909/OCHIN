import React, { useState } from 'react';
import { Camera, Mic, ShieldCheck, X } from 'lucide-react';
import type { MediaPermissionState } from '../hooks/useWebRTC';

interface CameraMicPermissionModalProps {
  isOpen: boolean;
  permissionState: MediaPermissionState;
  permissionError: string | null;
  onAllowAndContinue: () => Promise<void>;
  onSwitchToText: () => void;
  onClose: () => void;
}

export const CameraMicPermissionModal: React.FC<CameraMicPermissionModalProps> = ({
  isOpen,
  permissionState,
  permissionError,
  onAllowAndContinue,
  onSwitchToText,
  onClose,
}) => {
  const [requesting, setRequesting] = useState(false);

  if (!isOpen) return null;

  const handleAllow = async () => {
    setRequesting(true);
    try {
      await onAllowAndContinue();
    } finally {
      setRequesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-permission-title"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-white/10 bg-[#15171F] p-6 text-slate-100 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white cursor-pointer"
          aria-label="Close permission dialog"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mx-auto flex h-14 w-14 items-center justify-center gap-1 rounded-2xl border border-amber-400/30 bg-amber-500/10 text-amber-400">
          <Camera className="h-5 w-5" aria-hidden="true" />
          <Mic className="h-5 w-5" aria-hidden="true" />
        </div>

        <h2
          id="media-permission-title"
          className="mt-4 text-center font-display text-xl font-bold text-white text-balance"
        >
          Allow Camera &amp; Microphone Access
        </h2>

        <p className="mt-2.5 text-center text-sm leading-relaxed text-slate-400">
          Ochinn needs your permission to use your camera and microphone for live 1-on-1 video
          conversations. Your video and audio are never recorded or saved.
        </p>

        {permissionError && (
          <div
            className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs leading-relaxed text-rose-200"
            role="alert"
          >
            {permissionError}
          </div>
        )}

        <div className="mt-5 flex items-center justify-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>You can mute your mic or turn off your camera anytime</span>
        </div>

        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={handleAllow}
            disabled={requesting || permissionState === 'requesting'}
            className="min-h-[50px] w-full rounded-xl bg-gradient-to-r from-amber-400 via-amber-500 to-orange-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-[0_0_24px_rgba(245,158,11,0.3)] transition-all hover:brightness-105 disabled:opacity-60 cursor-pointer"
          >
            {requesting || permissionState === 'requesting'
              ? 'Waiting for Browser Permission...'
              : 'Allow Camera & Microphone'}
          </button>

          <button
            type="button"
            onClick={onSwitchToText}
            className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#1B1E28] px-4 py-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#232735] cursor-pointer"
          >
            Use Anonymous Text Chat Instead
          </button>
        </div>
      </div>
    </div>
  );
};
