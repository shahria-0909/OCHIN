import React from 'react';
import type { ActivePage } from '../types/ochin';

interface TopNavProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  onStartAction: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({ activePage, onNavigate, onStartAction }) => {
  const linkClass = (page: ActivePage) =>
    `text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
      activePage === page
        ? 'text-amber-400 underline decoration-amber-400 decoration-2 underline-offset-4'
        : 'text-slate-400 hover:text-white hover:underline hover:underline-offset-4'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0D0E12]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        {/* Zone 1: Single clean wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          Ochinn
        </button>

        {/* Zone 2: 5 concise single-line navigation links */}
        <nav className="hidden sm:flex items-center gap-6" aria-label="Primary">
          <button type="button" onClick={() => onNavigate('safety')} className={linkClass('safety')}>
            Safety
          </button>
          <button type="button" onClick={() => onNavigate('guidelines')} className={linkClass('guidelines')}>
            Guidelines
          </button>
          <button type="button" onClick={() => onNavigate('privacy')} className={linkClass('privacy')}>
            Privacy
          </button>
          <button type="button" onClick={() => onNavigate('terms')} className={linkClass('terms')}>
            Terms
          </button>
          <button type="button" onClick={() => onNavigate('creator')} className={linkClass('creator')}>
            Creator
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onStartAction}
            className="min-h-[40px] rounded-xl border border-white/15 bg-[#161821] px-4 py-2 text-xs font-semibold text-white transition-colors hover:border-amber-400/50 hover:bg-[#1E212D] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Start Chat
          </button>
        </div>
      </div>
    </header>
  );
};
