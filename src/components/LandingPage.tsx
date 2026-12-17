import React, { useState } from 'react';
import { Globe, MapPin, MessageSquare, Shield, Video } from 'lucide-react';
import type { ActivePage, ChatMode, GeoInfo, RegionMode, RestrictionInfo } from '../types/ochin';

interface LandingPageProps {
  onlineCount: number | null;
  isOnline: boolean;
  wsConnected: boolean;
  transport: 'connecting' | 'ws' | 'http' | 'offline';
  geo: GeoInfo | null;
  restriction: RestrictionInfo | null;
  selectedRegion: RegionMode;
  onSelectRegion: (region: RegionMode) => void;
  ageConfirmed: boolean;
  onToggleAgeConfirmed: (checked: boolean) => void;
  onStartChat: (mode: ChatMode) => void;
  onNavigate: (page: ActivePage) => void;
  selectorRef: React.RefObject<HTMLDivElement | null>;
  onRequestVideoEntry: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onlineCount,
  isOnline,
  wsConnected,
  transport,
  geo,
  restriction,
  selectedRegion,
  onSelectRegion,
  ageConfirmed,
  onToggleAgeConfirmed,
  onStartChat,
  onNavigate,
  selectorRef,
  onRequestVideoEntry,
}) => {
  const [validationError, setValidationError] = useState<string | null>(null);

  const checkOnlineAndReady = (): boolean => {
    if (!isOnline || transport === 'offline') {
      setValidationError(
        'No internet connection detected. Please connect to the internet to match and chat with strangers.'
      );
      return false;
    }
    if (!wsConnected) {
      setValidationError(
        'Still connecting to Ochinn online servers. Please wait a moment and try again.'
      );
      return false;
    }
    return true;
  };

  const handleVideoClick = () => {
    if (!checkOnlineAndReady()) return;
    if (restriction) {
      setValidationError(
        'Your chat access is currently restricted. Wait for the countdown or submit an appeal above.'
      );
      return;
    }
    if (!ageConfirmed) {
      setValidationError(
        'Please confirm that you are 18 years or older and accept our guidelines.'
      );
      return;
    }
    setValidationError(null);
    onRequestVideoEntry();
  };

  const handleTextClick = () => {
    if (!checkOnlineAndReady()) return;
    if (restriction) {
      setValidationError(
        'Your chat access is currently restricted. Wait for the countdown or submit an appeal above.'
      );
      return;
    }
    if (!ageConfirmed) {
      setValidationError(
        'Please confirm that you are 18 years or older and accept our guidelines.'
      );
      return;
    }
    setValidationError(null);
    onStartChat('text');
  };

  return (
    <div className="relative flex min-h-[calc(100dvh-65px)] flex-col items-center justify-center px-4 py-10 sm:px-6">
      {/* Subtle radial glow behind the brand header */}
      <div
        className="pointer-events-none absolute top-16 left-1/2 -z-10 h-72 w-72 -translate-x-1/2 rounded-full bg-emerald-500/12 blur-[90px]"
        aria-hidden="true"
      />

      <main ref={selectorRef} className="w-full max-w-md text-center">
        {/* Bold Brand Headline with Inline Green Ochin Logo */}
        <h1 className="inline-flex items-center justify-center gap-3 font-display text-4xl font-bold tracking-wider text-white sm:text-5xl">
          <svg
            viewBox="0 0 48 48"
            className="h-11 w-11 shrink-0 drop-shadow-[0_0_14px_rgba(16,185,129,0.45)] sm:h-12 sm:w-12"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="ochinGreenLogo" x1="6" y1="40" x2="42" y2="8" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#059669" />
                <stop offset="50%" stopColor="#10B981" />
                <stop offset="100%" stopColor="#6EE7B7" />
              </linearGradient>
            </defs>
            {/* Left overlapping stranger chat portal */}
            <path
              d="M8 17C8 13.6863 10.6863 11 14 11H24C27.3137 11 30 13.6863 30 17V25C30 28.3137 27.3137 31 24 31H16L10 36V30.2C8.7652 29.1003 8 27.5159 8 25.75V17Z"
              stroke="url(#ochinGreenLogo)"
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
            {/* Right overlapping live camera lens frame */}
            <path
              d="M21 20C21 17.7909 22.7909 16 25 16H34C37.3137 16 40 18.6863 40 22V29C40 32.3137 37.3137 35 34 35H25C22.7909 35 21 33.2091 21 31V20Z"
              fill="#0D0E12"
              stroke="url(#ochinGreenLogo)"
              strokeWidth="2.8"
            />
            {/* Inner live connection aperture dot */}
            <circle cx="30.5" cy="25.5" r="4.2" fill="url(#ochinGreenLogo)" />
          </svg>
          <span>OCHINN</span>
        </h1>
        <p className="mt-2.5 text-sm font-medium text-slate-300 sm:text-base">
          Talk to Strangers. Make New Connections.
        </p>

        {/* Quiet Unboxed Live Status Metadata */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-400">
          {!isOnline || transport === 'offline' ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-rose-400">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400" aria-hidden="true" />
              Offline — Connect to internet
            </span>
          ) : wsConnected && onlineCount !== null ? (
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              <span className="font-mono tabular-nums font-semibold text-white">
                {onlineCount.toLocaleString()}
              </span>{' '}
              online
            </span>
          ) : (
            <span>Connecting...</span>
          )}
          <span aria-hidden="true">·</span>
          <span>18+ Adults Only</span>
          <span aria-hidden="true">·</span>
          <span>100% Free</span>
        </div>

        {/* Region Selector */}
        <div className="mt-7 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-[#15171F] p-1.5">
          <button
            type="button"
            onClick={() => {
              onSelectRegion('bangladesh');
              setValidationError(null);
            }}
            aria-pressed={selectedRegion === 'bangladesh'}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
              selectedRegion === 'bangladesh'
                ? 'bg-[#232634] text-amber-300 shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Bangladesh</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectRegion('worldwide');
              setValidationError(null);
            }}
            aria-pressed={selectedRegion === 'worldwide'}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
              selectedRegion === 'worldwide'
                ? 'bg-[#232634] text-amber-300 shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Worldwide</span>
          </button>
        </div>

        {selectedRegion === 'bangladesh' &&
          geo?.source === 'proxy_header' &&
          !geo.isBangladesh && (
            <p className="mt-2.5 text-xs text-amber-300">
              Your network is outside Bangladesh ({geo.countryCode}). Switch to Worldwide mode to match.
            </p>
          )}

        {/* 18+ Age Confirmation */}
        <label className="mt-4 flex min-h-[44px] cursor-pointer items-start gap-3 rounded-2xl border border-white/10 bg-[#15171F]/80 p-3.5 text-left transition-colors hover:border-white/20">
          <input
            type="checkbox"
            checked={ageConfirmed}
            onChange={(e) => {
              onToggleAgeConfirmed(e.target.checked);
              if (e.target.checked) setValidationError(null);
            }}
            className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-[#0D0E12] text-amber-400 focus:ring-amber-400"
          />
          <span className="text-xs leading-relaxed text-slate-300">
            I confirm I am <strong className="text-white">18+</strong> and agree to Ochinn’s{' '}
            <button
              type="button"
              onClick={() => onNavigate('terms')}
              className="font-semibold text-amber-300 underline underline-offset-2 hover:text-amber-200 cursor-pointer"
            >
              Terms
            </button>
            ,{' '}
            <button
              type="button"
              onClick={() => onNavigate('privacy')}
              className="font-semibold text-amber-300 underline underline-offset-2 hover:text-amber-200 cursor-pointer"
            >
              Privacy
            </button>{' '}
            &amp;{' '}
            <button
              type="button"
              onClick={() => onNavigate('guidelines')}
              className="font-semibold text-amber-300 underline underline-offset-2 hover:text-amber-200 cursor-pointer"
            >
              Guidelines
            </button>
            .
          </span>
        </label>

        {validationError && (
          <p className="mt-3 text-xs font-medium text-rose-400" role="alert">
            {validationError}
          </p>
        )}

        {/* Stacked Action Buttons */}
        <div className="mt-5 flex flex-col gap-3.5">
          {/* Bright Amber/Gold Primary CTA */}
          <button
            type="button"
            onClick={handleVideoClick}
            disabled={Boolean(restriction) || !isOnline || transport === 'offline'}
            className="flex min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-orange-400 px-6 py-4 text-base font-bold tracking-wide text-slate-950 shadow-[0_0_32px_rgba(245,158,11,0.35)] transition-all hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <Video className="h-5 w-5 text-slate-950" aria-hidden="true" />
            <span>START VIDEO CHAT</span>
          </button>

          {/* Dark Sleek Secondary Buttons */}
          <button
            type="button"
            onClick={handleTextClick}
            disabled={Boolean(restriction) || !isOnline || transport === 'offline'}
            className="flex min-h-[54px] w-full items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#15171F] px-6 py-3.5 text-sm font-semibold tracking-wide text-slate-100 transition-colors hover:border-white/25 hover:bg-[#1C1F2A] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <MessageSquare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span>START TEXT CHAT</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('safety')}
            className="flex min-h-[54px] w-full items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#15171F] px-6 py-3.5 text-sm font-semibold tracking-wide text-slate-300 transition-colors hover:border-white/25 hover:bg-[#1C1F2A] hover:text-white cursor-pointer"
          >
            <Shield className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <span>SAFETY &amp; GUIDELINES</span>
          </button>
        </div>

        {/* Quiet Footer Links */}
        <footer className="mt-10 border-t border-white/10 pt-6">
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => onNavigate('safety')}
              className="hover:text-white hover:underline underline-offset-4 cursor-pointer"
            >
              Safety Guidelines
            </button>
            <button
              type="button"
              onClick={() => onNavigate('guidelines')}
              className="hover:text-white hover:underline underline-offset-4 cursor-pointer"
            >
              Community Guidelines
            </button>
            <button
              type="button"
              onClick={() => onNavigate('privacy')}
              className="hover:text-white hover:underline underline-offset-4 cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onNavigate('terms')}
              className="hover:text-white hover:underline underline-offset-4 cursor-pointer"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => onNavigate('creator')}
              className="hover:text-white hover:underline underline-offset-4 cursor-pointer"
            >
              Creator
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
};
