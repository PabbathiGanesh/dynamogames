import { FranchiseCode } from '../shared/types.ts';

interface FranchiseCrestProps {
  code: FranchiseCode;
  primaryColor: string;
  secondaryColor: string;
  size?: 'sm' | 'md' | 'lg';
}

export function FranchiseCrest({
  code,
  primaryColor,
  secondaryColor,
  size = 'md',
}: FranchiseCrestProps) {
  const dims =
    size === 'sm'
      ? 'w-8 h-8 text-[10px]'
      : size === 'lg'
        ? 'w-14 h-14 text-sm'
        : 'w-10 h-10 text-xs';

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${dims}`}
      aria-label={`${code} crest`}
    >
      <svg
        viewBox="0 0 48 52"
        className="w-full h-full drop-shadow-sm"
        aria-hidden="true"
      >
        <path
          d="M24 2L44 10V26C44 37.5 35.6 46.2 24 50C12.4 46.2 4 37.5 4 26V10L24 2Z"
          fill="#0E151D"
          stroke={primaryColor}
          strokeWidth="2.5"
        />
        <path
          d="M24 6L40 12.5V25.5C40 34.8 33.2 41.9 24 45.2C14.8 41.9 8 34.8 8 25.5V12.5L24 6Z"
          fill={primaryColor}
          fillOpacity="0.18"
        />
        <path
          d="M12 15H36"
          stroke={secondaryColor}
          strokeWidth="1.5"
          strokeOpacity="0.8"
        />
      </svg>
      <span
        className="absolute inset-0 flex items-center justify-center font-display font-bold tracking-wider text-white pt-0.5"
      >
        {code}
      </span>
    </div>
  );
}
