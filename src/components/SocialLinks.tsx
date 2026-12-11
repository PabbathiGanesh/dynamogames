import { ArrowUpRight } from 'lucide-react';
import { getActiveSocialLinks, type SocialPlatformId } from '../config/social.ts';

interface SocialLinksProps {
  variant: 'about' | 'results' | 'footer';
  className?: string;
}

/**
 * Simple geometric inline SVG icons (no copied external brand artwork).
 */
function SocialIcon({ id, className = 'w-4 h-4' }: { id: SocialPlatformId; className?: string }) {
  if (id === 'x') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d="M4.5 4.5L19.5 19.5" />
        <path d="M19.5 4.5L4.5 19.5" />
      </svg>
    );
  }

  if (id === 'instagram') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  if (id === 'youtube') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <rect x="2.5" y="5.5" width="19" height="13" rx="3.5" />
        <polygon points="10,9.2 15.5,12 10,14.8" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  // WhatsApp Channel (simple speech bubble with handset stroke)
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M20 11.5a8 8 0 0 1-11.9 7L4 20l1.5-4.1A8 8 0 1 1 20 11.5Z" />
      <path d="M9.4 9.2c.2-.5.5-.5.8-.5h.5c.2 0 .4.1.5.4l.7 1.6c.1.2 0 .5-.1.6l-.5.6c.5.9 1.3 1.7 2.2 2.2l.6-.5c.2-.2.4-.2.6-.1l1.6.7c.3.1.4.3.4.5v.5c0 .3-.1.6-.5.8-.5.3-1.4.4-2.7-.1-1.3-.5-2.7-1.6-3.7-3-1-1.3-1.3-2.4-.9-3.7Z" />
    </svg>
  );
}

const ACCENT_BY_PLATFORM: Record<SocialPlatformId, string> = {
  youtube: 'text-[#F87171] group-hover:text-[#FCA5A5]',
  x: 'text-[#E2E8F0] group-hover:text-white',
  instagram: 'text-[#F472B6] group-hover:text-[#F9A8D4]',
  whatsapp: 'text-[#22C55E] group-hover:text-[#4ADE80]',
};

export function SocialLinks({ variant, className = '' }: SocialLinksProps) {
  const links = getActiveSocialLinks();
  if (links.length === 0) return null;

  if (variant === 'about') {
    const gridCols =
      links.length === 1
        ? 'grid-cols-1 max-w-md'
        : links.length === 2
          ? 'grid-cols-1 sm:grid-cols-2'
          : links.length === 4
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
            : 'grid-cols-1 sm:grid-cols-3';

    return (
      <div className={`grid ${gridCols} gap-4 ${className}`}>
        {links.map((item) => (
          <a
            key={item.id}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-start justify-between gap-3 p-5 bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] hover:border-[#2B3B4E] rounded-xl transition-colors"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className={`mt-0.5 shrink-0 transition-colors ${ACCENT_BY_PLATFORM[item.id]}`}>
                <SocialIcon id={item.id} className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="text-base font-semibold text-white">{item.label}</div>
                <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">{item.description}</p>
              </div>
            </div>
            <ArrowUpRight className="w-4 h-4 text-[#64748B] group-hover:text-white shrink-0 mt-1 transition-colors" />
          </a>
        ))}
      </div>
    );
  }

  if (variant === 'results') {
    return (
      <div className={`space-y-2.5 ${className}`}>
        <div className="text-xs font-medium text-[#94A3B8]">Join our community</div>
        <div className="flex flex-wrap items-center gap-2.5">
          {links.map((item) => (
            <a
              key={item.id}
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#E2E8F0] bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] hover:border-[#2B3B4E] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <SocialIcon id={item.id} className={`w-4 h-4 ${ACCENT_BY_PLATFORM[item.id]}`} />
              <span>{item.label}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#64748B] group-hover:text-white transition-colors" />
            </a>
          ))}
        </div>
      </div>
    );
  }

  // Footer variant
  return (
    <div className={`flex flex-wrap items-center justify-center gap-2 ${className}`}>
      {links.map((item) => (
        <a
          key={item.id}
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={item.label}
          title={item.label}
          className="group inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#94A3B8] hover:text-white bg-[#111922] hover:bg-[#17222E] border border-[#1F2B38] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <SocialIcon id={item.id} className={`w-3.5 h-3.5 ${ACCENT_BY_PLATFORM[item.id]}`} />
          <span>{item.shortLabel}</span>
        </a>
      ))}
    </div>
  );
}
