import { X } from 'lucide-react';
import {
  formatCricketStyle,
  formatINR,
  formatINRDual,
  formatStandardCategory,
  FranchiseCode,
  Player,
  SquadPlayerEntry,
} from '../shared/types.ts';
import { PlayerAvatar } from './PlayerAvatar.tsx';

export interface PlayerProfileModalProps {
  player: Player | null;
  squadEntry?: SquadPlayerEntry | null;
  franchiseCode?: FranchiseCode | null;
  liveStatus?: {
    status: 'SOLD' | 'UNSOLD';
    franchiseCode?: FranchiseCode;
    soldPriceLakhs?: number;
  } | null;
  onClose: () => void;
}

export function PlayerProfileModal({
  player,
  squadEntry,
  franchiseCode,
  liveStatus,
  onClose,
}: PlayerProfileModalProps) {
  if (!player && !squadEntry) return null;

  const name = player?.name ?? squadEntry!.playerName;
  const imageUrl = player?.imageUrl ?? squadEntry!.imageUrl;
  const country = player?.country ?? squadEntry!.country;
  const isOverseas = player?.isOverseas ?? squadEntry!.isOverseas;
  const role = player?.role ?? squadEntry!.role;
  const category = formatStandardCategory(
    role,
    player?.officialSpecialism ?? squadEntry?.officialSpecialism
  );
  const battingStyle = formatCricketStyle(player?.battingStyle ?? squadEntry?.battingStyle);
  const bowlingStyle = formatCricketStyle(player?.bowlingStyle ?? squadEntry?.bowlingStyle);
  const cappedStatus =
    player?.cappedStatus && player.cappedStatus !== 'Not Specified'
      ? player.cappedStatus
      : squadEntry?.cappedStatus && squadEntry.cappedStatus !== 'Not Specified'
        ? squadEntry.cappedStatus
        : 'Not Available in Source';

  const isRetained = player
    ? player.status === 'RETAINED'
    : squadEntry?.acquiredVia === 'RETAINED';
  const isWithdrawn = player?.status === 'WITHDRAWN';
  const isAuctionBuy =
    liveStatus?.status === 'SOLD' || squadEntry?.acquiredVia === 'AUCTION';
  const isUnsold = liveStatus?.status === 'UNSOLD' || player?.status === 'UNSOLD';

  const tradedPlayer = player?.tradedPlayer ?? squadEntry?.tradedPlayer ?? false;

  const displayStatus = isAuctionBuy
    ? `SOLD (${liveStatus?.franchiseCode ?? franchiseCode ?? ''})`
    : isRetained
      ? tradedPlayer
        ? 'RETAINED (TRADED)'
        : 'RETAINED'
      : isWithdrawn
        ? 'WITHDRAWN'
        : isUnsold
          ? 'UNSOLD'
          : 'AUCTION POOL';

  const statusColor = isAuctionBuy
    ? 'text-[#22C55E]'
    : isRetained
      ? 'text-[#38BDF8]'
      : isWithdrawn
        ? 'text-[#F87171]'
        : isUnsold
          ? 'text-[#F59E0B]'
          : 'text-[#22C55E]';

  const activeFranchise =
    liveStatus?.franchiseCode ??
    franchiseCode ??
    player?.retainedFranchise ??
    player?.previousFranchise ??
    null;

  const auctionPriceLakhs =
    liveStatus?.soldPriceLakhs ??
    (squadEntry?.acquiredVia === 'AUCTION' ? squadEntry.purchasePriceLakhs : null);

  const retainedPriceLakhs =
    player?.retainedPriceLakhs ??
    (squadEntry?.acquiredVia === 'RETAINED' ? squadEntry.purchasePriceLakhs : null);

  const priceLabel = isAuctionBuy
    ? 'Auction Purchase Price'
    : isRetained
      ? 'Retention Price'
      : 'Reserve Base Price';

  const priceValue = isAuctionBuy
    ? auctionPriceLakhs && auctionPriceLakhs > 0
      ? formatINRDual(auctionPriceLakhs)
      : 'Not Disclosed'
    : isRetained
      ? retainedPriceLakhs && retainedPriceLakhs > 0
        ? formatINRDual(retainedPriceLakhs)
        : 'Not Disclosed'
      : player && player.basePriceLakhs > 0
        ? formatINRDual(player.basePriceLakhs)
        : 'Not Available in Source';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${name} player profile`}
    >
      <div
        className="bg-[#111922] border border-[#263445] rounded-xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-6 flex items-start gap-4 border-b border-[#1F2B38] shrink-0">
          <div className="w-20 h-20 rounded-xl overflow-hidden bg-[#0A0F14] border border-[#1F2B38] shrink-0">
            <PlayerAvatar
              key={`${player?.id ?? squadEntry?.playerId ?? name}-${imageUrl}`}
              name={name}
              imageUrl={imageUrl}
              role={role}
              className="w-full h-full"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-2xl font-bold text-white leading-tight">
                {name}
              </h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close player profile"
                className="p-1.5 text-[#94A3B8] hover:text-white rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-[#94A3B8] mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-semibold text-[#D4AF37]">{category}</span>
              <span aria-hidden="true">·</span>
              <span>{country}</span>
              <span aria-hidden="true">·</span>
              <span>{isOverseas ? 'Overseas' : 'Indian'}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${statusColor}`}>{displayStatus}</span>
            </div>
            {player?.serialNumber != null && (
              <div className="text-xs font-mono text-[#94A3B8] mt-1">
                List Sr. #{player.serialNumber} · Set {player.setNumber} ({player.setCode}) ·{' '}
                {player.categoryName}
              </div>
            )}
          </div>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Price Highlight Strip */}
          <div className="bg-[#0A0F14] border border-[#1F2B38] rounded-lg px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs text-[#94A3B8]">{priceLabel}</span>
            <span
              className={`font-mono text-sm font-bold tabular-nums ${
                priceValue === 'Not Disclosed' || priceValue === 'Not Available in Source'
                  ? 'text-[#94A3B8]'
                  : isAuctionBuy
                    ? 'text-[#22C55E]'
                    : 'text-[#D4AF37]'
              }`}
            >
              {priceValue}
            </span>
          </div>

          {/* Cricket Profile Details */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <div>
              <div className="text-xs text-[#64748B]">Category / Specialism</div>
              <div className="text-white font-medium mt-0.5">{category}</div>
            </div>
            <div>
              <div className="text-xs text-[#64748B]">Playing Role</div>
              <div className="text-white mt-0.5">
                {role === 'Not Specified' ? 'Not Available in Source' : role}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#64748B]">Batting Hand</div>
              <div className="text-white mt-0.5">{battingStyle}</div>
            </div>
            <div>
              <div className="text-xs text-[#64748B]">Bowling Style</div>
              <div className="text-white mt-0.5">{bowlingStyle}</div>
            </div>
            <div>
              <div className="text-xs text-[#64748B]">Capped / Uncapped</div>
              <div className="text-white mt-0.5">{cappedStatus}</div>
            </div>
            <div>
              <div className="text-xs text-[#64748B]">
                {isAuctionBuy ? 'Purchased By' : isRetained ? 'Retained Franchise' : '2026 Franchise'}
              </div>
              <div className="text-white font-mono mt-0.5">
                {activeFranchise || 'Not Available in Source'}
              </div>
            </div>
            {player?.dob && (
              <div>
                <div className="text-xs text-[#64748B]">DOB / Age</div>
                <div className="text-white font-mono text-xs mt-0.5">
                  {player.dob} {player.age ? `(Age ${player.age})` : ''}
                </div>
              </div>
            )}
            {player?.stateAssociation && (
              <div>
                <div className="text-xs text-[#64748B]">State Association</div>
                <div className="text-white font-mono text-xs mt-0.5">
                  {player.stateAssociation}
                </div>
              </div>
            )}
          </div>

          {player?.notes && (
            <div className="pt-3 border-t border-[#1F2B38]">
              <div className="text-xs text-[#64748B] mb-1">Source Notes</div>
              <p className="text-xs text-[#94A3B8] leading-relaxed">{player.notes}</p>
            </div>
          )}

          {isRetained && !retainedPriceLakhs && (
            <div className="text-[11px] text-[#64748B] pt-2 border-t border-[#1F2B38]">
              Individual retention price was not disclosed in the uploaded IPL 2027 retained-player
              source and is never estimated or double-deducted from franchise auction purses.
              {player && player.basePriceLakhs > 0 ? ` Reference: ${formatINR(player.basePriceLakhs)}.` : ''}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
