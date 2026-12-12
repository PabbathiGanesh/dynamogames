import React from 'react';

export type CardTone = 'default' | 'subtle' | 'elevated';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: CardTone;
  interactive?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const TONE_CLASSES: Record<CardTone, string> = {
  default: 'bg-[#121923] border-[#222E3E]',
  subtle: 'bg-[#0E141D] border-[#222E3E]',
  elevated: 'bg-[#182230] border-[#314258]',
};

const PADDING_CLASSES: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

export function Card({
  tone = 'default',
  interactive = false,
  padding = 'md',
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={[
        'border rounded-xl',
        TONE_CLASSES[tone],
        PADDING_CLASSES[padding],
        interactive
          ? 'transition-colors hover:bg-[#182230] hover:border-[#314258]'
          : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </div>
  );
}
