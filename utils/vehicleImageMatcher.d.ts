export interface VehicleImageMeta {
  color?: string;
  model?: string;
  variant?: string;
  vehicleType?: string;
  category?: string;
}

export function resolveVehicleImageKey(
  vehicleName: string,
  isBike?: boolean,
  meta?: VehicleImageMeta,
): string;
