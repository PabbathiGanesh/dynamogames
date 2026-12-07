import { useState } from 'react';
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
  const [failed, setFailed] = useState(false);
  const src = !failed && imageUrl ? imageUrl : ROLE_DEFAULT_IMAGES[role];

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  if (failed && src === ROLE_DEFAULT_IMAGES[role]) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-b from-[#172330] to-[#0D141C] text-[#D4AF37] ${className}`}
      >
        <span className="font-display text-3xl font-bold tracking-wider">{initials}</span>
        <span className="text-xs text-[#94A3B8] mt-1">{role}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`${name} — ${role}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover object-top ${className}`}
    />
  );
}
