import React from 'react';
import { ArrowLeft } from 'lucide-react';
import type { ActivePage } from '../types/ochin';

interface PolicyPagesProps {
  page: Exclude<ActivePage, 'home'>;
  onBack: () => void;
}

export const PolicyPages: React.FC<PolicyPagesProps> = ({ page, onBack }) => {
  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:py-14">
      <button
        type="button"
        onClick={onBack}
        className="mb-8 inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-amber-300 transition-colors hover:text-amber-200 cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Ochinn Home
      </button>

      {page === 'safety' && (
        <article className="space-y-8 rounded-2xl border border-white/10 bg-[#15171F] p-6 sm:p-10">
          <header className="border-b border-white/10 pb-6">
            <p className="text-xs font-medium text-amber-400">Ochinn Safety Framework</p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Safety Guidelines
            </h1>
            <p className="mt-3 text-base text-slate-300">
              Your safety comes first. Ochinn is strictly for adults aged 18 and above and provides
              instant tools to end, report, and block any interaction.
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">01. Protect Your Identity</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Never share your full name, phone number, home address, workplace, school, financial
              details, or social media handles with strangers. Keep personal photos and private
              documents out of camera view before starting a video chat.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">02. Instant Disconnect Controls</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              If a stranger makes you uncomfortable at any moment, click <strong>Report</strong>,{' '}
              <strong>Block</strong>, or <strong>Leave Conversation</strong>. Blocking and reporting
              immediately sever the WebRTC video and text connection and ensure you will never be
              rematched with that person.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">03. Anti-Abuse &amp; Anti-Weaponization</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Our safety engine detects hate speech, threats, harassment, and severe abusive slang
              in Bangla, Banglish, and English while avoiding false penalties on harmless casual
              conversation. Users cannot weaponize false reports to penalize innocent peers without
              corroboration.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">04. Camera &amp; Microphone Control</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Ochinn requests explicit camera and microphone permission and displays live permission
              indicators at all times. You can mute your microphone or turn off your camera with one
              tap during any session, or choose Text Chat whenever you prefer not to share video.
            </p>
          </section>
        </article>
      )}

      {page === 'guidelines' && (
        <article className="space-y-8 rounded-2xl border border-white/10 bg-[#15171F] p-6 sm:p-10">
          <header className="border-b border-white/10 pb-6">
            <p className="text-xs font-medium text-amber-400">Respectful Conversations</p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Community Guidelines
            </h1>
            <p className="mt-3 text-base text-slate-300">
              Ochinn connects people across Bangladesh and around the world. Treat every stranger with
              basic human dignity.
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">Strictly Prohibited Behavior</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-300">
              <li>Users under 18 years of age are strictly prohibited from using Ochinn.</li>
              <li>Abusive slang, targeted personal insults, or harassment in Bangla, Banglish, or English.</li>
              <li>Hate speech targeting religion, ethnicity, gender, nationality, disability, or identity.</li>
              <li>Threats of violence, blackmail, doxxing, or intimidation.</li>
              <li>Unsolicited nudity, sexually explicit acts on camera, or non-consensual sexual solicitation.</li>
              <li>Automated spam bots, commercial advertising, phishing links, or impersonation.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">Context-Aware Language Moderation</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Casual, friendly expressions and harmless banter are welcome. Our moderation system
              evaluates context and severity before issuing a penalty. Confirmed violations result
              in immediate conversation termination and a server-enforced 5-minute cooldown. If you
              believe a restriction was issued in error, you can submit an appeal directly from the
              restriction notice.
            </p>
          </section>
        </article>
      )}

      {page === 'privacy' && (
        <article className="space-y-8 rounded-2xl border border-white/10 bg-[#15171F] p-6 sm:p-10">
          <header className="border-b border-white/10 pb-6">
            <p className="text-xs font-medium text-amber-400">Zero Conversation History</p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Privacy Policy
            </h1>
            <p className="mt-3 text-base text-slate-300">
              Ochinn is architected around strict ephemerality. Conversations exist only in the moment.
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">01. What We Never Store</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-300">
              <li>We do <strong className="text-white">not</strong> save, archive, or log text chat messages after delivery.</li>
              <li>We do <strong className="text-white">not</strong> record, store, or snapshot video or audio streams.</li>
              <li>We do <strong className="text-white">not</strong> create public user profiles, friend lists, or searchable accounts.</li>
              <li>When you click Next or Leave, all messages are permanently wiped from memory and screen.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">02. Minimum Security Metadata</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              To enforce 5-minute moderation restrictions, prevent spam bots, honor user blocks, and
              route Bangladeshi vs Worldwide matching, Ochinn stores short-lived cryptographic hashes
              (HMAC-SHA256) of session identifiers and network addresses. Raw IP addresses are never
              shared with other users or stored in plain text.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">03. Peer-to-Peer WebRTC Notice</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Live video and audio run over WebRTC peer-to-peer connections using STUN/TURN
              infrastructure. Signaling messages are relayed securely by the Ochinn server solely to
              establish the call and are discarded immediately when the session ends.
            </p>
          </section>
        </article>
      )}

      {page === 'terms' && (
        <article className="space-y-8 rounded-2xl border border-white/10 bg-[#15171F] p-6 sm:p-10">
          <header className="border-b border-white/10 pb-6">
            <p className="text-xs font-medium text-amber-400">Platform Agreement</p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Terms of Service
            </h1>
            <p className="mt-3 text-base text-slate-300">
              By accessing or using Ochinn, you agree to these Terms of Service and confirm that you
              are at least 18 years old.
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">01. Eligibility (18+ Only)</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Ochinn is strictly intended for adults aged 18 years or older. Minors are not permitted
              to access text or video chat rooms.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">02. Free Access</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              All core random text and video chat features on Ochinn are provided completely free of
              charge. No registration or payment is required to use the service.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">03. User Responsibility &amp; Moderation</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              You are solely responsible for your conduct, spoken words, camera feed, and text
              messages. Ochinn reserves the right to immediately terminate sessions and enforce
              temporary or extended access restrictions for violations of our Community and Safety
              Guidelines.
            </p>
          </section>
        </article>
      )}

      {page === 'creator' && (
        <article className="space-y-8 rounded-2xl border border-white/10 bg-[#15171F] p-6 sm:p-10">
          <header className="border-b border-white/10 pb-6">
            <p className="text-xs font-medium text-emerald-400">About the Creator</p>
            <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Anonymous
            </h1>
            <p className="mt-3 text-base text-slate-300">
              Studying Computer Science and Engineering (CSE) at Khulna University of Engineering
              and Technology (KUET).
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">Vision Behind Ochinn</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Ochinn was built to bring back simple, spontaneous one-to-one conversations online with
              modern privacy standards, dedicated Bangladeshi and Worldwide matching, and automated
              protection against abuse.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-white">Academic Background</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Currently studying Computer Science and Engineering (CSE) at Khulna University of
              Engineering and Technology (KUET), with a focus on real-time web systems, WebRTC
              networking, and safe community software.
            </p>
          </section>
        </article>
      )}
    </main>
  );
};
