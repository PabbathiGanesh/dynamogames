/**
 * Central social media, contact & site URL configuration for Cricket Arena.
 * Any empty or placeholder link is automatically hidden across the About page,
 * Results screen, and site footer.
 */
export const YOUTUBE_URL = 'https://www.youtube.com/@ganesh654';
export const X_URL = 'https://x.com/Ganesh888309';
export const INSTAGRAM_URL = '';
export const WHATSAPP_CHANNEL_URL = '';

export const CONTACT_EMAIL = '';
export const CONTACT_FORM_URL = '';

/**
 * Optional fixed site URL for share messages (e.g. "https://dynamogames.onrender.com").
 * Leave empty ('') to automatically use window.location.origin at runtime.
 */
export const SITE_URL = '';

const FALLBACK_SITE_URL = 'https://dynamogames.onrender.com';

export type SocialPlatformId = 'youtube' | 'x' | 'instagram' | 'whatsapp';

export interface SocialLinkItem {
  id: SocialPlatformId;
  label: string;
  shortLabel: string;
  description: string;
  url: string;
}

export interface ContactConfig {
  email: string | null;
  formUrl: string | null;
}

export function getSiteUrl(): string {
  const configured = SITE_URL.trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return FALLBACK_SITE_URL;
}

export function isConfiguredSocialUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/PASTE_MY_/i.test(trimmed)) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isConfiguredEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const trimmed = email.trim();
  if (!trimmed) return false;
  if (/PASTE_MY_/i.test(trimmed)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function getContactConfig(overrides?: {
  email?: string;
  formUrl?: string;
}): ContactConfig {
  const rawEmail = overrides?.email ?? CONTACT_EMAIL;
  const rawFormUrl = overrides?.formUrl ?? CONTACT_FORM_URL;
  return {
    email: isConfiguredEmail(rawEmail) ? rawEmail.trim() : null,
    formUrl: isConfiguredSocialUrl(rawFormUrl) ? rawFormUrl.trim() : null,
  };
}

export function getActiveSocialLinks(overrides?: {
  youtube?: string;
  x?: string;
  instagram?: string;
  whatsapp?: string;
}): SocialLinkItem[] {
  const candidates: SocialLinkItem[] = [
    {
      id: 'youtube',
      label: 'YouTube',
      shortLabel: 'YouTube',
      description: 'Mock auction recaps, tips & community rooms',
      url: overrides?.youtube ?? YOUTUBE_URL,
    },
    {
      id: 'x',
      label: 'X',
      shortLabel: 'X',
      description: 'Auction updates, announcements & community highlights',
      url: overrides?.x ?? X_URL,
    },
    {
      id: 'instagram',
      label: 'Instagram',
      shortLabel: 'Instagram',
      description: 'Auction highlights, squad cards & IPL 2027 updates',
      url: overrides?.instagram ?? INSTAGRAM_URL,
    },
    {
      id: 'whatsapp',
      label: 'WhatsApp Channel',
      shortLabel: 'WhatsApp',
      description: 'Get live room codes & new feature announcements',
      url: overrides?.whatsapp ?? WHATSAPP_CHANNEL_URL,
    },
  ];

  return candidates
    .filter((item) => isConfiguredSocialUrl(item.url))
    .map((item) => ({ ...item, url: item.url.trim() }));
}
