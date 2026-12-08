import { useEffect, useState } from 'react';
import { PlayerRole, ROLE_DEFAULT_IMAGES } from '../shared/types.ts';

interface PlayerAvatarProps {
  name: string;
  imageUrl?: string;
  role: PlayerRole;
  className?: string;
}

export function PlayerAvatar({
  name,
  imageUrl,
  role,
  className = 'w-full h-full',
}: PlayerAvatarProps) {
  const [primaryFailed, setPrimaryFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  useEffect(() => {
    setPrimaryFailed(false);
    setFallbackFailed(false);
  }, [imageUrl, role]);

  const roleFallbackSrc = ROLE_DEFAULT_IMAGES[role];
  const hasDistinctPrimary = Boolean(imageUrl && imageUrl !== roleFallbackSrc);
  const usingFallback = !hasDistinctPrimary || primaryFailed;
  const src = usingFallback ? roleFallbackSrc : imageUrl!;

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  if (fallbackFailed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-b from-[#172330] to-[#0D141C] text-[#D4AF37] ${className}`}
      >
        <span className="font-display text-2xl font-bold tracking-wider">{initials}</span>
        <span className="text-[11px] text-[#94A3B8] mt-1 px-2 text-center truncate max-w-full">
          {role}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`${name} — ${role}`}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!usingFallback) {
          setPrimaryFailed(true);
        } else {
          setFallbackFailed(true);
        }
      }}
      className={`object-cover object-top ${className}`}
    />
  );
}
