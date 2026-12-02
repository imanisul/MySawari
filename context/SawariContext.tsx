import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Car, cars, DriverMode, LocationResult, istDayMonth, istDayMonthYear } from '@/utils/sawari';
import { Offer } from '@/services/api/offers';
import { API, invalidateWalletCache } from '@/services/backend/api';
import { startQueryPersistence, clearQueryPersistence } from '@/hooks/queryPersistence';
import { clearUserLocalCaches } from '@/utils/userCacheCleanup';
import { PricingQuote, QuoteParams } from '@/services/backend/pricingEngine';
import { BookingSnapshot } from '@/services/backend/api';

import * as SecureStore from '@/utils/secureStore';
import Notifications from '@/utils/notifications';
import { AppState } from 'react-native';
import { getDevicePosition } from '@/utils/location';
import { calculateDistanceKm } from '@/services/backend/pricingEngine';
import { registerDeviceForPushNotifications, unregisterDeviceForPushNotifications } from '@/services/pushNotification';
import Constants, { ExecutionEnvironment } from 'expo-constants';
// Removed @react-native-firebase/messaging completely to allow expo-notifications to handle background pushes
export type PaymentMethod = string;
export type BookingStatus = 'upcoming' | 'active' | 'completed' | 'cancelled';

export type AppNotification = {
  id: string;
  title: string;
  body: string;
  date: string;
  image?: string;
  read: boolean;
  /** Set when the notification is about a booking — tapping it opens that booking. */
  bookingId?: string;
  link?: string;
  data?: any;
};

export type AppCustomer = {
  id: string;
  name: string;
  mobile: string;
  email: string;
  license: string;
  dob: string;
  gender: string;
  joinedOn: string;
  referralCode: string;
};

/** Lives on the wallet record, not the customer profile — fetched alongside SawariCash. */
export type Membership = {
  plan: 'starter' | 'plus' | 'pro';
  activatedAt: string;
  expiresAt: string;
  totalSaved: number;
} | null;

type SawariContextValue = {
  vehicleType: 'car' | 'bike';
  setVehicleType: (type: 'car' | 'bike') => void;
  mode: DriverMode;
  selectedCar: Car;
  bookingConfirmed: boolean;
  bookingSource: 'home' | 'explore' | null;
  setBookingSource: (source: 'home' | 'explore' | null) => void;
  pickup: LocationResult | null;
  dropoff: LocationResult | null;
  dateRange: string;
  setDateRange: (range: string) => void;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  duration: string;
  durationDays: number;
  pickupTime: string;
  returnTime: string;
  paymentMethod: PaymentMethod;
  paymentAttempts: number;
  bookingStatus: BookingStatus;
  
  isDeliveryRequested: boolean;
  setIsDeliveryRequested: (val: boolean) => void;
  deliveryMode: 'delivery' | 'return' | 'both';
  setDeliveryMode: (mode: 'delivery' | 'return' | 'both') => void;
  returnAddress: LocationResult | null;
  setReturnAddress: (loc: LocationResult | null) => void;
  
  // NEW BOOKING STATE (the price quote itself lives in QuoteContext — see useQuote)
  appliedCouponCode: string | null;
  /** The applied code came from a deal (Flash Sale, Top Deal, Exclusive Offer) rather than the customer picking it. */
  isDealCoupon: boolean;
  sawariCashToApply: number;
  fuelEstimate: { estimatedKm: number, estimatedFuelCost: number, fuelPriceUsed: number, vehicleMileageUsed: number } | null;
  
  applyCoupon: (code: string | null, fromDeal?: boolean) => void;
  applySawariCash: (amount: number) => void;
  setFuelEstimate: (estimate: SawariContextValue['fuelEstimate']) => void;
  createBookingSnapshot: (idempotencyKey?: string) => Promise<BookingSnapshot | null>;
  /** Plan chosen on car details / payment to buy together with this booking (null = none). */
  planToBuy: 'starter' | 'plus' | 'pro' | null;
  setPlanToBuy: (plan: 'starter' | 'plus' | 'pro' | null) => void;
  confirmBookingPayment: (paymentDetails: { razorpayOrderId?: string; razorpayPaymentId?: string; razorpaySignature?: string }, bookingId?: string, idempotencyKey?: string) => Promise<void>;
  lastBooking: BookingSnapshot | null;
  bookForOther: { name: string; mobile: string } | null;
  setBookForOther: (recipient: { name: string; mobile: string } | null) => void;

  customer: AppCustomer;
  notifications: AppNotification[];
  unreadCount: number;
  expoPushToken: string | null;
  earnedRewards: Offer[];
  sawariCash: number;
  walletBalance: number;
  membership: Membership;
  totalBookings: number;
  incrementBookings: () => void;
  setMode: (mode: DriverMode) => void;
  selectCar: (car: Car) => void;
  setPickup: (pickup: LocationResult | null) => void;
  setDropoff: (dropoff: LocationResult | null) => void;
  swapLocations: () => void;
  setDates: (dateRange: string, duration: string) => void;
  setTimes: (pickupTime: string, returnTime: string) => void;
  setPaymentMethod: (method: PaymentMethod) => void;
  updateCustomer: (field: 'name' | 'mobile' | 'email' | 'license' | 'dob' | 'gender' | 'referralCode', value: string) => void;
  saveProfile: (data: Partial<AppCustomer>) => Promise<void>;
  earnReward: (reward: Offer) => void;
  earnSawariCash: (amount: number) => void;
  useSawariCash: (amount: number) => void;
  payBooking: () => void;
  confirmBooking: () => void;
  setBookingStatus: (status: BookingStatus) => void;
  completeBooking: () => void;
  cancelBooking: () => void;
  clearBooking: () => void;
  addNotification: (notification: Omit<AppNotification, 'read'>) => void;
  markAllAsRead: () => void;
  clearAllNotifications: () => Promise<void>;
  syncNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<boolean>;
  setPushToken: (token: string) => void;
  hasSeenPermissions: boolean | null;
  completeOnboarding: () => Promise<void>;
  isAuthenticated: boolean | null;
  isAuthLoading: boolean;
  login: (token: string, refreshToken: string, user: any) => Promise<void>;
  logout: () => Promise<void>;
  fetchWallet: () => Promise<void>;
  
  // Favorites
  favorites: string[];
  toggleFavorite: (carId: string) => void;
  
  // Theme
  isDarkMode: boolean;
  toggleDarkMode: (value: boolean) => void;
};

const SawariContext = createContext<SawariContextValue | null>(null);
// Two small contexts for what long lists need. SawariContext changes on almost every tap (selected car, price quote,
// wallet …) and redraws every component that reads it; a list of 70 cards reading it froze for a moment when a car
// was opened. These two change only when favourites / the theme change.
export type QuoteValue = {
  pricingQuote: PricingQuote | null;
  quoteParams: Omit<QuoteParams, 'availableSawariCash'>;
  isQuoteLoading: boolean;
  quoteError: string | null;
  refreshQuote: () => Promise<void>;
};
// The price quote refreshes on almost every booking choice and flips "loading" twice each time. Kept in its own
// context so those updates reach only the few price screens, not every component in the app.
const QuoteContext = createContext<QuoteValue | null>(null);
export function useQuote(): QuoteValue {
  const q = useContext(QuoteContext);
  if (!q) throw new Error('useQuote must be used within a SawariProvider');
  return q;
}
const ThemeContext = createContext(false);
type FavoritesValue = { favorites: string[]; toggleFavorite: (carId: string) => void };
const FavoritesContext = createContext<FavoritesValue>({ favorites: [], toggleFavorite: () => {} });
export const useIsDarkMode = () => useContext(ThemeContext);
export const useFavorites = () => useContext(FavoritesContext);

const INACTIVITY_TIMEOUT_DAYS = 38;
const INACTIVITY_TIMEOUT_MS = INACTIVITY_TIMEOUT_DAYS * 24 * 60 * 60 * 1000;
const LAST_ACTIVE_KEY = '@mysawari_last_active_at';

export function SawariProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [vehicleType, setVehicleType] = useState<'car' | 'bike'>('car');
  const [modeChoice, setMode] = useState<DriverMode>('Self Drive');
  const [selectedCar, setSelectedCar] = useState<Car>(cars[0]);
  // Bikes are self-ride only: a "With Driver" left over from a car must not add the driver charge to a bike.
  const mode: DriverMode = selectedCar?.type === 'Bike' ? 'Self Drive' : modeChoice;
  const [planToBuy, setPlanToBuy] = useState<'starter' | 'plus' | 'pro' | null>(null);
  // The plan included in the booking being paid for (set when the car is held, read after payment).
  const planInPayment = useRef<'starter' | 'plus' | 'pro' | null>(null);
  // The chosen vehicle is a copy taken when it was tapped. Whenever the live vehicle list refreshes (every
  // 5 minutes, on app focus, pull to refresh), the copy takes the server's current price and details, so a
  // price changed on the server never lingers on car details, payment or the trip quote.
  useEffect(() => {
    const unsub = queryClient.getQueryCache().subscribe((e: any) => {
      if (e?.type !== 'updated' || e.query?.queryKey?.[0] !== 'vehicles') return;
      const list = e.query.state?.data as Car[] | undefined;
      if (!Array.isArray(list)) return;
      setSelectedCar((cur) => {
        if (!cur || cur === cars[0]) return cur;
        const live = list.find((v) => v.id === cur.id);
        if (!live || (live.perDay === cur.perDay && live.name === cur.name)) return cur;
        return { ...cur, ...live, availability: (cur as any).availability, isAvailable: (cur as any).isAvailable } as Car;
      });
    });
    return unsub;
  }, [queryClient]);
  const [bookingConfirmed, setBookingConfirmed] = useState(false);
  const [bookingSource, setBookingSource] = useState<'home' | 'explore' | null>(null);
  const [pickup, setPickup] = useState<LocationResult | null>(null);
  // Always the latest pickup, for background tasks (GPS refresh) that must not read stale state.
  const pickupRef = useRef<LocationResult | null>(null);
  pickupRef.current = pickup;
  const [dropoff, setDropoff] = useState<LocationResult | null>(null);
  const [isDeliveryRequested, setIsDeliveryRequested] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState<'delivery' | 'return' | 'both'>('both');
  const [returnAddress, setReturnAddress] = useState<LocationResult | null>(null);
  
  const defaultToday = istDayMonth(Date.now()); // India date
  const [dateRange, setDateRangeState] = useState('Select Dates');
  const [selectedDate, setSelectedDateState] = useState(defaultToday);
  
  const [duration, setDuration] = useState('5 days');
  const [pickupTime, setPickupTime] = useState('08:00 AM');
  const [returnTime, setReturnTime] = useState('08:00 AM');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [paymentAttempts, setPaymentAttempts] = useState(0);
  const [bookingStatus, setBookingStatus] = useState<BookingStatus>('upcoming');
  const [customer, setCustomer] = useState<AppCustomer>({
    id: '',
    name: '',
    mobile: '',
    email: '',
    license: '',
    dob: '',
    gender: '',
    joinedOn: '',
    referralCode: '',
  });
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [earnedRewards, setEarnedRewards] = useState<Offer[]>([]);
  const [sawariCash, setSawariCash] = useState(0);
  const [walletBalance, setWalletBalance] = useState(0);
  const [membership, setMembership] = useState<Membership>(null);
  // Wallet balance and membership status arrive together from the same endpoint — keep them in sync.
  const applyWallet = useCallback((wallet: { walletBalance?: number; sawariCash?: number; membership?: Membership; failed?: boolean } | null | undefined) => {
    // A failed request keeps the last known balance and membership (never resets a member to "none").
    if (!wallet || wallet.failed) return;
    setSawariCash((typeof wallet.sawariCash === 'number' ? wallet.sawariCash : wallet.walletBalance) || 0);
    setWalletBalance(wallet.walletBalance || 0);
    setMembership(wallet.membership || null);
  }, []);

  const fetchWallet = useCallback(async () => {
    applyWallet(await API.getWallet(true));
  }, [applyWallet]);

  const [totalBookings, setTotalBookings] = useState(0);
  const [bookForOther, setBookForOtherState] = useState<{ name: string; mobile: string } | null>(null);
  const bookForOtherRef = useRef<{ name: string; mobile: string } | null>(null);
  const setBookForOther = useCallback((recipient: { name: string; mobile: string } | null) => {
    const cleaned = recipient
      ? {
          name: String(recipient.name || '').trim(),
          mobile: String(recipient.mobile || '').replace(/\D/g, '').slice(-10),
        }
      : null;
    bookForOtherRef.current = cleaned && cleaned.name && cleaned.mobile ? cleaned : null;
    setBookForOtherState(bookForOtherRef.current);
  }, []);
  const [expoPushToken, setPushToken] = useState<string | null>(null);
  const [hasSeenPermissions, setHasSeenPermissions] = useState<boolean | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [favorites, setFavorites] = useState<string[]>([]);
  const toggleFavorite = useCallback((carId: string) => {
    setFavorites((prev) => {
      const isRemoving = prev.includes(carId);
      import('@/services/api/activity').then(({ ActivityAPI }) => {
        ActivityAPI.logActivity(isRemoving ? 'remove_favorite' : 'add_favorite', 'SawariContext', { carId });
      });
      return isRemoving ? prev.filter((id) => id !== carId) : [...prev, carId];
    });
  }, []);
  const [isDarkMode, setIsDarkMode] = useState(false);

  // Favourite cars are kept on the phone per account (there is no favourites endpoint on the server); they
  // used to live only in memory and were lost whenever the app closed. A guest's hearts move into the
  // account when they log in.
  const favKey = isAuthenticated && customer.id ? `@favorites_${customer.id}` : '@favorites_guest';
  const favLoadedKey = useRef<string | null>(null);
  useEffect(() => {
    if (isAuthenticated === null) return; // session still being checked
    let cancelled = false;
    favLoadedKey.current = null;
    (async () => {
      const read = async (k: string) => {
        try { const raw = await AsyncStorage.getItem(k); const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
      };
      let list: string[] = await read(favKey);
      if (favKey !== '@favorites_guest') {
        const guest = await read('@favorites_guest');
        if (guest.length) {
          list = Array.from(new Set([...list, ...guest]));
          AsyncStorage.setItem(favKey, JSON.stringify(list)).catch(() => {});
          AsyncStorage.removeItem('@favorites_guest').catch(() => {});
        }
      }
      if (cancelled) return;
      setFavorites(list);
      favLoadedKey.current = favKey;
    })();
    return () => { cancelled = true; };
  }, [favKey, isAuthenticated]);
  useEffect(() => {
    // Save only once this account's list has loaded, so an empty list never overwrites the saved one.
    if (favLoadedKey.current !== favKey) return;
    AsyncStorage.setItem(favKey, JSON.stringify(favorites)).catch(() => {});
  }, [favorites, favKey]);

  useEffect(() => {
    import('@/services/api/activity').then(({ ActivityAPI }) => {
      ActivityAPI.logActivity('APP_OPENED', 'System');
    });
  }, []);

  // Latest notification sync + login state for the long-lived listeners below (registered once).
  const liveRef = useRef<{ sync?: () => Promise<void>; authed: boolean | null }>({ authed: null });

  // --- Start Push Notification Listener ---
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener((notification: any) => {
      const { title, body, data } = notification.request.content;
      // The server's id when there is one, so the next sync from the server doesn't add it a second time.
      const id = (typeof data?.notificationId === 'string' && data.notificationId) || notification.request.identifier;
      const bookingId = typeof data?.bookingId === 'string' && data.bookingId ? data.bookingId : undefined;
      
      setNotifications((prev) => {
        // Prevent duplicates
        if (prev.some((n) => n.id === id)) return prev;
        return [
          {
            id,
            title: title || 'Update from MySawari',
            body: body || '',
            date: new Date().toISOString(),
            read: false,
            bookingId,
          },
          ...prev,
        ];
      });

      // The push is about something that just changed (trip started / completed, booking confirmed or
      // cancelled, refund): the screens showing it update now instead of on their next timed refresh.
      const { sync, authed } = liveRef.current;
      if (authed && bookingId) {
        queryClient.invalidateQueries({ queryKey: ['bookings'] });
        invalidateWalletCache();
        API.getWallet(true).then(applyWallet).catch(() => {});
      }
      // The server's copy (with its image / link) replaces the one built from the push.
      sync?.().catch(() => {});
    });
    return () => sub.remove();
  }, []);
  // --- End Push Notification Listener ---

  // NEW BOOKING STATE
  const [pricingQuote, setPricingQuote] = useState<PricingQuote | null>(null);
  const [isQuoteLoading, setIsQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [appliedCouponCode, setAppliedCouponCode] = useState<string | null>(null);
  const [isDealCoupon, setIsDealCoupon] = useState(false);
  const applyCoupon = useCallback((code: string | null, fromDeal = false) => {
    setAppliedCouponCode(code);
    setIsDealCoupon(Boolean(code) && fromDeal);
  }, []);
  const [sawariCashToApply, setSawariCashToApply] = useState(0);
  const [fuelEstimate, setFuelEstimate] = useState<SawariContextValue['fuelEstimate']>(null);
  const [lastBooking, setLastBooking] = useState<BookingSnapshot | null>(null);

  useEffect(() => {
    let isMounted = true;

    const { DeviceEventEmitter } = require('react-native');
    const sessionExpiryListener = DeviceEventEmitter.addListener('onSessionExpired', async (payload?: { userId?: string | null }) => {
      invalidateWalletCache(); // never show one account's balance to the next
      const expiredUid = payload?.userId || await SecureStore.getItemAsync('user_id').catch(() => null);
      await Promise.allSettled([
        SecureStore.deleteItemAsync('auth_token'),
        SecureStore.deleteItemAsync('refresh_token'),
        SecureStore.deleteItemAsync('user_id'),
        AsyncStorage.removeItem(LAST_ACTIVE_KEY),
        clearUserLocalCaches(expiredUid),
      ]);
      if (isMounted) {
        setIsAuthenticated(false);
        setCustomer({ id: '', name: '', mobile: '', email: '', license: '', dob: '', gender: '', joinedOn: '', referralCode: '' });
      }
    });

    // Auto-detected default location. Only ever replaces a location that was itself auto-detected
    // (never one the customer chose), and only when they have actually moved (> 300 m).
    let lastGpsCheck = 0;
    const detectGps = async (preferFresh: boolean) => {
      if (Date.now() - lastGpsCheck < 60 * 1000 && preferFresh) return; // don't hammer the GPS
      lastGpsCheck = Date.now();
      try {
        // Never prompts here: the permission is asked for where the customer chooses "current location" (with a reason), not at launch.
        const result = await getDevicePosition({ preferFresh, askPermission: false });
        if (!result.ok || !isMounted) return;
        const { latitude, longitude } = result.position.coords;

        const isAuto = (loc: LocationResult | null) => !loc || (loc.source === 'gps' && String(loc.id).startsWith('auto_'));
        const current = pickupRef.current;
        if (!isAuto(current)) return; // the customer chose their own location — leave it alone
        if (current && calculateDistanceKm(current, { latitude, longitude }) <= 0.3) return; // hasn't moved

        let addressStr = 'Current Location';
        let placeName = 'My Current Location';
        try {
          const reverseData = await API.reverseGeocode(latitude, longitude, { areaOnly: true });
          if (reverseData) {
            addressStr = reverseData.address || addressStr;
            placeName = reverseData.name || placeName;
          }
        } catch (e: any) {
          if (__DEV__) console.warn('Reverse geocode failed:', e?.message);
        }

        const detected: LocationResult = {
          id: `auto_${Date.now()}`,
          address: addressStr,
          latitude,
          longitude,
          name: placeName,
          source: 'gps',
        };
        if (isMounted) {
          setPickup((prev) => (isAuto(prev) ? detected : prev));
          setReturnAddress((prev) => (isAuto(prev) ? detected : prev));
        }
      } catch (e: any) {
        if (__DEV__) console.warn('Failed to auto-detect location:', e?.message);
      }
    };

    // Coming back to the app after moving around → refresh location and verify inactivity timeout.
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        detectGps(true);
        AsyncStorage.getItem(LAST_ACTIVE_KEY).then((storedVal) => {
          if (storedVal) {
            const lastActiveTime = parseInt(storedVal, 10);
            if (!isNaN(lastActiveTime) && (Date.now() - lastActiveTime > INACTIVITY_TIMEOUT_MS)) {
              // Inactive for 38 days or more: auto logout and purge cached user PII!
              SecureStore.getItemAsync('user_id').then((inactiveUid) => {
                clearUserLocalCaches(inactiveUid).catch(() => {});
              }).catch(() => {});
              SecureStore.deleteItemAsync('auth_token').catch(() => {});
              SecureStore.deleteItemAsync('refresh_token').catch(() => {});
              SecureStore.deleteItemAsync('user_id').catch(() => {});
              AsyncStorage.removeItem(LAST_ACTIVE_KEY).catch(() => {});
              invalidateWalletCache();
              if (isMounted) {
                setIsAuthenticated(false);
                setCustomer({ id: '', name: '', mobile: '', email: '', license: '', dob: '', gender: '', joinedOn: '', referralCode: '' });
              }
              return;
            }
          }
          AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now())).catch(() => {});
        }).catch(() => {});
      }
    });

    (async () => {
      try {
        // Fetch independent initial data concurrently
        const [permissionsVal, token, userId, themeVal, storedSelectedDate, storedDateRange, storedLastActive] = await Promise.all([
          AsyncStorage.getItem('@has_seen_permissions'),
          SecureStore.getItemAsync('auth_token'),
          SecureStore.getItemAsync('user_id'),
          AsyncStorage.getItem('@app_theme_dark'),
          AsyncStorage.getItem('@sawari_selected_date'),
          AsyncStorage.getItem('@sawari_date_range'),
          AsyncStorage.getItem(LAST_ACTIVE_KEY)
        ]);
        
        if (isMounted) {
          setHasSeenPermissions(permissionsVal === 'true');
          setIsDarkMode(themeVal === 'true');
          
          if (storedDateRange && storedDateRange !== 'Select Dates') {
            const parts = storedDateRange.split(/[-–]/).map(d => d.trim());
            const startLabel = parts[0];
            if (startLabel) {
              const dayParts = startLabel.split(' ');
              if (dayParts.length >= 2) {
                const day = parseInt(dayParts[0], 10);
                const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Sept'];
                let month = MONTHS.indexOf(dayParts[1]);
                if (month === 12) month = 8;
                if (month !== -1 && !isNaN(day)) {
                  const currentYear = new Date().getFullYear();
                  const parsedDate = new Date(currentYear, month, day);
                  const today = new Date(new Date().setHours(0,0,0,0));
                  if (parsedDate >= today) {
                    setDateRangeState(storedDateRange);
                  }
                }
              }
            }
          }
          
          if (storedSelectedDate) {
             // 'All Dates' is deprecated; default to today's date
             if (storedSelectedDate === 'All Dates') {
               setSelectedDateState(defaultToday);
             } else {
               // Validate date is not in the past
               const parts = storedSelectedDate.trim().split(' ');
               if (parts.length >= 2) {
                 const day = parseInt(parts[0], 10);
                 const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Sept'];
                 let month = MONTHS.indexOf(parts[1]);
                 if (month === 12) month = 8;
                 if (month !== -1 && !isNaN(day)) {
                   const currentYear = new Date().getFullYear();
                   const parsedDate = new Date(currentYear, month, day);
                   const today = new Date(new Date().setHours(0,0,0,0));
                   if (parsedDate >= today) {
                     setSelectedDateState(storedSelectedDate);
                   }
                 }
               }
             }
          }
        }
        
        if (token && userId) {
          const now = Date.now();
          if (storedLastActive) {
            const lastActiveTime = parseInt(storedLastActive, 10);
            if (!isNaN(lastActiveTime) && (now - lastActiveTime > INACTIVITY_TIMEOUT_MS)) {
              // Inactive for 38 days or more: auto logout and purge local user caches!
              await Promise.allSettled([
                SecureStore.deleteItemAsync('auth_token'),
                SecureStore.deleteItemAsync('refresh_token'),
                SecureStore.deleteItemAsync('user_id'),
                AsyncStorage.removeItem(LAST_ACTIVE_KEY),
                clearUserLocalCaches(userId),
              ]);
              if (isMounted) {
                setIsAuthenticated(false);
                setCustomer({ id: '', name: '', mobile: '', email: '', license: '', dob: '', gender: '', joinedOn: '', referralCode: '' });
                setIsAuthLoading(false);
              }
              return;
            }
          }
          AsyncStorage.setItem(LAST_ACTIVE_KEY, String(now)).catch(() => {});

          // For a fully decoupled frontend, read the locally saved customer info
          const storedProfile = await AsyncStorage.getItem(`@customer_info_${userId}`);
          
          if (storedProfile && isMounted) {
            const userProfile = JSON.parse(storedProfile);
            setCustomer({
              id: userProfile.id || userId,
              name: userProfile.name || '',
              mobile: userProfile.mobile || '',
              email: userProfile.email || '',
              license: userProfile.license || '',
              dob: userProfile.dob || '',
              gender: userProfile.gender || '',
              joinedOn: userProfile.joinedOn || istDayMonthYear(Date.now()).split(' ').slice(1).join(' '),
              referralCode: userProfile.referralCode || '',
            });
            
            // Only consider them authenticated if the profile successfully fetched
            setIsAuthenticated(true);

            // Booking pushes (confirmed / trip started / cancelled) go to the customer_<mobile> topic. It was
            // only joined at login, so a reinstall or a new Firebase token on a saved session lost them.
            // (Removed Firebase Topic subscription logic to let expo-notifications handle pushes)
            
            // Load other data concurrently
            const [storedRewards, storedBookings] = await Promise.all([
              AsyncStorage.getItem(`@earned_rewards_${userId}`),
              AsyncStorage.getItem(`@total_bookings_${userId}`),
            ]);
            
            if (isMounted) {
              if (storedRewards) setEarnedRewards(JSON.parse(storedRewards));
              if (storedBookings) setTotalBookings(Number(storedBookings));
            }

            // The wallet from the last launch shows at once; the fresh one replaces it as soon as it arrives.
            API.readWalletSnapshot(userId).then((snap) => { if (snap && isMounted) applyWallet(snap); });
            // The wallet loads in the background — the app opens without waiting for the network.
            API.getWallet().then((walletData) => {
              if (isMounted) applyWallet(walletData);
            });
          } else if (isMounted) {
            setIsAuthenticated(false);
          }
        } else if (isMounted) {
          setIsAuthenticated(false);
        }
      } catch (e) {
        if (isMounted) {
          setHasSeenPermissions(false);
          setIsAuthenticated(false);
        }
      } finally {
        if (isMounted) {
          setIsAuthLoading(false);
        }
      }

      // Default pickup / return = where the customer is right now (runs after the app is already usable).
      detectGps(false);
    })();
    return () => { 
      isMounted = false; 
      sessionExpiryListener.remove();
      appStateSub.remove();
    };
  }, []);

  // Register push notifications (for both authenticated and anonymous users)
  useEffect(() => {
    if (!isAuthLoading) {
      registerDeviceForPushNotifications();
      // (Removed global FCM topic subscription logic to let expo-notifications handle pushes)
    }
  }, [isAuthLoading, isAuthenticated]);

  const quoteParams = useMemo(() => {
    // Split by either en-dash '–' or standard hyphen '-'
    const dates = dateRange.split(/[-–]/).map(d => d.trim());
    const pickupDateStr = dates[0] || '15 Sep';
    const returnDateStr = dates[1] || '20 Sep';

    return {
      dailyRate: selectedCar.perDay,
      vehicleId: selectedCar.id || (selectedCar as any)._id,
      vehicleCategory: selectedCar.category || (selectedCar as any).segment,
      hourlyRate: (selectedCar as any).hourlyRate as number | undefined,
      pickupDateStr,
      returnDateStr,
      pickupTime,
      returnTime,
      pickupLocation: pickup,
      dropoffLocation: dropoff,
      returnLocation: returnAddress,
      couponCode: appliedCouponCode || undefined,
      sawariCashToApply,
      driverMode: mode,
      isDeliveryRequested,
      deliveryMode,
      buyPlan: planToBuy,
      membership: membership?.plan ? {
        plan: (membership.plan || '').toLowerCase().trim() as any,
        totalSaved: membership.totalSaved || 0,
        expiresAt: membership.expiresAt,
      } : null,
    };
  }, [selectedCar.id, selectedCar.perDay, (selectedCar as any).hourlyRate, dateRange, pickupTime, returnTime, pickup?.id, dropoff?.id, dropoff?.name, returnAddress?.id, appliedCouponCode, sawariCashToApply, mode, isDeliveryRequested, deliveryMode, planToBuy, membership]);

  // Only the newest quote may update the screen: when details change quickly, an older, slower quote
  // used to finish last and overwrite the correct price.
  const quoteSeq = useRef(0);
  const refreshQuote = useCallback(async () => {
    const seq = ++quoteSeq.current;
    setIsQuoteLoading(true);
    setQuoteError(null);
    try {
      const quote = await API.quoteBooking(quoteParams);
      if (seq !== quoteSeq.current) return;
      setPricingQuote(quote);
    } catch (e: any) {
      if (seq !== quoteSeq.current) return;
      setQuoteError(e.message || 'Failed to calculate pricing');
      setPricingQuote(null);
    } finally {
      if (seq === quoteSeq.current) setIsQuoteLoading(false);
    }
  }, [quoteParams]);

  // Read by the booking functions in the main value, so that value does not have to change with every quote.
  const pricingQuoteRef = useRef(pricingQuote);
  pricingQuoteRef.current = pricingQuote;
  const quoteParamsRef = useRef(quoteParams);
  quoteParamsRef.current = quoteParams;
  const quoteDays = pricingQuote?.rentalDays || 1;

  // "Clear" hides everything up to the newest cleared notification's own (server) time, per account — the
  // old single phone-clock date hid new notifications on a phone whose clock ran fast, and carried one
  // account's clear over to the next person who logged in on the phone.
  const clearedKey = `@notifications_cleared_${customer.id || 'guest'}`;
  const clearedAtRef = useRef<{ key: string; at: number } | null>(null);
  const readClearedAt = useCallback(async (key: string) => {
    if (clearedAtRef.current?.key === key) return clearedAtRef.current.at;
    let at = 0;
    try {
      const stored = await AsyncStorage.getItem(key);
      // Older builds kept one phone-wide date; it still counts for the guest list it was made for.
      const legacy = key.endsWith('_guest') ? await AsyncStorage.getItem('@local_cleared_date') : null;
      at = Math.max(Number(stored) || 0, legacy ? new Date(legacy).getTime() || 0 : 0);
    } catch {}
    if (clearedAtRef.current?.key !== key) clearedAtRef.current = { key, at };
    return clearedAtRef.current.at;
  }, []);

  // Only the newest sync may update the list: an older, slower reply (e.g. one started just before "Clear")
  // must not bring cleared notifications back.
  const notificationSyncSeq = useRef(0);
  const syncNotifications = useCallback(async () => {
    // Allowed for guests too, they just get 'all' targeted broadcast notifications
    const seq = ++notificationSyncSeq.current;
    try {
      const { NotificationsAPI } = require('@/services/api/notifications');
      const data = await NotificationsAPI.getNotifications();
      if (seq !== notificationSyncSeq.current) return;
      
      let installDateStr = null;
      try {
        installDateStr = await AsyncStorage.getItem('app_install_date');
        if (!installDateStr) {
          installDateStr = new Date().toISOString();
          await AsyncStorage.setItem('app_install_date', installDateStr);
        }
      } catch {}

      const installDate = installDateStr ? new Date(installDateStr).getTime() : 0;

      let guestReadIds: string[] = [];
      if (!isAuthenticated) {
        try {
          const stored = await AsyncStorage.getItem('guest_read_notifications');
          if (stored) guestReadIds = JSON.parse(stored);
        } catch {}
      }

      const clearedDate = await readClearedAt(clearedKey);
      if (seq !== notificationSyncSeq.current) return;

      const mapped = data
        .filter((n: any) => {
          if (!n.createdAt) return true;
          const time = new Date(n.createdAt).getTime();
          return time >= installDate && time > clearedDate;
        })
        .map((n: any) => ({
          id: n.id,
          title: n.title,
          body: n.body,
          date: n.createdAt,
          image: n.imageUrl || n.data?.imageUrl || n.data?.image,
          bookingId: n.data?.bookingId ? String(n.data.bookingId) : undefined,
          link: n.data?.link || n.data?.screen,
          data: n.data,
          read: isAuthenticated ? n.isRead : guestReadIds.includes(n.id),
        }));
      setNotifications((prev) => {
        const locallyRead = new Set(prev.filter(n => n.read).map(n => n.id));
        return mapped.map((n: any) => ({ ...n, read: n.read || locallyRead.has(n.id) }));
      });
    } catch (e: any) {
      // Network / server problem: the list on screen stays as it was.
      if (__DEV__) console.warn('syncNotifications error:', e?.message);
    }
  }, [isAuthenticated, clearedKey, readClearedAt]);

  liveRef.current = { sync: syncNotifications, authed: isAuthenticated };

  // Initial notification sync as soon as auth state initializes
  useEffect(() => {
    syncNotifications().catch(() => {});
  }, [syncNotifications]);

  // Real-time synchronization engine:
  // 1. When returning from background, immediately refresh customer state (bookings, wallet, ride-journey,
  //    notifications), while throttling heavy catalog invalidations and rapid brief-switch bursts (< 3s).
  // 2. While app is active in foreground, run periodic sync (every 30s) for notifications & wallet/membership.
  useEffect(() => {
    let previous = AppState.currentState;
    let lastResumeSyncAt = 0;
    let lastCatalogResumeAt = 0;

    const performSync = (refreshQueries = false) => {
      const now = Date.now();
      if (refreshQueries && now - lastResumeSyncAt < 3000) return;
      if (refreshQueries) lastResumeSyncAt = now;

      const { sync, authed } = liveRef.current;
      sync?.().catch(() => {});
      if (authed) {
        invalidateWalletCache();
        fetchWallet().catch(() => {});
        // Bookings, vehicles, offers, referrals, and ride-journey already run their own React Query
        // refetchIntervals when mounted; refresh user/payment queries immediately on resume, and
        // debounce heavy catalog invalidations to 20s so brief app switches (OTP/UPI) don't burst.
        if (refreshQueries) {
          queryClient.invalidateQueries({ queryKey: ['bookings'] });
          queryClient.invalidateQueries({ queryKey: ['referrals'] });
          queryClient.invalidateQueries({ queryKey: ['ride-journey'] });
          if (now - lastCatalogResumeAt >= 20000) {
            lastCatalogResumeAt = now;
            queryClient.invalidateQueries({ queryKey: ['vehicles'] });
            queryClient.invalidateQueries({ queryKey: ['offers'] });
            queryClient.invalidateQueries({ queryKey: ['exclusive-offers'] });
          }
        }
      }
    };

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && previous !== 'active') {
        performSync(true);
      }
      previous = state;
    });

    // Foreground periodic sync (every 30 seconds when active) for notifications and wallet/membership
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') {
        performSync(false);
      }
    }, 30000);

    return () => {
      sub.remove();
      clearInterval(interval);
    };
  }, [queryClient, fetchWallet]);

  const markNotificationRead = useCallback(async (id: string) => {
    // Optimistic UI update for instantaneous feedback
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));

    if (!isAuthenticated) {
      try {
        const stored = await AsyncStorage.getItem('guest_read_notifications');
        const guestReadIds = stored ? JSON.parse(stored) : [];
        if (!guestReadIds.includes(id)) {
          guestReadIds.push(id);
          await AsyncStorage.setItem('guest_read_notifications', JSON.stringify(guestReadIds));
        }
      } catch {}
      return true;
    }

    const { NotificationsAPI } = require('@/services/api/notifications');
    // Fire and forget to backend
    NotificationsAPI.markAsRead(id).catch(() => {});
    return true;
  }, [isAuthenticated]);

  // Refresh quote whenever dependencies change — mark loading immediately so Pay & Book
  // never submits a stale quote during the 300ms debounce window.
  useEffect(() => {
    setIsQuoteLoading(true);
    const t = setTimeout(() => { refreshQuote(); }, 300);
    return () => clearTimeout(t);
  }, [refreshQuote]);

  // Pre-warm the coupon list at startup so the payment screen's coupon section
  // shows available deals instantly without an extra network round-trip.
  useEffect(() => {
    import('@/services/backend/api').then(({ API }) => { API.getCoupons().catch(() => {}); });
  }, []);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const contextValue = useMemo<SawariContextValue>(() => ({
    vehicleType,
    setVehicleType: (val: 'car' | 'bike') => {
      import('@/services/api/activity').then(({ ActivityAPI }) => ActivityAPI.logActivity('change_vehicle_type', 'SawariContext', { vehicleType: val }));
      setVehicleType(val);
    },
    mode,
    setMode: (val: DriverMode) => {
      import('@/services/api/activity').then(({ ActivityAPI }) => ActivityAPI.logActivity('change_driver_mode', 'SawariContext', { mode: val }));
      setMode(val);
    },
      selectedCar,
      bookingConfirmed,
      pickup,
      dropoff,
      dateRange,
      setDateRange: (range: string) => {
        setDateRangeState(range);
        AsyncStorage.setItem('@sawari_date_range', range).catch(() => {});
      },
      selectedDate,
      setSelectedDate: (date: string) => {
        setSelectedDateState(date);
        AsyncStorage.setItem('@sawari_selected_date', date).catch(() => {});
      },
      bookingSource,
      setBookingSource,
      duration,
      durationDays: quoteDays, // Fallback to 1 if quote not loaded
      pickupTime,
      returnTime,
      paymentMethod,
      paymentAttempts,
      bookingStatus,
      isDeliveryRequested,
      setIsDeliveryRequested,
      deliveryMode,
      setDeliveryMode,
      returnAddress,
      setReturnAddress,
      customer,
      sawariCash,
      walletBalance,
      membership,
      totalBookings,
      appliedCouponCode,
      isDealCoupon,
      sawariCashToApply,
      fuelEstimate,
      applyCoupon,
      applySawariCash: setSawariCashToApply,
      setFuelEstimate,
      lastBooking,
      bookForOther,
      setBookForOther,
      planToBuy,
      setPlanToBuy,
      createBookingSnapshot: async (idempotencyKey?: string) => {
        const pricingQuote = pricingQuoteRef.current;
        if (!pricingQuote) return null;
        planInPayment.current = pricingQuote.membershipPlanToBuy || null;
        const snapshot = await API.createBooking(
          quoteParamsRef.current,
          selectedCar.id,
          selectedCar.name,
          customer,
          {}, // Payment details no longer needed here (it's a hold)
          fuelEstimate || undefined,
          idempotencyKey,
          pricingQuote,
          bookForOtherRef.current
        );
        setLastBooking(snapshot);
        // Refresh cash in the background: a failed wallet refresh must not look like a failed reservation
        // (the car is already held, and the payment has to open).
        API.getWallet(true).then(applyWallet).catch(() => {});
        return snapshot;
      },
      confirmBookingPayment: async (paymentDetails: { razorpayOrderId?: string; razorpayPaymentId?: string; razorpaySignature?: string }, bookingId?: string, idempotencyKey?: string) => {
        // The id is passed in by the payment screen: reading `lastBooking` here could see an old copy of
        // state (it is set moments earlier in the same flow), which failed with "No active booking hold".
        const id = bookingId || lastBooking?.id;
        if (!id) throw new Error('No active booking hold found');
        const confirmedBooking = await API.confirmBookingPayment(id, paymentDetails.razorpayOrderId, paymentDetails.razorpayPaymentId, idempotencyKey, paymentDetails.razorpaySignature);
        
        // Update the lastBooking state with normalized fields (UPPERCASE status + handoverOtp + payment breakdown)
        // so ConfirmationScreen and Trip Details show the handover OTP and exact pricing immediately.
        setLastBooking((prev: any) => {
          const rawStatus = String(confirmedBooking?.status || prev?.status || 'CONFIRMED').toUpperCase();
          const normalizedStatus =
            rawStatus === 'ACTIVE' || rawStatus === 'VEHICLE_HANDOVER' || rawStatus === 'ONGOING'
              ? 'ONGOING'
              : rawStatus === 'COMPLETED'
                ? 'COMPLETED'
                : rawStatus === 'CANCELLED'
                  ? 'CANCELLED'
                  : 'CONFIRMED';
          const cp = confirmedBooking?.payment || {};
          const rawOtp = confirmedBooking?.handoverOtp || prev?.handoverOtp;
          return {
            ...(prev || {}),
            ...(confirmedBooking || {}),
            id: String(confirmedBooking?._id || confirmedBooking?.id || (prev as any)?.id || id),
            bookingCode: confirmedBooking?.bookingCode || (prev as any)?.bookingCode || '',
            status: normalizedStatus,
            onlinePayableNow: cp.bookingAmountPaid ?? prev?.onlinePayableNow ?? 0,
            bookingAdvance: cp.bookingAmountPaid ?? prev?.bookingAdvance ?? 0,
            remainingRentalAmount: cp.balanceAmount ?? prev?.remainingRentalAmount ?? 0,
            couponCode: confirmedBooking?.couponCode || cp.couponCode || prev?.couponCode,
            couponDiscount: confirmedBooking?.couponDiscount ?? cp.couponDiscount ?? prev?.couponDiscount ?? 0,
            membershipDiscount: confirmedBooking?.membershipDiscount ?? cp.membershipDiscount ?? prev?.membershipDiscount ?? 0,
            sawariCashUsed: confirmedBooking?.sawariCashUsed ?? cp.sawariCashUsed ?? prev?.sawariCashUsed ?? 0,
            driverMode: confirmedBooking?.driverMode || prev?.driverMode,
            driverCharge: cp.driverCharge ?? prev?.driverCharge ?? 0,
            pickupCharge: cp.pickupCharge ?? prev?.pickupCharge ?? 0,
            dropCharge: cp.dropCharge ?? prev?.dropCharge ?? 0,
            customerName: confirmedBooking?.customerName || prev?.customerName,
            customerMobile: confirmedBooking?.mobileNumber || prev?.customerMobile,
            isBookedForOther: confirmedBooking?.isBookedForOther ?? prev?.isBookedForOther,
            bookedByCustomerId: confirmedBooking?.bookedByCustomerId ? String(confirmedBooking.bookedByCustomerId) : prev?.bookedByCustomerId,
            bookedByName: confirmedBooking?.bookedByName || prev?.bookedByName,
            bookedByMobile: confirmedBooking?.bookedByMobile || prev?.bookedByMobile,
            handoverOtp: rawOtp?.otp
              ? {
                  otp: String(rawOtp.otp),
                  status: rawOtp.status || 'PENDING',
                  generatedAt: rawOtp.generatedAt,
                  verifiedAt: rawOtp.verifiedAt,
                  bypassedAt: rawOtp.bypassedAt,
                }
              : prev?.handoverOtp,
          };
        });
        // Reset "book for other" mode once confirmation succeeds so future bookings default to self;
        // `lastBooking` retains the confirmed recipient details for ConfirmationScreen.
        setBookForOther(null);
        
        // A plan paid for in this same payment: the server saves it with the booking. If it hasn't (an older
        // server), it is saved here with the same payment so the customer is never left without what they paid for.
        const plan = planInPayment.current;
        if (plan) {
          planInPayment.current = null;
          try {
            const w: any = await API.getWallet(true);
            const saved = String(w?.membership?.plan || '').toLowerCase() === plan && !!w?.membership?.expiresAt && new Date(w.membership.expiresAt) > new Date();
            if (!saved && paymentDetails.razorpayOrderId && paymentDetails.razorpayPaymentId) {
              await API.activateMembership(plan, { razorpayOrderId: paymentDetails.razorpayOrderId, razorpayPaymentId: paymentDetails.razorpayPaymentId });
            }
          } catch (e: any) {
            if (__DEV__) console.warn('Membership with booking not saved:', e?.message);
          }
          setPlanToBuy(null);
        }

        // Refresh cash (and the new membership) from the server
        invalidateWalletCache();
        API.clearCouponCache();
        API.getWallet(true).then(applyWallet).catch(() => {});
        // Everything this booking changed is fetched fresh, so no screen keeps the data from before it: the trip in
        // My Bookings, the car now booked for those dates, used / first-N coupons, claimed or sold-out deals, and
        // the trip-milestone progress.
        for (const key of ['bookings', 'vehicles', 'vehicle-availability', 'coupons', 'offers', 'exclusive-offers', 'exclusive-offers-next', 'ride-journey']) {
          queryClient.invalidateQueries({ queryKey: [key] });
        }
        // The coupon and SawariCash were spent on this booking: the next checkout starts without them.
        applyCoupon(null);
        setSawariCashToApply(0);
        return confirmedBooking;
      },
      selectCar: setSelectedCar,
      setPickup,
      setDropoff,
      swapLocations: () => {
        setPickup(dropoff);
        setDropoff(pickup);
      },
      setDates: (nextDateRange: string, nextDuration: string) => {
        setDateRangeState(nextDateRange);
        AsyncStorage.setItem('@sawari_date_range', nextDateRange).catch(() => {});
        setDuration(nextDuration);
      },
      setTimes: (nextPickupTime: string, nextReturnTime: string) => {
        setPickupTime(nextPickupTime);
        setReturnTime(nextReturnTime);
      },
      setPaymentMethod,
      updateCustomer: async (field: string, val: string) => {
        setCustomer((prev) => {
          const next = { ...prev, [field]: val };
          // Sensitive ID / demographic fields stay in RAM only, never persisted to unencrypted AsyncStorage.
          const { license: _license, dob: _dob, gender: _gender, ...cacheable } = next;
          AsyncStorage.setItem(`@customer_info_${prev.id || 'guest'}`, JSON.stringify(cacheable)).catch(() => {});
          return next;
        });
      },
      saveProfile: async (data: Partial<AppCustomer>) => {
        try {
          // 1. Call Backend API
          await API.updateProfile({
            customerName: data.name,
            email: data.email,
            dob: data.dob,
            gender: data.gender
          } as any);

          // 2. Update local state seamlessly
          setCustomer((prev) => {
            const next = { ...prev, ...data };
            // Sensitive ID / demographic fields stay in RAM only, never persisted to unencrypted AsyncStorage.
            const { license: _license, dob: _dob, gender: _gender, ...cacheable } = next;
            AsyncStorage.setItem(`@customer_info_${prev.id || 'guest'}`, JSON.stringify(cacheable)).catch(() => {});
            return next;
          });
        } catch (e: any) {
          if (__DEV__) console.warn("Failed to save profile", e?.message);
          throw e; // Let the UI handle the error
        }
      },
      earnReward: async (reward: Offer) => {
        setEarnedRewards((prev) => {
          const next = [reward, ...prev];
          AsyncStorage.setItem(`@earned_rewards_${customer.id || 'guest'}`, JSON.stringify(next)).catch(() => {});
          return next;
        });
      },
      earnSawariCash: async (amount: number) => {
        // Just refresh the backend wallet state
        applyWallet(await API.getWallet(true));
      },
      useSawariCash: async (amount: number) => {
        // Real deduction happens in API on booking creation, but we can refresh here
        applyWallet(await API.getWallet(true));
      },
      incrementBookings: async () => {
        setTotalBookings((prev) => {
          const next = prev + 1;
          AsyncStorage.setItem(`@total_bookings_${customer.id || 'guest'}`, next.toString()).catch(() => {});
          return next;
        });
      },
      payBooking: () => {
        setPaymentAttempts((attempts) => attempts + 1);
      },
      confirmBooking: () => setBookingConfirmed(true),
      setBookingStatus,
      completeBooking: async () => {
        setBookingStatus('completed');
        if (pricingQuoteRef.current) {
          // Trigger a wallet refresh because backend may have awarded a bonus
          applyWallet(await API.getWallet(true));
        }
      },
      cancelBooking: () => {
        setBookingStatus('cancelled');
      },
      clearBooking: () => {
        setBookingConfirmed(false);
        setBookingStatus('upcoming');
        setPaymentAttempts(0);
        applyCoupon(null);
        setSawariCashToApply(0);
        setFuelEstimate(null);
        setBookForOther(null);
      },
      notifications,
      earnedRewards,
      unreadCount,
      expoPushToken,
      addNotification: (n: Omit<AppNotification, 'read'>) => {
        setNotifications((prev) => [{ ...n, read: false }, ...prev]);
      },
      markAllAsRead: () => {
        setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      },
      clearAllNotifications: async () => {
        notificationSyncSeq.current++; // a sync already running must not put the old list back
        // Everything up to the newest notification shown is cleared (its server time, not the phone's clock).
        const newest = notifications.reduce((max, n) => Math.max(max, new Date(n.date).getTime() || 0), 0);
        const clearedAt = Math.max(newest || Date.now(), clearedAtRef.current?.key === clearedKey ? clearedAtRef.current.at : 0);
        clearedAtRef.current = { key: clearedKey, at: clearedAt };
        setNotifications([]);
        AsyncStorage.setItem(clearedKey, String(clearedAt)).catch(() => {});
        // The ones still sitting in the phone's notification tray (and the app-icon badge) go too.
        Notifications.dismissAllNotificationsAsync?.().catch(() => {});
        Notifications.setBadgeCountAsync?.(0).catch(() => {});
        const { NotificationsAPI } = require('@/services/api/notifications');
        await NotificationsAPI.clearAll();
      },
      syncNotifications,
      markNotificationRead,
      setPushToken,
      hasSeenPermissions,
      completeOnboarding: async () => {
        try {
          await AsyncStorage.setItem('@has_seen_permissions', 'true');
          setHasSeenPermissions(true);
        } catch (e) {
          if (__DEV__) console.warn('Failed to save permissions state', e);
        }
      },
      isAuthenticated,
      isAuthLoading,
      login: async (token: string, refreshToken: string, user: any) => {
        try {
          // Do NOT set isAuthLoading here — it would unmount the entire navigation
          // tree (AppGate returns null while booting), losing the user's position
          // (e.g. car-details → booking). Auth loading is only for the initial
          // cold boot session restore.
          // Side by side: each secure-storage write is a slow native call, and they used to run one after another.
          await Promise.all([
            SecureStore.setItemAsync('auth_token', String(token)),
            refreshToken ? SecureStore.setItemAsync('refresh_token', String(refreshToken)) : Promise.resolve(),
            SecureStore.setItemAsync('user_id', String(user.id)),
            AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now())),
          ]);
          
          const newCustomer = {
            id: user._id || user.id,
            name: user.fullName || user.name,
            mobile: user.mobileNumber || user.mobile,
            email: user.email || '',
            license: user.drivingLicenseNumber || user.license || '',
            dob: user.dob || '',
            gender: user.gender || '',
            joinedOn: istDayMonthYear(Date.now()).split(' ').slice(1).join(' '),
            referralCode: user.referralCode,
          };
          
          setCustomer(newCustomer);
          // Sensitive ID / demographic fields stay in RAM only, never persisted to unencrypted AsyncStorage.
          const { license: _license, dob: _dob, gender: _gender, ...cacheableCustomer } = newCustomer;
          AsyncStorage.setItem(`@customer_info_${user.id}`, JSON.stringify(cacheableCustomer)).catch(() => {}); // not waited for: only read at the next launch

          const rewards = user.rewards || [];
          setEarnedRewards(rewards);
          AsyncStorage.setItem(`@earned_rewards_${user.id}`, JSON.stringify(rewards)).catch(() => {});

          // Signed in as soon as the session is saved. The wallet request and the push-topic subscription
          // (a permission prompt plus a call to Firebase) used to be awaited here, holding the login
          // spinner for several seconds — or much longer on a slow network. They now finish in the background.
          setIsAuthenticated(true);

          invalidateWalletCache();
          API.clearCouponCache();
          queryClient.invalidateQueries({ queryKey: ['coupons'] });
          API.setWalletSnapshotUser(user.id); // from now on the wallet is saved for the next launch
          startQueryPersistence(queryClient, user.id); // and so are the trips / rewards lists
          API.getWallet(true).then(applyWallet).catch(() => {});

          const sanitizedMobile = String(newCustomer.mobile || '').replace(/[^a-zA-Z0-9-_.~%]/g, '');
          // (Removed FCM Topic Subscription Failed logic to let expo-notifications handle pushes)

          import('@/services/api/activity').then(({ ActivityAPI }) => {
            ActivityAPI.logActivity('AUTH_LOGIN', 'System', { userId: user.id });
          });
          // Trips searched as a guest on this phone stay in their recent searches.
          import('@/utils/recentSearches').then(({ adoptGuestSearches }) => adoptGuestSearches(String(user.id))).catch(() => {});
          import('@/utils/recentlyViewed').then(({ adoptGuestViewed }) => adoptGuestViewed(String(user.id))).catch(() => {});
        } catch (e: any) {
          if (__DEV__) console.warn('Login follow-up tasks failed:', e?.message);
        }
      },
      logout: async () => {
        try {
          invalidateWalletCache();
          // Read before the screen flips, but don't wait on them: the sign-in sheet shouldn't sit behind native calls.
          const tokens = Promise.all([
            SecureStore.getItemAsync('refresh_token').catch(() => null),
            SecureStore.getItemAsync('auth_token').catch(() => null),
            SecureStore.getItemAsync('user_id').catch(() => null),
          ]);
          const activeUid = customer?.id || null;

          // Logged out on screen straight away, so the sign-in sheet comes up with no wait. The server calls below
          // still use the saved session (it is deleted only after them), they just no longer hold the screen up
          // (they used to add up to 1.5 s before the sign-in sheet appeared).
          setCustomer({
            id: '', name: '', mobile: '', email: '', license: '', dob: '', gender: '', joinedOn: '', referralCode: ''
          });
          setSawariCash(0);
          setWalletBalance(0);
          setMembership(null);
          setEarnedRewards([]);
          setTotalBookings(0);
          setNotifications([]);
          applyCoupon(null);
          setBookForOther(null);
          API.clearCouponCache();
          // (Favourites switch to the guest list on their own; clearing them here could save [] over the account's list.)
          clearQueryPersistence(activeUid || undefined);
          API.setWalletSnapshotUser(null);
          queryClient.clear();
          setIsAuthenticated(false);
          const [refreshToken, authToken, storedUid] = await tokens;

          await Promise.race([
            Promise.allSettled([
              // Logged while the session still exists, so the entry carries the customer's id and number.
              import('@/services/api/activity').then(({ ActivityAPI }) => ActivityAPI.logActivity('AUTH_LOGOUT', 'System')),
              // This phone must stop receiving this customer's booking pushes.
              unregisterDeviceForPushNotifications(authToken),
            ]),
            new Promise((r) => setTimeout(r, 1500)),
          ]);
          // Revoke the session server-side too (a copied refresh token stops working right away).
          API.logoutServer(refreshToken);
          // Someone may have signed in again in the meantime: only delete the session and PII caches if still the same session.
          const current = await SecureStore.getItemAsync('auth_token').catch(() => null);
          if (current === authToken) {
            await clearUserLocalCaches(storedUid || activeUid);
            await SecureStore.deleteItemAsync('auth_token');
            await SecureStore.deleteItemAsync('refresh_token');
            await SecureStore.deleteItemAsync('user_id');
            await AsyncStorage.removeItem(LAST_ACTIVE_KEY).catch(() => {});
          }
        } catch (e) {
          if (__DEV__) console.warn('Logout failed', e);
        }
      },
      favorites,
      toggleFavorite,
      isDarkMode,
      toggleDarkMode: (value: boolean) => {
        setIsDarkMode(value);
        AsyncStorage.setItem('@app_theme_dark', value ? 'true' : 'false').catch(() => {});
      },
      fetchWallet,
    }),
    [
      planToBuy,
      mode,
      selectedDate,
      bookingSource,
      selectedCar,
      bookingConfirmed,
      pickup,
      dropoff,
      dateRange,
      duration,
      pickupTime,
      returnTime,
      paymentMethod,
      paymentAttempts,
      bookingStatus,
      isDeliveryRequested,
      deliveryMode,
      returnAddress,
      customer,
      notifications,
      unreadCount,
      expoPushToken,
      earnedRewards,
      sawariCash,
      walletBalance,
      membership,
      totalBookings,
      hasSeenPermissions,
      isAuthenticated,
      isAuthLoading,
      quoteDays,
      appliedCouponCode,
      isDealCoupon,
      sawariCashToApply,
      fuelEstimate,
      lastBooking,
      bookForOther,
      vehicleType,
      favorites,
      isDarkMode
    ]
  );

  const favoritesValue = useMemo(() => ({ favorites, toggleFavorite }), [favorites, toggleFavorite]);
  const quoteValue = useMemo<QuoteValue>(
    () => ({ pricingQuote, quoteParams, isQuoteLoading, quoteError, refreshQuote }),
    [pricingQuote, quoteParams, isQuoteLoading, quoteError, refreshQuote],
  );
  return (
    <SawariContext.Provider value={contextValue}>
      <QuoteContext.Provider value={quoteValue}>
        <ThemeContext.Provider value={isDarkMode}>
          <FavoritesContext.Provider value={favoritesValue}>{children}</FavoritesContext.Provider>
        </ThemeContext.Provider>
      </QuoteContext.Provider>
    </SawariContext.Provider>
  );
}

export function useSawari() {
  const context = useContext(SawariContext);
  if (!context) {
    throw new Error('useSawari must be used within a SawariProvider');
  }
  return context;
}