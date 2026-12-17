export type ChatMode = 'text' | 'video';
export type RegionMode = 'bangladesh' | 'worldwide';
export type ActivePage = 'home' | 'safety' | 'guidelines' | 'privacy' | 'terms' | 'creator';

export interface GeoInfo {
  countryCode: string;
  isBangladesh: boolean;
  source: 'proxy_header' | 'locale_hint' | 'unknown';
}

export interface AppealInfo {
  id: string;
  status: 'pending' | 'approved' | 'denied';
  reviewerNotes: string | null;
}

export interface RestrictionInfo {
  id: string;
  reason: string;
  languageDetected: string;
  endsAt: number;
  evidenceExcerpt: string;
  appeal?: AppealInfo | null;
}

export interface EphemeralMessage {
  id: string;
  sender: 'you' | 'stranger' | 'system';
  text: string;
  sentAt: number;
}

export type MatchPhase =
  | 'idle'
  | 'searching'
  | 'waiting_extended'
  | 'timeout'
  | 'matched'
  | 'ended'
  | 'error';

export type ReportCategory =
  | 'harassment'
  | 'hate_speech'
  | 'nudity_sexual'
  | 'underage_concern'
  | 'spam_bot'
  | 'threats'
  | 'other';
