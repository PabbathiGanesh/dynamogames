import type { FranchiseRoomState, SquadPlayerEntry } from '../shared/types.ts';
import { getHeldSlotShortNote } from '../shared/types.ts';
import { getSiteUrl } from '../config/social.ts';

export type SquadCardShareOutcome = 'shared' | 'downloaded' | 'cancelled';

/**
 * Formats lakhs into clean INR currency for share text and squad card graphics.
 * Always renders a valid currency figure (e.g. ₹0.00 Cr for 0 purse left).
 */
export function formatSharePrice(lakhs: number): string {
  if (!Number.isFinite(lakhs) || lakhs <= 0) return '₹0 L';
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    const formatted = Number.isInteger(cr) ? cr.toFixed(0) : cr.toFixed(2).replace(/0$/, '');
    return `₹${formatted} Cr`;
  }
  return `₹${Math.round(lakhs)} L`;
}

export function formatSharePurse(lakhs: number): string {
  if (!Number.isFinite(lakhs) || lakhs <= 0) return '₹0.00 Cr';
  if (lakhs >= 100) {
    return `₹${(lakhs / 100).toFixed(2)} Cr`;
  }
  return `₹${Math.round(lakhs)} L`;
}

/**
 * Returns the highest-priced auction buys for a franchise (excludes retained players).
 */
export function getTopAuctionBuys(
  franchise: FranchiseRoomState,
  limit = 3
): SquadPlayerEntry[] {
  return franchise.squad
    .filter(
      (p) =>
        p.acquiredVia === 'AUCTION' &&
        p.purchasePriceLakhs !== null &&
        p.purchasePriceLakhs > 0
    )
    .sort((a, b) => (b.purchasePriceLakhs ?? 0) - (a.purchasePriceLakhs ?? 0))
    .slice(0, limit);
}

/**
 * Builds the share message for WhatsApp, X, Telegram, native mobile share, and Copy Text.
 * Hides the "Top buys" line automatically if the franchise made 0 auction purchases.
 */
export function buildShareMessage(
  franchise: FranchiseRoomState,
  siteUrl: string = getSiteUrl()
): string {
  const topBuys = getTopAuctionBuys(franchise, 3);
  const squadCount = franchise.squad.length;
  const purseLeft = formatSharePurse(franchise.remainingPurseLakhs);

  const lines: string[] = [
    `I just built my ${franchise.name} squad in Cricket Arena – IPL Auction 2027! 🏏`,
  ];

  if (topBuys.length > 0) {
    const formattedBuys = topBuys
      .map((p) => `${p.playerName} ${formatSharePrice(p.purchasePriceLakhs ?? 0)}`)
      .join(', ');
    lines.push(`Top buys: ${formattedBuys}`);
  }

  const heldNote = getHeldSlotShortNote(franchise.heldSlots, franchise.heldSquadSlots);
  lines.push(
    heldNote
      ? `Squad: ${squadCount} ${squadCount === 1 ? 'player' : 'players'} (${heldNote}) | Purse left: ${purseLeft}`
      : `Squad: ${squadCount} ${squadCount === 1 ? 'player' : 'players'} | Purse left: ${purseLeft}`
  );
  lines.push(`Build your own squad: ${siteUrl}`);

  return lines.join('\n');
}

export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildTwitterShareUrl(message: string): string {
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(message)}`;
}

export function buildFacebookShareUrl(siteUrl: string = getSiteUrl()): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(siteUrl)}`;
}

export function buildTelegramShareUrl(
  message: string,
  siteUrl: string = getSiteUrl()
): string {
  return `https://t.me/share/url?url=${encodeURIComponent(siteUrl)}&text=${encodeURIComponent(message)}`;
}

export function isNativeShareSupported(
  nav: Partial<Navigator> | undefined = typeof navigator !== 'undefined' ? navigator : undefined
): boolean {
  return Boolean(nav && typeof nav.share === 'function');
}

export function canShareFilesWithNavigator(
  file: File,
  nav: Partial<Navigator> | undefined = typeof navigator !== 'undefined' ? navigator : undefined
): boolean {
  if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function') {
    return false;
  }
  try {
    return nav.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to textarea fallback
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

// ============================================================================
// 1080x1920 Instagram Stories Squad Card Canvas Renderer (Browser-Only)
// ============================================================================

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1920;

const FONT_DISPLAY = '"Oswald", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
const FONT_SANS = '"Plus Jakarta Sans", "Noto Sans", system-ui, -apple-system, sans-serif';
const FONT_MONO = '"JetBrains Mono", "Plus Jakarta Sans", "Noto Sans", ui-monospace, monospace';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `rgba(212, 175, 55, ${alpha})`;
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Draws a single-line string, shrinking the font size down to minSize until it fits maxWidth,
 * and truncating with an ellipsis only if it still exceeds maxWidth at minSize.
 */
function drawFittedSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  weight: string,
  startSize: number,
  minSize: number,
  fontFamily: string
): number {
  let size = startSize;
  ctx.font = `${weight} ${size}px ${fontFamily}`;
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${fontFamily}`;
  }

  let output = text;
  if (ctx.measureText(output).width > maxWidth) {
    while (output.length > 1 && ctx.measureText(`${output}…`).width > maxWidth) {
      output = output.slice(0, -1);
    }
    output = `${output.trimEnd()}…`;
  }

  ctx.fillText(output, x, y);
  return size;
}

/**
 * Wraps text into at most maxLines lines, shrinking font size first if needed so
 * long team names or player names never clip off the canvas.
 */
function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  weight: string,
  startSize: number,
  minSize: number,
  fontFamily: string,
  maxLines: number,
  lineHeightRatio = 1.18
): number {
  const computeLines = (fontSize: number): string[] => {
    ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
    const words = text.trim().split(/\s+/);
    const lines: string[] = [];
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  let size = startSize;
  let lines = computeLines(size);

  while (
    size > minSize &&
    (lines.length > maxLines || lines.some((l) => ctx.measureText(l).width > maxWidth))
  ) {
    size -= 2;
    lines = computeLines(size);
  }

  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last.trimEnd()}…`;
  }

  ctx.font = `${weight} ${size}px ${fontFamily}`;
  const lineHeight = Math.round(size * lineHeightRatio);
  lines.forEach((line, idx) => {
    ctx.fillText(line, x, y + idx * lineHeight);
  });

  return lines.length * lineHeight;
}

/**
 * Draws our original geometric shield badge (matching FranchiseCrest.tsx — no official IPL logos).
 */
function drawTeamShieldBadge(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  topY: number,
  size: number,
  code: string,
  primaryColor: string,
  secondaryColor: string
) {
  const scale = size / 48;
  ctx.save();
  ctx.translate(centerX - (48 * scale) / 2, topY);
  ctx.scale(scale, scale);

  // Outer shield
  ctx.beginPath();
  ctx.moveTo(24, 2);
  ctx.lineTo(44, 10);
  ctx.lineTo(44, 26);
  ctx.bezierCurveTo(44, 37.5, 35.6, 46.2, 24, 50);
  ctx.bezierCurveTo(12.4, 46.2, 4, 37.5, 4, 26);
  ctx.lineTo(4, 10);
  ctx.closePath();
  ctx.fillStyle = '#0E151D';
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = primaryColor;
  ctx.stroke();

  // Inner tint
  ctx.beginPath();
  ctx.moveTo(24, 6);
  ctx.lineTo(40, 12.5);
  ctx.lineTo(40, 25.5);
  ctx.bezierCurveTo(40, 34.8, 33.2, 41.9, 24, 45.2);
  ctx.bezierCurveTo(14.8, 41.9, 8, 34.8, 8, 25.5);
  ctx.lineTo(8, 12.5);
  ctx.closePath();
  ctx.fillStyle = hexToRgba(primaryColor, 0.24);
  ctx.fill();

  // Horizontal accent bar
  ctx.beginPath();
  ctx.moveTo(12, 15);
  ctx.lineTo(36, 15);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = secondaryColor;
  ctx.stroke();

  ctx.restore();

  // Team code text centered inside shield
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  const codeFontSize = code.length >= 4 ? Math.round(size * 0.28) : Math.round(size * 0.34);
  ctx.font = `700 ${codeFontSize}px ${FONT_DISPLAY}`;
  ctx.fillText(code, centerX, topY + size * 0.56);
  ctx.restore();
}

export async function renderSquadCardCanvas(
  franchise: FranchiseRoomState,
  siteUrl: string = getSiteUrl()
): Promise<HTMLCanvasElement> {
  // Wait for Google Fonts (Oswald, Plus Jakarta Sans, JetBrains Mono) before drawing
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Continue with fallback fonts if font loading API fails
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas for squad card.');
  }

  const primary = franchise.primaryColor || '#D4AF37';
  const secondary = franchise.secondaryColor || '#16A34A';

  // 1. Deep dark stadium background
  ctx.fillStyle = '#0A0F14';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle team-color radial glow behind crest
  const topGlow = ctx.createRadialGradient(CARD_WIDTH / 2, 420, 40, CARD_WIDTH / 2, 420, 620);
  topGlow.addColorStop(0, hexToRgba(primary, 0.30));
  topGlow.addColorStop(0.55, hexToRgba(secondary, 0.10));
  topGlow.addColorStop(1, 'rgba(10, 15, 20, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, CARD_WIDTH, 1100);

  // Subtle bottom glow
  const bottomGlow = ctx.createRadialGradient(CARD_WIDTH / 2, CARD_HEIGHT - 140, 20, CARD_WIDTH / 2, CARD_HEIGHT - 140, 560);
  bottomGlow.addColorStop(0, hexToRgba(primary, 0.16));
  bottomGlow.addColorStop(1, 'rgba(10, 15, 20, 0)');
  ctx.fillStyle = bottomGlow;
  ctx.fillRect(0, CARD_HEIGHT - 640, CARD_WIDTH, 640);

  // Faint stadium grid texture
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= CARD_WIDTH; gx += 72) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, CARD_HEIGHT);
    ctx.stroke();
  }
  for (let gy = 0; gy <= CARD_HEIGHT; gy += 72) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(CARD_WIDTH, gy);
    ctx.stroke();
  }

  // Top color accent strip
  const accentGrad = ctx.createLinearGradient(0, 0, CARD_WIDTH, 0);
  accentGrad.addColorStop(0, primary);
  accentGrad.addColorStop(0.5, secondary);
  accentGrad.addColorStop(1, primary);
  ctx.fillStyle = accentGrad;
  ctx.fillRect(0, 0, CARD_WIDTH, 12);

  // 2. Top brand header
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#D4AF37';
  ctx.font = `700 32px ${FONT_DISPLAY}`;
  ctx.fillText('CRICKET ARENA', CARD_WIDTH / 2, 74);

  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 24px ${FONT_SANS}`;
  ctx.fillText('IPL Auction 2027 · Squad Report', CARD_WIDTH / 2, 120);

  // Thin divider line
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, 176);
  ctx.lineTo(CARD_WIDTH - 96, 176);
  ctx.stroke();

  // 3. Team shield badge + Full team name
  drawTeamShieldBadge(ctx, CARD_WIDTH / 2, 224, 176, franchise.code, primary, secondary);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  const teamNameHeight = drawWrappedText(
    ctx,
    franchise.name,
    CARD_WIDTH / 2,
    438,
    CARD_WIDTH - 144,
    '700',
    76,
    48,
    FONT_DISPLAY,
    2,
    1.12
  );

  const afterTitleY = 438 + teamNameHeight + 18;
  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 26px ${FONT_SANS}`;
  drawFittedSingleLine(
    ctx,
    `Built by ${franchise.managerName}`,
    CARD_WIDTH / 2,
    afterTitleY,
    CARD_WIDTH - 160,
    '500',
    26,
    20,
    FONT_SANS
  );

  // 4. Key Stats Row (Squad Size & Purse Left)
  const statsY = afterTitleY + 64;
  const padX = 76;
  const statGap = 28;
  const statWidth = (CARD_WIDTH - padX * 2 - statGap) / 2;
  const statHeight = 164;

  // Stat Box 1: Squad Size
  drawRoundedRect(ctx, padX, statsY, statWidth, statHeight, 24);
  ctx.fillStyle = '#111922';
  ctx.fill();
  ctx.strokeStyle = '#1F2B38';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.fillText('Squad Size', padX + 34, statsY + 28);

  ctx.fillStyle = '#FFFFFF';
  drawFittedSingleLine(
    ctx,
    `${franchise.squad.length} ${franchise.squad.length === 1 ? 'player' : 'players'}`,
    padX + 34,
    statsY + 68,
    statWidth - 68,
    '700',
    44,
    30,
    FONT_MONO
  );

  const heldNote = getHeldSlotShortNote(franchise.heldSlots, franchise.heldSquadSlots);
  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 22px ${FONT_SANS}`;
  ctx.fillText(
    `${franchise.overseasCount} Overseas · ${Math.max(0, franchise.squad.length - franchise.overseasCount)} Indian`,
    padX + 34,
    statsY + 120
  );

  if (heldNote) {
    ctx.fillStyle = '#E0B341';
    drawFittedSingleLine(
      ctx,
      heldNote,
      padX + 34,
      statsY + 146,
      statWidth - 68,
      '500',
      16,
      12,
      FONT_SANS
    );
  }

  // Stat Box 2: Purse Left
  const stat2X = padX + statWidth + statGap;
  drawRoundedRect(ctx, stat2X, statsY, statWidth, statHeight, 24);
  ctx.fillStyle = '#111922';
  ctx.fill();
  ctx.strokeStyle = '#1F2B38';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 24px ${FONT_SANS}`;
  ctx.fillText('Purse Left', stat2X + 34, statsY + 28);

  ctx.fillStyle = '#22C55E';
  drawFittedSingleLine(
    ctx,
    formatSharePurse(franchise.remainingPurseLakhs),
    stat2X + 34,
    statsY + 68,
    statWidth - 68,
    '700',
    44,
    30,
    FONT_MONO
  );

  const auctionBuysAll = franchise.squad.filter((p) => p.acquiredVia === 'AUCTION');
  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 22px ${FONT_SANS}`;
  ctx.fillText(
    `${auctionBuysAll.length} Auction ${auctionBuysAll.length === 1 ? 'Buy' : 'Buys'}`,
    stat2X + 34,
    statsY + 124
  );

  // 5. Middle Panel: Top Buys (ONLY shown when user bought >= 1 player; hidden if 0 buys)
  const topBuys = getTopAuctionBuys(franchise, 5);
  const sectionY = statsY + statHeight + 48;
  const panelWidth = CARD_WIDTH - padX * 2;
  const footerTopY = CARD_HEIGHT - 220;
  const maxPanelHeight = footerTopY - sectionY - 36;

  if (topBuys.length > 0) {
    drawRoundedRect(ctx, padX, sectionY, panelWidth, maxPanelHeight, 28);
    ctx.fillStyle = '#111922';
    ctx.fill();
    ctx.strokeStyle = '#1F2B38';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#D4AF37';
    ctx.font = `700 30px ${FONT_DISPLAY}`;
    ctx.fillText('TOP AUCTION BUYS', padX + 42, sectionY + 34);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 22px ${FONT_SANS}`;
    ctx.fillText(
      `Total Spent: ${formatSharePurse(franchise.totalSpentLakhs)}`,
      padX + panelWidth - 42,
      sectionY + 40
    );

    // Header divider
    ctx.strokeStyle = '#1F2B38';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padX + 42, sectionY + 90);
    ctx.lineTo(padX + panelWidth - 42, sectionY + 90);
    ctx.stroke();

    const listStartY = sectionY + 114;
    const availListHeight = maxPanelHeight - 140;
    const rowStep = Math.min(132, Math.floor(availListHeight / Math.max(topBuys.length, 1)));

    topBuys.forEach((player, idx) => {
      const rowY = listStartY + idx * rowStep;
      const priceText = formatSharePrice(player.purchasePriceLakhs ?? 0);

      // Measure price first so player name gets exact safe width without colliding
      ctx.font = `700 34px ${FONT_MONO}`;
      const priceWidth = Math.max(180, Math.ceil(ctx.measureText(priceText).width) + 24);
      const rankX = padX + 42;
      const nameX = padX + 112;
      const priceX = padX + panelWidth - 42;
      const nameMaxWidth = priceX - priceWidth - nameX - 18;

      // Rank badge
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = idx === 0 ? '#D4AF37' : '#64748B';
      ctx.font = `700 28px ${FONT_MONO}`;
      ctx.fillText(`0${idx + 1}`, rankX, rowY + 8);

      // Player name (shrink/fit cleanly, never clipped)
      ctx.fillStyle = '#FFFFFF';
      drawFittedSingleLine(
        ctx,
        player.playerName,
        nameX,
        rowY + 4,
        nameMaxWidth,
        '700',
        34,
        22,
        FONT_SANS
      );

      // Role & country subtitle
      ctx.fillStyle = '#94A3B8';
      const subtitle = `${player.role} · ${player.country}`;
      drawFittedSingleLine(
        ctx,
        subtitle,
        nameX,
        rowY + 48,
        nameMaxWidth,
        '500',
        22,
        18,
        FONT_SANS
      );

      // Price right-aligned (safe font stack for ₹)
      ctx.textAlign = 'right';
      ctx.fillStyle = idx === 0 ? '#D4AF37' : '#22C55E';
      drawFittedSingleLine(
        ctx,
        priceText,
        priceX,
        rowY + 10,
        priceWidth + 16,
        '700',
        34,
        24,
        FONT_MONO
      );

      // Subtle row separator
      if (idx < topBuys.length - 1) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(padX + 42, rowY + rowStep - 16);
        ctx.lineTo(padX + panelWidth - 42, rowY + rowStep - 16);
        ctx.stroke();
      }
    });
  } else {
    // 0 auction buys: hide "Top Buys" completely and show clean squad breakdown instead
    const compactHeight = Math.min(440, maxPanelHeight);
    drawRoundedRect(ctx, padX, sectionY, panelWidth, compactHeight, 28);
    ctx.fillStyle = '#111922';
    ctx.fill();
    ctx.strokeStyle = '#1F2B38';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#D4AF37';
    ctx.font = `700 30px ${FONT_DISPLAY}`;
    ctx.fillText('SQUAD OVERVIEW', padX + 42, sectionY + 38);

    ctx.strokeStyle = '#1F2B38';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padX + 42, sectionY + 94);
    ctx.lineTo(padX + panelWidth - 42, sectionY + 94);
    ctx.stroke();

    const retainedCount = franchise.squad.filter((p) => p.acquiredVia === 'RETAINED').length;
    const batters = franchise.squad.filter((p) => p.role === 'Batter').length;
    const bowlers = franchise.squad.filter((p) => p.role === 'Bowler').length;
    const allRounders = franchise.squad.filter((p) => p.role === 'All-rounder').length;
    const keepers = franchise.squad.filter((p) => p.role === 'Wicketkeeper-batter').length;

    const breakdown: Array<[string, string]> = [
      ['Retained Core', `${retainedCount} players`],
      ['Batters & Wicketkeepers', `${batters + keepers} players`],
      ['All-Rounders', `${allRounders} players`],
      ['Bowlers', `${bowlers} players`],
    ];

    breakdown.forEach(([label, value], idx) => {
      const y = sectionY + 128 + idx * 68;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `500 28px ${FONT_SANS}`;
      ctx.fillText(label, padX + 42, y);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 28px ${FONT_MONO}`;
      ctx.fillText(value, padX + panelWidth - 42, y);
    });
  }

  // 6. Footer Banner
  ctx.strokeStyle = '#1F2B38';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, footerTopY);
  ctx.lineTo(CARD_WIDTH - padX, footerTopY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 32px ${FONT_DISPLAY}`;
  ctx.fillText('Cricket Arena – IPL Auction 2027', CARD_WIDTH / 2, footerTopY + 34);

  ctx.fillStyle = '#D4AF37';
  const cleanDisplayUrl = siteUrl.replace(/^https?:\/\//i, '');
  drawFittedSingleLine(
    ctx,
    cleanDisplayUrl,
    CARD_WIDTH / 2,
    footerTopY + 84,
    CARD_WIDTH - 140,
    '600',
    28,
    20,
    FONT_MONO
  );

  ctx.fillStyle = '#64748B';
  ctx.font = `500 20px ${FONT_SANS}`;
  ctx.fillText('Build your own squad · Fan-made auction simulator', CARD_WIDTH / 2, footerTopY + 132);

  return canvas;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to export squad card PNG.'));
        }
      },
      'image/png',
      1.0
    );
  });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Generates the 1080x1920 PNG squad card in the browser.
 * On mobile browsers supporting navigator.canShare({ files }), shares the PNG directly
 * (ready for Instagram Stories / WhatsApp Status); otherwise triggers a normal PNG download.
 */
export async function shareOrDownloadSquadCard(
  franchise: FranchiseRoomState,
  siteUrl: string = getSiteUrl()
): Promise<SquadCardShareOutcome> {
  const canvas = await renderSquadCardCanvas(franchise, siteUrl);
  const blob = await canvasToPngBlob(canvas);
  const filename = `cricket-arena-${franchise.code.toLowerCase()}-2027-squad.png`;

  if (typeof File !== 'undefined') {
    const file = new File([blob], filename, { type: 'image/png' });
    if (canShareFilesWithNavigator(file)) {
      try {
        await navigator.share({
          files: [file],
          title: `${franchise.name} – Cricket Arena IPL Auction 2027`,
          text: buildShareMessage(franchise, siteUrl),
        });
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fallback to download if native file share is blocked (e.g. iframe restriction)
      }
    }
  }

  triggerBlobDownload(blob, filename);
  return 'downloaded';
}
