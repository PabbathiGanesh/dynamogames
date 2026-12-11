import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, Link2, Share2, X } from 'lucide-react';
import type { FranchiseRoomState } from '../shared/types.ts';
import { getSiteUrl } from '../config/social.ts';
import {
  buildFacebookShareUrl,
  buildShareMessage,
  buildTelegramShareUrl,
  buildTwitterShareUrl,
  buildWhatsAppShareUrl,
  copyToClipboard,
  isNativeShareSupported,
  shareOrDownloadSquadCard,
} from '../lib/shareAuction.ts';
import { FranchiseCrest } from './FranchiseCrest.tsx';
import { SocialLinks } from './SocialLinks.tsx';

interface ShareAuctionPanelProps {
  franchise: FranchiseRoomState;
  buttonLabel?: string;
  buttonVariant?: 'primary' | 'secondary';
  className?: string;
}

export function ShareAuctionPanel({
  franchise,
  buttonLabel = 'Share my auction',
  buttonVariant = 'primary',
  className = '',
}: ShareAuctionPanelProps) {
  const [open, setOpen] = useState(false);
  const [copiedState, setCopiedState] = useState<'text' | 'link' | null>(null);
  const [cardBusy, setCardBusy] = useState(false);
  const [cardNotice, setCardNotice] = useState<string | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);

  const siteUrl = useMemo(() => getSiteUrl(), []);
  const shareMessage = useMemo(
    () => buildShareMessage(franchise, siteUrl),
    [franchise, siteUrl]
  );

  const whatsAppUrl = useMemo(() => buildWhatsAppShareUrl(shareMessage), [shareMessage]);
  const twitterUrl = useMemo(() => buildTwitterShareUrl(shareMessage), [shareMessage]);
  const facebookUrl = useMemo(() => buildFacebookShareUrl(siteUrl), [siteUrl]);
  const telegramUrl = useMemo(
    () => buildTelegramShareUrl(shareMessage, siteUrl),
    [shareMessage, siteUrl]
  );
  const nativeShareAvailable = useMemo(() => isNativeShareSupported(), []);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const handleCopy = useCallback(async (kind: 'text' | 'link', content: string) => {
    const ok = await copyToClipboard(content);
    if (ok) {
      setCopiedState(kind);
      window.setTimeout(() => {
        setCopiedState((prev) => (prev === kind ? null : prev));
      }, 2200);
    }
  }, []);

  const handleNativeShare = useCallback(async () => {
    if (!nativeShareAvailable) return;
    try {
      await navigator.share({
        title: `${franchise.name} – Cricket Arena IPL Auction 2027`,
        text: shareMessage,
        url: siteUrl,
      });
    } catch {
      // User dismissed share sheet or browser blocked share; fallback links remain visible
    }
  }, [nativeShareAvailable, franchise.name, shareMessage, siteUrl]);

  const handleDownloadSquadCard = useCallback(async () => {
    if (cardBusy) return;
    setCardBusy(true);
    setCardNotice(null);
    setCardError(null);
    try {
      const outcome = await shareOrDownloadSquadCard(franchise, siteUrl);
      if (outcome === 'shared') {
        setCardNotice('Squad card shared! Ready for Instagram Stories or WhatsApp Status.');
      } else if (outcome === 'downloaded') {
        setCardNotice('Squad card downloaded (1080×1920 PNG) — ready to post on Instagram Stories.');
      }
    } catch (err) {
      setCardError(
        err instanceof Error ? err.message : 'Unable to generate squad card in this browser.'
      );
    } finally {
      setCardBusy(false);
    }
  }, [cardBusy, franchise, siteUrl]);

  const triggerClasses =
    buttonVariant === 'primary'
      ? 'inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : 'inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setCardNotice(null);
          setCardError(null);
          setOpen(true);
        }}
        className={`${triggerClasses} ${className}`}
      >
        <Share2 className="w-4 h-4 shrink-0" />
        <span>{buttonLabel}</span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-6"
            onClick={() => setOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Share ${franchise.name} auction results`}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[540px] max-h-[90vh] overflow-y-auto bg-[#111922] border border-[#263445] rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5 text-left"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#1F2B38]">
                <div className="flex items-center gap-3 min-w-0">
                  <FranchiseCrest
                    code={franchise.code}
                    primaryColor={franchise.primaryColor}
                    secondaryColor={franchise.secondaryColor}
                    size="md"
                  />
                  <div className="min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
                      Share My Auction
                    </h2>
                    <p className="text-xs text-[#94A3B8] truncate">
                      {franchise.name} · {franchise.squad.length} players
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close share dialog"
                  className="p-2 text-[#94A3B8] hover:text-white bg-[#17222E] hover:bg-[#1F2E3D] rounded-lg transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Message Preview */}
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#94A3B8]">Share message</div>
                <pre className="whitespace-pre-wrap break-words font-sans text-xs sm:text-sm leading-relaxed text-[#E2E8F0] bg-[#0A0F14] border border-[#1F2B38] rounded-xl p-3.5">
                  {shareMessage}
                </pre>
              </div>

              {/* Native Mobile Share CTA (when browser supports navigator.share) */}
              {nativeShareAvailable && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl transition-colors cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </button>
              )}

              {/* Direct Platform Share Links */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#94A3B8]">Share on</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <a
                    href={whatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-[#22C55E] bg-[#16A34A]/10 hover:bg-[#16A34A]/20 border border-[#16A34A]/35 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <span>WhatsApp</span>
                  </a>
                  <a
                    href={twitterUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-white bg-[#17222E] hover:bg-[#1F2E3D] border border-[#2B3B4E] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <span>X / Twitter</span>
                  </a>
                  <a
                    href={facebookUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-[#60A5FA] bg-[#2563EB]/10 hover:bg-[#2563EB]/20 border border-[#2563EB]/35 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <span>Facebook</span>
                  </a>
                  <a
                    href={telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-[#38BDF8] bg-[#0284C7]/10 hover:bg-[#0284C7]/20 border border-[#0284C7]/35 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <span>Telegram</span>
                  </a>
                </div>
              </div>

              {/* Copy Text & Copy Link */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleCopy('text', shareMessage)}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-white bg-[#0A0F14] hover:bg-[#17222E] border border-[#1F2B38] hover:border-[#2B3B4E] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedState === 'text' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                      <span className="text-[#22C55E]">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#94A3B8]" />
                      <span>Copy text</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('link', siteUrl)}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-white bg-[#0A0F14] hover:bg-[#17222E] border border-[#1F2B38] hover:border-[#2B3B4E] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedState === 'link' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                      <span className="text-[#22C55E]">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5 text-[#94A3B8]" />
                      <span>Copy link</span>
                    </>
                  )}
                </button>
              </div>

              {/* Instagram Stories Squad Card (1080x1920 PNG) */}
              <div className="pt-4 border-t border-[#1F2B38] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#CBD5E1]">
                    Instagram Stories &amp; WhatsApp Status
                  </span>
                  <span className="text-[11px] font-mono text-[#64748B]">1080×1920 PNG</span>
                </div>
                <button
                  type="button"
                  disabled={cardBusy}
                  onClick={handleDownloadSquadCard}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-[#0A0F14] bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-60 rounded-xl transition-colors cursor-pointer disabled:cursor-wait"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>{cardBusy ? 'Creating squad card...' : 'Download squad card'}</span>
                </button>
                {cardNotice && (
                  <p className="text-xs text-[#22C55E] leading-relaxed">{cardNotice}</p>
                )}
                {cardError && (
                  <p className="text-xs text-[#F87171] leading-relaxed">{cardError}</p>
                )}
              </div>

              {/* Join Our Community (auto-hidden if placeholders are unconfigured) */}
              <SocialLinks variant="results" className="pt-4 border-t border-[#1F2B38]" />
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
