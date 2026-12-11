import { useEffect } from 'react';
import { ArrowRight, ArrowUpRight, Mail, MessageSquare } from 'lucide-react';
import { getActiveSocialLinks, getContactConfig } from '../config/social.ts';
import { SocialLinks } from './SocialLinks.tsx';

interface AboutViewProps {
  onStartAuction: () => void;
}

const FEATURES: ReadonlyArray<{ number: string; title: string; description: string }> = [
  {
    number: '01',
    title: 'Solo vs 9 AI Teams',
    description:
      'Pick any of the 10 IPL franchises and go head-to-head against 9 smart AI managers that track budgets, squad slots, and overseas caps in real time.',
  },
  {
    number: '02',
    title: 'Multiplayer Rooms',
    description:
      'Create a private 6-character room code and invite friends to manage rival franchises together with synced live countdowns and guest recovery codes.',
  },
  {
    number: '03',
    title: 'Live Bidding',
    description:
      'Experience fast-paced server-authoritative bidding with IPL-style increments, a 10-second shot clock, and automatic purse and minimum-squad protection.',
  },
  {
    number: '04',
    title: 'Auctioneer Voice',
    description:
      'Enable the built-in Indian English auctioneer voice with gavel knocks, live bid callouts, volume and speed controls, and a quick pronunciation test.',
  },
  {
    number: '05',
    title: 'Skip Option',
    description:
      'Not interested in a player? Use Skip (or press S on desktop) to pass cleanly — when all human managers skip, AI teams resolve the lot quickly.',
  },
  {
    number: '06',
    title: 'Squad Reports',
    description:
      'Review full post-auction rosters, overseas counts, remaining purses, unsold player pools, complete bid histories, and downloadable CSV exports.',
  },
  {
    number: '07',
    title: 'Share Results',
    description:
      'Share your finished squad on WhatsApp, X, Facebook, or Telegram, or download a 1080×1920 story card ready for Instagram Stories and WhatsApp Status.',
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
    <div className="max-w-[1080px] mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-12 sm:space-y-16">
      {/* Section 1: What is Cricket Arena */}
      <section className="space-y-6 pb-10 border-b border-[#1F2B38]">
        <div className="text-xs font-medium text-[#D4AF37]">About Cricket Arena</div>
        <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white max-w-3xl">
          Fan-Made IPL 2027 Mock Auction Simulator
        </h1>
        <p className="text-sm sm:text-base text-[#CBD5E1] leading-relaxed max-w-2xl">
          Cricket Arena lets cricket fans step into the auction room and build their dream IPL 2027
          franchise squad right in the browser. Jump in instantly as a guest with no sign-up
          required, manage official remaining purses and retained cores, and compete against AI
          franchises or friends in real time.
        </p>
        <div className="pt-1">
          <button
            type="button"
            onClick={onStartAuction}
            className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Start an Auction</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Section 2: Features */}
      <section className="space-y-6">
        <div className="space-y-2">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            What You Can Do
          </h2>
          <p className="text-sm text-[#94A3B8] max-w-2xl">
            Built for authentic IPL auction strategy on desktop, tablet, and mobile.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {FEATURES.map((feature, idx) => (
            <div
              key={feature.number}
              className={`bg-[#111922] border border-[#1F2B38] rounded-xl p-5 sm:p-6 space-y-2.5 ${
                idx === 0 ? 'md:col-span-2 lg:col-span-2' : ''
              }`}
            >
              <div className="font-mono text-xs font-semibold text-[#D4AF37] tabular-nums">
                {feature.number}
              </div>
              <h3 className="text-base font-semibold text-white">{feature.title}</h3>
              <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
                {feature.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 3: Contact Us & Social Links (empty links hidden automatically) */}
      {hasContactSection && (
        <section id="contact" className="scroll-mt-24 space-y-5 pt-4 border-t border-[#1F2B38]">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Contact Us
            </h2>
            <p className="text-sm text-[#94A3B8]">
              {hasDirectContact
                ? 'Send feedback, report a bug, or follow us for updates.'
                : 'Follow us for updates'}
            </p>
          </div>

          {hasDirectContact && (
            <div className="flex flex-wrap items-center gap-3">
              {contact.formUrl && (
                <a
                  href={contact.formUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span>Send feedback / report a bug</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                </a>
              )}
              {contact.email && (
                <a
                  href={`mailto:${contact.email}`}
                  className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] hover:border-[#2B3B4E] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Mail className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <span>{contact.email}</span>
                </a>
              )}
            </div>
          )}

          <SocialLinks variant="about" />
        </section>
      )}

      {/* Section 4: Disclaimer */}
      <section className="bg-[#111922] border border-[#1F2B38] rounded-xl p-5 sm:p-6 space-y-2">
        <h2 className="text-sm font-semibold text-white">Disclaimer</h2>
        <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
          Cricket Arena is a fan-made game and is not affiliated with, endorsed by, or connected to
          the IPL, BCCI or any franchise.
        </p>
      </section>
    </div>
  );
}
