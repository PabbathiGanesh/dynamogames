import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string | null;
  monospace?: boolean;
}

export function Input({
  id,
  label,
  helperText,
  error,
  monospace = false,
  className = '',
  ...rest
}: InputProps) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium text-[#A3B2C6]"
        >
          {label}
        </label>
      )}
      <input
        id={id}
        className={[
          'w-full min-h-[44px] bg-[#0B1017] border rounded-[10px] px-3.5 py-2.5 text-sm text-[#F3F6FA] placeholder-[#8899AE]',
          'transition-colors focus:outline-none',
          error
            ? 'border-[#F87171] focus:border-[#F87171]'
            : 'border-[#222E3E] hover:border-[#314258] focus:border-[#E0B341]',
          monospace ? 'font-mono tracking-wider' : '',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      />
      {error ? (
        <p className="text-xs text-[#F87171]" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p className="text-xs text-[#8899AE] leading-relaxed">{helperText}</p>
      ) : null}
    </div>
  );
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  helperText?: string;
  error?: string | null;
}

export function Select({
  id,
  label,
  helperText,
  error,
  className = '',
  children,
  ...rest
}: SelectProps) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium text-[#A3B2C6]"
        >
          {label}
        </label>
      )}
      <select
        id={id}
        className={[
          'w-full min-h-[44px] bg-[#0B1017] border rounded-[10px] px-3.5 py-2.5 text-sm text-[#F3F6FA]',
          'transition-colors focus:outline-none cursor-pointer',
          error
            ? 'border-[#F87171] focus:border-[#F87171]'
            : 'border-[#222E3E] hover:border-[#314258] focus:border-[#E0B341]',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      >
        {children}
      </select>
      {error ? (
        <p className="text-xs text-[#F87171]" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p className="text-xs text-[#8899AE] leading-relaxed">{helperText}</p>
      ) : null}
    </div>
  );
}
