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
import { Modal } from './ui/index.ts';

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
        : 'Not listed';

  const isRetained = player
    ? player.status === 'RETAINED'
    : squadEntry?.acquiredVia === 'RETAINED';
  const isWithdrawn = player?.status === 'WITHDRAWN';
  const isAuctionBuy =
    liveStatus?.status === 'SOLD' || squadEntry?.acquiredVia === 'AUCTION';
  const isUnsold = liveStatus?.status === 'UNSOLD' || player?.status === 'UNSOLD';

  const tradedPlayer = player?.tradedPlayer ?? squadEntry?.tradedPlayer ?? false;

  const displayStatus = isAuctionBuy
    ? `Sold (${liveStatus?.franchiseCode ?? franchiseCode ?? ''})`
    : isRetained
      ? tradedPlayer
        ? 'Retained (traded)'
        : 'Retained'
      : isWithdrawn
        ? 'Withdrawn'
        : isUnsold
          ? 'Unsold'
          : 'Auction pool';

  const statusColor = isAuctionBuy
    ? 'text-[#E0B341]'
    : isRetained
      ? 'text-[#38BDF8]'
      : isWithdrawn
        ? 'text-[#F87171]'
        : isUnsold
          ? 'text-[#A3B2C6]'
          : 'text-[#4ADE80]';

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
    ? 'Auction price'
    : isRetained
      ? 'Retention price'
      : 'Base price';

  const priceValue = isAuctionBuy
    ? auctionPriceLakhs && auctionPriceLakhs > 0
      ? formatINRDual(auctionPriceLakhs)
      : 'Undisclosed'
    : isRetained
      ? retainedPriceLakhs && retainedPriceLakhs > 0
        ? formatINRDual(retainedPriceLakhs)
        : 'Undisclosed'
      : player && player.basePriceLakhs > 0
        ? formatINRDual(player.basePriceLakhs)
        : 'Not listed';

  const subtitleParts = [
    category,
    country,
    isOverseas ? 'Overseas' : 'Indian',
  ].filter(Boolean);

  return (
    <Modal
      open={true}
      onClose={onClose}
      title={name}
      subtitle={subtitleParts.join(' · ')}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-5">
        {/* Portrait + Status + Lot Header */}
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#0B1017] border border-[#222E3E] shrink-0">
            <PlayerAvatar
              key={`${player?.id ?? squadEntry?.playerId ?? name}-${imageUrl}`}
              name={name}
              imageUrl={imageUrl}
              role={role}
              className="w-full h-full"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className={`text-xs font-semibold ${statusColor}`}>{displayStatus}</div>
            {player?.serialNumber != null && (
              <div className="text-xs font-mono text-[#A3B2C6] mt-1">
                Lot #{player.serialNumber} · Set {player.setNumber} ({player.setCode})
              </div>
            )}
            {player?.categoryName && (
              <div className="text-xs text-[#8899AE] mt-0.5 truncate">{player.categoryName}</div>
            )}
          </div>
        </div>

        {/* Price Summary Strip */}
        <div className="bg-[#0E141D] border border-[#222E3E] rounded-lg px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-xs text-[#8899AE]">{priceLabel}</span>
          <span
            className={`font-mono text-sm font-bold tabular-nums ${
              priceValue === 'Undisclosed' || priceValue === 'Not listed'
                ? 'text-[#8899AE]'
                : 'text-[#E0B341]'
            }`}
          >
            {priceValue}
          </span>
        </div>

        {/* Cricket Profile Details */}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3.5 text-sm">
          <div>
            <dt className="text-xs text-[#8899AE]">Category</dt>
            <dd className="text-[#F3F6FA] font-medium mt-0.5">{category}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#8899AE]">Playing role</dt>
            <dd className="text-[#F3F6FA] mt-0.5">
              {role === 'Not Specified' ? 'Not listed' : role}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#8899AE]">Batting</dt>
            <dd className="text-[#F3F6FA] mt-0.5">{battingStyle}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#8899AE]">Bowling</dt>
            <dd className="text-[#F3F6FA] mt-0.5">{bowlingStyle}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#8899AE]">Capped status</dt>
            <dd className="text-[#F3F6FA] mt-0.5">{cappedStatus}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#8899AE]">
              {isAuctionBuy ? 'Bought by' : isRetained ? 'Retained by' : 'Previous team'}
            </dt>
            <dd className="text-[#F3F6FA] font-mono mt-0.5">{activeFranchise || '—'}</dd>
          </div>
          {player?.dob && (
            <div>
              <dt className="text-xs text-[#8899AE]">DOB / age</dt>
              <dd className="text-[#F3F6FA] font-mono text-xs mt-0.5">
                {player.dob} {player.age ? `(Age ${player.age})` : ''}
              </dd>
            </div>
          )}
          {player?.stateAssociation && (
            <div>
              <dt className="text-xs text-[#8899AE]">Association</dt>
              <dd className="text-[#F3F6FA] font-mono text-xs mt-0.5">
                {player.stateAssociation}
              </dd>
            </div>
          )}
        </dl>

        {player?.notes && (
          <div className="pt-3 border-t border-[#222E3E]">
            <div className="text-xs text-[#8899AE] mb-1">Notes</div>
            <p className="text-xs text-[#A3B2C6] leading-relaxed">{player.notes}</p>
          </div>
        )}

        {isRetained && !retainedPriceLakhs && (
          <p className="text-[11px] text-[#8899AE] pt-3 border-t border-[#222E3E] leading-relaxed">
            Individual retention price is not publicly disclosed and is not deducted again from the
            franchise auction purse.
            {player && player.basePriceLakhs > 0
              ? ` Reference: ${formatINR(player.basePriceLakhs)}.`
              : ''}
          </p>
        )}
      </div>
    </Modal>
  );
}
