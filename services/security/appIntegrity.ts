import { NativeModules, Platform } from 'react-native';
import Constants from 'expo-constants';
import { getInstallId, BACKEND_URL, timedFetch } from '../backend/api';

/**
 * Mobile App Integrity Client for MySawari.
 *
 * Uses native Google Play Integrity (Android) or Apple App Attest (iOS) modules when compiled into the binary.
 * Never fabricates mock/forged tokens in JS — if the native attestation module is not linked in this binary,
 * reports NATIVE_MODULE_UNAVAILABLE transparently without blocking legitimate users.
 */

export interface IntegrityVerdict {
  allowed: boolean;
  status: string;
  riskScore: number;
  evaluatedAt: number;
}

let cachedVerdict: IntegrityVerdict | null = null;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

async function fetchChallengeNonce(): Promise<string | null> {
  try {
    const installId = await getInstallId();
    const res = await timedFetch(`${BACKEND_URL}/security/integrity/challenge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Install-Id': installId,
        'X-Platform': Platform.OS,
      },
      body: JSON.stringify({
        clientInstallId: installId,
        platform: Platform.OS,
      }),
    }, 8000);

    if (!res.ok) return null;
    const json = await res.json();
    return json?.data?.challenge || null;
  } catch (err: any) {
    if (__DEV__) console.warn('[AppIntegrity] Challenge fetch failed:', err?.message);
    return null;
  }
}

async function requestNativeAndroidIntegrityToken(challenge: string): Promise<string | null> {
  const nativePlayIntegrity = (NativeModules as any)?.PlayIntegrity;
  if (!nativePlayIntegrity || typeof nativePlayIntegrity.requestIntegrityToken !== 'function') {
    return null;
  }
  const token = await nativePlayIntegrity.requestIntegrityToken(challenge);
  return typeof token === 'string' && token.length > 0 ? token : null;
}

async function requestNativeIosAssertion(challenge: string): Promise<{ attestationToken?: string; assertion?: string } | null> {
  const nativeAppAttest = (NativeModules as any)?.AppAttest;
  if (!nativeAppAttest) return null;
  if (typeof nativeAppAttest.generateAssertion === 'function') {
    const assertion = await nativeAppAttest.generateAssertion(challenge);
    if (typeof assertion === 'string' && assertion.length > 0) return { assertion };
  }
  if (typeof nativeAppAttest.attestKey === 'function') {
    const attestationToken = await nativeAppAttest.attestKey(challenge);
    if (typeof attestationToken === 'string' && attestationToken.length > 0) return { attestationToken };
  }
  return null;
}

/**
 * Evaluates and attests the mobile app's integrity with the backend when a native attestation bridge is present.
 */
export async function verifyAppIntegrity(forceRefresh: boolean = false): Promise<IntegrityVerdict> {
  const now = Date.now();
  if (!forceRefresh && cachedVerdict && now - cachedVerdict.evaluatedAt < CACHE_TTL_MS) {
    return cachedVerdict;
  }

  if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
    const verdict: IntegrityVerdict = {
      allowed: true,
      status: 'WEB_PLATFORM',
      riskScore: 0,
      evaluatedAt: now,
    };
    cachedVerdict = verdict;
    return verdict;
  }

  const installId = await getInstallId();
  const appVersion = Constants.expoConfig?.version || '1.0.11';
  const packageName = Constants.expoConfig?.android?.package || 'com.mysawari.customer';
  const bundleId = Constants.expoConfig?.ios?.bundleIdentifier || 'com.mysawari.customer';

  try {
    if (Platform.OS === 'android') {
      const challenge = await fetchChallengeNonce();
      if (!challenge) {
        return { allowed: true, status: 'CHALLENGE_OFFLINE', riskScore: 20, evaluatedAt: now };
      }

      const integrityToken = await requestNativeAndroidIntegrityToken(challenge).catch(() => null);
      if (!integrityToken) {
        const verdict: IntegrityVerdict = {
          allowed: true,
          status: 'NATIVE_MODULE_UNAVAILABLE',
          riskScore: 60,
          evaluatedAt: now,
        };
        cachedVerdict = verdict;
        return verdict;
      }

      const res = await timedFetch(`${BACKEND_URL}/security/integrity/verify-play`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Install-Id': installId,
        },
        body: JSON.stringify({
          challenge,
          packageName,
          appVersion,
          clientInstallId: installId,
          integrityToken,
        }),
      }, 10000);

      const json = await res.json().catch(() => ({}));
      const data = json?.data || {};
      if (res.ok || res.status === 403) {
        const verdict: IntegrityVerdict = {
          allowed: res.status === 403 ? false : data.allowed !== false,
          status: data.status || (res.status === 403 ? 'REJECTED' : 'UNKNOWN'),
          riskScore: data.riskScore ?? (res.status === 403 ? 100 : 50),
          evaluatedAt: now,
        };
        cachedVerdict = verdict;
        return verdict;
      }
    } else if (Platform.OS === 'ios') {
      const challenge = await fetchChallengeNonce();
      if (!challenge) {
        return { allowed: true, status: 'CHALLENGE_OFFLINE', riskScore: 20, evaluatedAt: now };
      }

      const proof = await requestNativeIosAssertion(challenge).catch(() => null);
      if (!proof) {
        const verdict: IntegrityVerdict = {
          allowed: true,
          status: 'NATIVE_MODULE_UNAVAILABLE',
          riskScore: 60,
          evaluatedAt: now,
        };
        cachedVerdict = verdict;
        return verdict;
      }

      const res = await timedFetch(`${BACKEND_URL}/security/integrity/verify-app-attest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Install-Id': installId,
        },
        body: JSON.stringify({
          challenge,
          bundleId,
          clientInstallId: installId,
          ...proof,
        }),
      }, 10000);

      const json = await res.json().catch(() => ({}));
      const data = json?.data || {};
      if (res.ok || res.status === 403) {
        const verdict: IntegrityVerdict = {
          allowed: res.status === 403 ? false : data.allowed !== false,
          status: data.status || (res.status === 403 ? 'REJECTED' : 'UNKNOWN'),
          riskScore: data.riskScore ?? (res.status === 403 ? 100 : 50),
          evaluatedAt: now,
        };
        cachedVerdict = verdict;
        return verdict;
      }
    }
  } catch (err: any) {
    if (__DEV__) console.warn('[AppIntegrity] Verification network error:', err?.message);
  }

  return {
    allowed: true,
    status: 'VERIFICATION_UNREACHABLE',
    riskScore: 25,
    evaluatedAt: now,
  };
}

export function getCachedIntegrityVerdict(): IntegrityVerdict | null {
  return cachedVerdict;
}
