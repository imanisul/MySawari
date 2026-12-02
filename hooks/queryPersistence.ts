import AsyncStorage from '@react-native-async-storage/async-storage';
import type { QueryClient } from '@tanstack/react-query';

/**
 * Stale-while-revalidate across launches: the customer's own lists (trips, rewards, reviews) are saved on the phone
 * under their id, shown at once on the next launch, and refreshed in the background. Public data (vehicles, offers)
 * has its own saved copy. Removed at logout. One slot per list (the first part of its query key).
 */
const USER_QUERIES = ['bookings', 'ride-journey', 'myReviews'];

let userId: string | null = null;
let unsubscribe: (() => void) | null = null;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const slot = (root: string, uid: string | null = userId) => `@qcache_${uid}_${root}`;

/** Strips PII and payment/bank details before writing cached queries to unencrypted AsyncStorage. */
function sanitizeQueryData(root: string, data: any): any {
  if (root !== 'bookings' || !Array.isArray(data)) return data;
  return data.map((booking: any) => {
    if (!booking || typeof booking !== 'object') return booking;
    const {
      customerMobile: _mobile,
      customerEmail: _email,
      razorpayOrderId: _rzpOrder,
      razorpayPaymentId: _rzpPay,
      pendingRefund,
      handoverOtp,
      ...rest
    } = booking;

    const clean: any = { ...rest };
    if (pendingRefund && typeof pendingRefund === 'object') {
      const {
        upiId: _upi,
        accountDetails: _acct,
        transactionReference: _txRef,
        ...safeRefund
      } = pendingRefund;
      clean.pendingRefund = safeRefund;
    }
    // Keep handover OTP offline only while pickup handover is still pending/confirmed.
    const statusUpper = String(booking.status || '').toUpperCase();
    const otpStatus = String(handoverOtp?.status || '').toUpperCase();
    if (
      handoverOtp &&
      (statusUpper === 'CONFIRMED' || statusUpper === 'PENDING') &&
      otpStatus !== 'VERIFIED' &&
      otpStatus !== 'BYPASSED'
    ) {
      clean.handoverOtp = handoverOtp;
    }
    return clean;
  });
}

/** Puts this customer's saved lists into the cache, marked stale so each refreshes straight away. */
export async function hydrateUserQueries(client: QueryClient, uid: string): Promise<void> {
  await Promise.all(USER_QUERIES.map(async (root) => {
    try {
      const saved = await AsyncStorage.getItem(`@qcache_${uid}_${root}`);
      if (!saved) return;
      const { key, data } = JSON.parse(saved);
      if (Array.isArray(key) && data !== undefined && client.getQueryData(key) === undefined) {
        client.setQueryData(key, data, { updatedAt: 0 });
      }
    } catch {}
  }));
}

/** From now on, every successful load of those lists is saved for this customer (call once per signed-in session). */
export function startQueryPersistence(client: QueryClient, uid: string) {
  stopQueryPersistence();
  userId = uid;
  unsubscribe = client.getQueryCache().subscribe((event: any) => {
    if (event?.type !== 'updated' || event.action?.type !== 'success') return;
    const query = event.query;
    const root = String(query.queryKey[0]);
    if (!USER_QUERIES.includes(root) || !userId) return;
    // A burst of updates is written once.
    clearTimeout(timers.get(root));
    timers.set(root, setTimeout(() => {
      timers.delete(root);
      if (userId) {
        const sanitized = sanitizeQueryData(root, query.state.data);
        AsyncStorage.setItem(slot(root), JSON.stringify({ key: query.queryKey, data: sanitized })).catch(() => {});
      }
    }, 400));
  });
}

/** Stops saving and deletes this customer's saved lists (logout / session expiry). */
export function clearQueryPersistence(explicitUid?: string) {
  const uid = explicitUid || userId;
  stopQueryPersistence();
  if (uid) AsyncStorage.multiRemove(USER_QUERIES.map((root) => slot(root, uid))).catch(() => {});
}

function stopQueryPersistence() {
  unsubscribe?.();
  unsubscribe = null;
  timers.forEach(clearTimeout);
  timers.clear();
  userId = null;
}
