import { ArrowLeft, Compass } from 'lucide-react';
import { Button } from './ui/index.ts';

interface NotFoundViewProps {
  pathname: string;
  onGoHome: () => void;
  onGoFranchises: () => void;
  onGoPlayers: () => void;
}

export function NotFoundView({
  pathname,
  onGoHome,
  onGoFranchises,
  onGoPlayers,
}: NotFoundViewProps) {
  return (
    <div className="max-w-[720px] mx-auto px-4 sm:px-6 py-16 sm:py-24">
      <div className="bg-[#121923] border border-[#222E3E] rounded-xl p-6 sm:p-10 text-center flex flex-col items-center">
        <div className="w-12 h-12 rounded-xl bg-[#182230] border border-[#314258] inline-flex items-center justify-center text-[#E0B341] mb-4">
          <Compass className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="font-mono text-xs font-semibold text-[#8899AE] tracking-wider uppercase">
          404 · Page not found
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F3F6FA] tracking-tight mt-2">
          We couldn’t find that page
        </h1>
        <p className="text-sm text-[#A3B2C6] mt-2 max-w-md leading-relaxed">
          The address <span className="font-mono text-[#F3F6FA]">{pathname}</span> doesn’t match an
          active page in Cricket Arena.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button variant="primary" size="md" onClick={onGoHome}>
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Home</span>
          </Button>
          <Button variant="secondary" size="md" onClick={onGoFranchises}>
            Browse Franchises
          </Button>
          <Button variant="secondary" size="md" onClick={onGoPlayers}>
            Browse Players
          </Button>
        </div>
      </div>
    </div>
  );
}
