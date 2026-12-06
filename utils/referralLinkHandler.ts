import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { Platform } from 'react-native';
import { API } from '@/services/backend/api';

export const PENDING_REFERRAL_KEY = '@mysawari_pending_referral';
const LAST_CHECKED_CLIPBOARD_HASH_KEY = '@mysawari_last_checked_clipboard';

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function utf8Bytes(str: string): number[] {
  const encoded = encodeURIComponent(str);
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i++) {
    if (encoded[i] === '%') {
      bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(encoded.charCodeAt(i));
    }
  }
  return bytes;
}

/** Deterministic SHA-256 hex digest so raw clipboard contents are never written to disk. */
function sha256Hex(input: string): string {
  const bytes = utf8Bytes(input);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  for (let i = 3; i >= 0; i--) bytes.push((highBits >>> (i * 8)) & 0xff);
  for (let i = 3; i >= 0; i--) bytes.push((lowBits >>> (i * 8)) & 0xff);

  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array<number>(64);
  const rotr = (n: number, bits: number) => (n >>> bits) | (n << (32 - bits));

  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }

  return h.map((v) => v.toString(16).padStart(8, '0')).join('');
}

export interface PendingReferral {
  code: string;
  referrerName: string;
  rewardText: string;
  bonusSawariCash?: number;
  isPartnerQr?: boolean;
  detectedAt: number;
}

/**
 * Extracts a referral code from a URL, message text, or raw code string.
 * Handles:
 * - URL params: ?code=XYZ, ?ref=XYZ, ?referralCode=XYZ
 * - Share messages: "Use my code *XYZ*", "invite code XYZ", "code: XYZ"
 * - Standalone codes: "XYZ123" (excluding pure numbers / phone numbers)
 */
export function extractReferralCode(text: string): string | null {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 3) return null;

  // 1. URL Path format: https://mysawari.com/r/CODE, https://mysawari.in/ref/CODE, mysawari://r/CODE, /r/CODE, /ref/CODE, /qr/CODE, /qr-codes/CODE, /referral/CODE, /invite/CODE
  const urlPathMatch = trimmed.match(/(?:ref|referral|invite|qr-codes|qr|r)\/([A-Za-z0-9_-]{4,20})/i);
  if (urlPathMatch && urlPathMatch[1]) {
    const code = urlPathMatch[1].toUpperCase();
    if (!/^\d+$/.test(code)) return code;
  }

  // 2. Google Play Store referrer format: referrer=ref_code%3DCODE or referrer=code%3DCODE or referrer=CODE
  const playReferrerMatch = trimmed.match(/referrer=(?:(?:ref_code|referral_code|code|ref)(?:%3D|=))?([A-Za-z0-9_-]{4,20})/i);
  if (playReferrerMatch && playReferrerMatch[1]) {
    const code = playReferrerMatch[1].toUpperCase();
    if (!/^\d+$/.test(code)) return code;
  }

  // 3. URL query parameter check (?ref_code=... or &code=... or ?ref=... or ?token=...)
  const urlParamMatch = trimmed.match(/[?&](?:ref_code|referral_code|referralCode|code|token|ref|r)=([A-Za-z0-9_-]{4,20})/i);
  if (urlParamMatch && urlParamMatch[1]) {
    const code = urlParamMatch[1].toUpperCase();
    if (!/^\d+$/.test(code)) return code;
  }

  // 3b. Standalone query assignment (e.g. decoded referrer "ref_code=CODE" or "code=CODE")
  const keyValMatch = trimmed.match(/(?:^|[&;])(?:ref_code|referral_code|referralCode|code)=([A-Za-z0-9_-]{4,20})/i);
  if (keyValMatch && keyValMatch[1]) {
    const code = keyValMatch[1].toUpperCase();
    if (!/^\d+$/.test(code)) return code;
  }

  // 4. Share message patterns (e.g. "code *XYZ*", "code: XYZ", "use my code XYZ")
  const messagePatterns = [
    /(?:use\s+my\s+code|invite\s+code|referral\s+code|my\s+code)\s*[:*]?\s*([A-Za-z0-9]{4,15})\b/i,
    /\*([A-Za-z0-9]{5,15})\*/, // text inside asterisks like *ANISUL99*
  ];

  for (const pattern of messagePatterns) {
    const match = trimmed.match(pattern);
    if (match && match[1]) {
      const candidate = match[1].toUpperCase();
      if (!/^\d+$/.test(candidate)) { // not pure numbers (e.g. not a phone or OTP)
        return candidate;
      }
    }
  }

  // 5. Standalone code string check (e.g. copied code directly)
  // Must be 5-12 alphanumeric characters, not a pure number (phone number), and not an email
  if (/^[A-Za-z0-9]{5,12}$/.test(trimmed)) {
    const upper = trimmed.toUpperCase();
    const isPureDigits = /^\d+$/.test(upper);
    const isCommonWord = ['MYSAWARI', 'PAYMENT', 'BOOKING', 'RENTAL', 'SUPPORT', 'STATUS'].includes(upper);
    if (!isPureDigits && !isCommonWord) {
      return upper;
    }
  }

  return null;
}

/**
 * Saves a verified pending referral to persistent storage.
 */
export async function savePendingReferral(data: {
  code: string;
  referrerName: string;
  rewardText?: string;
  bonusSawariCash?: number;
  isPartnerQr?: boolean;
}): Promise<PendingReferral> {
  const item: PendingReferral = {
    code: data.code.trim().toUpperCase(),
    referrerName: data.referrerName || 'MySawari Member',
    rewardText: data.rewardText || '100 SawariCash on signup',
    bonusSawariCash: data.bonusSawariCash || 100,
    isPartnerQr: Boolean(data.isPartnerQr),
    detectedAt: Date.now(),
  };
  try {
    await AsyncStorage.setItem(PENDING_REFERRAL_KEY, JSON.stringify(item));
  } catch (err) {
    if (__DEV__) console.warn('Failed to save pending referral:', err);
  }
  return item;
}

/**
 * Retrieves the pending referral if it exists and hasn't expired (expires in 14 days).
 */
export async function getPendingReferral(): Promise<PendingReferral | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_REFERRAL_KEY);
    if (!raw) return null;
    const parsed: PendingReferral = JSON.parse(raw);
    if (!parsed || !parsed.code) return null;

    // Check expiry (14 days)
    const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
    if (Date.now() - (parsed.detectedAt || 0) > FOURTEEN_DAYS_MS) {
      await clearPendingReferral();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Clears the pending referral after sign up or when dismissed.
 */
export async function clearPendingReferral(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_REFERRAL_KEY);
  } catch {}
}

/**
 * Deep-link handler: extracts referral code from incoming URL and validates it with backend.
 */
export async function handleDeepLinkReferralUrl(url: string): Promise<PendingReferral | null> {
  try {
    if (!url || typeof url !== 'string') return null;
    const code = extractReferralCode(url);
    if (!code) return null;

    // Validate with backend
    const validated = await API.validateReferralCode(code);
    if (validated && validated.valid) {
      return await savePendingReferral({
        code: validated.referralCode || code,
        referrerName: validated.referrerName,
        rewardText: validated.rewardText,
        bonusSawariCash: validated.bonusSawariCash,
        isPartnerQr: (validated as any).isPartnerQr,
      });
    }
  } catch (err) {
    if (__DEV__) console.warn('handleDeepLinkReferralUrl error:', err);
  }
  return null;
}

/**
 * Clipboard auto-detector (Navi style):
 * When an invited user opens the app or sheet without a pending referral, checks the clipboard.
 * Avoids repeated checks by caching a hash of the last checked clipboard text.
 */
export async function detectReferralFromClipboard(): Promise<PendingReferral | null> {
  try {
    const existing = await getPendingReferral();
    if (existing) return existing;

    const hasClipboard = await Clipboard.hasStringAsync();
    if (!hasClipboard) return null;

    const clipboardText = await Clipboard.getStringAsync();
    if (!clipboardText || clipboardText.trim().length < 3) return null;

    const clean = clipboardText.trim();
    const cleanHash = sha256Hex(clean);
    // Quick cache check (SHA-256 hashed so raw clipboard text is never written to AsyncStorage)
    const lastChecked = await AsyncStorage.getItem(LAST_CHECKED_CLIPBOARD_HASH_KEY);
    if (lastChecked === cleanHash) {
      return null;
    }

    // Save the cryptographic hash of checked text
    await AsyncStorage.setItem(LAST_CHECKED_CLIPBOARD_HASH_KEY, cleanHash).catch(() => {});

    const code = extractReferralCode(clean);
    if (code) {
      // Validate with backend
      const validated = await API.validateReferralCode(code);
      if (validated && validated.valid) {
        return await savePendingReferral({
          code: validated.referralCode || code,
          referrerName: validated.referrerName,
          rewardText: validated.rewardText,
          bonusSawariCash: validated.bonusSawariCash,
          isPartnerQr: (validated as any).isPartnerQr,
        });
      }
    }

    // Check deferred referral from recent IP scan (covers iOS App Store install & network scans)
    const deferred = await API.getDeferredReferral();
    if (deferred && deferred.valid) {
      return await savePendingReferral({
        code: deferred.referralCode,
        referrerName: deferred.referrerName,
        rewardText: deferred.rewardText,
        bonusSawariCash: deferred.bonusSawariCash,
        isPartnerQr: (deferred as any).isPartnerQr,
      });
    }
  } catch (err) {
    // Non-blocking: silently ignore errors so app launch is never disrupted
  }
  return null;
}

const INSTALL_REFERRER_DONE_KEY = '@mysawari_install_referrer_done';

/**
 * Android only, once per install: Google Play remembers the `referrer` from the invite link the app was installed
 * from (the invite page puts the friend's code in it), so the code reaches the app even if the clipboard did not.
 */
export async function detectInstallReferrer(): Promise<PendingReferral | null> {
  if (Platform.OS !== 'android') return null;
  try {
    if (await AsyncStorage.getItem(INSTALL_REFERRER_DONE_KEY)) return null;
    const Application = require('expo-application');
    const referrer: string = await Application.getInstallReferrerAsync();
    await AsyncStorage.setItem(INSTALL_REFERRER_DONE_KEY, '1');
    const code = extractReferralCode(referrer ? `?${referrer}` : '');
    if (!code) return null;
    const validated = await API.validateReferralCode(code);
    if (validated && validated.valid) {
      return await savePendingReferral({
        code: validated.referralCode || code,
        referrerName: validated.referrerName,
        rewardText: validated.rewardText,
        bonusSawariCash: validated.bonusSawariCash,
      });
    }
  } catch {
    // Not installed from Play, an older build without the module, or offline: the clipboard route still works.
  }
  return null;
}
