import { useCallback, useMemo, useState } from 'react';
import { Check, Copy, Download, Link2, Share2 } from 'lucide-react';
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
import { SocialLinks } from './SocialLinks.tsx';
import { Button, Modal } from './ui/index.ts';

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
        setCardNotice('Squad card shared — ready for Instagram Stories or WhatsApp Status.');
      } else if (outcome === 'downloaded') {
        setCardNotice('Squad card downloaded (1080×1920 PNG) — ready for Stories or Status.');
      }
    } catch (err) {
      setCardError(
        err instanceof Error ? err.message : 'Unable to generate squad card in this browser.'
      );
    } finally {
      setCardBusy(false);
    }
  }, [cardBusy, franchise, siteUrl]);

  return (
    <>
      <Button
        variant="primary"
        size={buttonVariant === 'primary' ? 'lg' : 'md'}
        onClick={() => {
          setCardNotice(null);
          setCardError(null);
          setOpen(true);
        }}
        className={className}
      >
        <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{buttonLabel}</span>
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Share my auction"
        subtitle={`${franchise.name} · ${franchise.squad.length} players`}
        maxWidthClass="max-w-[540px]"
      >
        <div className="space-y-5">
          {/* Message Preview */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[#8899AE]">Share message</div>
            <pre className="whitespace-pre-wrap break-words font-sans text-xs sm:text-sm leading-relaxed text-[#F3F6FA] bg-[#0B1017] border border-[#222E3E] rounded-xl p-3.5">
              {shareMessage}
            </pre>
          </div>

          {/* Native Mobile Share CTA (when browser supports navigator.share) */}
          {nativeShareAvailable && (
            <Button variant="primary" size="md" fullWidth onClick={handleNativeShare}>
              <Share2 className="w-4 h-4" aria-hidden="true" />
              <span>Share</span>
            </Button>
          )}

          {/* Direct Platform Share Links */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#8899AE]">Share on</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center justify-center px-3 py-2 text-xs font-semibold text-[#F3F6FA] bg-[#182230] hover:bg-[#223044] border border-[#314258] rounded-[10px] transition-colors whitespace-nowrap"
              >
                WhatsApp
              </a>
              <a
                href={twitterUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center justify-center px-3 py-2 text-xs font-semibold text-[#F3F6FA] bg-[#182230] hover:bg-[#223044] border border-[#314258] rounded-[10px] transition-colors whitespace-nowrap"
              >
                X / Twitter
              </a>
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center justify-center px-3 py-2 text-xs font-semibold text-[#F3F6FA] bg-[#182230] hover:bg-[#223044] border border-[#314258] rounded-[10px] transition-colors whitespace-nowrap"
              >
                Facebook
              </a>
              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center justify-center px-3 py-2 text-xs font-semibold text-[#F3F6FA] bg-[#182230] hover:bg-[#223044] border border-[#314258] rounded-[10px] transition-colors whitespace-nowrap"
              >
                Telegram
              </a>
            </div>
          </div>

          {/* Copy Text & Copy Link */}
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              variant="secondary"
              size="md"
              onClick={() => handleCopy('text', shareMessage)}
            >
              {copiedState === 'text' ? (
                <>
                  <Check className="w-4 h-4 text-[#4ADE80]" aria-hidden="true" />
                  <span className="text-[#4ADE80]">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#A3B2C6]" aria-hidden="true" />
                  <span>Copy text</span>
                </>
              )}
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => handleCopy('link', siteUrl)}
            >
              {copiedState === 'link' ? (
                <>
                  <Check className="w-4 h-4 text-[#4ADE80]" aria-hidden="true" />
                  <span className="text-[#4ADE80]">Copied!</span>
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4 text-[#A3B2C6]" aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </Button>
          </div>

          {/* Instagram Stories Squad Card (1080x1920 PNG) */}
          <div className="pt-4 border-t border-[#222E3E] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#A3B2C6]">
                Instagram Stories &amp; WhatsApp Status
              </span>
              <span className="text-[11px] font-mono text-[#8899AE]">1080×1920 PNG</span>
            </div>
            <Button
              variant="accent"
              size="md"
              fullWidth
              loading={cardBusy}
              onClick={handleDownloadSquadCard}
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{cardBusy ? 'Creating squad card…' : 'Download squad card'}</span>
            </Button>
            {cardNotice && (
              <p className="text-xs text-[#4ADE80] leading-relaxed">{cardNotice}</p>
            )}
            {cardError && (
              <p className="text-xs text-[#F87171] leading-relaxed">{cardError}</p>
            )}
          </div>

          {/* Community Links */}
          <SocialLinks variant="results" className="pt-4 border-t border-[#222E3E]" />
        </div>
      </Modal>
    </>
  );
}
