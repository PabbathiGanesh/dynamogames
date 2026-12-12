import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
  className?: string;
}

/**
 * Original Cricket Arena brand mark (geometric stadium shield + 3 stumps + amber bail).
 * Contains no official IPL or franchise logos.
 */
export function BrandLogo({ compact = false, className = '' }: BrandLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 32 32"
        className={compact ? 'w-6 h-6 shrink-0' : 'w-7 h-7 shrink-0'}
        fill="none"
        aria-hidden="true"
      >
        {/* Geometric shield */}
        <path
          d="M16 2.5L28 7.5V16.8C28 23.2 22.9 28.2 16 30C9.1 28.2 4 23.2 4 16.8V7.5L16 2.5Z"
          fill="#121923"
          stroke="#314258"
          strokeWidth="1.5"
        />
        {/* Inner subtle pitch tint */}
        <path
          d="M16 5.2L25.2 9.1V16.6C25.2 21.5 21.3 25.4 16 27C10.7 25.4 6.8 21.5 6.8 16.6V9.1L16 5.2Z"
          fill="#15803D"
          fillOpacity="0.18"
        />
        {/* Three clean cricket stumps */}
        <rect x="11.2" y="12.5" width="1.9" height="10.5" rx="0.95" fill="#F3F6FA" />
        <rect x="15.05" y="12.5" width="1.9" height="10.5" rx="0.95" fill="#F3F6FA" />
        <rect x="18.9" y="12.5" width="1.9" height="10.5" rx="0.95" fill="#F3F6FA" />
        {/* Broadcast amber bail / gavel bar */}
        <rect x="10.5" y="9.8" width="11" height="1.9" rx="0.95" fill="#E0B341" />
      </svg>

      <span className="flex flex-col leading-none text-left">
        <span
          className={`font-display font-bold tracking-wide text-[#F3F6FA] ${
            compact ? 'text-lg' : 'text-[22px]'
          }`}
        >
          Cricket Arena
        </span>
        {!compact && (
          <span className="text-[10px] font-medium tracking-[0.08em] uppercase text-[#8899AE] mt-0.5">
            IPL Auction 2027
          </span>
        )}
      </span>
    </span>
  );
}
