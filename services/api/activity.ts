import { fetchWithAuth, BACKEND_URL } from '../backend/api';
import AsyncStorage from '@react-native-async-storage/async-storage';

let guestSessionId: string | null = null;

function generateGuestSessionId(): string {
  try {
    const cryptoObj = (globalThis as any).crypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      cryptoObj.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `session_${hex}`;
    }
  } catch {}
  return `session_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

/** This install's anonymous id (created on first launch). Guests are tracked and notified by it. */
export const getSessionId = async () => {
  if (guestSessionId) return guestSessionId;
  guestSessionId = await AsyncStorage.getItem('guest_session_id');
  if (!guestSessionId) {
    guestSessionId = generateGuestSessionId();
    await AsyncStorage.setItem('guest_session_id', guestSessionId);
  }
  return guestSessionId;
};

export const ActivityAPI = {
  logActivity: async (action: string, screen?: string, details?: any) => {
    try {
      const sessionId = await getSessionId();
      await fetchWithAuth(`${BACKEND_URL}/activity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, screen, details, sessionId }),
      });
    } catch (error) {
      // Ignore errors so tracking doesn't break the app
      if (__DEV__) console.warn('Activity logging failed');
    }
  }
};
