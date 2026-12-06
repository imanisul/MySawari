export type PendingReview = {
  bookingId: string;
  carId: string;
  vehicleName: string;
  vehicleImage: string | null;
  fromDate: string;
  toDate: string;
};

export type BookingSnapshot = {
  id: string;
  bookingCode?: string;
  status: string;
  vehicleId: string;
  vehicleName: string;
  vehicleImage?: string;
  displayName?: string;
  pickupDate: string;
  returnDate: string;
  rawEndDate?: string;
  pickupTime?: string;
  dropTime?: string;
  rentalDays: number;
  dailyRate: number;
  rentalAmount: number;
  distanceKm: number;
  ratePerKm: number;
  pickupLocationName: string;
  dropoffLocationName: string;
  couponDiscount: number;
  sawariCashUsed: number;
  bookingAdvance: number;
  onlinePayableNow: number;
  remainingRentalAmount: number;
  customerName?: string;
  customerMobile?: string;
  customerEmail?: string;
  destination?: string;
  createdAt: string;
  // Cancellation fields
  cancellationReason?: string;
  cancellationFee?: number;
  refundAmount?: number;
  refundStatus?: string;
  cancelledAt?: string;
  pendingRefund?: {
    id?: string;
    refundAmount: number;
    requestedAt: string;
    reason?: string;
    status?: string;
    refundType?: 'original_payment' | 'upi' | 'bank_account' | string;
    upiId?: string;
    accountDetails?: {
      accountNumber?: string;
      ifscCode?: string;
      accountHolderName?: string;
      bankName?: string;
    };
    approvedAt?: string;
    refundedAt?: string;
    rejectedAt?: string;
    rejectionReason?: string;
    transactionReference?: string;
  };
  driverMode?: string;
  extensions?: any[];
  totalRentalAmount?: number;
  driverCharge?: number;
  // Missing properties from UI
  pickupCharge?: number;
  dropCharge?: number;
  // 2-minute checkout lock metadata (returned by POST /api/bookings/hold)
  lockedUntil?: string;
  lockDurationSec?: number;
  lockExpiresAtMs?: number;
  /** Exact total online Razorpay charge expected by the server hold (booking advance + optional membership fee). */
  serverExpectedOnline?: number;
  dropDistanceKm?: number;
  dropLocationName?: string;
  membershipDiscount?: number;
  manualDiscount?: number;
  pickupType?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  paidAt?: string;
  couponCode?: string;
  isBookedForOther?: boolean;
  bookedByCustomerId?: string;
  bookedByName?: string;
  bookedByMobile?: string;
  pickupDistanceKm?: number;
  estimatedFuelCost?: number;
  estimatedKm?: number;
  vehicleMileageUsed?: number;
  fuelPriceUsed?: number;
  // Filled in for bookings created in the operations app
  fastagAmount?: number;
  securityDeposit?: number;
  totalCollected?: number;
  handoverOtp?: {
    otp?: string;
    status: 'PENDING' | 'VERIFIED' | 'BYPASSED' | string;
    generatedAt?: string;
    verifiedAt?: string;
    bypassedAt?: string;
  };
};

/**
 * The operations app and the customer app share one bookings collection but use more statuses than the
 * customer app creates. Every status must land in one of the app's tabs, otherwise the booking vanishes.
 */
const HOLD_STATUSES = [
  'hold', 'held', 'on_hold', 'soft_hold', 'locked', 'lock', 'reserved_hold', 'checkout',
  'payment_pending', 'pending_payment', 'awaiting_payment', 'initiated', 'draft',
  'expired', 'hold_expired', 'released', 'hold_released', 'abandoned',
];

/** True for a checkout hold the customer never paid for (it must not appear as a trip). */
function isUnpaidHold(b: any): boolean {
  if (normalizeBookingStatus(b?.status) === 'HOLD') return true;
  if (b?.isHold === true || b?.hold === true) return true;
  // A pending record that still carries a hold expiry and no payment id is an open/abandoned checkout.
  const holdExpiry = b?.holdExpiresAt || b?.lockExpiresAt || b?.hold?.expiresAt;
  const paymentId = b?.razorpayPaymentId || b?.payment?.razorpayPaymentId || b?.paymentDetails?.razorpayPaymentId;
  return !!holdExpiry && !paymentId && String(b?.status || '').toLowerCase() === 'pending';
}

function normalizeBookingStatus(raw: any): string {
  const key = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  // Only a real handover status means the customer has the vehicle.
  if (['vehicle_handover', 'handover', 'handed_over', 'ongoing'].includes(key)) return 'ONGOING';
  if (['completed', 'complete', 'vehicle_returned', 'returned', 'vehicle_return', 'closed', 'settled'].includes(key)) return 'COMPLETED';
  if (['cancelled', 'canceled', 'no_show', 'rejected'].includes(key)) return 'CANCELLED';
  if (key === 'failed') return 'FAILED';
  // A checkout that was opened but never paid is only a temporary lock on the car, not a booking.
  if (HOLD_STATUSES.includes(key)) return 'HOLD';
  if (key === 'pending') return 'PENDING';
  if (key === 'confirmed' || key === 'booked' || key === 'reserved' || key === 'upcoming') return 'CONFIRMED';

  // A status we don't know is shown under Upcoming rather than hidden. It is never treated as Active: only a
  // real handover moves a booking there, not the calendar.
  return 'CONFIRMED';
}

const asAmount = (v: any): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** A readable place name from the operations app's `pickup` / `drop` object (or a plain string). */
function placeLabel(place: any): string | undefined {
  if (!place) return undefined;
  if (typeof place === 'string') return place.trim() || undefined;
  if (typeof place !== 'object') return undefined;
  for (const key of ['name', 'locationName', 'address', 'formattedAddress', 'location', 'place', 'area', 'landmark']) {
    const v = place[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

function mapBookingRecordToSnapshot(b: any): BookingSnapshot {
  // Booking dates are calendar days stored at UTC midnight — format them in UTC so the day never shifts.
  const fmt = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const p = b.payment || {};
  const days = b.totalDays || 1;
  const totalAmount = asAmount(p.totalAmount);
  const vehicleRent = asAmount(p.vehicleRent);
  const memDiscount = asAmount(b.membershipDiscount ?? p.membershipDiscount ?? 0);
  const rawCouponDiscount = b.couponDiscount !== undefined ? asAmount(b.couponDiscount) : (p.couponDiscount !== undefined ? asAmount(p.couponDiscount) : undefined);
  const cashUsed = asAmount(b.sawariCashUsed ?? p.sawariCashUsed ?? b.sawariCashDiscount ?? p.sawariCashDiscount ?? 0);
  const manualDiscount = asAmount(b.manualDiscount ?? p.manualDiscount ?? 0);
  const couponCode = (b.couponCode || p.couponCode || '').trim() || undefined;

  // Defensive calculation for couponDiscount if not explicitly provided
  const couponDiscount = rawCouponDiscount !== undefined
    ? rawCouponDiscount
    : Math.max(0, asAmount(p.discountAmount) - memDiscount - cashUsed - manualDiscount);

  // Derive base rental amount before discounts:
  const dailyRateFromVeh = asAmount(b.vehicleId?.pricePerDay);
  const baseFromDaily = dailyRateFromVeh > 0 ? dailyRateFromVeh * days : 0;
  const rentalAmount = baseFromDaily > 0
    ? baseFromDaily
    : (totalAmount > vehicleRent ? totalAmount : (vehicleRent > 0 && couponDiscount > 0 ? vehicleRent + couponDiscount : (vehicleRent || totalAmount)));
  const dailyRate = dailyRateFromVeh > 0 ? dailyRateFromVeh : (Math.round(rentalAmount / days) || 0);

  const bookingPaid = asAmount(p.bookingAmountPaid);
  const collected = asAmount(p.totalCollected);
  const pickupName = placeLabel(b.pickup) || b.pickupLocationName;
  const dropName = placeLabel(b.drop) || b.dropoffLocationName;
  const hasBalance = p.balanceAmount !== undefined && p.balanceAmount !== null;

  return {
    id: b._id,
    bookingCode: b.bookingCode,
    status: normalizeBookingStatus(b.status),
    vehicleId: b.vehicleId?._id || b.vehicleId,
    vehicleImage: (() => {
      const rawUrl = (typeof b.vehicleImage === 'string' && b.vehicleImage.trim())
        || (typeof b.vehicleId?.images?.[0]?.url === 'string' && b.vehicleId.images[0].url.trim())
        || '';
      return rawUrl ? plateSafeImageUrl(rawUrl) : undefined;
    })(),
    vehicleName: ((b.vehicleId?.displayName && typeof b.vehicleId.displayName === 'string' && b.vehicleId.displayName.trim())
      ? b.vehicleId.displayName.trim()
      : (b.displayName || b.vehicleId?.vehicleName || b.vehicleName || 'Vehicle')).replace(/\s+\d{3,4}$/, '').trim() || 'Vehicle',
    displayName: ((b.vehicleId?.displayName && typeof b.vehicleId.displayName === 'string' && b.vehicleId.displayName.trim())
      ? b.vehicleId.displayName.trim()
      : (b.displayName || b.vehicleId?.vehicleName || b.vehicleName || 'Vehicle')).replace(/\s+\d{3,4}$/, '').trim() || 'Vehicle',
    pickupDate: fmt(b.fromDate),
    returnDate: fmt(b.toDate),
    rawEndDate: b.toDate,
    pickupTime: b.pickupTime || undefined,
    dropTime: b.dropTime || undefined,
    rentalDays: days,
    dailyRate,
    rentalAmount,
    distanceKm: 0,
    ratePerKm: 0,
    pickupLocationName: pickupName || 'Office',
    dropoffLocationName: dropName || 'Office',
    dropLocationName: dropName,
    pickupCharge: asAmount(p.pickupCharge) || undefined,
    dropCharge: asAmount(p.dropCharge) || undefined,
    // Saved by the server since bookings record the driver option (older bookings have neither → Self Drive).
    driverMode: b.driverMode || (asAmount(p.driverCharge) > 0 ? 'With Driver' : 'Self Drive'),
    driverCharge: asAmount(p.driverCharge) || undefined,
    fastagAmount: asAmount(p.fastagAmount) || undefined,
    securityDeposit: asAmount(p.securityDeposit) || undefined,
    couponCode,
    couponDiscount,
    membershipDiscount: memDiscount,
    manualDiscount,
    sawariCashUsed: cashUsed,
    bookingAdvance: bookingPaid,
    onlinePayableNow: bookingPaid,
    totalCollected: collected || undefined,
    // Balance as recorded; if it is missing, work it out from what has been collected.
    remainingRentalAmount: hasBalance
      ? asAmount(p.balanceAmount)
      : Math.max(0, totalAmount - Math.max(collected, bookingPaid)),
    customerName: b.customerName,
    customerMobile: b.mobileNumber,
    customerEmail: b.customerEmail,
    isBookedForOther: Boolean(b.isBookedForOther),
    bookedByCustomerId: b.bookedByCustomerId ? String(b.bookedByCustomerId) : undefined,
    bookedByName: b.bookedByName,
    bookedByMobile: b.bookedByMobile,
    destination: b.destination,
    createdAt: b.createdAt,
    cancellationReason: b.cancellationReason,
    cancellationFee: b.cancellationFee,
    refundAmount: b.refundAmount,
    refundStatus: b.refundStatus,
    cancelledAt: b.cancelledAt,
    pendingRefund: b.pendingRefund || undefined,
    handoverOtp: b.handoverOtp ? {
      otp: b.handoverOtp.otp,
      status: b.handoverOtp.status || 'PENDING',
      generatedAt: b.handoverOtp.generatedAt,
      verifiedAt: b.handoverOtp.verifiedAt,
      bypassedAt: b.handoverOtp.bypassedAt,
    } : undefined,
    extensions: (b.extensions || []).map((e: any) => ({
      id: e._id,
      daysToAdd: e.additionalDays,
      newEndDate: e.newToDate,
      additionalAmount: e.additionalAmount,
      status: e.status, // 'pending', 'approved', 'rejected'
      requestedAt: e.createdAt,
    }))
  } as BookingSnapshot;
}

import { calculateBookingPrice, buildQuoteFingerprint, QuoteParams, PricingQuote, COUPONS, Coupon, setCouponCatalog, upsertCouponInCatalog, canBuyPlan, MEMBERSHIP_PRICES } from './pricingEngine';
import { bikeTransmissionFor } from '../../utils/bikeModels';
import { Car, parseDayLabel, MIN_PUBLIC_REVIEW_RATING } from '../../utils/sawari';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasGoogleMaps, googleSearchPlaces, googleReverseLocation } from '../maps/google';
import { istDayMonthYear } from '@/utils/sawari';

// The backend is a separate project, deployed on Render. EXPO_PUBLIC_API_BASE_URL overrides it
// (e.g. http://<your-computer's-LAN-IP>:5001 to test against a local backend on a real phone).
const DEFAULT_API_BASE_URL = 'https://mysawari-customer-backend-1.onrender.com';
const rawBase = (process.env.EXPO_PUBLIC_API_BASE_URL || DEFAULT_API_BASE_URL).replace(/\/+$/, '');

/**
 * Enforces HTTPS for all remote API communications in production builds.
 */
export function enforceHttpsUrl(url: string): string {
  if (typeof url !== 'string') return url;
  if (!__DEV__ && url.startsWith('http://')) {
    const isLocal = /localhost|127\.0\.0\.1|10\.0\.2\.2/i.test(url);
    if (!isLocal) {
      return url.replace(/^http:\/\//i, 'https://');
    }
  }
  return url;
}

export const BASE_URL = enforceHttpsUrl(rawBase);
export const BACKEND_URL = `${BASE_URL}/api`;


/**
 * A random id for this app install (not personal data, not a secret). Sent as X-Install-Id so the server
 * can tell when two accounts are used from the same phone — used only for referral-fraud checks.
 */
let installIdPromise: Promise<string> | null = null;
export function getInstallId(): Promise<string> {
  if (!installIdPromise) {
    installIdPromise = (async () => {
      const { getItemAsync, setItemAsync } = require('../../utils/secureStore');
      try {
        const existing = await getItemAsync('install_id');
        if (existing && /^[A-Za-z0-9-]{16,64}$/.test(existing)) return existing;
      } catch { }
      const rand = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
      const id = `${Date.now().toString(16)}-${rand()}${rand()}${rand()}`;
      try { await setItemAsync('install_id', id); } catch { }
      return id;
    })();
  }
  return installIdPromise;
}

async function withInstallId(headers: Record<string, string> = {}): Promise<Record<string, string>> {
  try {
    return { ...headers, 'X-Install-Id': await getInstallId() };
  } catch {
    return headers;
  }
}

/**
 * fetch() with a time limit. Without one, a stalled server or a dead mobile connection left requests
 * (and their loading spinners) hanging forever. A caller's own AbortSignal still works as before.
 */
export async function timedFetch(url: string, options: RequestInit = {}, timeoutMs: number = 30000): Promise<Response> {
  const secureUrl = enforceHttpsUrl(url);
  const controller = new AbortController();
  const outer = options.signal;
  const onOuterAbort = () => controller.abort();
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener('abort', onOuterAbort);
  }
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    const rawRes = await fetch(secureUrl, { ...options, signal: controller.signal });
    return await normalizeResponse(rawRes);
  } catch (error: any) {
    if (timedOut) {
      throw new Error('The server is taking too long to respond. Please check your connection and try again.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    if (outer) outer.removeEventListener('abort', onOuterAbort);
  }
}

// The free Render server sleeps when idle and needs up to a minute to wake; 20s ended in "taking too long".
// No automatic retry: a retried send could trip the OTP cooldown, a retried verify could find the code already used.
const OTP_TIMEOUT_MS = 45000;

const roadKmCache = new Map<string, number>();

const PLATE_PROXY_PATH = '/images/blur?target=';
// Bumped when plate processing changes: a new URL means the phone never reuses an image it cached
// under the old one (including an unprocessed original from before the backend stopped falling back to it).
// pv=6: plates are now hidden by the backend itself (tilted bike plates included).
const PLATE_PROXY_VERSION = 'pv=6';

/**
 * Every vehicle photo shown in the app must come through the backend's number-plate processing.
 * Wraps a raw photo URL in that endpoint (or tags an already-wrapped one with the current version),
 * so no card, gallery or full-screen viewer can ever load the original with a readable plate.
 */
export function plateSafeImageUrl(url: string): string {
  if (!url) return '';
  let absolute = url.startsWith('http') ? url : `${BASE_URL}${url}`;
  absolute = enforceHttpsUrl(absolute);
  // Already a processed-photo URL that is plate-safe on Cloudinary CDN
  if (absolute.includes('/plate-safe/')) {
    return absolute;
  }
  // Already a processed-photo URL from the backend (an encrypted token, or the older ?target= form).
  if (absolute.includes('/images/blur?')) {
    return absolute.includes(PLATE_PROXY_VERSION) ? absolute : `${absolute}&${PLATE_PROXY_VERSION}`;
  }
  return `${BACKEND_URL}${PLATE_PROXY_PATH}${encodeURIComponent(absolute)}&${PLATE_PROXY_VERSION}`;
}

// The render backend does not currently expose /locations routes, so
// location search/reverse-geocode call Photon's public API directly.
const PHOTON_BASE_URL = 'https://photon.komoot.io';
const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org';

function formatPhotonAddress(properties: any): string {
  const parts: string[] = [];
  if (properties.name) parts.push(properties.name);
  if (properties.street) parts.push(properties.street);
  if (properties.district && properties.district !== properties.name) parts.push(properties.district);
  if (properties.city) parts.push(properties.city);
  if (properties.state) parts.push(properties.state);

  if (parts.length === 0) {
    if (properties.country) parts.push(properties.country);
    else return 'Unknown Location';
  }

  return parts.join(', ');
}

/**
 * Area-level description of a spot (locality / district / city) that never
 * names a business. The nearest feature to a GPS fix is often a shop or petrol
 * pump, which is meaningless as "your location".
 */
function photonAreaLocation(properties: any) {
  const area = properties.district || properties.locality || properties.suburb || properties.city || properties.county || properties.state;
  const parts = [properties.street, properties.district, properties.city, properties.state].filter(Boolean);
  return {
    name: area || 'My Current Location',
    address: parts.length > 0 ? Array.from(new Set(parts)).join(', ') : (area || 'Current Location'),
  };
}

function mapPhotonResponse(data: any) {
  if (!data || !data.features) return [];
  return data.features.map((feature: any) => ({
    id: feature.properties.osm_id?.toString() || `osm_${Math.random()}`,
    name: feature.properties.name || feature.properties.street || feature.properties.city || 'Unknown Place',
    address: formatPhotonAddress(feature.properties),
    longitude: feature.geometry.coordinates[0],
    latitude: feature.geometry.coordinates[1],
    postcode: feature.properties.postcode || null,
    country: feature.properties.country || null,
    state: feature.properties.state || null,
  }));
}

// Where MySawari operates (delivery / collection addresses are searched inside this box): [minLon, minLat, maxLon, maxLat].
const SERVICE_AREA_BBOX = [88.0, 21.5, 97.5, 29.5];
const SERVICE_CENTER = { latitude: 26.1445, longitude: 91.7362 };

const searchCache = new Map<string, { at: number; results: any[] }>();
const SEARCH_TTL_MS = 5 * 60 * 1000;
const reverseCache = new Map<string, { at: number; result: any }>();
const REVERSE_TTL_MS = 10 * 60 * 1000;

/** Drops places without usable coordinates (they can't be priced or delivered to) and exact duplicates. */
function dedupeLocations(list: any[]) {
  const seen = new Set<string>();
  return list.filter((p) => {
    if (!Number.isFinite(p.latitude) || !Number.isFinite(p.longitude)) return false;
    const key = `${p.name}|${p.address}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Server coupon list (what bookings are validated against), refreshed every few minutes.
let couponCache: { at: number; list: Coupon[] } | null = null;
const COUPON_TTL_MS = 5 * 60 * 1000;

// Wallet balance cache (cleared whenever the balance can change: booking, cancel, reward).
let walletCache: { at: number; data: any } | null = null;
let walletSnapshotKey: string | null = null;
const WALLET_TTL_MS = 3 * 60 * 1000; // 3 min — wallet doesn't need sub-second freshness on the checkout page
export function invalidateWalletCache() {
  walletCache = null;
}

let isRefreshing = false;
let refreshSubscribers: ((token: string) => void)[] = [];

const subscribeTokenRefresh = (cb: (token: string) => void) => {
  refreshSubscribers.push(cb);
};

const onRefreshed = (token: string) => {
  refreshSubscribers.forEach(cb => cb(token));
  refreshSubscribers = [];
};

/**
 * Normalizes HTTP responses from the backend:
 * 1. If Render/Cloudflare returns 502/503/504 Bad Gateway (HTML), intercept it and return a valid JSON response
 *    so `.json()` callers NEVER crash with "JSON Parse error: Unexpected character: <".
 * 2. If the backend returns 500 "Authentication required" or "Invalid or expired token", normalize it to a clean 401.
 */
async function normalizeResponse(response: Response): Promise<Response> {
  const contentType = response.headers.get('content-type') || '';

  // Intercept HTML gateway errors (502, 503, 504 from Render/Cloudflare)
  if (!response.ok && !contentType.includes('application/json')) {
    const isGatewayError = response.status === 502 || response.status === 503 || response.status === 504;
    const message = isGatewayError
      ? 'The server is temporarily starting up. Please try again in a few moments.'
      : `Server returned HTTP ${response.status}. Please try again later.`;
    return new Response(JSON.stringify({ success: false, message, isGatewayError: true }), {
      status: response.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Normalize legacy 500 auth errors to 401
  if (response.status === 500) {
    try {
      const body = await response.clone().json();
      if (body?.message === 'Authentication required' || body?.message === 'Invalid or expired token') {
        return new Response(JSON.stringify({ success: false, message: body.message }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    } catch { }
  }

  // Normalize 429 Rate Limiting with helpful user message
  if (response.status === 429) {
    try {
      const body = await response.clone().json();
      return new Response(JSON.stringify({
        success: false,
        message: body?.message || 'Too many requests. Please slow down and try again in a few moments.',
        isRateLimited: true,
      }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    } catch {
      return new Response(JSON.stringify({
        success: false,
        message: 'Too many requests. Please slow down and try again in a few moments.',
        isRateLimited: true,
      }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  // Normalize 403 Forbidden with clear permission context
  if (response.status === 403) {
    try {
      const body = await response.clone().json();
      if (!body?.message) {
        return new Response(JSON.stringify({
          success: false,
          message: 'Access denied or device integrity verification required.',
          isForbidden: true,
        }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    } catch { }
  }

  return response;
}

/**
 * Deduplication map for in-flight GET requests. Prevents duplicate network spikes when multiple
 * components mount simultaneously or re-render during state updates.
 */
const inFlightGetRequests = new Map<string, Promise<Response>>();

/**
 * Global submission lock to prevent rapid double-tap submissions on mobile action buttons (bookings, payments).
 */
const activeSubmissionLocks = new Set<string>();

export async function withSubmissionGuard<T>(
  lockKey: string,
  fn: () => Promise<T>,
  ttlMs: number = 1500
): Promise<T> {
  if (activeSubmissionLocks.has(lockKey)) {
    throw new Error('Action already in progress, please wait.');
  }
  activeSubmissionLocks.add(lockKey);
  const timer = setTimeout(() => activeSubmissionLocks.delete(lockKey), ttlMs);
  try {
    return await fn();
  } finally {
    clearTimeout(timer);
    activeSubmissionLocks.delete(lockKey);
  }
}

/** No connection: RN's "Network request failed" or Expo fetch's "fetch failed … offline / could not connect". */
export const isOfflineError = (error: any) =>
  (error?.name === 'TypeError' && error?.message === 'Network request failed') ||
  /fetch failed|offline|could not connect|network connection was lost/i.test(String(error?.message || ''));

export async function fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
  const method = (options.method || 'GET').toUpperCase();
  const isGet = method === 'GET';

  const { getItemAsync, setItemAsync, deleteItemAsync } = require('../../utils/secureStore');
  let token = await getItemAsync('auth_token');

  // Coalesce identical in-flight GET requests
  const dedupeKey = isGet ? `${url}::${token || ''}` : null;
  if (isGet && dedupeKey && inFlightGetRequests.has(dedupeKey)) {
    const active = inFlightGetRequests.get(dedupeKey)!;
    return active.then((res) => res.clone());
  }

  const runRequest = async (): Promise<Response> => {
    const headers = new Headers(options.headers || {});
    if (token) headers.set('Authorization', `Bearer ${token}`);
    try { headers.set('X-Install-Id', await getInstallId()); } catch { }

    let response: Response;
    try {
      response = await timedFetch(url, { ...options, headers });
    } catch (error: any) {
      if (isOfflineError(error)) {
        throw new Error('Unable to connect to the server. Please check your internet connection and try again.');
      }
      throw error;
    }

    // Exponential backoff with random jitter ONLY for transient 5xx gateway errors on safe GETs.
    // Never retry HTTP 429 (retrying immediately amplifies rate-limit exhaustion) or POST/PUT/DELETE mutations.
    let retryCount = 0;
    while (isGet && (response.status === 502 || response.status === 503 || response.status === 504) && retryCount < 2) {
      retryCount++;
      const retryAfterHeader = response.headers.get('Retry-After');
      let delayMs = 1000 * Math.pow(1.5, retryCount) + Math.random() * 300;
      if (retryAfterHeader) {
        const sec = parseInt(retryAfterHeader, 10);
        if (!isNaN(sec) && sec > 0) delayMs = Math.min(sec * 1000, 4000);
      }
      await new Promise((r) => setTimeout(r, delayMs));
      try {
        response = await timedFetch(url, { ...options, headers });
      } catch { }
    }

    if (response.status === 401) {
      if (!token) {
        return response;
      }

      if (!isRefreshing) {
        isRefreshing = true;
        // Only a definite "no" from the server ends the session. A network drop, timeout, rate limit or
        // server error used to wipe the tokens and log the customer out; now it just fails this request.
        let sessionRejected = false;
        try {
          const refreshToken = await getItemAsync('refresh_token');
          if (!refreshToken) {
            sessionRejected = true;
            throw new Error('No refresh token');
          }

          const refreshRes = await timedFetch(`${BACKEND_URL}/auth/refresh`, {
            method: 'POST',
            headers: await withInstallId({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ refreshToken })
          });

          if (refreshRes.status === 401 || refreshRes.status === 403) {
            sessionRejected = true;
            throw new Error('Session expired');
          }
          if (!refreshRes.ok) throw new Error('Refresh temporarily unavailable');

          const data = await refreshRes.json();
          const newToken = data?.data?.token;
          const newRefreshToken = data?.data?.refreshToken;
          if (!newToken) throw new Error('Refresh temporarily unavailable');

          await setItemAsync('auth_token', newToken);
          if (newRefreshToken) await setItemAsync('refresh_token', newRefreshToken);

          token = newToken;
          onRefreshed(newToken);
        } catch (e) {
          onRefreshed(''); // release anyone waiting on this refresh
          if (!sessionRejected) {
            throw new Error('Unable to connect to the server. Please check your internet connection and try again.');
          }
          // Force logout
          const expiredUserId = await getItemAsync('user_id');
          await Promise.all([
            deleteItemAsync('auth_token'),
            deleteItemAsync('refresh_token'),
            deleteItemAsync('user_id'),
          ]);
          if (walletSnapshotKey) {
            AsyncStorage.removeItem(walletSnapshotKey).catch(() => {});
            walletSnapshotKey = null;
          }

          // Emit global event for Context to log the user out of the UI and purge local PII caches
          const { DeviceEventEmitter } = require('react-native');
          DeviceEventEmitter.emit('onSessionExpired', { userId: expiredUserId });

          throw new Error('Session expired. Please log in again.');
        } finally {
          isRefreshing = false;
        }
      } else {
        // Wait for the active refresh to complete
        token = await new Promise((resolve) => {
          subscribeTokenRefresh(resolve);
        });
        if (!token) throw new Error('Unable to connect to the server. Please check your internet connection and try again.');
      }

      // Retry original request
      headers.set('Authorization', `Bearer ${token}`);
      try {
        response = await timedFetch(url, { ...options, headers });
      } catch (error: any) {
        if (isOfflineError(error)) {
          throw new Error('Unable to connect to the server. Please check your internet connection and try again.');
        }
        throw error;
      }
    }

    if (token && response.ok) {
      AsyncStorage.setItem('@mysawari_last_active_at', String(Date.now())).catch(() => {});
    }

    return response;
  };

  if (isGet && dedupeKey) {
    const promise = runRequest();
    inFlightGetRequests.set(dedupeKey, promise);
    // then(done, done), not finally(): finally() makes a second promise that re-throws a failed request with nobody
    // listening ("Uncaught (in promise)" for every failed GET, e.g. offline). The caller still gets the failure below.
    const done = () => { inFlightGetRequests.delete(dedupeKey); };
    promise.then(done, done);
    return promise.then((r) => r.clone());
  }

  return runRequest();
}

// In-flight / pre-created Razorpay order cache for sub-millisecond checkout response
let preloadedOrderCache: {
  amount: number;
  receiptKey?: string;
  promise: Promise<{ orderId: string; amountPaise: number; keyId: string }>;
  timestamp: number;
} | null = null;

/** A car's body category. The `vehicleType` picked in the Operation App (SUV, Sedan, Hatchback, MUV/MPV, Luxury,
 * Tempo Traveller, Mini Bus, Bus) always wins; the model name is only a guess for records with no type or a generic
 * `'car'`. Names are matched on word starts only, so "WagonR", "XUV300" and "AltoK10" are recognised too. */
const MUV_MODELS = /\b(ertiga|rumion|innova|hycross|crysta|triber|carens|xl6|marazzo|lodgy|enjoy|mobilio|hexa|bolero\s*neo\s*plus)/;
const SUV_MODELS = /\b(creta|seltos|brezza|venue|nexon|punch|xuv|scorpio|thar|fronx|taisor|curvv|harrier|safari|bolero|jimny|elevate|vitara|kushaq|taigun|hector|sonet|magnite|kiger|exter|fortuner|endeavour|alcazar|compass|urban\s*cruiser|hyryder)/;
const SEDAN_MODELS = /\b(dzire|amaze|city|ciaz|aura|tigor|verna|slavia|virtus|civic|camry|accord|etios|xcent|rapid|ciaz)/;
const HATCH_MODELS = /\b(swift|baleno|i20|i10|grand\s*i10|tiago|altroz|glanza|wagon|alto|ignis|santro|celerio|kwid|polo|s-?presso|k10)/;

export function inferCarBodyCategory(name: string, rawType?: string, seats?: number): Car['category'] {
  const trimmed = typeof rawType === 'string' ? rawType.trim() : '';
  if (/mpv|muv/i.test(trimmed)) return 'MUV';
  if (/^suv$/i.test(trimmed)) return 'SUV';
  if (/^sedan$/i.test(trimmed)) return 'Sedan';
  if (/^hatch\s*back$/i.test(trimmed)) return 'Hatchback';
  if (trimmed && !/^(car|other)$/i.test(trimmed)) return trimmed as Car['category'];
  const n = name.toLowerCase();
  if (MUV_MODELS.test(n)) return 'MUV';
  if (SUV_MODELS.test(n)) return 'SUV';
  if (SEDAN_MODELS.test(n)) return 'Sedan';
  if (HATCH_MODELS.test(n)) return 'Hatchback';
  if (Number(seats) >= 7) return 'MUV';
  return 'Sedan';
}

export const API = {
  /**
   * GET /api/pickup-locations
   */
  async getPickupLocations() {
    return [
      { id: 'office', name: 'Office', address: 'Guwahati, Assam', pickupCharge: 0, active: true },
      { id: 'airport-t2', name: 'Guwahati Airport Terminal 2', address: 'Guwahati Airport', pickupCharge: 790, active: true },
      { id: 'railway', name: 'Guwahati Railway Station', address: 'Paltan Bazaar', pickupCharge: 500, active: true }
    ];
  },

  /**
   * GET /api/vehicles
   * Returns vehicles with their dynamically calculated availability range
   */
  async getVehiclesWithAvailability(type?: string): Promise<Car[]> {
    return this.mapVehicles(await this.getVehiclesRaw());
  },

  /** The vehicles exactly as the backend sends them (this is what is saved on the device). */
  async getVehiclesRaw(): Promise<any[]> {
    try {
      // The vehicle catalogue is public; use timedFetch with X-Install-Id directly to eliminate SecureStore/token latency
      const headers = await withInstallId();
      let response: Response;
      try {
        response = await timedFetch(`${BACKEND_URL}/vehicles`, { headers }, 30000);
      } catch (fetchErr: any) {
        // If Render was cold or connection was slow, retry once now that the server is woken up
        if (fetchErr?.message?.includes('taking too long') || fetchErr?.message?.includes('Network request failed')) {
          response = await timedFetch(`${BACKEND_URL}/vehicles`, { headers }, 30000);
        } else {
          throw fetchErr;
        }
      }
      const data = await response.json();

      if (!response.ok) throw new Error(data.message || 'Failed to fetch vehicles');

      // Extra safeguard: explicitly filter out any vehicles marked as deleted
      return (data.data || []).filter((v: any) => v.isDeleted !== true);
    } catch (e: any) {
      if (__DEV__) console.warn('getVehiclesRaw error, attempting cache fallback:', e?.message);
      try {
        const AsyncStorage = require('@react-native-async-storage/async-storage').default;
        const cached = await AsyncStorage.getItem('@vehicles_cache_v2');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed.filter((v: any) => v.isDeleted !== true);
          }
        }
      } catch { }
      throw e;
    }
  },

  /** Backend vehicles -> the app's Car shape. */
  mapVehicles(dbVehicles: any[]): Car[] {
    const { getVehicleKnowledge } = require('../../utils/vehicleKnowledge');

    // One malformed record (missing name, id or price) or internal vehicle (isPublic: false) must not be in the public list
    const valid = (Array.isArray(dbVehicles) ? dbVehicles : []).filter(
      (v: any) => v && v._id && typeof v.vehicleName === 'string' && v.vehicleName.trim() && Number.isFinite(Number(v.pricePerDay)) && v.isPublic !== false
    );
    return valid.map((v: any) => {
      // Robust check for bikes: Seating capacity <= 2 guarantees it's a two-wheeler,
      // even if someone mistakenly saved it as 'SUV' or 'Luxury' in the DB.
      // The Operation App's category (car / bike) decides when it is set; older records fall back to the old guess.
      const isBike = v.category === 'bike' || (v.category !== 'car' && (v.seatingCapacity <= 2 || /^(bike|scooter|geared|cruiser|sports|standard|commuter)$/i.test(v.vehicleType)));
      // Bike type picked in the Operation App: Scooter = no gears (Automatic), Geared = Manual. Explore's Bikes / Scooters split uses this.
      const pickedBikeTransmission = /^scooter$/i.test(String(v.vehicleType || '').trim()) ? 'Automatic' : /^geared$/i.test(String(v.vehicleType || '').trim()) ? 'Manual' : null;
      const { getVehicleImage } = require('../../utils/vehicleImages');
      const fallbackImage = getVehicleImage(
        v.displayName || v.vehicleName || '',
        isBike,
        {
          color: v.color,
          model: v.model,
          variant: v.variant,
          vehicleType: v.vehicleType,
          category: v.category,
        }
      );
      const validRemoteUrls = (Array.isArray(v.images) ? v.images : [])
        .map((img: any) => (typeof img === 'string' ? img : img?.url || img?.uri || '').trim())
        .filter(Boolean);
      const hasImages = validRemoteUrls.length > 0;
      const getFullUrl = (url: string) => {
        if (!url) return '';
        if (url.includes('/plate-safe/')) return url;
        let finalUrl = url;
        // If the backend already wrapped it, extract the target to optimize it
        if (finalUrl.includes('/images/blur?target=')) {
          const match = finalUrl.match(/target=([^&]+)/);
          if (match) {
            let target = decodeURIComponent(match[1]);
            if (target.includes('res.cloudinary.com') && target.includes('/upload/')) {
              if (!target.includes('q_auto') && !target.includes('w_')) {
                target = target.replace('/upload/', '/upload/q_auto,f_auto,w_800,c_limit/');
                finalUrl = finalUrl.replace(match[1], encodeURIComponent(target));
              }
            }
          }
        } else {
          // Unwrapped Cloudinary URL
          if (finalUrl.includes('res.cloudinary.com') && finalUrl.includes('/upload/')) {
            if (!finalUrl.includes('q_auto') && !finalUrl.includes('w_')) {
              finalUrl = finalUrl.replace('/upload/', '/upload/q_auto,f_auto,w_800,c_limit/');
            }
          }
        }
        return plateSafeImageUrl(finalUrl);
      };

      // Proper vehicle display name (uses DB displayName, e.g. "Alto 800 Red", falling back to vehicleName without plate numbers)
      const rawName = (v.displayName && typeof v.displayName === 'string' && v.displayName.trim())
        ? v.displayName.trim()
        : (v.vehicleName || 'Vehicle');
      const resolvedDisplayName = rawName.replace(/\s+\d{3,4}$/, '').trim() || 'Vehicle';

      // Enrich with curated real-world specs from the knowledge base
      const vehicleType: 'Car' | 'Bike' = isBike ? 'Bike' : 'Car';
      const knowledge = getVehicleKnowledge(v.vehicleName, vehicleType);

      // Extract DB features & amenities
      const isYes = (val: any) => {
        if (!val) return false;
        if (typeof val === 'boolean') return val;
        const s = String(val).trim().toLowerCase();
        return s === 'yes' || s === 'true' || s === '1' || s === 'available' || s === 'equipped';
      };

      const isNo = (val: any) => {
        if (!val) return false;
        if (typeof val === 'boolean') return !val;
        const s = String(val).trim().toLowerCase();
        return s === 'no' || s === 'false' || s === '0' || s === 'none';
      };

      const hasAc = !isBike && (isYes(v.ac) || (!isNo(v.ac) && (v.ac === undefined || v.ac === '' || v.ac === null)));
      const hasCarPlay = isYes(v.carPlay);
      const hasBluetooth = isYes(v.bluetooth);
      const hasTouchscreen = isYes(v.touchscreen);
      const hasUsbCharging = isYes(v.usbCharging);
      const hasSunroof = isYes(v.sunroof);
      const hasAirbags = isYes(v.airbags) || (!isBike && Boolean(knowledge.airbags));
      const hasAbsEbd = isYes(v.absEbd);
      const hasRearSensors = isYes(v.rearParkingSensors);
      const hasRearCamera = isYes(v.rearCamera);
      const hasGps = isYes(v.gps);
      const hasDigitalDisplay = isYes(v.digitalDisplay);
      const hasBikeAbs = isYes(v.bikeAbs);
      const hasDiscBrakes = isYes(v.discBrakes);
      const hasCbs = isYes(v.cbs);

      // Dedicated Safety Features
      const safetyFeatures: string[] = [];
      if (hasAirbags) safetyFeatures.push(knowledge.airbags ? `${knowledge.airbags} Airbags` : 'Airbags Protection');
      if (hasAbsEbd) safetyFeatures.push('ABS with EBD');
      if (hasRearSensors) safetyFeatures.push('Rear Parking Sensors');
      if (hasRearCamera) safetyFeatures.push('Rear View Camera');
      if (hasGps) safetyFeatures.push('GPS Real-time Tracking & Navigation');
      if (hasBikeAbs) safetyFeatures.push('Anti-lock Braking System (ABS)');
      if (hasDiscBrakes) safetyFeatures.push('Front & Rear Disc Brakes');
      if (hasCbs) safetyFeatures.push('Combined Braking System (CBS)');

      // Dedicated Tech & Infotainment Features
      const techFeatures: string[] = [];
      if (hasCarPlay) techFeatures.push('Apple CarPlay & Android Auto');
      if (hasBluetooth) techFeatures.push('Bluetooth Audio & Handsfree');
      if (hasTouchscreen) techFeatures.push('Touchscreen Infotainment');
      if (hasUsbCharging) techFeatures.push('USB Fast Charging Port');
      if (hasDigitalDisplay) techFeatures.push('Digital Instrument Cluster');

      // Dedicated Comfort & Convenience Features
      const comfortFeatures: string[] = [];
      if (hasAc) comfortFeatures.push('Air Conditioning (AC)');
      if (hasSunroof) comfortFeatures.push('Electric Sunroof');

      const dbFeatures: string[] = [
        ...comfortFeatures,
        ...techFeatures,
        ...safetyFeatures,
      ];

      // Merge with knowledge features without duplicates or overlapping synonyms
      const mergedFeatures: string[] = [...dbFeatures];
      const normalizedDbKeys = dbFeatures.map(f => f.toLowerCase());

      for (const kf of (knowledge.features || [])) {
        const lower = kf.toLowerCase();
        // Skip synonyms or duplicates
        const isAc = /(auto\s*ac|air\s*condition|climate\s*control)/i.test(lower);
        const isSunroof = /sunroof/i.test(lower);
        const isCamera = /(rear|reverse|backup)\s*camera/i.test(lower);
        const isScreen = /(touchscreen|display|infotainment)/i.test(lower);
        const isUsb = /usb/i.test(lower);
        const isCarPlay = /(carplay|android\s*auto)/i.test(lower);
        const isBt = /bluetooth/i.test(lower);
        const isAirbag = /airbag/i.test(lower);
        const isAbs = /abs/i.test(lower);
        const isSensor = /sensor/i.test(lower);
        const isGps = /gps/i.test(lower);

        if (isAc && normalizedDbKeys.some(k => k.includes('air conditioning'))) continue;
        if (isSunroof && normalizedDbKeys.some(k => k.includes('sunroof'))) {
          if (lower.includes('panoramic')) {
            const idx = mergedFeatures.findIndex(f => f.toLowerCase().includes('sunroof'));
            if (idx !== -1) mergedFeatures[idx] = 'Panoramic Sunroof';
          }
          continue;
        }
        if (isCamera && normalizedDbKeys.some(k => k.includes('rear view camera'))) continue;
        if (isScreen && normalizedDbKeys.some(k => k.includes('touchscreen'))) {
          if (/\d+(\.\d+)?["”]/.test(kf)) {
            const idx = mergedFeatures.findIndex(f => f.toLowerCase().includes('touchscreen'));
            if (idx !== -1) mergedFeatures[idx] = kf;
          }
          continue;
        }
        if (isUsb && normalizedDbKeys.some(k => k.includes('usb'))) continue;
        if (isCarPlay && normalizedDbKeys.some(k => k.includes('carplay'))) continue;
        if (isBt && normalizedDbKeys.some(k => k.includes('bluetooth'))) continue;
        if (isAirbag && normalizedDbKeys.some(k => k.includes('airbag'))) continue;
        if (isAbs && normalizedDbKeys.some(k => k.includes('abs'))) continue;
        if (isSensor && normalizedDbKeys.some(k => k.includes('sensor'))) continue;
        if (isGps && normalizedDbKeys.some(k => k.includes('gps'))) continue;

        if (!mergedFeatures.some(f => f.toLowerCase() === lower)) {
          mergedFeatures.push(kf);
        }
      }

      // Registration year from DB date
      const regYear = v.registrationDate ? new Date(v.registrationDate).getFullYear().toString() : undefined;

      // Try to infer color from name if it's missing in DB
      let inferredColor = v.color;
      if (!inferredColor || inferredColor.trim() === '') {
        const lowerName = String(v.vehicleName || '').toLowerCase();
        const commonColors = ['white', 'black', 'silver', 'grey', 'gray', 'red', 'blue', 'brown', 'green', 'yellow'];
        for (const c of commonColors) {
          if (lowerName.includes(c)) {
            inferredColor = c.charAt(0).toUpperCase() + c.slice(1);
            break;
          }
        }
      }

      // Try to infer manufacturer if missing
      let inferredMfg = v.manufacturer;
      if (!inferredMfg || inferredMfg.trim() === '') {
        const lowerName = String(v.vehicleName || '').toLowerCase();
        if (lowerName.includes('alto') || lowerName.includes('ertiga') || lowerName.includes('fronx') || lowerName.includes('swift') || lowerName.includes('baleno') || lowerName.includes('wagon') || lowerName.includes('brezza')) inferredMfg = 'Maruti Suzuki';
        else if (lowerName.includes('venue') || lowerName.includes('creta') || lowerName.includes('i20') || lowerName.includes('verna')) inferredMfg = 'Hyundai';
        else if (lowerName.includes('punch') || lowerName.includes('nexon') || lowerName.includes('tiago') || lowerName.includes('safari')) inferredMfg = 'Tata';
        else if (lowerName.includes('xpulse') || lowerName.includes('splendor')) inferredMfg = 'Hero';
        else if (lowerName.includes('ntorq') || lowerName.includes('apache')) inferredMfg = 'TVS';
        else if (lowerName.includes('avenis') || lowerName.includes('access')) inferredMfg = 'Suzuki';
        else if (lowerName.includes('jawa')) inferredMfg = 'Jawa';
      }

      return {
        id: v._id,
        type: vehicleType,
        name: resolvedDisplayName,
        displayName: resolvedDisplayName,
        vehicleName: resolvedDisplayName,
        category: isBike ? 'Bike' : inferCarBodyCategory(`${resolvedDisplayName} ${v.vehicleName || ''} ${v.model || ''}`, v.vehicleType, v.seatingCapacity),
        price: `₹${Number(v.pricePerDay)}`,
        perDay: Number(v.pricePerDay),
        image: hasImages ? getFullUrl(validRemoteUrls[0]) : fallbackImage,
        images: hasImages ? validRemoteUrls.map((url: string) => getFullUrl(url)) : [fallbackImage],
        fallbackImage,
        seats: `${v.seatingCapacity || (isBike ? 2 : 4)} seats`,
        // A bike's gearbox follows from its model (scooter / geared); hand-typed records had some wrong.
        transmission: (isBike ? pickedBikeTransmission || bikeTransmissionFor(resolvedDisplayName) || bikeTransmissionFor(v.vehicleName) : null) || v.transmission || 'Manual',
        // Never guess the fuel. Defaulting a missing fuelType to 'Petrol' made diesel cars (e.g. the Thar
        // 1.5L AXT Diesel, whose name says Diesel and whose mileage is quoted in km/l) read as petrol —
        // which also feeds Explore's fuel filter and SearchScreen. An unknown fuel simply omits the row.
        fuel: (typeof v.fuelType === 'string' && v.fuelType.trim()) ? v.fuelType.trim() : '',

        // DB fields with smart fallbacks
        manufacturer: inferredMfg || undefined,
        model: v.model || undefined,
        variant: v.variant || undefined,
        color: inferredColor || undefined,
        registrationYear: regYear,
        modelYear: Number(v.modelYear) > 1900 ? String(v.modelYear) : undefined,
        vehicleNumber: v.vehicleNumber || undefined,

        // Specifications & Features from DB with knowledge base enrichment
        description: (v.notes && typeof v.notes === 'string' && v.notes.trim()) ? v.notes.trim() : knowledge.description,
        mileage: (v.mileage && typeof v.mileage === 'string' && v.mileage.trim())
          ? (v.mileage.toLowerCase().includes('km') ? v.mileage.trim() : `${v.mileage.trim()} km/l`)
          : (knowledge.mileage || 'N/A'),
        engine: (v.engineCapacity && typeof v.engineCapacity === 'string' && v.engineCapacity.trim())
          ? v.engineCapacity.trim()
          : knowledge.engine,
        bootSpace: knowledge.bootSpace,
        groundClearance: knowledge.groundClearance,
        kerbWeight: knowledge.kerbWeight,
        doors: knowledge.doors,
        airbags: hasAirbags ? (knowledge.airbags || 'Equipped') : (isBike ? undefined : (knowledge.airbags || undefined)),
        tankCapacity: knowledge.tankCapacity,
        topSpeed: knowledge.topSpeed,
        acceleration: knowledge.acceleration,
        tyreSize: knowledge.tyreSize,
        brakes: hasDiscBrakes ? 'Front & Rear Disc' : knowledge.brakes,
        features: mergedFeatures,
        highlights: knowledge.highlights,
        luggage: knowledge.luggage,

        // DB Specifications, Safety & Amenities flags
        ac: hasAc,
        carPlay: hasCarPlay,
        bluetooth: hasBluetooth,
        touchscreen: hasTouchscreen,
        usbCharging: hasUsbCharging,
        sunroof: hasSunroof,
        airbagsEquipped: hasAirbags,
        absEbd: hasAbsEbd,
        rearParkingSensors: hasRearSensors,
        rearCamera: hasRearCamera,
        gps: hasGps,
        digitalDisplay: hasDigitalDisplay,
        bikeAbs: hasBikeAbs,
        discBrakes: hasDiscBrakes,
        cbs: hasCbs,
        safetyFeatures,
        techFeatures,
        comfortFeatures,

        // Availability is derived from these facts (see getAvailability in utils/sawari).
        isPublic: v.isPublic !== false,
        dbStatus: v.status || 'available',
        bookedRanges: v.bookedRanges || [],
        maintenanceUntil: v.maintenanceUntil || null,
        recentBookings: Number(v.recentBookings) || 0,
        availabilityDate: v.availabilityDate || v.availableFrom || undefined,
        availableToDate: v.availableToDate || v.availableTo || v.availableTill || undefined,
      };
    });
  },

  /** GET /api/vehicles/:id/availability: this car's bookings, live price and status read live (the list above can be a minute or more old). */
  async getVehicleAvailability(vehicleId: string): Promise<{ status: string; pricePerDay?: number; maintenanceUntil: string | null; bookedRanges: Array<{ start: string; end: string; status?: string }> } | null> {
    try {
      const res = await timedFetch(`${BACKEND_URL}/vehicles/${encodeURIComponent(vehicleId)}/availability`);
      if (!res.ok) return null;
      const json = await res.json();
      return json?.data ?? null;
    } catch {
      return null; // the list's copy is used instead
    }
  },

  /** Clears cached coupons & local pricing catalog (must run on login / logout so personal coupons never bleed across accounts). */
  clearCouponCache() {
    couponCache = null;
    setCouponCatalog([]);
  },

  /**
   * GET /api/offers?type=coupon
   * Fetches active coupon offers from the backend (authenticated when logged in so personal/specific-customer
   * coupons appear automatically), falling back to the local COUPONS list if the API is unreachable.
   */
  async getCoupons(force: boolean = false): Promise<Coupon[]> {
    if (!force && couponCache && Date.now() - couponCache.at < COUPON_TTL_MS) return couponCache.list;
    try {
      const res = await fetchWithAuth(`${BACKEND_URL}/offers?type=coupon`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          // The server's list is what a booking is checked against, so it is used even when it is empty —
          // falling back to the built-in list here would offer codes the server then rejects.
          const now = Date.now();
          const list: Coupon[] = json.data
            // Expired, unapproved, or switched-off codes are refused at checkout, so they are not offered either.
            .filter((o: any) => typeof o?.code === 'string' && o.code.trim() && o.active !== false
              && (!o.approvalStatus || o.approvalStatus === 'approved')
              && Number.isFinite(new Date(o.expiryDate).getTime()) && new Date(o.expiryDate).getTime() > now)
            .map((o: any) => {
              const isStandardCoupon = o.type === 'coupon' && !o.isExclusive;
              const resolvedDiscountType = o.discountType || (o.pricingType === 'percentage_discount' ? 'PERCENTAGE' : 'FLAT');
              return {
              _id: o._id,
              code: o.code.trim().toUpperCase(),
              type: o.type || 'coupon',
              isExclusive: Boolean(o.isExclusive),
              title: o.title || '',
              subtitle: o.subtitle || '',
              description: o.description || '',
              discountType: resolvedDiscountType,
              discountValue: Number(o.discountValue) || (o.pricingType === 'percentage_discount' ? (o.discountPercent || 0) : (o.originalPrice && o.promotionalPrice ? Math.max(0, o.originalPrice - o.promotionalPrice) : (o.promotionalPrice || 0))),
              minimumBooking: Number(o.minimumBooking) || 0,
              minimumDiscount: o.minimumDiscount ?? null,
              maximumDiscount: o.maximumDiscount ?? null,
              expiryDate: o.expiryDate,
              endTime: o.endTime || '',
              startDate: o.startDate || null,
              active: o.active !== false,
              allVehicles: o.allVehicles === true || o.applicableType === 'all',
              applicableType: o.applicableType || 'all',
              applicableVehicleIds: Array.isArray(o.applicableVehicleIds) ? o.applicableVehicleIds.map(String) : [],
              applicableCategories: Array.isArray(o.applicableCategories) ? o.applicableCategories : [],
              vehicleId: o.vehicleId ? String(o.vehicleId) : undefined,
              pricingType: isStandardCoupon
                ? (resolvedDiscountType === 'PERCENTAGE' ? 'percentage_discount' : 'fixed_discount')
                : o.pricingType,
              promotionalPrice: isStandardCoupon ? undefined : o.promotionalPrice,
              dealPrice: isStandardCoupon ? undefined : o.dealPrice,
              vehiclePrices: Array.isArray(o.vehiclePrices) ? o.vehiclePrices : undefined,
              pricingUnit: o.pricingUnit,
              allowMembershipStacking: isStandardCoupon ? true : Boolean(o.allowMembershipStacking),
              customerEligibility: o.customerEligibility || 'all',
              firstNCustomers: o.firstNCustomers ?? null,
              remainingCustomerSlots: o.remainingCustomerSlots ?? null,
              uniqueCustomersUsed: o.uniqueCustomersUsed ?? 0,
              maxUsageLimit: o.maxUsageLimit ?? null,
              perCustomerLimit: o.perCustomerLimit ?? null,
              isPersonalForYou: Boolean(o.isPersonalForYou),
            };
            });
          couponCache = { at: Date.now(), list };
          setCouponCatalog(list);
          return list;
        }
      }
    } catch {
      // API unavailable — fall through
    }
    // Server unreachable: the built-in list keeps the checkout usable offline.
    return COUPONS.filter(c => c.active && new Date(c.expiryDate) >= new Date());
  },

  /**
   * POST /api/offers/validate
   * Live server validation of a coupon code (enforces specific-customer targeting, First-N slots,
   * new-customer / member eligibility, per-customer limits, and private/secret codes).
   */
  async validateCoupon(
    code: string,
    bookingAmount: number,
    vehicleId?: string,
    days?: number
  ): Promise<{ valid: boolean; discount: number; reason?: string; coupon?: Coupon; allowMembershipStacking?: boolean; offline?: boolean }> {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return { valid: false, discount: 0, reason: 'Please enter a coupon code.' };
    try {
      const res = await fetchWithAuth(`${BACKEND_URL}/offers/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: clean,
          bookingAmount: Math.max(0, Number(bookingAmount) || 0),
          vehicleId: vehicleId || undefined,
          days: days || 1,
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json?.data) {
        if (json.data.valid && json.data.coupon) {
          const isStd = json.data.coupon.type !== 'special_deal' && !json.data.coupon.isExclusive;
          upsertCouponInCatalog({
            ...json.data.coupon,
            allowMembershipStacking: isStd
              ? true
              : (json.data.allowMembershipStacking ?? json.data.coupon.allowMembershipStacking ?? false),
          });
        }
        return {
          valid: Boolean(json.data.valid),
          discount: Number(json.data.discount) || 0,
          reason: json.data.reason,
          coupon: json.data.coupon,
          allowMembershipStacking: Boolean(json.data.allowMembershipStacking),
        };
      }
      return {
        valid: false,
        discount: 0,
        reason: json?.message || `${clean} is not valid or has expired.`,
      };
    } catch {
      return { valid: false, discount: 0, offline: true };
    }
  },

  /**
   * GET /api/config/fuel-price
   */
  async getFuelPrice(type: 'petrol' | 'diesel' = 'petrol') {
    const fuelPrices: Record<string, any> = {
      petrol: { fuelType: 'petrol', pricePerLitre: 105.45, location: 'Guwahati', updatedAt: new Date().toISOString() },
      diesel: { fuelType: 'diesel', pricePerLitre: 95.20, location: 'Guwahati', updatedAt: new Date().toISOString() }
    };
    return fuelPrices[type];
  },

  /**
   * POST /api/bookings/quote
   */
  /**
   * Google's driving distance (km) from the MySawari hub to a point, through our server (the Maps key stays there).
   * Cached per address for the session; null when it can't be had, so the price falls back to the straight-line estimate.
   */
  async getRoadDistanceKm(loc: { latitude: number; longitude: number } | null | undefined): Promise<number | null> {
    if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) return null;
    const key = `${loc.latitude.toFixed(4)},${loc.longitude.toFixed(4)}`;
    if (roadKmCache.has(key)) return roadKmCache.get(key)!;
    try {
      const res = await timedFetch(`${BACKEND_URL}/locations/road-distance?lat=${loc.latitude}&lng=${loc.longitude}`, {}, 10000);
      if (!res.ok) return null;
      const data = await res.json();
      const km = Number(data?.data?.distanceKm);
      // Only Google's own answer is kept; a server-side estimate is not worth remembering.
      if (!Number.isFinite(km) || km <= 0) return null;
      if (data.data.source === 'google') roadKmCache.set(key, km);
      return km;
    } catch {
      return null;
    }
  },

  async quoteBooking(params: Omit<QuoteParams, 'availableSawariCash'>): Promise<PricingQuote> {
    // Fetch wallet and coupons in parallel — they don't depend on each other
    let availableSawariCash = 0;
    let membership: QuoteParams['membership'] = params.membership || null;
    const [walletData] = await Promise.all([
      this.getWallet().catch(() => null),
      // Pre-warm the coupon cache so applyCoupon() is instant; result not needed here
      params.couponCode ? this.getCoupons().catch(() => []) : Promise.resolve([]),
    ]);
    if (walletData && !walletData.failed) {
      availableSawariCash = (typeof walletData.sawariCash === 'number' ? walletData.sawariCash : walletData.walletBalance) || 0;
      if (walletData.membership?.plan) {
        membership = {
          plan: walletData.membership.plan,
          totalSaved: walletData.membership.totalSaved || 0,
          expiresAt: walletData.membership.expiresAt,
        };
      }
    }

    // A plan bought with this booking counts as the customer's plan for this trip (a fresh year: nothing
    // saved yet), and its price is paid now together with the booking amount.
    const buyPlan = params.buyPlan && canBuyPlan(params.buyPlan, membership) ? params.buyPlan : null;
    const effectiveMembership = buyPlan
      ? { plan: buyPlan, totalSaved: 0, expiresAt: new Date(Date.now() + 365 * 86400000).toISOString() }
      : membership;

    // Delivery / collection is charged by driving distance: ask Google (via our server) for the addresses in play.
    const wantsPickup = !!params.isDeliveryRequested && (params.deliveryMode === 'delivery' || params.deliveryMode === 'both');
    const wantsReturn = !!params.isDeliveryRequested && (params.deliveryMode === 'return' || params.deliveryMode === 'both');
    const [pickupRoadKm, returnRoadKm] = await Promise.all([
      wantsPickup ? this.getRoadDistanceKm(params.pickupLocation) : null,
      wantsReturn ? this.getRoadDistanceKm(params.returnLocation) : null,
    ]);

    const quote = await calculateBookingPrice({
      ...params,
      pickupRoadKm,
      returnRoadKm,
      availableSawariCash,
      membership: effectiveMembership,
    });
    const membershipFee = buyPlan ? MEMBERSHIP_PRICES[buyPlan] : 0;
    quote.membershipPlanToBuy = buyPlan;
    quote.membershipFee = membershipFee;
    quote.onlinePayableNow = Math.round((quote.onlinePayableNow || 0) + membershipFee);
    quote._fingerprint = buildQuoteFingerprint(params);

    if (quote.error) {
      throw new Error(quote.error);
    }

    return quote;
  },

  /**
   * Warm up / pre-create Razorpay order in the background while user is reviewing booking options.
   * Enables opening Razorpay in sub-milliseconds when user taps Pay.
   */
  prefetchRazorpayOrder(amountRupees: number, idempotencyKey?: string): void {
    if (!amountRupees || amountRupees <= 0) return;
    const now = Date.now();
    if (preloadedOrderCache && preloadedOrderCache.amount === amountRupees && (now - preloadedOrderCache.timestamp < 120000)) {
      return;
    }
    const key = idempotencyKey || 'pf_' + now.toString(36);
    const p = this.createRazorpayOrder({ onlinePayableNow: amountRupees, idempotencyKey: key }, key);
    preloadedOrderCache = {
      amount: amountRupees,
      receiptKey: key,
      promise: p,
      timestamp: now,
    };
    p.catch(() => {
      if (preloadedOrderCache?.promise === p) preloadedOrderCache = null;
    });
  },

  /**
   * POST /api/payments/create-order
   */
  async createRazorpayOrder(params: any, idempotencyKey?: string): Promise<{ orderId: string, amountPaise: number, keyId: string }> {
    try {
      const amountToPay = Math.round(Number(params.onlinePayableNow || params.rentalAmount || 0));
      if (amountToPay <= 0) {
        throw new Error('No Razorpay order required for zero amount');
      }

      const consumeCache = params?.consume === true;
      const bypassCache = params?.forceFresh === true;

      // If already preloaded and matching amount within 2 minutes, return in sub-milliseconds.
      // When consumed for an actual checkout (`consume: true`), immediately clear the cache so a
      // paid/redeemed Razorpay order is NEVER accidentally reused by a second booking!
      if (!bypassCache && preloadedOrderCache && preloadedOrderCache.amount === amountToPay && (Date.now() - preloadedOrderCache.timestamp < 120000)) {
        const hit = preloadedOrderCache.promise;
        if (consumeCache) preloadedOrderCache = null;
        return await hit;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const key = idempotencyKey || params.idempotencyKey;
      if (key) {
        headers['Idempotency-Key'] = `${key}-order`; // own key per endpoint: the server replays the first answer for a repeated key
      }

      const orderPromise = (async () => {
        const response = await fetchWithAuth(`${BACKEND_URL}/payments/create-order`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ amount: amountToPay, receipt: key })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Failed to create Razorpay order');
        return { orderId: data.data.id, amountPaise: data.data.amount, keyId: data.data.keyId };
      })();

      if (!consumeCache && !bypassCache) {
        preloadedOrderCache = {
          amount: amountToPay,
          receiptKey: key,
          promise: orderPromise,
          timestamp: Date.now(),
        };
      } else {
        preloadedOrderCache = null;
      }

      return await orderPromise;
    } catch (e: any) {
      preloadedOrderCache = null;
      throw new Error(e.message);
    }
  },

  /**
   * POST /api/payments/verify-signature
   */
  async verifyPayment(orderId: string, paymentId: string, signature: string): Promise<boolean> {
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/payments/verify-signature`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          razorpay_order_id: orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: signature
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Payment verification failed');
      return true;
    } catch (e: any) {
      throw new Error(e.message);
    }
  },

  /**
   * GET /api/payments/my-payments
   */
  async getMyPayments(): Promise<any[]> {
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/payments/my-payments`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to fetch payment history');
      return data.data || [];
    } catch (e: any) {
      if (__DEV__) console.warn('[API.getMyPayments] Error:', e?.message);
      return [];
    }
  },

  /**
   * POST /api/bookings
   */
  async getActiveHandover() {
    const response = await fetchWithAuth(`${BACKEND_URL}/bookings/active-handover`);
    return response.json();
  },

  async createBooking(
    params: Omit<QuoteParams, 'availableSawariCash'>,
    vehicleId: string,
    vehicleName: string,
    customerDetails: { name: string; mobile: string; email?: string },
    paymentDetails: { razorpayOrderId?: string; razorpayPaymentId?: string },
    fuelEstimateDetails?: { estimatedKm: number, estimatedFuelCost: number, fuelPriceUsed: number, vehicleMileageUsed: number },
    idempotencyKey?: string,
    existingQuote?: any,
    bookForOther?: { name: string; mobile: string } | null
  ): Promise<BookingSnapshot> {
    // Reuse existing client-side quote ONLY if it matches the exact current params (fingerprint check);
    // otherwise recompute fresh so a stale car/date/coupon/driver/SawariCash quote is NEVER sent to /bookings/hold.
    const expectedFp = buildQuoteFingerprint(params);
    const canReuseQuote = Boolean(
      existingQuote &&
      existingQuote.rentalAmount > 0 &&
      existingQuote._fingerprint === expectedFp
    );
    const quote = canReuseQuote ? existingQuote : (await this.quoteBooking(params));
    // A plan bought together with this booking: its price is part of the one payment, but not of the booking.
    const membershipFee = quote.membershipFee || 0;
    const bookingPaidNow = Math.max(0, quote.onlinePayableNow - membershipFee);

    // 1. (Sawari Cash is now managed securely by the backend)
    // 2. Create snapshot
    const snapshot: BookingSnapshot = {
      id: '', // replaced with the server's booking id once saved
      status: 'CONFIRMED',
      vehicleId,
      vehicleName,
      pickupDate: params.pickupDateStr,
      returnDate: params.returnDateStr,
      rentalDays: quote.rentalDays,
      dailyRate: quote.dailyRate,
      rentalAmount: quote.rentalAmount,

      distanceKm: quote.distanceKm,
      ratePerKm: quote.ratePerKm,
      pickupLocationName: quote.pickupLocationName,
      dropoffLocationName: quote.dropoffLocationName,
      pickupCharge: quote.pickupCharge,
      pickupDistanceKm: quote.pickupDistanceKm,
      pickupType: quote.pickupType,
      dropCharge: quote.dropCharge,
      dropDistanceKm: quote.dropDistanceKm,
      dropLocationName: quote.dropLocationName,

      driverMode: quote.driverMode,
      driverCharge: quote.driverCharge,

      couponCode: quote.couponCode,
      couponDiscount: quote.couponDiscount,
      membershipDiscount: quote.subscriptionDiscount || 0,
      sawariCashUsed: quote.sawariCashUsed,

      bookingAdvance: quote.bookingAdvance,
      onlinePayableNow: bookingPaidNow,
      remainingRentalAmount: quote.remainingRentalAmount,

      ...fuelEstimateDetails,

      customerName: bookForOther?.name?.trim() || customerDetails.name,
      customerMobile: bookForOther?.mobile || customerDetails.mobile,
      customerEmail: bookForOther ? undefined : customerDetails.email,
      isBookedForOther: Boolean(bookForOther),
      bookedByName: bookForOther ? customerDetails.name : undefined,
      bookedByMobile: bookForOther ? customerDetails.mobile : undefined,

      razorpayOrderId: paymentDetails.razorpayOrderId,
      razorpayPaymentId: paymentDetails.razorpayPaymentId,
      paidAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    // 3. Save to backend DB. The server re-validates price, availability and the
    // Razorpay payment, so a failure here must surface — the user has already paid.
    const toExactLocalTime = (label: string, timeStr: string) => {
      const day = parseDayLabel(label);
      if (day === null) throw new Error('Invalid booking date');

      const match = (timeStr || '10:00 AM').match(/(\d+):(\d+)\s*(AM|PM)?/i);
      if (!match) return new Date(day * 86400000).toISOString();

      let hours = parseInt(match[1], 10);
      const minutes = parseInt(match[2], 10);
      const ampm = match[3]?.toUpperCase();

      if (ampm === 'PM' && hours < 12) hours += 12;
      if (ampm === 'AM' && hours === 12) hours = 0;

      const utcMidnight = new Date(day * 86400000);
      return new Date(
        utcMidnight.getUTCFullYear(),
        utcMidnight.getUTCMonth(),
        utcMidnight.getUTCDate(),
        hours, minutes, 0
      ).toISOString();
    };

    const isDelivery = Boolean(params.isDeliveryRequested);
    const delMode = params.deliveryMode || 'both';
    const wantsPickup = isDelivery && (delMode === 'delivery' || delMode === 'both');
    const wantsDrop = isDelivery && (delMode === 'return' || delMode === 'both');

    const rawPickAddr = wantsPickup
      ? ((params.pickupLocation as any)?.address || params.pickupLocation?.name || quote.pickupLocationName || '')
      : (quote.pickupLocationName || 'Office');
    const rawDropAddr = wantsDrop
      ? ((params.returnLocation as any)?.address || params.returnLocation?.name || quote.dropLocationName || '')
      : (quote.dropLocationName || 'Office');

    // When both are chosen, ensure neither defaults to 'Office' if an address was provided
    const finalPickupLoc = (wantsPickup && wantsDrop && (!rawPickAddr || rawPickAddr === 'Office') && rawDropAddr && rawDropAddr !== 'Office')
      ? rawDropAddr
      : rawPickAddr;
    const finalDropLoc = (wantsPickup && wantsDrop && (!rawDropAddr || rawDropAddr === 'Office') && rawPickAddr && rawPickAddr !== 'Office')
      ? rawPickAddr
      : rawDropAddr;

    const pickupMapLink = wantsPickup && params.pickupLocation?.latitude && params.pickupLocation?.longitude
      ? `https://www.google.com/maps?q=${params.pickupLocation.latitude},${params.pickupLocation.longitude}`
      : (wantsPickup && wantsDrop && params.returnLocation?.latitude && params.returnLocation?.longitude
        ? `https://www.google.com/maps?q=${params.returnLocation.latitude},${params.returnLocation.longitude}`
        : '');

    const dropMapLink = wantsDrop && params.returnLocation?.latitude && params.returnLocation?.longitude
      ? `https://www.google.com/maps?q=${params.returnLocation.latitude},${params.returnLocation.longitude}`
      : (wantsPickup && wantsDrop && params.pickupLocation?.latitude && params.pickupLocation?.longitude
        ? `https://www.google.com/maps?q=${params.pickupLocation.latitude},${params.pickupLocation.longitude}`
        : '');

    const resolvedServiceType = isDelivery
      ? (delMode === 'both' ? 'pickup_drop' : (delMode === 'return' ? 'drop' : 'pickup'))
      : 'pickup_drop';

    const holdHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idempotencyKey) {
      holdHeaders['Idempotency-Key'] = `${idempotencyKey}-hold`;
    }

    const response = await fetchWithAuth(`${BACKEND_URL}/bookings/hold`, {
      method: 'POST',
      headers: holdHeaders,
      body: JSON.stringify({
        vehicleId: vehicleId,
        vehicleName: vehicleName,
        displayName: vehicleName,
        fromDate: toExactLocalTime(params.pickupDateStr, params.pickupTime || '10:00 AM'),
        toDate: toExactLocalTime(params.returnDateStr, params.returnTime || '10:00 AM'),
        pickupTime: params.pickupTime || '10:00 AM',
        dropTime: params.returnTime || '10:00 AM',
        totalDays: quote.rentalDays,
        destination: params.dropoffLocation?.name || '',
        pickupDropRequired: isDelivery,
        serviceType: resolvedServiceType,
        pickup: {
          location: finalPickupLoc,
          landmark: '',
          mapLink: pickupMapLink,
          charge: quote.pickupCharge || 0
        },
        drop: {
          location: finalDropLoc,
          landmark: '',
          mapLink: dropMapLink,
          charge: quote.dropCharge || 0
        },
        payment: {
          vehicleRent: quote.discountedRentalAmount || quote.rentalAmount,
          pickupCharge: quote.pickupCharge || 0,
          dropCharge: quote.dropCharge || 0,
          fastagAmount: 0,
          securityDeposit: 0,
          totalAmount: quote.rentalAmount,
          discountAmount: (quote.couponDiscount || 0) + (quote.subscriptionDiscount || 0) + (quote.sawariCashUsed || 0),
          membershipDiscount: quote.subscriptionDiscount || 0,
          couponDiscount: quote.couponDiscount || 0,
          couponCode: quote.couponCode || '',
          sawariCashUsed: quote.sawariCashUsed || 0,
          bookingAmountPaid: bookingPaidNow,
          paymentMethod: quote.onlinePayableNow > 0 ? 'online' : 'wallet',
          balanceAmount: quote.remainingRentalAmount,
          paymentStatus: quote.onlinePayableNow > 0 ? 'paid' : 'pending'
        },
        paymentBreakdown: {
          cash: 0,
          phonePe: 0,
          // The Razorpay payment covers the booking amount plus any membership bought with it.
          razorpay: quote.onlinePayableNow > 0 ? quote.onlinePayableNow : 0,
          balanceAmount: quote.remainingRentalAmount,
          totalCollected: bookingPaidNow,
          paymentStatus: 'partial'
        },
        // Membership bought in the same payment (server: apply this plan's discount to the booking, expect the
        // payment to be bookingAmountPaid + price, and activate the plan when the booking is confirmed).
        membershipPurchase: quote.membershipPlanToBuy ? { plan: quote.membershipPlanToBuy, price: membershipFee } : undefined,
        sawariCashUsed: quote.sawariCashUsed,
        subscriptionDiscount: quote.subscriptionDiscount,
        membershipDiscount: quote.subscriptionDiscount || 0,
        // The server re-validates the code and recomputes the discount; without it the booking was
        // priced at ₹0 off on the server and rejected as a mismatch.
        couponCode: quote.couponDiscount > 0 ? quote.couponCode : undefined,
        couponDiscount: quote.couponDiscount || 0,
        // Self Drive / With Driver: the server then accepts only that price and saves it on the booking for ops.
        driverMode: quote.driverMode,
        ...(bookForOther
          ? {
              bookForOther: {
                name: bookForOther.name.trim(),
                mobileNumber: bookForOther.mobile,
              },
            }
          : {}),
      })
    });
    const saved = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err: any = new Error(saved.message || 'Failed to secure vehicle reservation');
      err.status = response.status;
      err.code = saved.code;
      const retryAfterHeader = response.headers?.get?.('Retry-After');
      if (retryAfterHeader) {
        const sec = parseInt(retryAfterHeader, 10);
        if (!isNaN(sec) && sec > 0) err.retryAfterSec = sec;
      }
      throw err;
    }
    snapshot.id = saved.data?._id || snapshot.id;
    snapshot.bookingCode = saved.data?.bookingCode || snapshot.bookingCode;
    if (saved.data?.isBookedForOther) {
      snapshot.isBookedForOther = true;
      snapshot.customerName = saved.data.customerName || snapshot.customerName;
      snapshot.customerMobile = saved.data.mobileNumber || snapshot.customerMobile;
      snapshot.bookedByCustomerId = saved.data.bookedByCustomerId ? String(saved.data.bookedByCustomerId) : snapshot.bookedByCustomerId;
      snapshot.bookedByName = saved.data.bookedByName || snapshot.bookedByName;
      snapshot.bookedByMobile = saved.data.bookedByMobile || snapshot.bookedByMobile;
    }
    const lockedUntilRaw = saved.data?.lockedUntil || saved.data?.holdExpiresAt;
    const serverNowMs = saved.data?.serverNow ? new Date(saved.data.serverNow).getTime() : NaN;
    const serverLockUntilMs = lockedUntilRaw ? new Date(lockedUntilRaw).getTime() : NaN;
    const lockDurationSec = typeof saved.data?.lockDurationSec === 'number' && saved.data.lockDurationSec > 0
      ? saved.data.lockDurationSec
      : (!isNaN(serverLockUntilMs) && !isNaN(serverNowMs)
          ? Math.max(10, Math.round((serverLockUntilMs - serverNowMs) / 1000))
          : 120);
    snapshot.lockedUntil = lockedUntilRaw ? new Date(lockedUntilRaw).toISOString() : new Date(Date.now() + lockDurationSec * 1000).toISOString();
    snapshot.lockDurationSec = lockDurationSec;
    // Skew-free local deadline derived from server duration (handles phones with wrong clocks)
    snapshot.lockExpiresAtMs = Date.now() + lockDurationSec * 1000;
    const serverPaidOnline = saved.data?.payment?.bookingAmountPaid ?? bookingPaidNow;
    const serverPlanFee = saved.data?.membershipPurchase?.price ?? membershipFee;
    snapshot.serverExpectedOnline =
      typeof saved.data?.paymentBreakdown?.razorpay === 'number'
        ? saved.data.paymentBreakdown.razorpay
        : (Number(serverPaidOnline) || 0) + (Number(serverPlanFee) || 0);
    invalidateWalletCache(); // SawariCash intent

    return snapshot;
  },

  /** Keeps the checkout soft-lock alive while the payment sheet is open (best effort). */
  async keepHoldAlive(bookingId: string): Promise<void> {
    try {
      await fetchWithAuth(`${BACKEND_URL}/bookings/${encodeURIComponent(bookingId)}/hold/keep-alive`, { method: 'POST' });
    } catch {
      // A missed renewal only shortens the lock; the payment itself is still honoured if the car is free.
    }
  },

  /** Frees the car for other customers as soon as this checkout is abandoned (best effort). */
  async releaseHold(bookingId: string): Promise<void> {
    try {
      if (!bookingId) return;
      await fetchWithAuth(`${BACKEND_URL}/bookings/${encodeURIComponent(bookingId)}/hold/release`, {
        method: 'POST',
      });
    } catch {
      // The lock also frees itself after 2 minutes.
    }
  },

  async confirmBookingPayment(bookingId: string, razorpayOrderId?: string, razorpayPaymentId?: string, idempotencyKey?: string, razorpaySignature?: string): Promise<any> {
    // Clear any cached preloaded order once a confirmation starts so it can never be reused
    preloadedOrderCache = null;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idempotencyKey) {
      headers['Idempotency-Key'] = `${idempotencyKey}-confirm`;
    }

    const response = await fetchWithAuth(`${BACKEND_URL}/bookings/${bookingId}/confirm`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ razorpayOrderId, razorpayPaymentId, razorpaySignature })
    });
    const saved = await response.json().catch(() => ({}));
    if (!response.ok) {
      // `code` tells the payment screen "not paid" (PAYMENT_NOT_FOUND) from "still processing" (PAYMENT_IN_PROGRESS).
      throw Object.assign(new Error(saved.message || 'Failed to confirm booking payment'), { code: saved.code });
    }
    return saved.data;
  },

  async trackLead(data: {
    mobileNumber?: string;
    customerName?: string;
    vehicleId?: string;
    vehicleName?: string;
    fromDate?: string;
    toDate?: string;
    totalAmount?: number;
    lastPageVisited: string;
  }) {
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/leads/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      return await response.json();
    } catch (e: any) {
      if (__DEV__) console.warn('Failed to track lead:', e?.message);
      return null; // Fire and forget, don't break the UI
    }
  },

  async getBooking(id: string): Promise<BookingSnapshot | null> {
    const bookings = await this.getAllBookings();
    const hit = bookings.find(b => b.id === id);
    if (hit) return hit;

    // Fallback for Book-for-Someone-Else bookings (excluded from booker's /my-bookings list)
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/bookings/${encodeURIComponent(id)}`);
      const data = await response.json();
      if (!response.ok || !data?.data || isUnpaidHold(data.data)) return null;
      return mapBookingRecordToSnapshot(data.data);
    } catch {
      return null;
    }
  },

  // ─── Ride Journey Tracking ───

  async getRideJourney(): Promise<{
    totalRides: number;
    completedRides: number;
    confirmedRides: number;
    cancelledRides: number;
    totalSpent: number;
    tier: string;
    milestones: Array<{ rides: number; label: string; rewardAmount: number; type: string; unlocked: boolean; claimed: boolean; scratchAmount?: number; maxCash?: number }>;
    nextMilestone: { label: string; ridesNeeded: number; rewardAmount: number } | null;
    earnedRewards: Array<{ type: string; label: string; amount: number; earnedAt: string }>;
    /** The welcome scratch card: `scratched` false while it waits to be opened. */
    signupBonus?: { amount: number; scratched: boolean; earnedAt: string } | null;
    recentRides: Array<{ id: string; vehicleName: string; status: string; fromDate: string; toDate: string; totalDays: number; amount: number; createdAt: string }>;
  } | null> {
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/bookings/ride-journey`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to fetch ride journey');
      return data.data;
    } catch (e: any) {
      if (__DEV__) console.warn('getRideJourney error:', e?.message);
      return null;
    }
  },

  async scratchSignupBonus(): Promise<{ reward: { label: string; amount: number } }> {
    const response = await fetchWithAuth(`${BACKEND_URL}/bookings/scratch-signup-bonus`, { method: 'POST' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Could not open the scratch card');
    invalidateWalletCache();
    return data.data;
  },

  async claimMilestoneReward(milestoneLabel: string): Promise<{ message: string; reward: { type: string; label: string; amount: number } } | null> {
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/bookings/claim-milestone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ milestoneLabel }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to claim milestone');
      invalidateWalletCache();
      return data.data;
    } catch (e: any) {
      if (__DEV__) console.warn('claimMilestoneReward error:', e?.message);
      throw e;
    }
  },

  /** The wallet from the last launch (SawariCash, membership), shown at once while the fresh one loads. Saved per customer. */
  async readWalletSnapshot(customerId: string): Promise<any | null> {
    walletSnapshotKey = customerId ? `@wallet_snapshot_${customerId}` : null;
    if (!walletSnapshotKey) return null;
    try {
      const saved = await AsyncStorage.getItem(walletSnapshotKey);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  },

  /** The wallet as last known (this session's copy, else the saved one), or null: for showing something at once. */
  async peekWallet(): Promise<any | null> {
    if (walletCache) return walletCache.data;
    if (!walletSnapshotKey) return null;
    try {
      const saved = await AsyncStorage.getItem(walletSnapshotKey);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  },

  /** Starts saving wallet snapshots for this customer (after login) / removes the saved one (logout). */
  setWalletSnapshotUser(customerId: string | null) {
    if (!customerId && walletSnapshotKey) AsyncStorage.removeItem(walletSnapshotKey).catch(() => {});
    walletSnapshotKey = customerId ? `@wallet_snapshot_${customerId}` : null;
  },

  /**
   * GET /api/customers/wallet
   */
  async getWallet(force: boolean = false) {
    const empty = { walletBalance: 0, transactions: [] };
    // Price quotes read the wallet on every change; a short cache keeps them instant.
    if (!force && walletCache && Date.now() - walletCache.at < WALLET_TTL_MS) return walletCache.data;
    try {
      // Guests have no wallet — don't hit a protected endpoint without a session.
      const { getItemAsync } = require('../../utils/secureStore');
      if (!(await getItemAsync('auth_token'))) return empty;

      const response = await fetchWithAuth(`${BACKEND_URL}/customers/wallet`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to fetch wallet');
      // The plan is compared as 'starter' | 'plus' | 'pro' everywhere: "Plus" / " PRO" from the server would
      // otherwise read as "not a member" and the app would offer a member the plans again.
      const m = data.data?.membership;
      if (m && typeof m.plan === 'string') {
        data.data.membership = { ...m, plan: m.plan.trim().toLowerCase(), totalSaved: Math.max(0, Number(m.totalSaved) || 0) };
      }
      walletCache = { at: Date.now(), data: data.data };
      if (walletSnapshotKey) AsyncStorage.setItem(walletSnapshotKey, JSON.stringify(data.data)).catch(() => {});
      return data.data;
    } catch (e: any) {
      // An expired session is already handled (logout) by fetchWithAuth — not an error here.
      if (!/session expired|not authorized/i.test(e.message)) {
        if (__DEV__) console.warn('getWallet error:', e?.message);
      }
      // `failed` tells screens this is NOT a real empty wallet: they keep what they had (balance,
      // membership) or offer a retry, instead of showing ₹0 / "not a member" to a paying member.
      return { ...empty, failed: true };
    }
  },

  /**
   * GET /api/customers/wallet/membership — only the membership, one quick lookup. The Membership page used to read the
   * whole wallet (which also settles referral money and adds up the history) just to learn the plan. An older server
   * without this route answers 404, so the full wallet is read instead.
   */
  async getMembership(): Promise<{ membership: any | null; failed?: boolean }> {
    try {
      const { getItemAsync } = require('../../utils/secureStore');
      if (!(await getItemAsync('auth_token'))) return { membership: null };
      const response = await fetchWithAuth(`${BACKEND_URL}/customers/wallet/membership`);
      if (response.status === 404) {
        const wallet: any = await this.getWallet(true);
        return wallet?.failed ? { membership: null, failed: true } : { membership: wallet?.membership ?? null };
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to fetch membership');
      const m = data.data?.membership;
      return { membership: m && typeof m.plan === 'string' ? { ...m, plan: m.plan.trim().toLowerCase(), totalSaved: Math.max(0, Number(m.totalSaved) || 0) } : null };
    } catch {
      return { membership: null, failed: true };
    }
  },

  async requestWithdrawal(amount: number, method: 'upi' | 'bank', details: any) {
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/customers/wallet/withdraw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, method, details }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to request withdrawal');
      invalidateWalletCache();
      return data.data;
    } catch (e: any) {
      if (__DEV__) console.warn('requestWithdrawal error:', e?.message);
      throw e;
    }
  },

  async activateMembership(plan: 'starter' | 'plus' | 'pro', paymentDetails: { razorpayOrderId: string; razorpayPaymentId: string }) {
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/customers/wallet/membership`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, ...paymentDetails }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to activate membership');
      invalidateWalletCache();
      return data.data;
    } catch (e: any) {
      if (__DEV__) console.warn('activateMembership error:', e?.message);
      throw e;
    }
  },

  async getAllBookings(): Promise<BookingSnapshot[]> {
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/bookings/my-bookings`);
      const data = await response.json();

      if (!response.ok) throw new Error(data.message || 'Failed to fetch bookings');

      // Map backend booking model to frontend BookingSnapshot
      return (data.data || []).filter((b: any) => !isUnpaidHold(b)).map(mapBookingRecordToSnapshot);
    } catch (e: any) {
      if (__DEV__) console.warn('getAllBookings error:', e?.message);
      // Thrown, not []: an empty list here replaced the customer's real trips with "No upcoming trips"
      // whenever one refresh failed. React Query keeps the last good list and the screens offer a retry.
      throw e;
    }
  },

  async cancelBooking(
    id: string,
    reason?: string,
    existing?: BookingSnapshot,
    payoutDetails?: { refundType?: string; upiId?: string; accountDetails?: any }
  ): Promise<{ success: boolean; snapshot: BookingSnapshot }> {
    const response = await fetchWithAuth(`${BACKEND_URL}/bookings/${id}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cancellationReason: reason || 'Customer cancelled',
        ...(payoutDetails || {}),
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to cancel booking');
    invalidateWalletCache(); // cancelled bookings can refund SawariCash

    // The cancel has already gone through: a failed re-read of the list must not turn it into an error.
    const base = existing || (await this.getBooking(id).catch(() => null));
    const snapshot: BookingSnapshot = {
      ...(base as BookingSnapshot),
      status: 'CANCELLED',
      cancellationReason: data.data.cancellationReason,
      cancellationFee: data.data.cancellationFee,
      refundAmount: data.data.refundAmount,
      refundStatus: data.data.refundStatus,
      cancelledAt: data.data.cancelledAt,
    };
    return { success: true, snapshot };
  },

  async requestRefund(data: {
    bookingId: string;
    amount: number;
    reason?: string;
    customerId: string;
    customerMobile?: string;
    refundType?: 'original_payment' | 'upi' | 'bank_account' | string;
    upiId?: string;
    accountDetails?: {
      accountNumber?: string;
      ifscCode?: string;
      accountHolderName?: string;
      bankName?: string;
    };
  }): Promise<any> {
    const response = await fetchWithAuth(`${BACKEND_URL}/refunds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Failed to request refund');
    return result;
  },

  async updateRefundPayoutDetails(refundId: string, data: {
    refundType: 'original_payment' | 'upi' | 'bank_account' | string;
    upiId?: string;
    accountDetails?: {
      accountNumber?: string;
      ifscCode?: string;
      accountHolderName?: string;
      bankName?: string;
    };
  }): Promise<any> {
    const response = await fetchWithAuth(`${BACKEND_URL}/refunds/${refundId}/payout-details`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Failed to update payout details');
    return result;
  },

  async checkExtensionAvailability(bookingId: string, additionalDays: number, withDriver?: boolean): Promise<{ available: boolean; message?: string; additionalDays: number; additionalAmount: number }> {
    const qs = `days=${additionalDays}${withDriver ? '&withDriver=true' : ''}`;
    const response = await fetchWithAuth(`${BACKEND_URL}/bookings/${bookingId}/extension-check?${qs}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Could not check availability');
    return data.data;
  },

  async requestExtension(
    bookingId: string,
    additionalDays: number,
    withDriver: boolean,
    reason: string
  ): Promise<{ success: boolean; data: any }> {
    const response = await fetchWithAuth(`${BACKEND_URL}/bookings/${bookingId}/extend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ additionalDays, withDriver, reason }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Failed to request extension');

    return { success: true, data: data.data };
  },

  /**
   * GET /api/auth/referral/config — dynamically loads reward amounts & share link
   */
  async getAppConfig() {
    try {
      const response = await timedFetch(`${BACKEND_URL}/auth/referral/config`, {
        method: 'GET',
        headers: await withInstallId({ 'Content-Type': 'application/json' }),
      });
      const res = await response.json();
      if (response.ok && res?.success && res.data) {
        return {
          referralRewardAmount: res.data.defaultCommission ?? 10,
          referralRewardType: 'PERCENTAGE',
          referralDiscountAmount: res.data.bonusSawariCash ?? 100,
          referralDiscountType: 'FLAT',
          referralShareUrl: res.data.shareBaseUrl || 'https://play.google.com/store/apps/details?id=com.mysawari.customer',
          playStoreUrl: res.data.playStoreUrl || 'https://play.google.com/store/apps/details?id=com.mysawari.customer',
          appStoreUrl: res.data.appStoreUrl || 'https://apps.apple.com/in/app/mysawari/id6829408836',
        };
      }
    } catch {
      // Fallback if offline or network unavailable
    }
    return {
      referralRewardAmount: 10,
      referralRewardType: 'PERCENTAGE',
      referralDiscountAmount: 100,
      referralDiscountType: 'FLAT',
      referralShareUrl: 'https://play.google.com/store/apps/details?id=com.mysawari.customer',
      playStoreUrl: 'https://play.google.com/store/apps/details?id=com.mysawari.customer',
      appStoreUrl: 'https://apps.apple.com/in/app/mysawari/id6829408836',
    };
  },



  /**
   * POST /api/auth/logout — ends the session on the server as well (best effort, never blocks sign-out).
   */
  async logoutServer(refreshToken: string | null) {
    if (!refreshToken) return;
    try {
      await timedFetch(`${BACKEND_URL}/auth/logout`, {
        method: 'POST',
        headers: await withInstallId({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ refreshToken }),
      }, 8000);
    } catch {
      // Offline: the token still expires on its own; signing out locally must not fail because of this.
    }
  },

  /**
   * GET /api/auth/check-user?phone=...
   * Fast check to see if user has an existing account (to skip privacy checkbox for returning customers)
   */
  async checkUser(mobile: string): Promise<boolean> {
    try {
      const clean = mobile.replace(/\D/g, '').slice(-10);
      if (clean.length !== 10) return false;
      const res = await timedFetch(`${BACKEND_URL}/auth/check-user?phone=${encodeURIComponent(clean)}`, {
        method: 'GET',
        headers: await withInstallId({ 'Content-Type': 'application/json' }),
      }, 3000);
      const data = await res.json();
      return Boolean(data.data?.isExistingUser);
    } catch {
      return false;
    }
  },

  /**
   * Eagerly wakes up the backend on app start / auth sheet open so customer encounters 0ms cold starts
   */
  warmUpBackend() {
    try {
      fetch(`${BASE_URL}/health`, { method: 'GET' }).catch(() => {});
    } catch {}
  },

  /**
   * POST /api/auth/send-otp
   */
  async sendOtp(mobile: string, deviceId?: string) {
    try {
      const res = await timedFetch(`${BACKEND_URL}/auth/send-otp`, {
        method: 'POST',
        headers: await withInstallId({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ mobileNumber: mobile, deviceId })
      }, OTP_TIMEOUT_MS);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to send OTP');
      return {
        success: true,
        message: data.message,
        isExistingUser: data.data?.isExistingUser,
        otpId: data.data?.otpId,
        expiresInSec: data.data?.expiresInSec,
        cooldownSec: data.data?.cooldownSec || 30,
        otp: data.data?.otp,
      };
    } catch (e: any) {
      throw new Error(e.message);
    }
  },

  /**
   * POST /api/auth/verify-otp with checkOnly: confirms a sign-up code at the code step without using it up.
   */
  async checkOtp(mobile: string, otp: string, otpId?: string, deviceId?: string) {
    const res = await timedFetch(`${BACKEND_URL}/auth/verify-otp`, {
      method: 'POST',
      headers: await withInstallId({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ mobileNumber: mobile, otp, otpId, deviceId, checkOnly: true })
    }, OTP_TIMEOUT_MS);
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Failed to verify OTP');
    return data.data || { verified: true };
  },

  /**
   * POST /api/auth/verify-otp
   */
  async verifyOtp(mobile: string, otp: string, name?: string, referredByCode?: string, otpId?: string, deviceId?: string) {
    try {
      const res = await timedFetch(`${BACKEND_URL}/auth/verify-otp`, {
        method: 'POST',
        headers: await withInstallId({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          mobileNumber: mobile,
          otp,
          customerName: name,
          referredByCode,
          otpId,
          deviceId
        })
      }, OTP_TIMEOUT_MS);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to verify OTP');

      const { token, refreshToken, customer, su } = data.data;

      const user = {
        id: customer._id,
        name: customer.customerName,
        mobile: customer.mobileNumber,
        email: customer.email,
        dob: customer.dob,
        gender: customer.gender,
        license: customer.documents?.dlNumber || '',
        referralCode: customer.referralCode,
        createdAt: customer.createdAt,
        su: Boolean(su)
      };

      return { user, token, refreshToken, su: Boolean(su) };
    } catch (e: any) {
      throw new Error(e.message);
    }
  },

  /**
   * POST /api/auth/logout-all
   */
  async logoutAll() {
    try {
      const res = await fetchWithAuth(`${BACKEND_URL}/auth/logout-all`, {
        method: 'POST'
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  /**
   * GET /api/users/profile
   */
  async getUserProfile(userId: string) {
    try {
      const res = await fetchWithAuth(`${BACKEND_URL}/customers/profile`);
      if (res.ok) {
        const data = await res.json();
        const customer = data.data?.customer;
        return customer ? { ...customer, name: customer.customerName } : null;
      }
    } catch (e: any) {
      if (__DEV__) console.warn('Error fetching profile from backend:', e?.message);
    }
    return null;
  },

  /**
   * PUT /api/customers/profile
   */
  async updateProfile(profileData: { customerName?: string, email?: string, dob?: string, gender?: string, aadhaarNumber?: string, drivingLicenseNumber?: string }) {
    try {
      const res = await fetchWithAuth(`${BACKEND_URL}/customers/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profileData)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to update profile');

      const customer = data.data.customer;
      return {
        id: customer._id,
        name: customer.customerName,
        mobile: customer.mobileNumber,
        email: customer.email,
        dob: customer.dob,
        gender: customer.gender,
        license: customer.documents?.dlNumber || '',
        referralCode: customer.referralCode,
        createdAt: customer.createdAt
      };
    } catch (e: any) {
      throw new Error(e.message);
    }
  },

  /**
   * DELETE /api/customers/profile
   * Complies with Apple App Store Guideline 5.1.1(v) for in-app account deletion.
   */
  async sendDeletionCode(): Promise<string> {
    const res = await fetchWithAuth(`${BACKEND_URL}/auth/step-up/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Could not send the verification code');
    return String(data?.data?.otpId || '');
  },

  async deleteAccount(otpId: string, otp: string): Promise<boolean> {
    const res = await fetchWithAuth(`${BACKEND_URL}/customers/profile`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ otpId, otp }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Failed to delete account');
    return true;
  },

  /**
   * PUT /api/customers/location
   */
  async updateLocation(lat: number, lng: number) {
    try {
      const res = await fetchWithAuth(`${BACKEND_URL}/customers/location`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat, lng })
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || 'Failed to update location');
      }
      return true;
    } catch (e: any) {
      if (__DEV__) console.warn('Failed to update location:', e?.message);
      return false;
    }
  },

  /**
   * GET /api/auth/my-referrals
   */
  async getReferrals(userId: string) {
    try {
      const response = await fetchWithAuth(`${BACKEND_URL}/auth/my-referrals?full=true`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Failed to fetch referrals');
      if (data.data && Array.isArray(data.data.referrals)) {
        const list = data.data.referrals;
        (list as any).assignedQRs = data.data.assignedQRs || [];
        return list;
      }
      return Array.isArray(data.data) ? data.data : [];
    } catch (e: any) {
      if (__DEV__ && !isOfflineError(e)) console.warn('getReferrals error:', e?.message); // offline is expected, not news
      throw e; // the screen shows a retry; an empty list would look like "you referred nobody"
    }
  },

  /**
   * GET /api/auth/my-partner-qrs — fetch assigned physical QR stickers for this partner
   */
  async getPartnerQRs() {
    // Throws on failure so a network blip keeps the saved QRs instead of replacing them with none.
    const response = await fetchWithAuth(`${BACKEND_URL}/auth/my-partner-qrs`);
    const data = await response.json();
    if (!response.ok) throw new Error(data?.message || 'Could not load partner QRs');
    return Array.isArray(data.data) ? data.data : [];
  },

  /**
   * POST /api/auth/refer — the customer adds the phone number of someone they want to refer.
   * Throws with the server's message (already referred, already a customer, invalid number...).
   */
  async addReferral(mobileNumber: string, name?: string) {
    const response = await fetchWithAuth(`${BACKEND_URL}/auth/refer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobileNumber, name: name?.trim() || '' }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Could not add this referral');
    return data.data;
  },

  /**
   * GET /api/auth/referral/validate/:code
   * Validates a referral code before sign-up and returns the referrer's name and bonus details.
   */
  async validateReferralCode(code: string): Promise<{
    valid: boolean;
    referralCode: string;
    referrerName: string;
    rewardText: string;
    bonusSawariCash?: number;
    isPartnerQr?: boolean;
  }> {
    const cleanCode = (code || '').trim().toUpperCase();
    if (!cleanCode || cleanCode.length < 3) {
      throw new Error('Please enter a valid referral code');
    }
    const response = await timedFetch(`${BACKEND_URL}/auth/referral/validate/${encodeURIComponent(cleanCode)}`, {
      method: 'GET',
      headers: await withInstallId({ 'Content-Type': 'application/json' }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.message || 'Invalid referral code');
    }
    return data.data;
  },

  /**
   * GET /api/auth/referral/deferred
   * Checks if an invite/QR was recently scanned from this client's IP address (e.g. on iOS after downloading from App Store).
   */
  async getDeferredReferral(): Promise<{
    valid: boolean;
    referralCode: string;
    referrerName: string;
    rewardText: string;
    bonusSawariCash?: number;
    isPartnerQr?: boolean;
  } | null> {
    try {
      const response = await timedFetch(`${BACKEND_URL}/auth/referral/deferred`, {
        method: 'GET',
        headers: await withInstallId({ 'Content-Type': 'application/json' }),
      });
      const data = await response.json();
      if (response.ok && data?.success && data?.data?.valid) {
        return data.data;
      }
    } catch {}
    return null;
  },

  /**
   * Place search for every location box (destination, pickup / delivery address): Google Places, with
   * OpenStreetMap (Photon → Nominatim) as a backup. Same result shape either way.
   */
  async searchLocations(
    input: string,
    regionId: string = 'guwahati',
    isDestination: boolean = false,
    signal?: AbortSignal,
    options: { restrictToServiceArea?: boolean } = {}
  ) {
    const query = input?.trim();
    if (!query || query.length < 2) return [];

    // Same search twice (typing, deleting, retyping) shouldn't hit the network again.
    const cacheKey = `${options.restrictToServiceArea ? 'svc' : 'any'}|${query.toLowerCase()}`;
    const hit = searchCache.get(cacheKey);
    if (hit && Date.now() - hit.at < SEARCH_TTL_MS) return hit.results;
    const remember = (results: any[]) => {
      searchCache.set(cacheKey, { at: Date.now(), results });
      if (searchCache.size > 60) searchCache.delete(searchCache.keys().next().value as string);
      return results;
    };

    // Primary: Google Places. OpenStreetMap (Photon, then Nominatim) below is only a backup for when Google
    // can't answer (no key, quota, outage), so a search box never goes dead.
    if (hasGoogleMaps) {
      try {
        return remember(dedupeLocations(await googleSearchPlaces(query, { restrict: options.restrictToServiceArea, signal })));
      } catch (e: any) {
        if (e?.name === 'AbortError' || (signal && signal.aborted)) throw e;
        if (__DEV__) console.log(`Google place search failed: ${e?.message}. Using OpenStreetMap.`);
      }
    }

    try {
      // Backup: Photon, biased to Guwahati — and, for delivery/collection addresses, limited to where we operate.
      const url = new URL(`${PHOTON_BASE_URL}/api/`);
      url.searchParams.set('q', query);
      url.searchParams.set('limit', '10');
      url.searchParams.set('lat', String(SERVICE_CENTER.latitude));
      url.searchParams.set('lon', String(SERVICE_CENTER.longitude));
      if (options.restrictToServiceArea) url.searchParams.set('bbox', SERVICE_AREA_BBOX.join(','));

      const response = await timedFetch(url.toString(), {
        headers: { 'Accept-Language': 'en' },
        signal,
      });
      if (!response.ok) throw new Error(`Photon API responded with status ${response.status}`);
      const data = await response.json();
      return remember(dedupeLocations(mapPhotonResponse(data)));
    } catch (e: any) {
      if (e.name === 'AbortError' || e.message === 'Aborted' || (signal && signal.aborted)) {
        throw e;
      }

      if (!e.message.includes('status 503') && !e.message.includes('status 502')) {
        if (__DEV__) console.warn(`Photon search failed: ${e.message}. Falling back to Nominatim...`);
      }
      try {
        // Fallback: Nominatim API
        const url = new URL(`${NOMINATIM_BASE_URL}/search`);
        url.searchParams.set('q', query);
        url.searchParams.set('format', 'json');
        url.searchParams.set('addressdetails', '1');
        url.searchParams.set('limit', '10');
        url.searchParams.set('countrycodes', 'in');
        if (options.restrictToServiceArea) {
          // viewbox is left,top,right,bottom
          url.searchParams.set('viewbox', [SERVICE_AREA_BBOX[0], SERVICE_AREA_BBOX[3], SERVICE_AREA_BBOX[2], SERVICE_AREA_BBOX[1]].join(','));
          url.searchParams.set('bounded', '1');
        }

        const response = await timedFetch(url.toString(), {
          headers: { 'User-Agent': 'MySawariApp/1.0 (contact@mysawari.com)' },
          signal,
        });

        if (!response.ok) throw new Error(`Nominatim API responded with status ${response.status}`);
        const data = await response.json();

        const mapped = data.map((item: any) => {
          let name = item.name;
          if (!name && item.address) {
            name = item.address.road || item.address.suburb || item.address.city;
          }

          return {
            id: item.osm_id?.toString() || `osm_${Math.random()}`,
            name: name || 'Unknown Place',
            address: item.display_name,
            longitude: parseFloat(item.lon),
            latitude: parseFloat(item.lat),
            postcode: item.address?.postcode || null,
            country: item.address?.country || null,
            state: item.address?.state || null,
          };
        });
        return remember(dedupeLocations(mapped));
      } catch (fallbackError: any) {
        if (fallbackError.name === 'AbortError' || (signal && signal.aborted)) throw fallbackError;
        if (__DEV__) console.warn('All location search APIs failed:', fallbackError.message);
        return [];
      }
    }
  },

  /**
   * Address / area at a point: Google Geocoding, with OpenStreetMap as a backup.
   */
  async reverseGeocode(latitude: number, longitude: number, options: { areaOnly?: boolean } = {}) {
    const cacheKey = `${latitude.toFixed(3)},${longitude.toFixed(3)},${options.areaOnly ? 'a' : 'p'}`;
    const cached = reverseCache.get(cacheKey);
    if (cached && Date.now() - cached.at < REVERSE_TTL_MS) return cached.result;
    const result = await this.reverseGeocodeUncached(latitude, longitude, options);
    if (result) reverseCache.set(cacheKey, { at: Date.now(), result });
    return result;
  },

  async reverseGeocodeUncached(latitude: number, longitude: number, options: { areaOnly?: boolean } = {}) {
    // Primary: Google Geocoding; OpenStreetMap below only if Google can't answer.
    if (hasGoogleMaps) {
      try {
        const g = await googleReverseLocation(latitude, longitude, !!options.areaOnly);
        if (g) return g;
      } catch (e: any) {
        if (__DEV__) console.log(`Google reverse geocode failed: ${e?.message}. Using OpenStreetMap.`);
      }
    }
    try {
      // Primary: Photon API (faster, less strict rate limits)
      const url = new URL(`${PHOTON_BASE_URL}/reverse`);
      url.searchParams.set('lat', latitude.toString());
      url.searchParams.set('lon', longitude.toString());

      const response = await timedFetch(url.toString(), {
        headers: { 'Accept-Language': 'en' },
      });
      if (!response.ok) throw new Error(`Photon API responded with status ${response.status}`);
      const data = await response.json();
      const mapped = mapPhotonResponse(data);
      if (mapped.length === 0) return null;
      if (options.areaOnly) return { ...mapped[0], ...photonAreaLocation(data.features[0].properties) };
      return mapped[0];
    } catch (e: any) {
      if (__DEV__) console.log(`Photon reverse geocode failed: ${e.message}. Trying Nominatim...`);
      try {
        // Fallback: Nominatim API
        const url = new URL(`${NOMINATIM_BASE_URL}/reverse`);
        url.searchParams.set('lat', latitude.toString());
        url.searchParams.set('lon', longitude.toString());
        url.searchParams.set('format', 'json');

        // Ensure a valid user agent is passed, which Nominatim requires
        const response = await timedFetch(url.toString(), {
          headers: { 'User-Agent': 'MySawariApp/1.0 (contact@mysawari.com)' },
        });

        if (!response.ok) throw new Error(`Nominatim API responded with status ${response.status}`);
        const data = await response.json();

        if (data.error) throw new Error(data.error);

        let name = data.name;
        let address = data.display_name;
        if (options.areaOnly && data.address) {
          const a = data.address;
          name = a.suburb || a.neighbourhood || a.city_district || a.village || a.town || a.city || a.state_district || a.state;
          address = [a.road, a.suburb || a.neighbourhood, a.city || a.town || a.village, a.state].filter(Boolean).join(', ') || data.display_name;
        } else if (!name && data.address) {
          name = data.address.road || data.address.suburb || data.address.city;
        }

        return {
          id: data.osm_id?.toString() || `osm_${Math.random()}`,
          name: name || 'Unknown Place',
          address,
          latitude: parseFloat(data.lat),
          longitude: parseFloat(data.lon),
          postcode: data.address?.postcode || null,
          country: data.address?.country || null,
        };
      } catch (fallbackError: any) {
        if (__DEV__) console.warn('All reverse geocoding APIs failed:', fallbackError.message);
        return null;
      }
    }
  },

  /**
   * Reviews endpoints (GET /reviews/:carId, POST /reviews)
   *
   * Reviews are shared server-side. The backend marks a review "verified"
   * only when the customer has a real booking of that vehicle.
   */
  reviews: {
    async fetchByCarId(carId: string) {
      try {
        const response = await timedFetch(`${BACKEND_URL}/reviews/${encodeURIComponent(carId)}`);
        const data = await response.json();
        if (!response.ok) return [];
        // Only well-rated reviews (and their photos) are shown publicly.
        return (data.data || []).filter((r: any) => Number(r.rating) >= MIN_PUBLIC_REVIEW_RATING).map((r: any) => ({
          id: r.id,
          userName: r.userName,
          rating: r.rating,
          text: r.text,
          date: istDayMonthYear(r.date),
          isVerified: r.isVerified,
          placeVisited: r.placeVisited || undefined,
          // Guest trip photos often show the car too — they go through plate processing like fleet photos.
          images: ((r.images || []) as string[]).map(plateSafeImageUrl),
        }));
      } catch (e) {
        return [];
      }
    },

    /** Ids of trips / vehicles this customer has already reviewed. */
    async mine(): Promise<{ bookingIds: string[]; legacyCarIds: string[] }> {
      let base: { bookingIds: string[]; legacyCarIds: string[] } = { bookingIds: [], legacyCarIds: [] };
      try {
        const response = await fetchWithAuth(`${BACKEND_URL}/reviews/mine`);
        const data = await response.json();
        if (response.ok) base = data.data;
      } catch (e) { }

      return base;
    },

    /** Completed trips the customer hasn't reviewed yet. */
    async pending(): Promise<PendingReview[]> {
      try {
        const response = await fetchWithAuth(`${BACKEND_URL}/reviews/pending`);
        const data = await response.json();
        if (!response.ok) return [];
        return data.data || [];
      } catch (e) {
        return [];
      }
    },

    /** Whether photo uploads are available right now (signed in and uploads configured). */
    async canAddPhotos(): Promise<{ allowed: boolean; message?: string }> {
      try {
        const response = await fetchWithAuth(`${BACKEND_URL}/reviews/upload-signature`);
        if (response.ok) return { allowed: true };
        const data = await response.json().catch(() => ({}));
        return { allowed: false, message: data.message || 'Photos are not available right now' };
      } catch (e: any) {
        return { allowed: false, message: 'Could not check photo access. Please try again.' };
      }
    },

    /**
     * Uploads one photo straight to Cloudinary using a signature from our
     * backend (the Cloudinary secret never leaves the server).
     * Supports base64 data URI directly, FileSystem reading, and native multipart fallback.
     */
    async uploadImage(uri: string, mimeType?: string, base64?: string): Promise<{ url: string; publicId: string }> {
      const sigRes = await fetchWithAuth(`${BACKEND_URL}/reviews/upload-signature`);
      const sigData = await sigRes.json();
      if (!sigRes.ok) throw new Error(sigData.message || 'Could not start the upload');
      const { cloudName, apiKey, timestamp, folder, signature } = sigData.data;

      // Clean MIME type and extension
      const rawType = (mimeType || '').split(';')[0].trim().toLowerCase();
      const type = rawType.startsWith('image/') ? rawType : 'image/jpeg';
      const ext = type.replace('image/', '') === 'jpeg' ? 'jpg' : (type.replace('image/', '') || 'jpg');

      // Strategy 1: Direct Base64 JSON upload (avoids React Native Android FormData/boundary issues)
      let dataUri: string | null = null;
      if (base64) {
        dataUri = base64.startsWith('data:') ? base64 : `data:${type};base64,${base64}`;
      } else if (uri.startsWith('data:')) {
        dataUri = uri;
      } else {
        try {
          const FileSystem = require('expo-file-system');
          if (FileSystem && FileSystem.readAsStringAsync) {
            const b64 = await FileSystem.readAsStringAsync(uri, {
              encoding: FileSystem.EncodingType?.Base64 || 'base64',
            });
            if (b64) {
              dataUri = `data:${type};base64,${b64}`;
            }
          }
        } catch (readErr) {
          // ignore and proceed to next strategies
        }
      }

      if (dataUri) {
        try {
          const jsonRes = await timedFetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              file: dataUri,
              api_key: String(apiKey),
              timestamp: Number(timestamp),
              folder,
              signature,
            }),
          }, 60000);
          const result = await jsonRes.json().catch(() => ({}));
          if (jsonRes.ok && result.secure_url) {
            return { url: result.secure_url, publicId: result.public_id };
          }
        } catch (jsonErr) {
          // Fall through to native upload if JSON fetch fails
        }
      }

      // Strategy 2: Native FileSystem.uploadAsync
      const fixedUri = uri && !/^[a-z][a-z0-9+.-]*:/i.test(uri) && uri.startsWith('/') ? `file://${uri}` : uri;
      try {
        const FileSystem = require('expo-file-system');
        if (FileSystem && FileSystem.uploadAsync && fixedUri && !fixedUri.startsWith('data:')) {
          const fsRes = await FileSystem.uploadAsync(
            `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
            fixedUri,
            {
              httpMethod: 'POST',
              uploadType: FileSystem.FileSystemUploadType.MULTIPART,
              fieldName: 'file',
              parameters: {
                api_key: String(apiKey),
                timestamp: String(timestamp),
                folder,
                signature,
              },
            }
          );
          if (fsRes.status >= 200 && fsRes.status < 300) {
            const fsData = JSON.parse(fsRes.body);
            if (fsData.secure_url) {
              return { url: fsData.secure_url, publicId: fsData.public_id };
            }
          }
        }
      } catch (fsErr) {
        // Fall through to FormData
      }

      // Strategy 3: FormData multipart fallback
      const form = new FormData();
      form.append('file', { uri: fixedUri, type, name: `trip-${timestamp}.${ext}` } as any);
      form.append('api_key', String(apiKey));
      form.append('timestamp', String(timestamp));
      form.append('folder', folder);
      form.append('signature', signature);

      const upload = await timedFetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
        method: 'POST',
        body: form,
      }, 60000);
      const result = await upload.json().catch(() => ({}));
      if (!upload.ok || !result.secure_url) {
        throw new Error(result?.error?.message || 'Photo upload failed');
      }
      return { url: result.secure_url, publicId: result.public_id };
    },

    /**
     * POST /reviews. Throws with the server's message when it is not saved, so the customer is told instead
     * of seeing "Feedback Submitted" for a review that never reached us. (It used to save a local "done"
     * marker and ignore the server's answer — a testing shortcut.)
     */
    async submit(
      carId: string,
      rating: number,
      text: string,
      extras: { bookingId?: string; placeVisited?: string; images?: { url: string; publicId: string }[] } = {}
    ): Promise<void> {
      const response = await fetchWithAuth(`${BACKEND_URL}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ carId, rating, text: text.trim(), ...extras }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || "Couldn't submit your feedback. Please try again.");
      }
    }
  }
};