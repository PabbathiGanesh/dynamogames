import { useEffect } from 'react';
import { ArrowRight, ArrowUpRight, Mail, MessageSquare } from 'lucide-react';
import { getActiveSocialLinks, getContactConfig } from '../config/social.ts';
import { SocialLinks } from './SocialLinks.tsx';
import { Button } from './ui/index.ts';

interface AboutViewProps {
  onStartAuction: () => void;
}

const HOW_TO_PLAY_STEPS: ReadonlyArray<{ step: string; title: string; body: string }> = [
  {
    step: '1',
    title: 'Pick a mode and franchise',
    body: 'Start a solo room against 9 AI teams or create a private 6-character code to play with friends. No account or password is required.',
  },
  {
    step: '2',
    title: 'Bid or skip on live lots',
    body: 'Each valid bid resets the 10-second shot clock with IPL-style increments. Press Skip (or S on desktop) to pass on a lot cleanly.',
  },
  {
    step: '3',
    title: 'Manage purse and overseas slots',
    body: 'Every franchise starts with its retained core and remaining purse. The auction table enforces the 25-player squad cap, 8 overseas slots, and minimum squad reserve.',
  },
  {
    step: '4',
    title: 'Review and share your squad',
    body: 'When the auction finishes, inspect full squads, unsold lots, and bid logs, export a CSV, or download a 1080×1920 squad card.',
  },
];

const CAPABILITIES: ReadonlyArray<{ title: string; description: string }> = [
  {
    title: 'Solo vs 9 AI desks',
    description:
      'Play any franchise while rule-based AI managers track purses, role needs, and overseas slots in real time.',
  },
  {
    title: 'Multiplayer rooms',
    description:
      'Invite friends with a room code or WhatsApp link, sync live countdowns across devices, and keep your seat with a guest recovery code.',
  },
  {
    title: 'Auctioneer voice & audio',
    description:
      'Optional Indian English auctioneer voice with gavel knocks, bid callouts, speed and volume sliders, and team pronunciation test.',
  },
  {
    title: 'Fast AI resolution on skip',
    description:
      'When every human manager skips a lot, AI teams settle the lot right away and record the outcome in Bid activity.',
  },
  {
    title: 'Full squad reports & CSV export',
    description:
      'Inspect every team’s retained players, auction buys, remaining purse, unsold lots, and complete timestamped bid history.',
  },
  {
    title: 'Shareable squad cards',
    description:
      'Share your finished squad on WhatsApp, X, Facebook, or Telegram, or save a 1080×1920 PNG card for Stories and Status.',
  },
];

export function AboutView({ onStartAuction }: AboutViewProps) {
  const activeSocialLinks = getActiveSocialLinks();
  const contact = getContactConfig();
  const hasDirectContact = Boolean(contact.formUrl || contact.email);
  const hasContactSection = hasDirectContact || activeSocialLinks.length > 0;

  // Scroll smoothly when visiting /about#contact directly
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#contact') {
      const timer = window.setTimeout(() => {
        document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, []);

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-12 sm:space-y-16">
      {/* Section 1: Intro */}
      <section className="space-y-5 pb-10 border-b border-[#222E3E]">
        <div className="text-xs font-medium text-[#8899AE]">About Cricket Arena</div>
        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#F3F6FA] max-w-3xl leading-[1.06]">
          Run your own IPL 2027 auction room in the browser
        </h1>
        <p className="text-sm sm:text-base text-[#A3B2C6] leading-relaxed max-w-2xl">
          Cricket Arena is a fan-made IPL 2027 mock auction game. Jump in as a guest with no sign-up,
          take charge of a franchise’s remaining purse and retained core, and bid against 9 AI desks
          or friends in real time.
        </p>
        <div className="pt-1">
          <Button variant="primary" size="lg" onClick={onStartAuction}>
            <span>Start an auction</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>
      </section>

      {/* Section 2: How to Play */}
      <section id="how-to-play" className="scroll-mt-24 space-y-6">
        <div className="space-y-1.5">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F3F6FA] tracking-tight">
            How to play
          </h2>
          <p className="text-sm text-[#A3B2C6] max-w-xl">
            Four quick steps from choosing your team to finishing your squad.
          </p>
        </div>

        <ol className="bg-[#121923] border border-[#222E3E] rounded-xl divide-y divide-[#222E3E]">
          {HOW_TO_PLAY_STEPS.map((item) => (
            <li key={item.step} className="p-5 sm:p-6 flex items-start gap-4">
              <span className="w-7 h-7 rounded-lg bg-[#182230] border border-[#314258] font-mono text-xs font-bold text-[#E0B341] inline-flex items-center justify-center shrink-0 mt-0.5">
                {item.step}
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-[#F3F6FA]">{item.title}</h3>
                <p className="text-sm text-[#A3B2C6] mt-1 leading-relaxed">{item.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Section 3: What's Included */}
      <section className="space-y-6">
        <div className="space-y-1.5">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F3F6FA] tracking-tight">
            What’s included
          </h2>
          <p className="text-sm text-[#A3B2C6] max-w-xl">
            Designed for clear, fast auction play on phone, tablet, and desktop.
          </p>
        </div>

        <div className="bg-[#121923] border border-[#222E3E] rounded-xl grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px md:bg-[#222E3E] overflow-hidden">
          {CAPABILITIES.map((item) => (
            <div key={item.title} className="bg-[#121923] p-5 sm:p-6 space-y-1.5">
              <h3 className="text-base font-semibold text-[#F3F6FA]">{item.title}</h3>
              <p className="text-sm text-[#A3B2C6] leading-relaxed">{item.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 4: Contact Us & Social Links (empty links hidden automatically) */}
      {hasContactSection && (
        <section id="contact" className="scroll-mt-24 space-y-5 pt-8 border-t border-[#222E3E]">
          <div className="space-y-1">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F3F6FA] tracking-tight">
              Contact us
            </h2>
            <p className="text-sm text-[#A3B2C6]">
              {hasDirectContact
                ? 'Send feedback, report a bug, or follow along for updates.'
                : 'Follow us for updates and community rooms.'}
            </p>
          </div>

          {hasDirectContact && (
            <div className="flex flex-wrap items-center gap-3">
              {contact.formUrl && (
                <a
                  href={contact.formUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B1017] bg-[#E0B341] hover:bg-[#ECC35A] rounded-[10px] transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Send feedback / report a bug</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>
              )}
              {contact.email && (
                <a
                  href={`mailto:${contact.email}`}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#F3F6FA] bg-[#182230] hover:bg-[#223044] border border-[#314258] rounded-[10px] transition-colors whitespace-nowrap shrink-0"
                >
                  <Mail className="w-4 h-4 text-[#A3B2C6] shrink-0" aria-hidden="true" />
                  <span>{contact.email}</span>
                </a>
              )}
            </div>
          )}

          <SocialLinks variant="about" />
        </section>
      )}

      {/* Section 5: Data & sources + Disclaimer */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
        <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5 sm:p-6 space-y-2">
          <h2 className="text-sm font-semibold text-[#F3F6FA]">Data &amp; sources</h2>
          <p className="text-xs sm:text-sm text-[#A3B2C6] leading-relaxed">
            Player pools, auction sets, retained squads, and starting purses reflect publicly
            announced IPL 2027 auction information. Retention prices that were not publicly
            disclosed are shown as Undisclosed.
          </p>
        </div>

        <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-5 sm:p-6 space-y-2">
          <h2 className="text-sm font-semibold text-[#F3F6FA]">Disclaimer</h2>
          <p className="text-xs sm:text-sm text-[#A3B2C6] leading-relaxed">
            Cricket Arena is a fan-made game and is not affiliated with, endorsed by, or connected
            to the IPL, BCCI or any franchise.
          </p>
        </div>
      </section>
    </div>
  );
}
