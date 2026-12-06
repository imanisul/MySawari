import { ImageSourcePropType } from 'react-native';
import { resolveVehicleImageKey, VehicleImageMeta } from './vehicleImageMatcher';

export type { VehicleImageMeta };
export { resolveVehicleImageKey };

export const vehicleImages: Record<string, ImageSourcePropType> = {
  // Cars — verified fleet & studio assets
  'alto_800': require('../assets/images/vehicles/alto_800.jpg'),
  'alto_k10': require('../assets/images/vehicles/alto_k10.jpg'),
  'santro': require('../assets/images/swift.jpg'),
  'wagonr': require('../assets/images/vehicles/wagonr.jpg'),
  'grand_i10': require('../assets/images/vehicles/grand_i10.jpg'),
  'ignis': require('../assets/images/vehicles/ignis.jpg'),
  'tiago': require('../assets/images/vehicles/tiago.jpg'),
  'glanza': require('../assets/images/vehicles/glanza.jpg'),
  'tigor': require('../assets/images/vehicles/tigor.jpg'),
  'baleno': require('../assets/images/vehicles/baleno.jpg'),
  'punch': require('../assets/images/vehicles/punch.jpg'),
  'dzire': require('../assets/images/vehicles/amaze.jpg'),
  'aura': require('../assets/images/vehicles/aura.jpg'),
  'i20': require('../assets/images/vehicles/i20.jpg'),
  'altroz': require('../assets/images/vehicles/altroz.jpg'),
  'ciaz': require('../assets/images/vehicles/ciaz.jpg'),
  'fronx': require('../assets/images/vehicles/fronx.jpg'),
  'taisor': require('../assets/images/vehicles/taisor.jpg'),
  'brezza': require('../assets/images/vehicles/brezza.jpg'),
  'xuv300': require('../assets/images/vehicles/xuv300.jpg'),
  'nexon': require('../assets/images/vehicles/nexon.jpg'),
  'triber': require('../assets/images/vehicles/creta.jpg'),
  'bolero': require('../assets/images/vehicles/bolero.jpg'),
  'scorpio': require('../assets/images/vehicles/scorpio.jpg'),
  'innova_hycross': require('../assets/images/vehicles/innova_hycross.jpg'),
  'creta': require('../assets/images/vehicles/creta.jpg'),
  'celerio': require('../assets/images/vehicles/celerio.jpg'),
  'ertiga': require('../assets/images/vehicles/ertiga.jpg'),
  'venue': require('../assets/images/vehicles/venue.jpg'),
  'amaze': require('../assets/images/vehicles/amaze.jpg'),
  'swift': require('../assets/images/vehicles/swift.jpg'),
  'exter': require('../assets/images/vehicles/exter.jpg'),
  'magnite': require('../assets/images/vehicles/magnite.jpg'),
  'rumion': require('../assets/images/vehicles/rumion.jpg'),
  'curvv': require('../assets/images/vehicles/curvv.jpg'),
  'seltos': require('../assets/images/seltos.jpg'),

  // Bikes & Scooters — studio stock & verified fleet assets
  'pleasure': require('../assets/images/vehicles/pleasure.jpg'),
  'yamaha_fascino': require('../assets/images/vehicles/yamaha_fascino.jpg'),
  'activa_6g': require('../assets/images/vehicles/activa_6g.jpg'),
  'jupiter_blue': require('../assets/images/vehicles/jupiter_blue.jpg'),
  'jupiter_red': require('../assets/images/vehicles/jupiter_red.jpg'),
  'ntorq': require('../assets/images/vehicles/ntorq.jpg'),
  'ntorq_red': require('../assets/images/vehicles/ntorq_red.jpg'),
  'ntorq_blue': require('../assets/images/vehicles/ntorq_blue.jpg'),
  'ntorq_grey': require('../assets/images/vehicles/ntorq_grey.jpg'),
  'ntorq_white': require('../assets/images/vehicles/ntorq_white.jpg'),
  'avenis': require('../assets/images/vehicles/avenis.jpg'),
  'xoom': require('../assets/images/vehicles/xoom.jpg'),
  'hunter_350': require('../assets/images/vehicles/hunter_350.jpg'),
  'hunter_blue': require('../assets/images/vehicles/hunter_blue.jpg'),
  'scram_411': require('../assets/images/vehicles/scram_411.jpg'),
  'jawa': require('../assets/images/vehicles/jawa.jpg'),
  'xpulse_200': require('../assets/images/vehicles/xpulse_200.jpg'),
};

export const getVehicleImage = (
  vehicleName: string,
  isBike?: boolean,
  meta?: VehicleImageMeta,
): ImageSourcePropType => {
  const key = resolveVehicleImageKey(vehicleName, isBike, meta);
  if (vehicleImages[key]) return vehicleImages[key];
  return isBike ? vehicleImages.hunter_350 : vehicleImages.swift;
};
