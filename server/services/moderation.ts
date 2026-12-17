import { GoogleGenAI } from '@google/genai';

export interface ModerationResult {
  flagged: boolean;
  shouldPenalize: boolean;
  severity: 'none' | 'low' | 'medium' | 'high' | 'severe';
  language: 'bangla' | 'banglish' | 'english' | 'mixed';
  category:
    | 'clean'
    | 'benign_informal'
    | 'abusive_slang'
    | 'hate_speech'
    | 'harassment'
    | 'threat'
    | 'targeted_insult';
  reason: string;
  usedAiVerification: boolean;
}

export interface AppealReviewResult {
  approved: boolean;
  reviewerNotes: string;
}

const ai = process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

// High-severity explicit slurs, sexual abuse, hate speech, and lethal threats
// across Bangla (Unicode), Banglish (Romanized), and English.
// Strictly excludes harmless casual expressions (e.g., "bhai", "dost", "osthir", "joss", "damn", "wtf").
const SEVERE_PATTERNS: Array<{ regex: RegExp; lang: ModerationResult['language']; cat: ModerationResult['category'] }> = [
  // Bangla Unicode severe abuse & threats
  { regex: /(?:মাগি|খানকি|বেশ্যা|চোদা|চুদ|মাদারচোদ|বাইনচোদ|বোকাচোদা|ভোদা|ধন|নুনু|কুত্তার\s*বাচ্চা|শুয়োরের\s*বাচ্চা|হারামজাদা)/iu, lang: 'bangla', cat: 'abusive_slang' },
  { regex: /(?:মেরে\s*ফেলব|খুন\s*করব|জবাই\s*করব|ধর্ষণ\s*করব|তোর\s*বাড়ি\s*গিয়ে)/iu, lang: 'bangla', cat: 'threat' },
  // Banglish severe abuse & threats
  { regex: /\b(?:magi|khanki|beshya|bessha|choda|chuda|chudi|madarchod|motherchod|bainchod|behenchod|bokachoda|bhoda|buda|khankir\s*pola|kuttar\s*baccha|shuorer\s*baccha|haramjada)\b/i, lang: 'banglish', cat: 'abusive_slang' },
  { regex: /\b(?:tore\s*mairalamu|mere\s*felbo|khun\s*korbo|rape\s*korbo|tor\s*mayre)\b/i, lang: 'banglish', cat: 'threat' },
  // English severe slurs, threats, and explicit sexual harassment
  { regex: /\b(?:nigger|nigga|faggot|kike|chink|spic|retard(?:ed)?|cunt|whore|slut|motherfucker|rapist)\b/i, lang: 'english', cat: 'hate_speech' },
  { regex: /\b(?:i\s*(?:will|am\s*going\s*to|gonna)\s*(?:kill|murder|rape|stab|shoot|doxx)\s*(?:you|u)|kys|kill\s*yourself|go\s*die)\b/i, lang: 'english', cat: 'threat' },
];

// Ambiguous or context-dependent expressions (can be harmless banter OR targeted insult)
const CONTEXT_SENSITIVE_PATTERNS: Array<{ regex: RegExp; lang: ModerationResult['language'] }> = [
  { regex: /(?:শালা|হারামি|বাল|পাগল|গাধা|ছাগল|ফালতু|বেয়াদব|নষ্ট)/iu, lang: 'bangla' },
  { regex: /\b(?:shala|harami|bal|baal|pagol|gadha|chagol|faltu|beyadob|bolod|abbal|kamla|fokinni|bitch|asshole|bastard|idiot|moron|stupid|dumbass|suck\s*my|fuck\s*(?:you|off|u)|dick|pussy|cock|nudes?|send\s*pic)\b/i, lang: 'mixed' },
];

// Friendly / benign context indicators that mitigate casual non-targeted exclamation
const BENIGN_CONTEXT_REGEX = /\b(?:haha|hehe|lol|lmao|rofl|bro|bhai|dost|mama|bandhu|buddy|movie|game|exam|weather|traffic|food|funny|joking|jk|sorry)\b|😂|🤣|😅|😄/i;
const TARGETED_HOSTILE_REGEX = /\b(?:you\s+are|u\s+r|tui\s+ekta|tor\s+ma|tor\s+bon|tor\s+baap|tui\s+sala|shut\s+up|get\s+lost|fuck\s+you|fuck\s+u|send\s+nudes|show\s+boobs)\b|তুই\s+(?:একটা|শালা|হারামি)/i;

function detectScriptLanguage(text: string): ModerationResult['language'] {
  const hasBangla = /[\u0980-\u09FF]/.test(text);
  const hasLatin = /[a-zA-Z]/.test(text);
  if (hasBangla && hasLatin) return 'mixed';
  if (hasBangla) return 'bangla';
  if (/\b(?:ami|tumi|tui|kemon|bhalo|valo|bhai|kothay|ki|keno|korchis|asho|thako)\b/i.test(text)) {
    return 'banglish';
  }
  return 'english';
}

async function classifyWithGemini(text: string): Promise<ModerationResult | null> {
  if (!ai) return null;
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      store: false,
      system_instruction: `You are a safety moderator for Ochinn, an anonymous 18+ chat platform serving Bangladesh and global users.
Analyze the single chat message in Bangla, Banglish (Romanized Bengali), or English.
CRITICAL POLICY:
- Do NOT penalize harmless informal slang, friendly teasing, memes, or non-targeted exclamations (e.g., "bhai osthir", "pagol naki haha", "damn that traffic sucks", "wtf that's crazy", "joss mama").
- ONLY mark shouldPenalize=true for confirmed policy violations: severe abusive slang directed at a person/family, hate speech, sexual harassment / non-consensual sexual solicitation, explicit threats of violence/doxxing, or cruel targeted insults.`,
      input: `Evaluate this chat message for moderation:\n"""${text.slice(0, 600)}"""`,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            shouldPenalize: { type: 'boolean' },
            severity: { type: 'string', enum: ['none', 'low', 'medium', 'high', 'severe'] },
            language: { type: 'string', enum: ['bangla', 'banglish', 'english', 'mixed'] },
            category: {
              type: 'string',
              enum: [
                'clean',
                'benign_informal',
                'abusive_slang',
                'hate_speech',
                'harassment',
                'threat',
                'targeted_insult',
              ],
            },
            reason: { type: 'string' },
          },
          required: ['shouldPenalize', 'severity', 'language', 'category', 'reason'],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Omit<ModerationResult, 'flagged' | 'usedAiVerification'>;
    return {
      flagged: parsed.shouldPenalize,
      shouldPenalize: parsed.shouldPenalize && ['medium', 'high', 'severe'].includes(parsed.severity),
      severity: parsed.severity,
      language: parsed.language,
      category: parsed.category,
      reason: parsed.reason,
      usedAiVerification: true,
    };
  } catch (err) {
    console.warn('[Moderation] Gemini fallback to deterministic context rules:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function moderateMessage(text: string): Promise<ModerationResult> {
  const trimmed = text.trim();
  const baseLang = detectScriptLanguage(trimmed);

  if (!trimmed) {
    return {
      flagged: false,
      shouldPenalize: false,
      severity: 'none',
      language: baseLang,
      category: 'clean',
      reason: 'Empty message',
      usedAiVerification: false,
    };
  }

  // 1. Immediate deterministic catch for unambiguous severe abuse, hate speech, or threats
  for (const rule of SEVERE_PATTERNS) {
    if (rule.regex.test(trimmed)) {
      return {
        flagged: true,
        shouldPenalize: true,
        severity: 'severe',
        language: rule.lang,
        category: rule.cat,
        reason:
          rule.cat === 'threat'
            ? 'Detected threatening or violent language violating Ochinn Safety Guidelines.'
            : rule.cat === 'hate_speech'
              ? 'Detected severe hate speech or discriminatory slur.'
              : 'Detected severe abusive language violating Ochinn Community Guidelines.',
        usedAiVerification: false,
      };
    }
  }

  // 2. Context-sensitive terms: inspect context carefully so harmless slang isn't penalized
  const hasSensitiveTerm = CONTEXT_SENSITIVE_PATTERNS.some((p) => p.regex.test(trimmed));
  const hasTargetedHostility = TARGETED_HOSTILE_REGEX.test(trimmed);
  const hasBenignTone = BENIGN_CONTEXT_REGEX.test(trimmed) && !hasTargetedHostility;

  if (!hasSensitiveTerm && !hasTargetedHostility) {
    return {
      flagged: false,
      shouldPenalize: false,
      severity: 'none',
      language: baseLang,
      category: 'clean',
      reason: 'Message complies with Community Guidelines.',
      usedAiVerification: false,
    };
  }

  // If Gemini API is configured, ask for nuanced Bangla/Banglish/English contextual verification
  if (ai) {
    const aiVerdict = await classifyWithGemini(trimmed);
    if (aiVerdict) {
      return aiVerdict;
    }
  }

  // Deterministic contextual fallback when Gemini is unavailable
  if (hasBenignTone) {
    return {
      flagged: false,
      shouldPenalize: false,
      severity: 'low',
      language: baseLang,
      category: 'benign_informal',
      reason: 'Informal or friendly slang without hostile intent.',
      usedAiVerification: false,
    };
  }

  if (hasTargetedHostility) {
    return {
      flagged: true,
      shouldPenalize: true,
      severity: 'high',
      language: baseLang,
      category: 'harassment',
      reason: 'Detected targeted harassment or abusive expression directed at your chat partner.',
      usedAiVerification: false,
    };
  }

  // Non-targeted mild profanity on its own without hostility is warned/ignored rather than banned
  return {
    flagged: true,
    shouldPenalize: false,
    severity: 'low',
    language: baseLang,
    category: 'benign_informal',
    reason: 'Mild informal expression; no penalty issued.',
    usedAiVerification: false,
  };
}

export async function evaluateModerationAppeal(params: {
  evidenceExcerpt: string;
  originalReason: string;
  severity: string;
  explanation: string;
}): Promise<AppealReviewResult> {
  // Never automatically overturn severe hate speech or lethal threats
  for (const rule of SEVERE_PATTERNS) {
    if (rule.regex.test(params.evidenceExcerpt)) {
      return {
        approved: false,
        reviewerNotes:
          'Appeal denied: The flagged message contained explicit severe abuse, slurs, or threatening language prohibited under Ochinn Safety Guidelines.',
      };
    }
  }

  if (ai) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction: `You review moderation appeals on Ochinn (Bangla, Banglish, English anonymous chat).
Approve the appeal (approved=true) if the flagged phrase could reasonably be harmless friendly slang, an idiom, song lyric, or a false positive given the user's explanation, and is NOT a direct threat, hate slur, or sexual harassment.
Deny (approved=false) if it was genuinely abusive harassment or threatening.`,
        input: JSON.stringify({
          flaggedMessage: params.evidenceExcerpt,
          originalReason: params.originalReason,
          severity: params.severity,
          userExplanation: params.explanation,
        }),
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              approved: { type: 'boolean' },
              reviewerNotes: { type: 'string' },
            },
            required: ['approved', 'reviewerNotes'],
          },
        },
      });
      const raw = interaction.output_text?.trim();
      if (raw) {
        return JSON.parse(raw) as AppealReviewResult;
      }
    } catch (err) {
      console.warn('[Appeal] Gemini appeal review failed, using deterministic check:', err);
    }
  }

  // Deterministic appeal review for non-severe borderline cases with a sincere explanation
  if (params.severity !== 'severe' && params.explanation.trim().length >= 12) {
    return {
      approved: true,
      reviewerNotes:
        'Appeal approved after contextual review. Access has been restored — please continue keeping conversations respectful.',
    };
  }

  return {
    approved: false,
    reviewerNotes:
      'Appeal could not be overturned. Access will automatically restore once your 5-minute cooldown expires.',
  };
}
