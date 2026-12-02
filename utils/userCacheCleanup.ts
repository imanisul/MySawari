import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearQueryPersistence } from '@/hooks/queryPersistence';

const SHARED_USER_CACHE_KEYS = [
  '@mysawari_pending_referral',
  '@mysawari_last_checked_clipboard',
];

/**
 * Purges user-scoped PII, financial snapshots, saved addresses, saved payment labels,
 * and cached queries from unencrypted AsyncStorage on logout, session expiry, or deletion.
 */
export async function clearUserLocalCaches(userId?: string | null): Promise<void> {
  const uid = userId ? String(userId).trim() : '';
  clearQueryPersistence(uid || undefined);

  const keys = [...SHARED_USER_CACHE_KEYS];
  if (uid) {
    keys.push(
      `@customer_info_${uid}`,
      `@earned_rewards_${uid}`,
      `@total_bookings_${uid}`,
      `@referrals_${uid}`,
      `@partner_qrs_${uid}`,
      `@saved_addresses_${uid}`,
      `@saved_payment_methods_v2_${uid}`,
      `@wallet_snapshot_${uid}`,
    );
  }

  try {
    await AsyncStorage.multiRemove(keys);
  } catch {
    await Promise.allSettled(keys.map((k) => AsyncStorage.removeItem(k)));
  }
}
