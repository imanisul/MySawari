import { useLocalSearchParams } from 'expo-router';

/** Top Deals (under a day) include only 150 km, then ₹5 for every extra km. A normal 1-day booking gets oneDayKm(type); unlimited from 2 days. */
export const TOP_DEAL_KM = 150;
/** 1-day allowance: 250 km for bikes and scooties (both are type 'Bike'), 300 km for cars. */
export const oneDayKm = (type?: string) => (type === 'Bike' ? 250 : 300);
export const TOP_DEAL_EXTRA_KM_RATE = 5;

export const useIsTopDeal = () => useLocalSearchParams<{ isTopDeal?: string }>().isTopDeal === 'true';
