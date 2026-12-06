import { Linking } from 'react-native';

/**
 * Known UPI and Indian payment app URL schemes declared in app.json LSApplicationQueriesSchemes.
 */
export const RAZORPAY_PAYMENT_SCHEMES = new Set([
  'upi',
  'tez',
  'gpay',
  'phonepe',
  'paytmmp',
  'paytm',
  'bhim',
  'credpay',
  'cred',
  'whatsapp',
  'amazonpay',
  'payzapp',
  'mobikwik',
  'ppe',
]);

export function extractScheme(url: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  const match = trimmed.match(/^([A-Za-z][A-Za-z0-9+.-]*):/);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Validates that a URL uses an allowlisted external scheme (defaults to HTTPS only).
 * Blocks javascript:, file:, data:, content:, intent:, and arbitrary custom schemes.
 */
export function isSafeExternalUrl(
  url: unknown,
  allowedSchemes: ReadonlySet<string> = new Set(['https']),
): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  const scheme = extractScheme(trimmed);
  if (!scheme) return false;
  return allowedSchemes.has(scheme);
}

/**
 * Opens an external URL only when its scheme passes the explicit allowlist (https:// by default).
 * Never alters valid https:// links and cleanly rejects unsafe schemes.
 */
export async function openSafeUrl(
  url: unknown,
  allowedSchemes: ReadonlySet<string> = new Set(['https']),
): Promise<boolean> {
  if (!isSafeExternalUrl(url, allowedSchemes)) {
    return false;
  }
  await Linking.openURL(url.trim());
  return true;
}
