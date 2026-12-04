import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API } from '@/services/backend/api';
import { useSawari } from '@/context/SawariContext';
import type { Step } from '@/components/profile/ProfileParts';
import { istDayMonth } from '@/utils/sawari';

/**
 * Referral records from GET /auth/my-referrals, turned into the stages the design shows. The server is known
 * to send INVITED / JOINED / REWARDED; the trip stages (booked, ongoing, completed, cancelled) are read when it
 * sends them, under the usual names, so the screens follow the backend as it adds them.
 */
export type RefStage = 'not_joined' | 'registered' | 'booked' | 'ongoing' | 'processing' | 'credited' | 'completed' | 'cancelled';

export type Referral = {
  id: string;
  name: string;
  mobile?: string;
  stage: RefStage;
  amount: number;
  estimatedCommission?: number;
  joinedAt?: string;
  tripDate?: string;
  fromDate?: string;
  toDate?: string;
  route?: string;
  vehicleName?: string;
  isBookedForOther?: boolean;
  eligibleForEarning?: boolean;
  ineligibleReason?: string;
  bookingId?: string;
  bookingCode?: string;
  tripStatus?: string;
};

export type PartnerQR = {
  token: string;
  batchName?: string;
  assignedAt?: string;
  businessName?: string;
};

function stageOf(r: any): RefStage {
  const statusUpper = String(r?.status || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const tripUpper = String(r?.tripStatus || r?.bookingStatus || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const explicitIneligible =
    r?.eligibleForEarning === false ||
    ['INELIGIBLE', 'NOT_ELIGIBLE', 'FRAUDULENT'].includes(statusUpper);

  if (!explicitIneligible) {
    const amount = Number(r?.commissionAmount ?? r?.rewardAmount) || 0;
    if (
      ['REWARDED', 'CREDITED', 'PAID', 'REWARD_CREDITED', 'COMPLETED_REWARDED'].includes(statusUpper) ||
      (amount > 0 && !['PROCESSING', 'BOOKED', 'ONGOING', 'CANCELLED', 'CANCELED', 'INVITED', 'JOINED', 'REGISTERED'].includes(statusUpper))
    ) {
      return 'credited';
    }
  }

  const s = tripUpper || statusUpper;
  if (['CANCELLED', 'CANCELED', 'TRIP_CANCELLED', 'EXPIRED', 'REJECTED', 'NO_SHOW'].includes(s) || ['CANCELLED', 'CANCELED'].includes(statusUpper)) {
    return 'cancelled';
  }
  if (['COMPLETED', 'TRIP_COMPLETED'].includes(s) || ['PROCESSING', 'REWARD_PROCESSING', 'ELIGIBLE', 'PENDING_REWARD', 'COMPLETED'].includes(statusUpper)) {
    return explicitIneligible ? 'completed' : 'processing';
  }
  if (['ONGOING', 'TRIP_ONGOING', 'IN_PROGRESS', 'ACTIVE', 'VEHICLE_HANDOVER', 'HANDED_OVER'].includes(s)) {
    return 'ongoing';
  }
  if (['BOOKED', 'TRIP_BOOKED', 'CONFIRMED', 'UPCOMING'].includes(s)) {
    return 'booked';
  }
  if (['JOINED', 'REGISTERED', 'SIGNED_UP', 'SIGNEDUP', 'ACTIVE_USER'].includes(statusUpper)) {
    return 'registered';
  }
  return r?.isBookedForOther ? 'booked' : 'not_joined';
}

export function normalizeReferral(r: any, i: number): Referral {
  const statusUpper = String(r?.status || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const eligibleForEarning = r?.eligibleForEarning === false || ['INELIGIBLE', 'NOT_ELIGIBLE', 'FRAUDULENT'].includes(statusUpper) ? false : true;
  const rawCommission = Math.max(0, Number(r?.commissionAmount ?? r?.rewardAmount ?? r?.estimatedCommission) || 0);

  return {
    id: String(r?.id || r?._id || r?.mobileNumber || i),
    name: String(r?.referredName || r?.name || 'Your friend').trim() || 'Your friend',
    mobile: r?.mobileNumber,
    stage: stageOf(r),
    amount: eligibleForEarning ? rawCommission : 0,
    estimatedCommission: eligibleForEarning ? Math.max(0, Number(r?.estimatedCommission ?? rawCommission) || 0) : 0,
    joinedAt: r?.joinedAt || r?.registeredAt || (r?.status && String(r.status).toUpperCase() !== 'INVITED' ? r?.signupAt : undefined),
    tripDate: r?.tripDate || r?.bookingDate || r?.completedAt || r?.tripCompletedAt || r?.fromDate,
    fromDate: r?.fromDate,
    toDate: r?.toDate,
    route: typeof r?.route === 'string' && r.route.trim() ? r.route.trim() : undefined,
    vehicleName: typeof r?.vehicleName === 'string' && r.vehicleName.trim() ? r.vehicleName.trim() : undefined,
    isBookedForOther: Boolean(r?.isBookedForOther),
    eligibleForEarning,
    ineligibleReason: typeof r?.ineligibleReason === 'string' && r.ineligibleReason.trim() ? r.ineligibleReason.trim() : undefined,
    bookingId: r?.bookingId ? String(r.bookingId) : undefined,
    bookingCode: r?.bookingCode ? String(r.bookingCode) : undefined,
    tripStatus: r?.tripStatus ? String(r.tripStatus) : undefined,
  };
}

/**
 * The customer's referrals (shared by My Referrals and Referral Reward, so the detail opens instantly).
 * The last list is kept on the phone: the screen draws it at once and the fresh one replaces it when it arrives,
 * so opening My Referrals never starts from a loading skeleton after the first time.
 */
export function useReferrals() {
  const { customer, isAuthenticated } = useSawari();
  const qc = useQueryClient();
  const key = ['referrals', customer?.id];
  const storeKey = `@referrals_${customer?.id}`;

  useEffect(() => {
    if (!customer?.id) return;
    AsyncStorage.getItem(storeKey).then((saved) => {
      if (saved && !qc.getQueryData(key)) qc.setQueryData(key, JSON.parse(saved), { updatedAt: 0 });
    }).catch(() => {});
  }, [customer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return useQuery({
    queryKey: key,
    queryFn: async () => {
      const rawList = await API.getReferrals(customer.id);
      const list = ((rawList as any[]) || []).map(normalizeReferral) as Referral[];
      if (rawList && Array.isArray((rawList as any).assignedQRs)) {
        (list as any).assignedQRs = (rawList as any).assignedQRs;
      }
      AsyncStorage.setItem(storeKey, JSON.stringify(list)).catch(() => {});
      return list;
    },
    enabled: isAuthenticated === true && !!customer?.id,
    staleTime: 5 * 1000,
    refetchInterval: 8 * 1000, // Live real-time updates for referral stages and reward credits
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/**
 * QR stickers assigned to the partner by operations executives. Kept on the phone like the referrals,
 * so Refer & Earn shows the partner QR at once and the fresh list replaces it when it arrives.
 */
export function usePartnerQRs(live = false) {
  const { customer, isAuthenticated } = useSawari();
  const qc = useQueryClient();
  const [focused, setFocused] = useState(false);
  // QRs are assigned from the Operation dashboard, which can't tell this app, so the screens showing them
  // re-check on open and every 15s while open (paused in background by focusManager).
  useFocusEffect(useCallback(() => {
    if (!live) return;
    setFocused(true);
    qc.invalidateQueries({ queryKey: ['partner-qrs', customer?.id] });
    return () => setFocused(false);
  }, [live, customer?.id])); // eslint-disable-line react-hooks/exhaustive-deps
  const key = ['partner-qrs', customer?.id];
  const storeKey = `@partner_qrs_${customer?.id}`;

  useEffect(() => {
    if (!customer?.id) return;
    AsyncStorage.getItem(storeKey).then((saved) => {
      if (saved && !qc.getQueryData(key)) qc.setQueryData(key, JSON.parse(saved), { updatedAt: 0 });
    }).catch(() => {});
  }, [customer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return useQuery({
    queryKey: key,
    queryFn: async () => {
      const qrs = ((await API.getPartnerQRs()) || []) as PartnerQR[];
      AsyncStorage.setItem(storeKey, JSON.stringify(qrs)).catch(() => {});
      return qrs;
    },
    enabled: isAuthenticated === true && !!customer?.id,
    staleTime: 5 * 1000,
    refetchInterval: live && focused ? 8 * 1000 : 12 * 1000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/** Starts loading the referrals in the background (Profile calls it), so My Referrals opens already filled. */
export function usePrefetchReferrals() {
  useReferrals();
  usePartnerQRs();
}

const ORDER: RefStage[] = ['registered', 'booked', 'ongoing', 'processing', 'credited'];
const BFO_ORDER: RefStage[] = ['booked', 'ongoing', 'processing', 'credited'];

export function ineligibleReasonLabel(reason?: string): string {
  switch (reason) {
    case 'existing_customer':
      return 'Existing MySawari customer';
    case 'existing_customer_prior_bookings':
      return 'Prior MySawari booking found';
    case 'direct_enquiry_before_referral':
      return 'Enquired directly before booking';
    case 'already_referred':
      return 'Already referred by someone else';
    case 'already_rewarded':
    case 'subsequent_booking':
    case 'prior_booking':
      return 'First-trip reward already claimed';
    case 'same_device':
      return 'Same device restriction applies';
    case 'program_disabled':
      return 'Referral reward inactive';
    default:
      return 'Does not qualify for referral reward';
  }
}

/** Design "Referral Status" timeline for one referral or Book-for-Someone-Else trip. */
export function referralSteps(ref: Referral): Step[] {
  const reward = ref.amount > 0 ? `₹${ref.amount.toLocaleString('en-IN')} has been credited to your Wallet (withdrawable to bank account).` : 'Your commission has been credited to your Wallet (withdrawable to bank account).';

  if (ref.isBookedForOther) {
    if (ref.eligibleForEarning === false) {
      if (ref.stage === 'cancelled') {
        return [
          { title: 'Trip booked', sub: 'Booked for someone else (not eligible for earning).', state: 'done' },
          { title: 'Trip Cancelled', sub: 'This trip was cancelled.', state: 'error' },
        ];
      }
      const started = ref.stage === 'ongoing' || ref.stage === 'completed';
      const done = ref.stage === 'completed';
      return [
        { title: 'Trip booked', sub: 'Booked for someone else (not eligible for earning).', state: 'done' },
        { title: 'Trip ongoing', sub: 'The vehicle has been handed over and the trip is underway.', state: started ? 'done' : 'todo' },
        { title: 'Trip completed', sub: `The trip has been completed. ${ineligibleReasonLabel(ref.ineligibleReason)}.`, state: done ? 'done' : 'todo' },
      ];
    }

    if (ref.stage === 'cancelled') {
      return [
        { title: 'Trip booked', sub: 'Booked for someone else. Your reward unlocks after trip completion.', state: 'done' },
        { title: 'Trip Cancelled', sub: 'This trip was cancelled, so no reward was earned for it.', state: 'error' },
      ];
    }

    const reachedBfo = BFO_ORDER.indexOf(ref.stage);
    return [
      { title: 'Trip booked', sub: 'Booked for someone else. Your reward unlocks after trip completion.', state: reachedBfo >= 0 ? 'done' : 'todo' },
      { title: 'Trip ongoing', sub: 'The trip is underway. Your reward unlocks once the trip is completed.', state: reachedBfo >= 1 ? 'done' : 'todo' },
      { title: 'Reward processing', sub: 'Trip completed! Your reward will be credited within 1–2 working days.', state: reachedBfo >= 2 ? 'done' : 'todo' },
      { title: 'Reward credited', sub: reward, state: reachedBfo >= 3 ? 'success' : 'todo' },
    ];
  }

  if (ref.eligibleForEarning === false) {
    const tripReached = ref.stage === 'completed' ? 2 : ref.stage === 'ongoing' ? 2 : ref.stage === 'booked' ? 1 : 0;
    const steps: Step[] = [
      { title: 'Registered', sub: 'Your friend joined MySawari.', state: 'done' },
      { title: 'Trip booked', sub: 'Your friend booked a trip.', state: tripReached >= 1 ? 'done' : 'todo' },
      { title: 'Trip ongoing', sub: 'Trip progress.', state: tripReached >= 2 ? 'done' : 'todo' },
      { title: 'Not eligible', sub: ineligibleReasonLabel(ref.ineligibleReason), state: 'error' },
    ];
    return steps;
  }

  const reached = ref.stage === 'not_joined' ? -1 : ref.stage === 'cancelled' ? 1 : ORDER.indexOf(ref.stage);
  const base: Step[] = [
    { title: 'Registered', sub: 'Your friend joined MySawari. Their reward unlocks after they complete their first eligible trip.', state: reached >= 0 ? 'done' : 'todo' },
    { title: 'Trip booked', sub: 'Your friend has booked a trip. Your reward is pending trip completion.', state: reached >= 1 ? 'done' : 'todo' },
  ];
  if (ref.stage === 'cancelled') {
    return [...base, { title: 'Trip Cancelled', sub: "Your friend's trip was cancelled, so no reward was earned for it.", state: 'error' }];
  }
  return [
    ...base,
    { title: 'Trip ongoing', sub: "Your friend's trip is underway. Your reward unlocks once the trip is completed.", state: reached >= 2 ? 'done' : 'todo' },
    { title: 'Reward processing', sub: 'Trip completed! Your reward will be credited within 1–2 working days.', state: reached >= 3 ? 'done' : 'todo' },
    { title: 'Reward credited', sub: reward, state: reached >= 4 ? 'success' : 'todo' },
  ];
}

/** One-line status under a referral (list) and above the timeline (detail). */
export function referralNote(ref: Referral): { text: string; tone: 'green' | 'muted' } | null {
  if (ref.eligibleForEarning === false) {
    if (ref.stage === 'cancelled') return { text: 'Trip cancelled · Not eligible for earning', tone: 'muted' };
    return { text: `Not eligible for earning · ${ineligibleReasonLabel(ref.ineligibleReason)}`, tone: 'muted' };
  }
  switch (ref.stage) {
    case 'processing': return { text: 'Reward arriving in 1–2 working days', tone: 'green' };
    case 'credited': return { text: ref.amount > 0 ? `₹${ref.amount.toLocaleString('en-IN')} in Wallet (withdrawable)` : 'Credited to Wallet', tone: 'green' };
    case 'registered': return { text: "Hasn't booked a trip yet.", tone: 'muted' };
    case 'booked':
    case 'ongoing': return { text: 'Reward unlocks after trip completion.', tone: 'muted' };
    case 'completed': return { text: 'Trip completed', tone: 'muted' };
    case 'cancelled': return { text: 'No reward earned · Trip cancelled', tone: 'muted' };
    default: return null;
  }
}

/** Trip line in the reward card: "Trip completed • 16 Oct". */
export function tripLine(ref: Referral): string {
  const label = {
    not_joined: 'Not joined yet', registered: 'Trip Pending', booked: 'Trip Booked', ongoing: 'Trip Ongoing',
    processing: 'Trip completed', credited: 'Trip completed', completed: 'Trip completed', cancelled: 'Trip Cancelled',
  }[ref.stage];
  const d = ref.tripDate ? new Date(ref.tripDate) : null;
  return d && !isNaN(d.getTime()) && !['not_joined', 'registered'].includes(ref.stage)
    ? `${label}  •  ${istDayMonth(d)}`
    : label;
}