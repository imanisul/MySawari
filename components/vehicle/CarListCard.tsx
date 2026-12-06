import React, { useRef, useState } from 'react';
import { prefetchCarGallery } from '@/hooks/useVehicles';
import { NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from '@/utils/haptics';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { LoadingImage } from '@/components/common/LoadingImage';
import { Car, getAvailability, MIN_PUBLIC_REVIEW_RATING, parseDayLabel, bestFor, nameWithYear } from '@/utils/sawari';
export { bestFor };
import { formatCurrency } from '@/services/backend/pricingEngine';
import { API } from '@/services/backend/api';
import { useSawari, useFavorites } from '@/context/SawariContext';
import { ActivityAPI } from '@/services/api/activity';
import { HeartIcon } from '@/components/vehicle/HeartIcon';
import { useDetailsPalette } from '@/components/vehicle/details/detailsPalette';
import { memberPriceFor } from '@/screens/Membership/MembershipScreen';
import { clearMembershipPopupShown } from '@/components/vehicle/details/MembershipSavedPopup';

/**
 * Vehicle card (Figma "Explore": photo carousel with a "Best for …" tag and heart, name with the rating pill,
 * specs with the review count, price, and "View Details" or "Available from …").
 * Used by Explore, Search results and Wishlist. Everything shown comes from the vehicle record, its reviews and
 * nothing else — the price is the vehicle's real day rate.
 */
type CarListCardProps = {
  car: Car;
  isExplore?: boolean;
  effectiveDateRange?: string;
  onIntercept?: () => void;
  onPressOverride?: () => void;
  /** Top Deals: the amount to pay for the deal's window (and the real price struck through) instead of "₹X/day". */
  dealPrice?: number;
  dealOriginal?: number;
  style?: any;
};

const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "13 Oct" -> "13 oct." as in the design's card link. */
const shortAvail = (label?: string) => (label ? `${label.split(' ')[0]} ${(label.split(' ')[1] || '').toLowerCase()}.` : '');
/** "13 Oct" -> "13 October" (car details strip). */
export const longAvail = (label?: string) => {
  const n = parseDayLabel(label);
  if (n === null) return label || '';
  const d = new Date(n * 86400000);
  return `${d.getUTCDate()} ${MONTH_FULL[d.getUTCMonth()]}`;
};



const PHOTO_PEEK = 0; // full photo per swipe (no peek of the next one)
const PHOTO_GAP = 0;

const CarListCardUI = React.memo(function CarListCardUI({ car, style, onCarPress, dealPrice, dealOriginal }: CarListCardProps & { onCarPress: () => void }) {
  const p = useDetailsPalette();
  const router = useRouter();
  const { favorites, toggleFavorite } = useFavorites();
  const { membership } = useSawari();
  const { width: windowWidth } = useWindowDimensions();
  // Photo width known synchronously: screen − 16 margin − 1 border − 4 card padding, each side (= 42). The photo
  // list snaps to its own width, so a page even 1–2 px wider than that left a growing gap at the start of each image.
  // Calculated once on render without onLayout state jumps so scrolling never stutters.
  // The real photo width replaces that estimate once laid out, so pages never stop half-way on any screen.
  const [measuredW, setMeasuredW] = useState(0);
  const width = measuredW || Math.max(0, windowWidth - 42);
  const [slide, setSlide] = useState(0);

  const availability = car.availability ?? getAvailability(car);
  const unavailable = car.isAvailable === false || !availability.available;
  const images = ((car.images && car.images.length ? car.images : [car.image]) as any[]).slice(0, 5);
  const fav = favorites.includes(car.id);
  const tag = bestFor(car);

  // Rating from real reviews (only fetched if car lacks rating to avoid 30 background calls during scroll).
  const needsReviews = car.rating === undefined && car.reviewCount === undefined;
  const { data: dbReviews = [] } = useQuery({
    queryKey: ['carReviews', car.id],
    queryFn: () => API.reviews.fetchByCarId(car.id),
    staleTime: 10 * 60 * 1000,
    enabled: needsReviews,
  });
  const reviews = [...(car.reviews || []), ...dbReviews].filter((r) => r.rating >= MIN_PUBLIC_REVIEW_RATING);
  const rating = car.rating ?? (reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : null);
  const reviewCount = car.reviewCount ? car.reviewCount + dbReviews.length : reviews.length;

  // The real day rate (the vehicle's pricePerDay from the server), never discounted here: membership and
  // coupon savings are applied only to the trip price on car details and payment.
  const seatsNum = parseInt(String(car.seats || ''), 10);
  const seats = car.type === 'Bike' ? null : (seatsNum ? `${seatsNum} Seater` : (car.seats ? String(car.seats) : null));
  const meta = [car.transmission, car.fuel, seats].filter(Boolean) as string[];

  // "Member Price": what the member's plan would take off this day rate (members see their own plan, others the
  // entry plan). Shown only on the plain day-rate card and only when it really saves something.
  const activePlan = membership?.plan && String(membership.plan).toLowerCase() !== 'none' && (!membership.expiresAt || new Date(membership.expiresAt) > new Date())
    ? String(membership.plan).toLowerCase().trim() : null;
  const memberPrice = dealPrice === undefined && car.perDay > 0 ? memberPriceFor(activePlan, car.perDay, car.perDay) : null;
  const showMember = memberPrice !== null && memberPrice < car.perDay;

  // Next photo peeks in at the edge; every photo snaps one at a time (the last one lines up with the right edge).
  const many = images.length > 1;
  const itemW = many ? width - PHOTO_PEEK : width;
  const step = itemW + PHOTO_GAP;
  const maxX = Math.max(0, images.length * step - PHOTO_GAP - width);
  const offsets = images.map((_, i) => Math.min(i * step, maxX));
  // Tracked while the finger moves (not only when it stops), so the photos either side are already loading.
  const onSwipe = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!step) return;
    const x = e.nativeEvent.contentOffset.x;
    const next = x >= maxX - 1 ? images.length - 1 : Math.min(images.length - 1, Math.max(0, Math.round(x / step)));
    if (next !== slide) setSlide(next);
  };

  return (
    <View style={[styles.wrap, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${car.name}, ${formatCurrency(car.perDay)} per day${unavailable && availability.nextAvailableFrom ? `, available from ${availability.nextAvailableFrom}` : ''}`}
        testID={`list-car-${car.id}`}
        onPress={onCarPress}
        style={({ pressed }) => [styles.card, { backgroundColor: p.summary, borderColor: p.deliveryBorder, opacity: pressed ? 0.92 : 1 }]}
      >
        {/* Photos */}
        <View
          style={[styles.photo, { backgroundColor: p.iconBg }]}
          onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w && Math.abs(w - width) > 0.5) setMeasuredW(w); }}
        >
          {width > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              onScroll={onSwipe}
              onMomentumScrollEnd={onSwipe}
              scrollEnabled={many}
              nestedScrollEnabled={true}
              directionalLockEnabled={true}
              scrollEventThrottle={16}
              snapToOffsets={offsets}
              snapToEnd={false}
              disableIntervalMomentum
              decelerationRate="fast"
              contentContainerStyle={{ gap: PHOTO_GAP }}
            >
              {images.map((img, i) => {
                const shouldRender = i === 0 || Math.abs(slide - i) <= 1;
                return (
                  <Pressable key={i} onPress={onCarPress} style={[{ width: itemW, height: '100%' }, many && { borderRadius: 8, overflow: 'hidden' }]}>
                    {shouldRender ? (
                      <LoadingImage source={img} fallbackSource={car.fallbackImage} contentFit="cover" transition={150} recyclingKey={`${car.id}-${i}`} style={StyleSheet.absoluteFill} />
                    ) : (
                      <View style={[StyleSheet.absoluteFill, { backgroundColor: p.iconBg }]} />
                    )}
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
          {!!tag && (
            <View style={[styles.tag, { backgroundColor: p.navy }]}>
              <Text style={styles.tagText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Best for {tag}</Text>
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={fav ? 'Remove from wishlist' : 'Add to wishlist'}
            hitSlop={8}
            onPress={() => { Haptics.selectionAsync(); toggleFavorite(car.id); }}
            style={[styles.heart, { backgroundColor: p.summary }]}
          >
            <HeartIcon width={20} height={20} color={fav ? p.red : p.muted} filled={fav} />
          </Pressable>
          {images.length > 1 && (
            <View style={styles.dots} pointerEvents="none">
              {images.map((_, i) => (
                <View key={i} style={[styles.dot, i === slide ? styles.dotOn : null]} />
              ))}
            </View>
          )}
        </View>

        {/* Details */}
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[styles.name, { color: p.fg }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{nameWithYear(car)}</Text>
              <View style={styles.metaRow}>
                {meta.map((m, i) => (
                  <React.Fragment key={m}>
                    {i > 0 && <View style={[styles.metaDot, { backgroundColor: p.muted }]} />}
                    <Text style={[styles.meta, { color: p.muted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{m}</Text>
                  </React.Fragment>
                ))}
              </View>
            </View>
            {rating !== null && reviewCount > 0 && (
              <View style={styles.ratingCol}>
                <View style={[styles.ratingPill, { backgroundColor: p.navy }]}>
                  <Text style={[styles.ratingText, { color: p.onNavy }]}>{Number(rating || 0).toFixed(1)}</Text>
                  <Ionicons name="star" size={14} color={p.star} />
                </View>
                <Text style={[styles.reviews, { color: p.sub }]}>({reviewCount} Reviews)</Text>
              </View>
            )}
          </View>
          <View style={styles.priceBar}>
            <View style={styles.priceWrap}>
              <View style={styles.priceRow}>
                <Text style={[styles.price, { color: p.fg }]}>{formatCurrency(dealPrice ?? car.perDay)}</Text>
                {dealPrice === undefined ? (
                  showMember ? null : <Text style={[styles.perDay, { color: p.muted }]}>/day</Text>
                ) : dealOriginal !== undefined && Math.round(dealOriginal) > Math.round(dealPrice) ? (
                  <Text style={[styles.perDay, { color: p.muted, textDecorationLine: 'line-through' }]}>{formatCurrency(dealOriginal)}</Text>
                ) : null}
              </View>
              {showMember && (
                // Tapping the member price opens the Membership page (its own tap — it doesn't open the car).
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Member price ${formatCurrency(memberPrice as number)}. View membership`}
                  hitSlop={6}
                  onPress={() => { Haptics.selectionAsync(); router.push('/membership'); }}
                  style={({ pressed }) => [styles.memberPill, pressed && { opacity: 0.75 }]}
                >
                  <Ionicons name="lock-open" size={10} color="#FBBF0F" />
                  <Text style={styles.memberText} numberOfLines={1}>Member Price {formatCurrency(memberPrice as number)}</Text>
                </Pressable>
              )}
            </View>
            {unavailable ? (
              <View style={styles.linkRow}>
                <Text style={[styles.availText, { color: (availability.availableToday || availability.nextAvailableFrom) && availability.reason !== 'service' ? p.green : p.red }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {(availability.nextAvailableFrom ? `Available from ${shortAvail(availability.nextAvailableFrom)}` : availability.headline)}
                </Text>
                <Feather name="chevron-right" size={13} color={(availability.availableToday || availability.nextAvailableFrom) && availability.reason !== 'service' ? p.green : p.red} />
              </View>
            ) : (
              <View style={styles.linkRow}>
                <Text style={[styles.viewText, { color: p.muted }]}>View Details</Text>
                <Feather name="chevron-right" size={13} color={p.muted} />
              </View>
            )}
          </View>
        </View>
      </Pressable>
    </View>
  );
});

export const CarListCard = React.memo(function CarListCard(props: CarListCardProps) {
  const { selectCar, dateRange: globalDateRange, setDateRange } = useSawari();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // The press handler must keep one identity: the card underneath is memoised, and a new function on every context
  // change redrew the whole list (70 cards) at the very moment a car was tapped — the screen stuttered / shook.
  // It reads the latest values from this ref instead.
  const latest = useRef({ props, selectCar, globalDateRange, setDateRange, busy });
  latest.current = { props, selectCar, globalDateRange, setDateRange, busy };

  const handleCarPress = React.useCallback(() => {
    const { props: pr, selectCar: select, globalDateRange: global, setDateRange: setRange, busy: isBusy } = latest.current;
    if (isBusy) return;
    setBusy(true);
    setTimeout(() => setBusy(false), 500);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    ActivityAPI.logActivity('click_car', 'CarListCard', { carId: pr.car.id, carName: pr.car.name });
    if (pr.onPressOverride) {
      pr.onPressOverride();
      return;
    }
    select(pr.car);
    prefetchCarGallery(pr.car);
    clearMembershipPopupShown(pr.car.id);
    const dateRange = pr.effectiveDateRange ?? global;
    const isDateSelected = !!dateRange && !dateRange.includes('Select') && dateRange !== 'All Dates';

    if (!isDateSelected && pr.onIntercept) {
      pr.onIntercept();
    } else {
      const wanted = pr.effectiveDateRange || '';
      // Only when it actually differs: setting the same value again still re-rendered Explore and the new screen
      // right as the transition started.
      if ((pr.isExplore || (pr.effectiveDateRange && pr.effectiveDateRange !== global)) && wanted !== global) {
        setRange(wanted);
      }
      router.push('/car-details');
    }
  }, [router]);

  return <CarListCardUI {...props} onCarPress={handleCarPress} />;
});

const styles = StyleSheet.create({
  wrap: { marginBottom: 12, marginHorizontal: 16 },
  // Figma: card padding 4/4/8, 8 between the photo and the details (351×212 photo, 8px radius, 6 inset for tag, heart and dots; tag 28 high, heart 32 with a 20 icon).
  card: { borderWidth: 1, borderRadius: 12, paddingTop: 4, paddingHorizontal: 4, paddingBottom: 8 },
  photo: { height: 212, borderRadius: 8, overflow: 'hidden' },
  tag: { position: 'absolute', top: 6, left: 6, borderRadius: 20, paddingHorizontal: 10, height: 28, justifyContent: 'center', maxWidth: '70%' },
  tagText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11, lineHeight: 16.5, color: '#FFFFFF' },
  heart: { position: 'absolute', top: 6, right: 6, width: 32, height: 32, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  // Dots: the current one is a 16×4 white pill, the others 4×4 Neutral/300, 5 apart.
  dots: { position: 'absolute', bottom: 6, alignSelf: 'center', flexDirection: 'row', gap: 5, alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 20, backgroundColor: '#D4D4D4' },
  dotOn: { width: 16, backgroundColor: '#FFFFFF' },
  body: { marginTop: 8, gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, gap: 8 },
  name: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 17, lineHeight: 26 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaDot: { width: 3, height: 3, borderRadius: 2 },
  meta: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 13, lineHeight: 20, flexShrink: 1 },
  ratingCol: { alignItems: 'center', gap: 4 },
  ratingPill: { flexDirection: 'row', alignItems: 'center', gap: 2, borderRadius: 20, minHeight: 28, paddingTop: 4, paddingRight: 9, paddingBottom: 4, paddingLeft: 10 },
  ratingText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 13, lineHeight: 20 },
  reviews: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 11, lineHeight: 16.5 },
  // Price row: 25 high, 4 side padding; the price and the struck rate are trimmed to cap height (Figma leading-trim: cap).
  priceBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 25, paddingHorizontal: 4 },
  priceWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  // Member pill: 22 high, 6/10 padding, 4 between the lock and the text, #6B5AED.
  memberPill: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 22, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 20, backgroundColor: '#6B5AED' },
  memberText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 9, lineHeight: 10, letterSpacing: 0.18, color: '#FFFFFF', includeFontPadding: false },
  priceRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  price: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 19, lineHeight: 28.5, marginTop: -7.85, marginBottom: -6.5, includeFontPadding: false },
  strike: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 13, lineHeight: 16, textDecorationLine: 'line-through', marginTop: -3.6, marginBottom: -2.7, includeFontPadding: false },
  perDay: { fontFamily: 'PlusJakartaSans_500Medium', fontSize: 13, lineHeight: 16, marginTop: -3.6, marginBottom: -2.7, includeFontPadding: false },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  viewText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11, lineHeight: 16.5, textDecorationLine: 'underline' },
  availText: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11, lineHeight: 16.5 },
});