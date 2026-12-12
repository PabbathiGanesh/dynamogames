import React from 'react';

export type BadgeTone =
  | 'neutral'
  | 'brand'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  dot?: boolean;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[#182230] text-[#A3B2C6] border-[#222E3E]',
  brand: 'bg-[#15803D]/18 text-[#34D399] border-[#15803D]/40',
  accent: 'bg-[#E0B341]/14 text-[#E0B341] border-[#E0B341]/35',
  success: 'bg-[#15803D]/18 text-[#4ADE80] border-[#15803D]/40',
  warning: 'bg-[#E0B341]/14 text-[#FBBF24] border-[#E0B341]/35',
  danger: 'bg-[#B91C1C]/18 text-[#F87171] border-[#B91C1C]/40',
  info: 'bg-[#0284C7]/18 text-[#38BDF8] border-[#0284C7]/40',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[#8899AE]',
  brand: 'bg-[#34D399]',
  accent: 'bg-[#E0B341]',
  success: 'bg-[#4ADE80]',
  warning: 'bg-[#FBBF24]',
  danger: 'bg-[#F87171]',
  info: 'bg-[#38BDF8]',
};

export function Badge({
  tone = 'neutral',
  dot = false,
  className = '',
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium border rounded-md whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_CLASSES[tone]}`}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}
