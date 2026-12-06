import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookingPageSkeleton } from '@/components/loading/ScreenSkeletons';
import { ChoiceSheet } from '@/components/booking/ChoiceSheet';
import { Reveal } from '@/components/common/Reveal';
import { safeBack } from '@/utils/navigation';
import { BlurHost, BottomBlur } from '@/components/common/BottomBlur';
import { BlurTargetView } from 'expo-blur';
import { BlurTargetProvider } from '@/components/common/BlurTargetContext';
import { Alert, LayoutAnimation, Pressable, ScrollView, StyleSheet, Text, TextInput, View, KeyboardAvoidingView, Platform } from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '@/utils/haptics';
import { Image } from 'expo-image';
import { useTrackTripProgress } from '@/hooks/useTrackTripProgress';
import { useSawari, useQuote } from '@/context/SawariContext';
import { checkCarAvailability } from '@/utils/sawari';
import { LoadingImage } from '@/components/common/LoadingImage';
import { API } from '@/services/backend/api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { couponsQueryOptions } from '@/services/api/offers';
import { ActivityAPI } from '@/services/api/activity';
import { useVehicles, useLiveCar, VEHICLES_KEY } from '@/hooks/useVehicles';
import { calculateCouponDiscount, formatCurrency, isCouponApplicableToVehicle, MYSAWARI_HUB_NAME, type Coupon } from '@/services/backend/pricingEngine';
import { useDetailsPalette } from '@/components/vehicle/details/detailsPalette';
import { useTripPrice } from '@/components/vehicle/details/useTripPrice';
import { getAutoApplyCash } from '@/utils/cashPreference';
import { StickyBookingBar } from '@/components/vehicle/details/StickyBookingBar';
import { MembershipSavedPopup, MembershipCelebration } from '@/components/vehicle/details/MembershipSavedPopup';
import { DesignToggle } from '@/components/profile/ProfileParts';
import { CouponNotApplicableModal } from '@/components/common/CouponNotApplicableModal';
import { LoginBottomSheet } from '@/components';
import { BookForOtherModal } from '@/components/referral/BookForOtherModal';

/**
 * "Payment Option" (Figma): opened by Book Now on the car page. Review the car and trip, choose pickup /
 * return, apply a coupon, use SawariCash, see membership savings, then "Pay ₹500 & Book" goes straight to
 * the secure payment (payment-processing: vehicle hold → Razorpay → booking), as "Continue to payment" did.
 * Every price is the shared pricing quote, the same one the server re-checks when the booking is saved.
 */

const FONT = { regular: 'PlusJakartaSans_400Regular', medium: 'PlusJakartaSans_500Medium', semibold: 'PlusJakartaSans_600SemiBold', bold: 'PlusJakartaSans_700Bold' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Same plans as the Membership page (rate, per-trip cap and annual cap as the server applies them).
const PLANS = [
  { key: 'starter', name: 'Starter', price: 999, pct: 0.05, pctLabel: '5%', perTripCap: 499, annual: '10K', icon: require('@/assets/images/plan_starter.png'), iconSize: 16 },
  { key: 'plus', name: 'Plus', price: 1999, pct: 0.10, pctLabel: '10%', perTripCap: 799, annual: '15K', icon: require('@/assets/images/plan_plus.png'), iconSize: 17 },
  { key: 'pro', name: 'Pro', price: 2999, pct: 0.125, pctLabel: '12.5%', perTripCap: 999, annual: '20K', icon: require('@/assets/images/plan_pro.png'), iconSize: 16 },
] as const;

/** "10 Aug" + "12:00 PM" → "Thu, 10 Aug '26, 12:00PM" (a month already behind us belongs to next year). */
function longWhen(label?: string, time?: string) {
  const [d, m] = (label || '').trim().split(' ');
  const mi = MONTHS.indexOf((m || '').slice(0, 3));
  if (!d || mi < 0) return label || '';
  const now = new Date();
  const year = now.getFullYear() + (mi < now.getMonth() ? 1 : 0);
  const date = new Date(year, mi, parseInt(d, 10));
  const t = (time || '').replace(/^0/, '').replace(' ', '');
  return `${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[mi]} '${String(year).slice(2)}${t ? `, ${t}` : ''}`;
}
/** "10 Aug", "10:00 AM" → "Fri, 10:00 AM". */
function dayAndTime(label?: string, time?: string) {
  const full = longWhen(label, '');
  const day = full.split(',')[0];
  return [day, (time || '').replace(/^0/, '')].filter(Boolean).join(', ');
}

export default function BookingScreen() {
  const blurTarget = useRef<View | null>(null);
  useTrackTripProgress('booking'); // Recent searches resume this trip on this page
  const p = useDetailsPalette();
  const router = useRouter();
  const params = useLocalSearchParams<{
    couponCode?: string;
    isOvernight?: string;
    lockDates?: string;
    isFixedDates?: string;
    isTopDeal?: string;
    offerId?: string;
    dealPrice?: string;
    hourlyPrice?: string;
    rentalHours?: string;
  }>();
  const isDatesLocked = params.isFixedDates === 'true' || params.lockDates === 'true' || params.isTopDeal === 'true' || !!params.offerId;
  const insets = useSafeAreaInsets();
  const {
    mode, setMode, selectedCar, selectCar, pickup, dropoff, returnAddress, isDeliveryRequested, setIsDeliveryRequested,
    deliveryMode, setDeliveryMode, dateRange, pickupTime, returnTime, customer, isAuthenticated,
    applyCoupon, appliedCouponCode, isDealCoupon, sawariCash, sawariCashToApply, applySawariCash, membership,
    planToBuy, setPlanToBuy, bookForOther, setBookForOther,
  } = useSawari();
  const [showBookOtherModal, setShowBookOtherModal] = useState(false);
  const { pricingQuote, isQuoteLoading, refreshQuote } = useQuote();
  // Skeleton for a moment on open (and while the first price is being fetched), then the page fades in.
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOpened(true), 450);
    return () => clearTimeout(t);
  }, []);
  const [celebrate, setCelebrate] = useState<{ name: string; price: number; save: number; pctLabel: string } | null>(null);
  const price = useTripPrice(!!dateRange && !dateRange.includes('Select'));

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Profile → "SawariCash" switched on: start this checkout with the cash applied (once; the switch
  // below still turns it off for this trip).
  const cashPrefDone = React.useRef(false);
  useEffect(() => {
    if (cashPrefDone.current || !isAuthenticated || sawariCash <= 0) return;
    cashPrefDone.current = true;
    getAutoApplyCash(customer?.id).then((on) => { if (on && sawariCashToApply === 0) applySawariCash(sawariCash); });
  }, [isAuthenticated, sawariCash]); // eslint-disable-line react-hooks/exhaustive-deps
  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState<string | null>(null);
  const [notApplicableModal, setNotApplicableModal] = useState<{ code: string; reason: string } | null>(null);
  const { data: coupons = [] } = useQuery(couponsQueryOptions);

  const currentVehicleId = selectedCar?.id || (selectedCar as any)?._id;
  const currentVehicleCategory = selectedCar?.category || (selectedCar as any)?.segment;

  // Only show live (non-expired) coupons applicable to THIS specific car (never show Car A's coupon on Car B)
  const eligibleCoupons = React.useMemo(() => {
    const now = Date.now();
    return coupons.filter(
      (c) =>
        (!c.expiryDate || new Date(c.expiryDate).getTime() > now) &&
        isCouponApplicableToVehicle(c, currentVehicleId, currentVehicleCategory)
    );
  }, [coupons, currentVehicleId, currentVehicleCategory]);

  // Only carry explicit Flash Sale / Top Deal claim tokens; NEVER auto-apply standard coupons — let the customer apply them.
  const autoCouponAttempted = useRef(false);
  useEffect(() => {
    const codeParam = params.couponCode ? String(params.couponCode).trim().toUpperCase() : null;
    if (codeParam && !autoCouponAttempted.current) {
      autoCouponAttempted.current = true;
      const isDealToken = /^TOPDEAL-|^CLM_|^EXCL_/i.test(codeParam) || params.isTopDeal === 'true' || Boolean(params.offerId);
      if (isDealToken) {
        setCouponInput(codeParam);
        applyCoupon(codeParam, true);
      }
    }
  }, [params.couponCode]);

  // If a previously applied coupon is restricted to a DIFFERENT vehicle than the current selectedCar, clear it automatically.
  useEffect(() => {
    if (!appliedCouponCode || !currentVehicleId || coupons.length === 0) return;
    if (isDealCoupon || /^TOPDEAL-|^CLM_|^EXCL_/i.test(appliedCouponCode)) return;
    const match = coupons.find((c) => String(c.code).toUpperCase() === appliedCouponCode.toUpperCase());
    if (match && !isCouponApplicableToVehicle(match, currentVehicleId, currentVehicleCategory)) {
      applyCoupon(null);
    }
  }, [appliedCouponCode, isDealCoupon, currentVehicleId, currentVehicleCategory, coupons, applyCoupon]);
  // The plans are shown open for a non-member (to offer them) and when one was already picked on car details;
  // a member's row stays folded until tapped.
  const [showPlans, setShowPlans] = useState(() => !!planToBuy || !(membership?.plan && (!membership.expiresAt || new Date(membership.expiresAt) > new Date())));

  useEffect(() => {
    ActivityAPI.logActivity('initiate_checkout', 'BookingScreen', { carId: selectedCar?.id });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Pre-create Razorpay order in background as soon as payable amount is known.
  // This allows opening Razorpay checkout in sub-milliseconds when user taps Pay & Book.
  useEffect(() => {
    if (isAuthenticated && pricingQuote?.onlinePayableNow && pricingQuote.onlinePayableNow > 0) {
      API.prefetchRazorpayOrder(pricingQuote.onlinePayableNow);
    }
  }, [isAuthenticated, pricingQuote?.onlinePayableNow]);

  useEffect(() => {
    // A plausible full number, settled briefly, so a lead isn't sent per keystroke.
    // Skip lead tracking while booking for someone else so the friend isn't nudged prematurely.
    if (!selectedCar || bookForOther || !/^\d{10}$/.test(customer?.mobile || '')) return;
    const timer = setTimeout(() => {
      API.trackLead({ mobileNumber: customer.mobile, customerName: customer.name, vehicleId: selectedCar.id, vehicleName: selectedCar.name, lastPageVisited: 'checkout' });
    }, 600);
    return () => clearTimeout(timer);
  }, [customer?.mobile, selectedCar?.id, bookForOther]); // eslint-disable-line react-hooks/exhaustive-deps

  // A pickup/drop address is only needed when that service is chosen; picking up at the hub needs none.
  const deliverPickup = isDeliveryRequested && (deliveryMode === 'delivery' || deliveryMode === 'both');
  const collectReturn = isDeliveryRequested && (deliveryMode === 'return' || deliveryMode === 'both');
  const isMissingPickup = deliverPickup && !pickup?.name;
  const isMissingDrop = collectReturn && !returnAddress?.name;
  const isMissingDates = !dateRange || dateRange.includes('Select');

  const [startStr, endStr] = (dateRange || '').split(' – ');
  // Checked against the live fleet, not the copy saved when the car was tapped.
  const { data: liveVehicles } = useVehicles();
  const liveCar = useLiveCar(liveVehicles?.find((v) => v.id === selectedCar?.id) || selectedCar);
  // Keep selectedCar.perDay in sync with live server price so stale disk-cached prices never cause a hold mismatch.
  useEffect(() => {
    if (
      liveCar &&
      selectedCar &&
      String(liveCar.id) === String(selectedCar.id) &&
      Number(liveCar.perDay) > 0 &&
      Number(liveCar.perDay) !== Number(selectedCar.perDay)
    ) {
      selectCar({ ...selectedCar, perDay: liveCar.perDay, price: liveCar.price });
    }
  }, [liveCar?.id, liveCar?.perDay, liveCar?.price, selectedCar, selectCar]);
  const isVehicleAvailable = !liveCar ? false : isMissingDates ? true : checkCarAvailability(liveCar, startStr, endStr, pickupTime, returnTime);

  // Detect if another customer holds an active 2-minute checkout lock on this car so we can show a live countdown
  const activeOtherHoldUntilMs = React.useMemo(() => {
    const ranges: any[] = (liveCar as any)?.bookedRanges || [];
    const nowMs = Date.now();
    let maxHoldMs = 0;
    for (const r of ranges) {
      if (r?.status === 'hold' && r?.holdExpiresAt) {
        const ms = new Date(r.holdExpiresAt).getTime();
        if (ms > nowMs && ms > maxHoldMs) maxHoldMs = ms;
      }
    }
    return maxHoldMs > nowMs ? maxHoldMs : null;
  }, [liveCar]);

  const [otherHoldSecLeft, setOtherHoldSecLeft] = useState(0);
  useEffect(() => {
    if (!activeOtherHoldUntilMs) { setOtherHoldSecLeft(0); return; }
    const update = () => {
      const sec = Math.max(0, Math.ceil((activeOtherHoldUntilMs - Date.now()) / 1000));
      setOtherHoldSecLeft(sec);
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [activeOtherHoldUntilMs]);

  // Checkout window shown on this page: counts 2:00 down from when the page opens. At 00:00 the price and the car's
  // availability are fetched fresh from the server and a new 2:00 starts. The server's own car lock starts on Pay.
  const queryClient = useQueryClient();
  const [pageSecLeft, setPageSecLeft] = useState(120);
  const windowEndsAt = useRef(Date.now() + 120 * 1000);
  useEffect(() => {
    const id = setInterval(() => {
      const sec = Math.max(0, Math.ceil((windowEndsAt.current - Date.now()) / 1000));
      if (sec === 0) {
        windowEndsAt.current = Date.now() + 120 * 1000;
        setPageSecLeft(120);
        refreshQuote().catch(() => {});
        queryClient.invalidateQueries({ queryKey: VEHICLES_KEY });
        return;
      }
      setPageSecLeft(sec);
    }, 1000);
    return () => clearInterval(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  /** Pickup at the hub or delivered; return at the hub or collected — kept in the context's delivery mode. */
  const setService = (pick: boolean, ret: boolean) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    if (!pick && !ret) { setIsDeliveryRequested(false); return; }
    setIsDeliveryRequested(true);
    setDeliveryMode(pick && ret ? 'both' : pick ? 'delivery' : 'return');
  };
  // Pickup / drop-off choice in the app's own bottom sheet (was the phone's plain system alert).
  const [placeSheet, setPlaceSheet] = useState<'pickup' | 'return' | null>(null);
  const choosePickup = () => { Haptics.selectionAsync(); setPlaceSheet('pickup'); };
  const chooseReturn = () => { Haptics.selectionAsync(); setPlaceSheet('return'); };
  const chooseDriver = () => {
    Haptics.selectionAsync();
    Alert.alert('Driving option', undefined, [
      { text: 'Self Drive', onPress: () => setMode('Self Drive') },
      { text: 'With Driver (₹1,400/day)', onPress: () => setMode('With Driver') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  // Validate live against the server (enforces specific-customer targeting, First-N slots, new-customer, and private codes).
  const handleApplyCoupon = async (raw: string) => {
    const code = raw.trim().toUpperCase();
    if (!code) return;
    Haptics.selectionAsync();
    setCouponError(null);
    const vehicleId = selectedCar?.id || (selectedCar as any)?._id;
    const rentalAmt = pricingQuote?.rentalAmount ?? 0;

    const serverCheck = await API.validateCoupon(code, rentalAmt, vehicleId, pricingQuote?.rentalDays || 1);
    if (!serverCheck.offline) {
      if (!serverCheck.valid || serverCheck.discount <= 0) {
        const reason = serverCheck.reason || `${code} isn't valid for this booking.`;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setCouponError(reason);
        setNotApplicableModal({ code, reason });
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCouponInput(code);
      applyCoupon(code);
      return;
    }

    // Offline fallback: never allow unverified restricted or unknown coupons without server confirmation
    const freshList = await API.getCoupons().catch(() => []);
    const matched = freshList.find((c) => String(c.code).toUpperCase() === code);
    const requiresServerVerification =
      !matched ||
      (matched.customerEligibility && matched.customerEligibility !== 'all') ||
      (typeof matched.firstNCustomers === 'number' && matched.firstNCustomers > 0);
    if (requiresServerVerification) {
      const reason = `Please connect to the internet to verify eligibility for ${code}.`;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setCouponError(reason);
      setNotApplicableModal({ code, reason });
      return;
    }
    if (pricingQuote && calculateCouponDiscount(pricingQuote.rentalAmount, pricingQuote.driverCharge, code, {
      vehicleId,
      vehicleCategory: selectedCar?.category || (selectedCar as any)?.segment,
    }) <= 0) {
      let reason = `${code} isn't valid for this booking.`;
      if (matched.expiryDate && new Date(matched.expiryDate).getTime() <= Date.now()) {
        reason = `${code} has expired.`;
      } else if (!isCouponApplicableToVehicle(matched, vehicleId, currentVehicleCategory)) {
        reason = `${code} is only valid for selected vehicles and cannot be applied to this car.`;
      } else if (matched.minimumBooking > 0 && pricingQuote.rentalAmount < matched.minimumBooking) {
        reason = `Minimum booking of ₹${matched.minimumBooking.toLocaleString('en-IN')} required for ${code}.`;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setCouponError(reason);
      setNotApplicableModal({ code, reason });
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCouponInput(code);
    applyCoupon(code);
  };
  const removeCoupon = () => { applyCoupon(null); setCouponInput(''); setCouponError(null); };

  const isMember = !!membership?.plan && (!membership.expiresAt || new Date(membership.expiresAt) > new Date());
  // The base of every membership discount: the vehicle rent alone (what the quote applies the plan's % to).
  const tripRent = pricingQuote?.rentalAmount || 0;

  // "Pay & Book" never does nothing silently: a guest gets the login sheet, and a price still loading is
  // waited for (the payment opens by itself once it arrives).
  const [showLogin, setShowLogin] = useState(false);
  const [waitingForPrice, setWaitingForPrice] = useState(false);

  // Booking requires an authenticated session
  useFocusEffect(
    useCallback(() => {
      if (isAuthenticated === false) {
        setShowLogin(true);
      }
    }, [isAuthenticated])
  );

  useEffect(() => {
    if (!waitingForPrice || isQuoteLoading || !pricingQuote) return;
    setWaitingForPrice(false);
    payAndBook();
  }, [waitingForPrice, isQuoteLoading, pricingQuote]); // eslint-disable-line react-hooks/exhaustive-deps

  const payAndBook = () => {
    if (isMissingDates || isMissingPickup || isMissingDrop) {
      Alert.alert('Missing Details', isMissingDates
        ? 'Please select your travel dates before continuing.'
        : 'Please choose the address for delivery / collection, or pick up and return at the hub.');
      return;
    }
    if (!isVehicleAvailable) {
      Alert.alert('Not Available', 'Sorry, this vehicle is no longer available for your selected dates. Please change your dates.');
      return;
    }
    if (isAuthenticated !== true) { setShowLogin(true); return; }
    // "+91 98765 43210" or "919876543210" is a valid number too: only the last 10 digits matter.
    const mobile10 = String(customer.mobile || '').replace(/\D/g, '').slice(-10);
    if (!String(customer.name || '').trim() || mobile10.length !== 10) {
      Alert.alert('Complete your profile', 'Add your name and mobile number so we can confirm the booking.', [
        { text: 'Edit profile', onPress: () => router.push('/edit-profile') },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    if (bookForOther) {
      const otherName = String(bookForOther.name || '').trim();
      const otherMobile = String(bookForOther.mobile || '').replace(/\D/g, '').slice(-10);
      if (otherName.length < 2 || !/^[6-9]\d{9}$/.test(otherMobile)) {
        setShowBookOtherModal(true);
        return;
      }
      if (otherMobile === mobile10) {
        Alert.alert('Check Customer Number', "You entered your own mobile number. Please update the customer's number or book directly for yourself.", [
          { text: 'Edit Details', onPress: () => setShowBookOtherModal(true) },
          { text: 'Book for Myself', onPress: () => setBookForOther(null) },
        ]);
        return;
      }
    }
    if (!pricingQuote || isQuoteLoading) {
      // Price still being worked out: wait for it, then continue to payment automatically.
      setWaitingForPrice(true);
      if (!isQuoteLoading) refreshQuote().catch(() => {
        setWaitingForPrice(false);
        Alert.alert("Couldn't get the price", 'Please check your connection and try again.');
      });
      return;
    }
    setIsSubmitting(true);
    // Preload order in background so the opening payment page opens Razorpay in milliseconds
    if (pricingQuote.onlinePayableNow && pricingQuote.onlinePayableNow > 0) {
      API.prefetchRazorpayOrder(pricingQuote.onlinePayableNow);
    }
    ActivityAPI.logActivity('payment_started', 'BookingScreen', { amount: pricingQuote.onlinePayableNow });
    router.push('/payment-processing');
    setTimeout(() => setIsSubmitting(false), 1000);
  };

  if (!selectedCar) {
    return (
      <View style={[styles.screen, { backgroundColor: p.page, alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
        <Text style={{ color: p.fg, fontFamily: FONT.semibold, fontSize: 16, textAlign: 'center' }}>No vehicle selected</Text>
        <Text style={{ color: p.sub, fontFamily: FONT.regular, fontSize: 13, textAlign: 'center', marginTop: 6 }}>
          Please choose a car or bike to continue checkout.
        </Text>
        <Pressable onPress={() => router.replace('/')} style={{ marginTop: 18, backgroundColor: '#111A2B', paddingHorizontal: 22, paddingVertical: 12, borderRadius: 12 }}>
          <Text style={{ color: '#FFFFFF', fontFamily: FONT.semibold, fontSize: 14 }}>Browse Vehicles</Text>
        </Pressable>
      </View>
    );
  }

  const ready = price.state === 'ready' ? price : null;
  const days = ready?.days ?? pricingQuote?.rentalDays ?? 1;
  const name = selectedCar?.name || 'Vehicle'; // same name as the car details page
  const year = selectedCar?.modelYear || selectedCar?.registrationYear;
  const title = year && !String(name).includes(String(year)) ? `${name} ${year}` : name;
  const meta = [selectedCar?.transmission, selectedCar?.fuel, selectedCar?.type === 'Bike' ? null : (/seat/i.test(String(selectedCar?.seats)) ? selectedCar?.seats : selectedCar?.seats ? `${selectedCar.seats} seats` : null)].filter(Boolean) as string[];
  const pickupWhere = deliverPickup ? (pickup?.name || 'Choose delivery address') : MYSAWARI_HUB_NAME;
  const returnWhere = collectReturn ? (returnAddress?.name || 'Choose collection address') : MYSAWARI_HUB_NAME;
  const payable = ready?.payableNow ?? pricingQuote?.onlinePayableNow ?? 500;

  const showPageSkeleton = !opened || (!isMissingDates && !pricingQuote && isQuoteLoading);

  return (
    <BlurTargetProvider target={blurTarget}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <BlurHost style={[styles.screen, { backgroundColor: p.page }]}>
          <BlurTargetView ref={blurTarget} style={{ flex: 1 }}>
            {/* Header: fixed above the scroll, so page content never runs under the status bar. */}
            <View style={[styles.header, styles.fixedHeader, { paddingTop: insets.top + 8, backgroundColor: p.page }]}>
              <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => safeBack(router)} hitSlop={8} style={[styles.circle, { backgroundColor: p.iconBg }]}>
                <Feather name="chevron-left" size={18} color={p.sub} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={[styles.headerTitle, { color: p.fg }]}>Payment Option</Text>
                <Text style={[styles.headerSub, { color: p.sub }]}>Secure & encrypted payment</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Booking policies" onPress={() => router.push('/terms')} hitSlop={8} style={[styles.circle, { backgroundColor: p.iconBg }]}>
                <Feather name="info" size={16} color={p.sub} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingTop: 2, paddingBottom: 260 + insets.bottom }]}>
              {/* Live 2-min lock status / anti-double-booking notice */}
              {/* Checkout lock timer, always visible, time only. Another customer is paying → their server lock counting
                  down (to holdExpiresAt). Otherwise the full 02:00 your own lock gets when you tap Pay; the server starts it
                  then, and the payment screen counts it down. */}
              {(() => {
                const otherHold = !isVehicleAvailable && otherHoldSecLeft > 0;
                const sec = otherHold ? otherHoldSecLeft : pageSecLeft;
                return (
                  <View
                    accessible
                    accessibilityRole="timer"
                    accessibilityLabel={`${Math.floor(sec / 60)} minutes ${sec % 60} seconds`}
                    style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', gap: 6, backgroundColor: otherHold ? '#FEF3C7' : p.iconBg, borderColor: otherHold ? '#F59E0B' : 'transparent', borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 6, marginBottom: 14 }}
                  >
                    <Feather name={otherHold ? 'clock' : 'lock'} size={14} color={otherHold ? '#B45309' : '#10B981'} />
                    <Text style={{ color: otherHold ? '#92400E' : p.fg, fontFamily: FONT.bold, fontSize: 14, fontVariant: ['tabular-nums'] }}>{mmss(sec)}</Text>
                  </View>
                );
              })()}

              {showPageSkeleton ? <BookingPageSkeleton /> : (<Reveal>
              {/* Car */}
              <View style={[styles.carCard, { borderColor: '#EAECF1' }]}>
                <View style={[styles.carImage, { backgroundColor: p.iconBg }]}>
                  <LoadingImage source={selectedCar.image} fallbackSource={selectedCar.fallbackImage} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      {!!selectedCar.manufacturer && <Text style={[styles.brand, { color: p.muted }]}>{selectedCar.manufacturer}</Text>}
                      <Text style={[styles.carName, { color: p.fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{title}</Text>
                    </View>
                    {!!selectedCar.rating && (
                      <View style={[styles.rating, { backgroundColor: p.navy }]}>
                        <Text style={styles.ratingText}>{Number(selectedCar.rating).toFixed(1)}</Text>
                        <Ionicons name="star" size={12} color={p.star} />
                      </View>
                    )}
                  </View>
                  <Text style={[styles.carMeta, { color: p.muted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{meta.join('  •  ')}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={`${mode}, change driving option`} onPress={chooseDriver} disabled={selectedCar.type === 'Bike'} hitSlop={6}>
                    <Text style={[styles.carMeta, { color: p.muted }]}>{mode}  •  {days} day{days === 1 ? '' : 's'}</Text>
                  </Pressable>
                  {ready && (
                    <View style={styles.priceRow}>
                      <Text style={[styles.carPrice, { color: p.fg }]}>{formatCurrency(ready.total)}</Text>
                      {Math.round(ready.original) > Math.round(ready.total) && <Text style={[styles.carStrike, { color: p.muted }]}>{formatCurrency(ready.original)}</Text>}
                    </View>
                  )}
                </View>
              </View>

              {!!bookForOther && (
                <View style={[styles.bookOtherBanner, { backgroundColor: p.purpleBg, borderColor: p.purpleBorder }]}>
                  <View style={[styles.bookOtherIcon, { backgroundColor: p.navy }]}>
                    <Feather name="user-plus" size={16} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.bookOtherTitle, { color: p.fg }]} numberOfLines={1}>
                      Booking for {bookForOther.name}
                    </Text>
                    <Text style={[styles.bookOtherSub, { color: p.sub }]} numberOfLines={2}>
                      +91 {bookForOther.mobile}
                    </Text>
                  </View>
                  <View style={styles.bookOtherActions}>
                    <Pressable
                      onPress={() => { Haptics.selectionAsync(); setShowBookOtherModal(true); }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Edit customer details"
                    >
                      <Text style={[styles.bookOtherLink, { color: p.navy }]}>Edit</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => { Haptics.selectionAsync(); setBookForOther(null); }}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel="Book for myself instead"
                    >
                      <Text style={[styles.bookOtherLink, { color: p.muted }]}>Self</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {/* Rental duration */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isDatesLocked ? 'Fixed dates rental duration' : (isMissingDates ? 'Select your dates' : `${days} day rental duration. Edit dates`)}
                onPress={() => {
                  if (isDatesLocked) {
                    Alert.alert(
                      'Fixed Schedule Deal',
                      'The travel dates and times are locked for this special deal and cannot be modified.'
                    );
                    return;
                  }
                  router.push({ pathname: '/dates', params: { returnBack: 'true' } });
                }}
                style={({ pressed }) => [styles.duration, { backgroundColor: '#F4F6FA', borderColor: '#E7EAF4' }, pressed && !isDatesLocked && { opacity: 0.7 }]}
              >
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.durationTitle, { color: p.fg }]}>{isMissingDates ? 'Select your dates' : `${days} Day${days === 1 ? '' : 's'} Rental Duration`}</Text>
                  </View>
                  {!isMissingDates && (
                    <Text style={[styles.durationSub, { color: p.sub }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {longWhen(startStr, pickupTime)}  →  {longWhen(endStr, returnTime)}
                    </Text>
                  )}
                </View>
                <View style={styles.edit}>
                  <Feather name={isDatesLocked ? 'lock' : 'edit'} size={16} color={isDatesLocked ? p.sub : p.navy} />
                  <Text style={[styles.editText, { color: isDatesLocked ? p.sub : p.navy }]}>
                    {isDatesLocked ? 'Locked' : 'Edit'}
                  </Text>
                </View>
              </Pressable>

              {!isVehicleAvailable && !isMissingDates && (
                <View style={[styles.notice, { backgroundColor: p.redBg, borderColor: p.redBorder }]}>
                  <Text style={[styles.noticeTitle, { color: p.red }]}>Not available for these dates</Text>
                  <Text style={[styles.noticeText, { color: p.sub }]}>This vehicle was booked for part of your trip. Please change your dates.</Text>
                </View>
              )}

              {/* Pickup & drop-off: Pickup -> Drop-off connected seamlessly */}
              <Text style={[styles.section, { color: p.fg }]}>Pickup & drop-off</Text>
              <View style={styles.journeyContainer}>
                {/* Continuous vertical route line connecting Pickup and Drop-off */}
                <View style={[styles.journeyLine, { backgroundColor: p.deliveryBorder }]} pointerEvents="none" />

                {/* 1. Pickup */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Pickup ${pickupWhere}. Change`}
                  onPress={choosePickup}
                  style={({ pressed }) => [styles.stop, pressed && { opacity: 0.6 }]}
                >
                  <View style={[styles.ring, { borderColor: p.green, backgroundColor: p.page }]}>
                    <View style={[styles.innerDot, { backgroundColor: p.green }]} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.stopTitle, { color: p.fg }]}>Pickup{!isMissingDates ? ` · ${dayAndTime(startStr, pickupTime)}` : ''}</Text>
                    <Text style={[styles.stopSub, { color: isMissingPickup ? p.red : p.sub }]} numberOfLines={2}>
                      {deliverPickup ? `Doorstep delivery · ${pickupWhere}${ready?.pickupCharge ? ` · +${formatCurrency(ready.pickupCharge)}` : ''}` : pickupWhere}
                    </Text>
                  </View>
                  <Text style={[styles.changeText, { color: p.navy }]}>Change</Text>
                </Pressable>

                {/* 2. Drop-off */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Drop-off ${returnWhere}. Change`}
                  onPress={chooseReturn}
                  style={({ pressed }) => [styles.stop, pressed && { opacity: 0.6 }]}
                >
                  <View style={[styles.ring, { borderColor: p.red, backgroundColor: p.page }]}>
                    <View style={[styles.innerDot, { backgroundColor: p.red }]} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.stopTitle, { color: p.fg }]}>Drop-off{!isMissingDates ? ` · ${dayAndTime(endStr, returnTime)}` : ''}</Text>
                    <Text style={[styles.stopSub, { color: isMissingDrop ? p.red : p.sub }]} numberOfLines={2}>
                      {collectReturn ? `Doorstep collection · ${returnWhere}${ready?.dropCharge ? ` · +${formatCurrency(ready.dropCharge)}` : ''}` : returnWhere}
                    </Text>
                  </View>
                  <Text style={[styles.changeText, { color: p.navy }]}>Change</Text>
                </Pressable>
              </View>

              {/* Offers & Coupon */}
              <View style={styles.sectionRow}>
                <Text style={[styles.section, { color: p.fg }]}>Offers & Coupon</Text>
                <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/offers', params: { mode: 'apply' } } as any)} hitSlop={8}>
                  <Text style={[styles.viewAll, { color: p.navy }]}>View all</Text>
                </Pressable>
              </View>
              {appliedCouponCode ? (
                <View style={[styles.couponApplied, { backgroundColor: p.greenBg, borderColor: p.greenBorder }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.couponAppliedTitle, { color: p.green }]}>{appliedCouponCode} applied</Text>
                    {!!pricingQuote?.couponDiscount && <Text style={[styles.couponAppliedSub, { color: p.sub }]}>You save {formatCurrency(pricingQuote.couponDiscount)} on this trip</Text>}
                  </View>
                  <Pressable accessibilityRole="button" onPress={removeCoupon} hitSlop={8}>
                    <Text style={[styles.apply, { color: p.red }]}>Remove</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={[styles.couponField, { borderColor: couponError ? p.red : '#EAECF1' }]}>
                  <TextInput
                    value={couponInput}
                    onChangeText={(t) => { setCouponInput(t.toUpperCase()); setCouponError(null); }}
                    placeholder="Enter Coupon Code"
                    placeholderTextColor={p.muted}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={() => handleApplyCoupon(couponInput)}
                    style={[styles.couponInput, { color: p.fg }]}
                  />
                  <Pressable accessibilityRole="button" onPress={() => handleApplyCoupon(couponInput)} disabled={!couponInput.trim()} style={styles.applyBtn}>
                    <Text style={[styles.apply, { color: couponInput.trim() ? p.navy : '#747EA3' }]}>Apply</Text>
                  </Pressable>
                </View>
              )}
              {!!couponError && <Text style={[styles.couponError, { color: p.red }]}>{couponError}</Text>}
              {!appliedCouponCode && eligibleCoupons.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                  {eligibleCoupons.map((c) => (
                    <Pressable key={c.code} accessibilityRole="button" accessibilityLabel={`Apply ${c.code}`} onPress={() => handleApplyCoupon(c.code)} style={({ pressed }) => [styles.chip, { backgroundColor: '#F9F9FB' }, pressed && { opacity: 0.7 }]}>
                      <Text style={[styles.chipText, { color: p.navy }]}>{c.code}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}

              {/* Save on your booking */}
              <Text style={[styles.section, { color: p.fg }]}>Save on your booking</Text>
              <View style={[styles.saveCard, { borderColor: '#EAECF1' }]}>
                <View style={styles.saveRow}>
                  <View style={[styles.saveIcon, { backgroundColor: '#F9F9FB' }]}>
                    <MaterialCommunityIcons name="cash" size={18} color={p.sub} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.saveTitle, { color: p.fg }]}>SawariCash</Text>
                    <View style={[styles.cashChip, { backgroundColor: p.chipBg }]}>
                      <Text style={[styles.cashChipText, { color: p.navy }]}>{formatCurrency(sawariCash)} available</Text>
                    </View>
                  </View>
                  <DesignToggle
                    accessibilityLabel="Use SawariCash"
                    value={sawariCashToApply > 0}
                    disabled={sawariCash <= 0}
                    onValueChange={(on) => { Haptics.selectionAsync(); applySawariCash(on ? sawariCash : 0); }}
                  />
                </View>
                {sawariCashToApply > 0 && !!pricingQuote && (
                  <Text style={[styles.cashNote, { color: p.green }]}>
                    {pricingQuote.sawariCashUsed > 0 ? `${formatCurrency(pricingQuote.sawariCashUsed)} used on this trip (up to ₹50 or 10% of the rent).` : 'Not usable on this trip.'}
                  </Text>
                )}

                <View style={[styles.divider, { backgroundColor: p.divider }]} />

                <Pressable accessibilityRole="button" accessibilityState={{ expanded: showPlans }} onPress={() => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setShowPlans((v) => !v); }} style={styles.saveRow}>
                  <View style={[styles.saveIcon, { backgroundColor: '#F9F9FB' }]}>
                    <MaterialCommunityIcons name="crown-outline" size={18} color={p.sub} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.saveTitle, { color: p.fg }]}>Membership</Text>
                    <Text style={[styles.saveSub, { color: p.sub }]}>
                      {planToBuy
                        ? `${PLANS.find((x) => x.key === planToBuy)?.name} membership added · ${formatCurrency(PLANS.find((x) => x.key === planToBuy)?.price || 0)} with this payment`
                        : isMember
                          ? `${PLANS.find((x) => x.key === membership!.plan)?.name ?? 'Member'} member${pricingQuote?.subscriptionDiscount ? ` · ${formatCurrency(pricingQuote.subscriptionDiscount)} off this trip` : ''}`
                          : 'Explore plans and trip savings'}
                    </Text>
                  </View>
                  <Feather name={showPlans ? 'chevron-up' : 'chevron-down'} size={16} color={p.sub} />
                </Pressable>

                {showPlans && (
                  <View style={{ gap: 8, marginTop: 4 }}>
                    {PLANS.filter((pl) => !isMember || PLANS.findIndex((x) => x.key === pl.key) > PLANS.findIndex((x) => x.key === membership!.plan)).map((pl) => {
                      const save = Math.min(pl.perTripCap, Math.round(tripRent * pl.pct));
                      const purple = pl.key === 'plus';
                      const bg = purple ? p.purple : pl.key === 'pro' ? p.greenBg : p.page;
                      const border = purple ? p.purple : pl.key === 'pro' ? p.proBorder : p.memberBorder;
                      const text = purple ? '#FFFFFF' : p.fg;
                      const sub = purple ? 'rgba(255,255,255,0.85)' : p.sub;
                      return (
                        <Pressable
                          key={pl.key}
                          accessibilityRole="button"
                          accessibilityLabel={`${isMember ? 'Upgrade to' : 'Get'} ${pl.name}, ${formatCurrency(pl.price)} a year${save > 0 ? `, save ${formatCurrency(save)} on this trip` : ''}`}
                          // Picking a plan adds it to this booking (one payment) with a celebration; tapping it again removes it.
                          onPress={() => {
                            if (planToBuy === pl.key) { Haptics.selectionAsync(); setPlanToBuy(null); return; }
                            setPlanToBuy(pl.key);
                            setCelebrate({ name: pl.name, price: pl.price, save, pctLabel: pl.pctLabel });
                          }}
                          style={({ pressed }) => [styles.plan, { backgroundColor: bg, borderColor: border }, pressed && { opacity: 0.9 }]}
                        >
                          <View style={[styles.radio, planToBuy === pl.key
                            ? { borderColor: purple ? '#FFFFFF' : pl.key === 'pro' ? p.green : p.purple, backgroundColor: purple ? '#FFFFFF' : pl.key === 'pro' ? p.green : p.purple, alignItems: 'center', justifyContent: 'center' }
                            : { borderColor: purple ? '#FFFFFF' : p.radioRing }]}>
                            {planToBuy === pl.key && <View style={{ width: 5.5, height: 5.5, borderRadius: 3, backgroundColor: purple ? p.purple : '#FFFFFF' }} />}
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <View style={styles.planNameRow}>
                              <Image source={pl.icon} style={{ width: pl.iconSize, height: pl.iconSize }} contentFit="contain" />
                              <Text style={[styles.planName, { color: text }]}>{pl.name}</Text>
                              {save > 0 && (
                                <View style={[styles.saveChip, { backgroundColor: p.green }]}>
                                  <Text style={styles.saveChipText}>{planToBuy === pl.key ? `${formatCurrency(save)} Saved` : `Save ${formatCurrency(save)} on this trip`}</Text>
                                </View>
                              )}
                            </View>
                            <Text style={[styles.planSub, { color: sub }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{pl.pctLabel} off every trip  •  Save up to ₹{pl.annual}/year</Text>
                          </View>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={[styles.planPrice, { color: text }]}>{formatCurrency(pl.price)}</Text>
                            <Text style={[styles.planSub, { color: sub }]}>/year</Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>

              <Text style={[styles.note, { color: p.sub }]}>
                *Note : Original Driving License and Aadhaar Card verification is Mandatory at the time of vehicle handover
              </Text>
              </Reveal>)}
            </ScrollView>
          </BlurTargetView>

          <StickyBookingBar
            hasTrip={!isMissingDates}
            isAvailable={isVehicleAvailable}
            agreed={!isSubmitting && !waitingForPrice}
            bookLabel={waitingForPrice ? 'Getting price…' : `Pay ${formatCurrency(payable)} & Book`}
            onNeedLogin={() => setShowLogin(true)}
            onBookNow={payAndBook}
            onCheckAvailability={() => router.push({ pathname: '/dates', params: { returnBack: 'true' } })}
          />
          {/* "You're saving ₹X — <Plan> Membership Applied!": highlights member savings on the Payment Option page. */}
          <MembershipSavedPopup
            hasTrip={!isMissingDates}
            tripKey={`${selectedCar?.id || 'car'}`}
            screen="booking"
          />
          {celebrate && (
            <MembershipCelebration
              visible
              confetti
              plan={celebrate.name}
              amount={celebrate.save > 0 ? celebrate.save : null}
              title={`${celebrate.name} Membership Applied!`}
              note={celebrate.save > 0 ? `${formatCurrency(celebrate.price)} for 1 year, paid with your booking` : `${celebrate.pctLabel} off every trip · ${formatCurrency(celebrate.price)}/year with your booking`}
              onClose={() => setCelebrate(null)}
            />
          )}
          <ChoiceSheet
            visible={placeSheet !== null}
            onClose={() => setPlaceSheet(null)}
            title={placeSheet === 'return' ? 'Drop-off' : 'Pickup'}
            subtitle={placeSheet === 'return' ? 'Where will you return the car?' : 'Where would you like to get the car?'}
            options={placeSheet === 'return' ? [
              { key: 'hub', icon: 'map-pin', title: `Return at ${MYSAWARI_HUB_NAME.replace(/^MySawari,\s*/, '')}`, subtitle: 'Drop the car back at our MySawari hub', selected: !collectReturn, onPress: () => setService(deliverPickup, false) },
              { key: 'door', icon: 'home', title: 'Collect from my location', subtitle: 'Uses your current location · Charges apply', selected: collectReturn, onPress: () => { setService(deliverPickup, true); router.push({ pathname: '/address-search', params: { kind: 'return', gps: '1' } }); } },
            ] : [
              { key: 'hub', icon: 'map-pin', title: `Pickup at ${MYSAWARI_HUB_NAME.replace(/^MySawari,\s*/, '')}`, subtitle: 'Collect the car from our MySawari hub', selected: !deliverPickup, onPress: () => setService(false, collectReturn) },
              { key: 'door', icon: 'truck', title: 'Deliver to my location', subtitle: 'Uses your current location · Charges apply', selected: deliverPickup, onPress: () => { setService(true, collectReturn); router.push({ pathname: '/address-search', params: { kind: 'pickup', gps: '1' } }); } },
            ]}
          />
          <LoginBottomSheet
            visible={showLogin}
            showSkip={false}
            required={isAuthenticated === false}
            onClose={() => {
              setShowLogin(false);
              if (isAuthenticated === false) {
                safeBack(router);
              }
            }}
            onLoginSuccess={() => setShowLogin(false)}
          />
          <CouponNotApplicableModal
            visible={Boolean(notApplicableModal)}
            code={notApplicableModal?.code || ''}
            reason={notApplicableModal?.reason || ''}
            carName={selectedCar?.name}
            onClose={() => setNotApplicableModal(null)}
            onViewCoupons={
              eligibleCoupons.length > 0
                ? () => router.push({ pathname: '/offers', params: { mode: 'apply' } } as any)
                : undefined
            }
          />
          <BookForOtherModal
            visible={showBookOtherModal}
            initialValue={bookForOther}
            ownMobile={customer?.mobile}
            confirmLabel="Save Customer Details"
            onClose={() => setShowBookOtherModal(false)}
            onSave={(recipient) => {
              setBookForOther(recipient);
              setShowBookOtherModal(false);
            }}
            onClear={() => {
              setBookForOther(null);
              setShowBookOtherModal(false);
            }}
          />
        </BlurHost>
      </KeyboardAvoidingView>
    </BlurTargetProvider>
  );
}

const styles = StyleSheet.create({
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  viewAll: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 12.5, marginTop: 12 },
  screen: { flex: 1 },
  content: { paddingHorizontal: 16 },
  fixedHeader: { paddingHorizontal: 16, paddingBottom: 12, marginBottom: 0, zIndex: 2 },

  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  circle: { width: 32, height: 32, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontFamily: FONT.semibold, fontSize: 13, lineHeight: 20 },
  headerSub: { fontFamily: FONT.medium, fontSize: 11, lineHeight: 16 },


  carCard: { flexDirection: 'row', gap: 12, borderWidth: 1, borderRadius: 12, padding: 8 },
  carImage: { width: 120, minHeight: 116, alignSelf: 'stretch', borderRadius: 6, overflow: 'hidden' },
  brand: { fontFamily: FONT.medium, fontSize: 11, lineHeight: 16 },
  carName: { fontFamily: FONT.semibold, fontSize: 17, lineHeight: 26 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 28, paddingLeft: 10, paddingRight: 9, borderRadius: 20 },
  ratingText: { fontFamily: FONT.semibold, fontSize: 13, color: '#FFFFFF' },
  carMeta: { fontFamily: FONT.medium, fontSize: 11, lineHeight: 16, marginTop: 2 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 2 },
  carPrice: { fontFamily: FONT.bold, fontSize: 19, lineHeight: 24 },
  carStrike: { fontFamily: FONT.medium, fontSize: 13, textDecorationLine: 'line-through' },

  duration: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 16 },
  bookOtherBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 11, marginTop: 12 },
  bookOtherIcon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  bookOtherTitle: { fontFamily: FONT.semibold, fontSize: 13, lineHeight: 18 },
  bookOtherSub: { fontFamily: FONT.medium, fontSize: 11, lineHeight: 15.5, marginTop: 1 },
  bookOtherActions: { alignItems: 'flex-end', gap: 4, paddingLeft: 4 },
  bookOtherLink: { fontFamily: FONT.semibold, fontSize: 11.5 },
  durationTitle: { fontFamily: FONT.semibold, fontSize: 13, lineHeight: 20 },
  durationSub: { fontFamily: FONT.medium, fontSize: 11, lineHeight: 16 },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  editText: { fontFamily: FONT.semibold, fontSize: 11, lineHeight: 16 },

  notice: { borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 12 },
  noticeTitle: { fontFamily: FONT.semibold, fontSize: 13 },
  noticeText: { fontFamily: FONT.regular, fontSize: 12, marginTop: 2 },

  section: { fontFamily: FONT.semibold, fontSize: 15, lineHeight: 22, marginTop: 20, marginBottom: 12 },
  journeyContainer: { position: 'relative', gap: 16 },
  journeyLine: { position: 'absolute', left: 5, top: 14, bottom: 14, width: 2, borderRadius: 1 },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  ring: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  innerDot: { width: 4, height: 4, borderRadius: 2 },
  stopTitle: { fontFamily: FONT.semibold, fontSize: 11, lineHeight: 16 },
  stopSub: { fontFamily: FONT.medium, fontSize: 12, lineHeight: 17 },
  changeText: { fontFamily: FONT.medium, fontSize: 12, paddingLeft: 8 },

  couponField: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, minHeight: 50, paddingLeft: 12, paddingRight: 6, paddingVertical: 4 },
  couponInput: { flex: 1, fontFamily: FONT.medium, fontSize: 13, padding: 0 },
  apply: { fontFamily: FONT.semibold, fontSize: 13, lineHeight: 20 },
  applyBtn: { minHeight: 36, paddingHorizontal: 16, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  couponError: { fontFamily: FONT.medium, fontSize: 11, marginTop: 6 },
  couponApplied: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8 },
  couponAppliedTitle: { fontFamily: FONT.semibold, fontSize: 13 },
  couponAppliedSub: { fontFamily: FONT.regular, fontSize: 11, marginTop: 2 },
  chips: { gap: 8, paddingTop: 8 },
  chip: { borderRadius: 4, minHeight: 25, paddingHorizontal: 8, justifyContent: 'center' },
  chipText: { fontFamily: FONT.semibold, fontSize: 11 },

  saveCard: { borderWidth: 1, borderRadius: 12, padding: 12 },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  saveIcon: { width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  saveTitle: { fontFamily: FONT.semibold, fontSize: 13, lineHeight: 20 },
  saveSub: { fontFamily: FONT.regular, fontSize: 11, lineHeight: 16 },
  cashChip: { alignSelf: 'flex-start', borderRadius: 2, paddingHorizontal: 4, minHeight: 17, justifyContent: 'center' },
  cashChipText: { fontFamily: FONT.medium, fontSize: 11 },
  cashNote: { fontFamily: FONT.medium, fontSize: 10.5, marginTop: 6, marginLeft: 48 },
  divider: { height: 1, marginVertical: 12, marginHorizontal: -12 },

  plan: { flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderRadius: 10, paddingVertical: 10, paddingLeft: 9, paddingRight: 9 },
  radio: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, backgroundColor: '#FFFFFF' },
  planNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  planName: { fontFamily: FONT.semibold, fontSize: 15, lineHeight: 20 },
  saveChip: { minHeight: 19, paddingHorizontal: 8, borderRadius: 10, justifyContent: 'center' },
  saveChipText: { fontFamily: FONT.semibold, fontSize: 8, color: '#FFFFFF' },
  planSub: { fontFamily: FONT.regular, fontSize: 11, lineHeight: 16, marginTop: 4 },
  planPrice: { fontFamily: FONT.semibold, fontSize: 15, lineHeight: 20 },

  note: { fontFamily: FONT.medium, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 12, paddingHorizontal: 0 },
});