import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from './Button.tsx';

export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`ca-skeleton rounded-lg ${className}`} />;
}

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`bg-[#121923] border border-[#222E3E] rounded-xl p-6 sm:p-8 text-center flex flex-col items-center ${className}`}
    >
      {icon && <div className="mb-3 text-[#8899AE]">{icon}</div>}
      <p className="text-sm font-semibold text-[#F3F6FA]">{title}</p>
      <p className="text-xs text-[#A3B2C6] mt-1.5 max-w-sm leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Try again',
  className = '',
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={`bg-[#121923] border border-[#B91C1C]/45 rounded-xl p-5 flex items-start gap-3 ${className}`}
    >
      <AlertCircle className="w-5 h-5 text-[#F87171] shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#F3F6FA]">{title}</p>
        <p className="text-xs text-[#A3B2C6] mt-1 leading-relaxed">{message}</p>
        {onRetry && (
          <div className="mt-3">
            <Button variant="secondary" size="sm" onClick={onRetry}>
              {retryLabel}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
