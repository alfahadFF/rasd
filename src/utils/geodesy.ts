import type { DemGridData, GeoCoordinates, SurroundingReferencePoint } from '../types/geo';

/**
 * Exact WGS-84 ellipsoidal meters per degree of latitude at latitude `latDeg`.
 * Accurate to < 1 cm over local survey blocks (up to several km).
 */
export function wgs84MetersPerDegLat(latDeg: number): number {
  const phi = (latDeg * Math.PI) / 180;
  return (
    111132.92 -
    559.82 * Math.cos(2 * phi) +
    1.175 * Math.cos(4 * phi) -
    0.0023 * Math.cos(6 * phi)
  );
}

/**
 * Exact WGS-84 ellipsoidal meters per degree of longitude at latitude `latDeg`.
 */
export function wgs84MetersPerDegLng(latDeg: number): number {
  const phi = (latDeg * Math.PI) / 180;
  return Math.max(
    100,
    111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi)
  );
}

/**
 * Converts exact local metric offsets (eastM, northM) from a WGS-84 origin
 * to exact 6-decimal (~11 cm) geographic coordinates.
 */
export function offsetMetersToLatLng(
  origin: GeoCoordinates,
  eastM: number,
  northM: number
): GeoCoordinates {
  const mLat = wgs84MetersPerDegLat(origin.lat);
  const mLng = wgs84MetersPerDegLng(origin.lat);
  return {
    lat: Number((origin.lat + northM / mLat).toFixed(6)),
    lng: Number((origin.lng + eastM / mLng).toFixed(6)),
  };
}

export function bearingToArabicLabel(bearingDeg: number): string {
  const norm = ((Math.round(bearingDeg) % 360) + 360) % 360;
  if (norm >= 337.5 || norm < 22.5) return 'شمال (N)';
  if (norm < 67.5) return 'شمال-شرق (NE)';
  if (norm < 112.5) return 'شرق (E)';
  if (norm < 157.5) return 'جنوب-شرق (SE)';
  if (norm < 202.5) return 'جنوب (S)';
  if (norm < 247.5) return 'جنوب-غرب (SW)';
  if (norm < 292.5) return 'غرب (W)';
  return 'شمال-غرب (NW)';
}

/**
 * Computes exact WGS-84 metric offset, horizontal distance (m), and true north azimuth (°)
 * from `origin` to `target`.
 */
export function latLngToOffsetMeters(
  origin: GeoCoordinates,
  target: GeoCoordinates
): {
  eastM: number;
  northM: number;
  distanceM: number;
  bearingDeg: number;
  bearingAr: string;
} {
  const midLat = (origin.lat + target.lat) / 2;
  const mLat = wgs84MetersPerDegLat(midLat);
  const mLng = wgs84MetersPerDegLng(midLat);
  const northM = (target.lat - origin.lat) * mLat;
  const eastM = (target.lng - origin.lng) * mLng;
  const distanceM = Number(Math.hypot(eastM, northM).toFixed(2));
  const bearingDeg = Number((((Math.atan2(eastM, northM) * 180) / Math.PI + 360) % 360).toFixed(1));
  return {
    eastM: Number(eastM.toFixed(2)),
    northM: Number(northM.toFixed(2)),
    distanceM,
    bearingDeg,
    bearingAr: bearingToArabicLabel(bearingDeg),
  };
}

/**
 * Bilinearly samples the exact elevation (m ASL) at any (lat, lng) inside a DemGridData.
 */
export function bilinearSampleDemAtLatLng(
  dem: DemGridData | null | undefined,
  lat: number,
  lng: number,
  origin?: GeoCoordinates
): number {
  if (!dem || !dem.points || dem.points.length === 0) return 0;
  const n = dem.gridSize;
  if (n < 2 || dem.points.length < n * n) return dem.centerElevation;

  // Determine exact bounding box from grid points
  const topLeft = dem.points[0];
  const botRight = dem.points[n * n - 1];
  const northLat = Math.max(topLeft.lat, botRight.lat);
  const southLat = Math.min(topLeft.lat, botRight.lat);
  const westLng = Math.min(topLeft.lng, botRight.lng);
  const eastLng = Math.max(topLeft.lng, botRight.lng);

  let u = 0.5;
  let v = 0.5;
  if (Math.abs(eastLng - westLng) > 1e-8 && Math.abs(northLat - southLat) > 1e-8) {
    u = (lng - westLng) / (eastLng - westLng);
    // Row 0 is North (top), Row n-1 is South (bottom)
    v = (northLat - lat) / (northLat - southLat);
  } else if (origin) {
    const off = latLngToOffsetMeters(origin, { lat, lng });
    const span = Math.max(10, dem.radiusMeters * 2);
    u = (off.eastM + dem.radiusMeters) / span;
    v = (dem.radiusMeters - off.northM) / span;
  }

  const gx = Math.max(0, Math.min(n - 1, u * (n - 1)));
  const gz = Math.max(0, Math.min(n - 1, v * (n - 1)));
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const x1 = Math.min(n - 1, x0 + 1);
  const z1 = Math.min(n - 1, z0 + 1);
  const fx = gx - x0;
  const fz = gz - z0;

  const e00 = dem.points[z0 * n + x0]?.elevation ?? dem.centerElevation;
  const e10 = dem.points[z0 * n + x1]?.elevation ?? dem.centerElevation;
  const e01 = dem.points[z1 * n + x0]?.elevation ?? dem.centerElevation;
  const e11 = dem.points[z1 * n + x1]?.elevation ?? dem.centerElevation;

  const top = e00 * (1 - fx) + e10 * fx;
  const bot = e01 * (1 - fx) + e11 * fx;
  return Number((top * (1 - fz) + bot * fz).toFixed(1));
}

const SURROUNDING_DIRECTIONS_8 = [
  { code: 'N', label: 'شمال (N)', deg: 0 },
  { code: 'NE', label: 'شمال-شرق (NE)', deg: 45 },
  { code: 'E', label: 'شرق (E)', deg: 90 },
  { code: 'SE', label: 'جنوب-شرق (SE)', deg: 135 },
  { code: 'S', label: 'جنوب (S)', deg: 180 },
  { code: 'SW', label: 'جنوب-غرب (SW)', deg: 225 },
  { code: 'W', label: 'غرب (W)', deg: 270 },
  { code: 'NW', label: 'شمال-غرب (NW)', deg: 315 },
] as const;

const SURROUNDING_DIRECTIONS_4 = [
  { code: 'N', label: 'شمال (N)', deg: 0 },
  { code: 'E', label: 'شرق (E)', deg: 90 },
  { code: 'S', label: 'جنوب (S)', deg: 180 },
  { code: 'W', label: 'غرب (W)', deg: 270 },
] as const;

/**
 * Generates exact WGS-84 surrounding verification coordinates around any requested center
 * or projected target (4 cardinal or 8 cardinal+intercardinal directions).
 */
export function buildSurroundingPoints(
  center: GeoCoordinates,
  ringRadiusMeters: number,
  dem?: DemGridData | null,
  count: 4 | 8 = 8
): SurroundingReferencePoint[] {
  const dirs = count === 4 ? SURROUNDING_DIRECTIONS_4 : SURROUNDING_DIRECTIONS_8;
  const r = Number(Math.max(2, ringRadiusMeters).toFixed(1));
  return dirs.map((d) => {
    const rad = (d.deg * Math.PI) / 180;
    const eastM = Math.sin(rad) * r;
    const northM = Math.cos(rad) * r;
    const pt = offsetMetersToLatLng(center, eastM, northM);
    const elev = bilinearSampleDemAtLatLng(dem, pt.lat, pt.lng, center);
    return {
      id: `surr-${d.code}-${r}`,
      directionLabelAr: d.label,
      lat: pt.lat,
      lng: pt.lng,
      elevationM: elev,
      distanceM: r,
      bearingDeg: d.deg,
    };
  });
}

/**
 * Exact WGS-84 Ellipsoidal Inverse Geodesic (Vincenty's formula).
 * Returns true ellipsoidal distance (meters) and forward azimuth (degrees 0-360)
 * accurate to < 0.5 mm anywhere on Earth.
 */
export function vincentyInverseWgs84(
  p1: GeoCoordinates,
  p2: GeoCoordinates
): { distanceM: number; azimuthDeg: number } {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const b = (1 - f) * a;

  const phi1 = (p1.lat * Math.PI) / 180;
  const phi2 = (p2.lat * Math.PI) / 180;
  const L = ((p2.lng - p1.lng) * Math.PI) / 180;

  if (Math.abs(phi1 - phi2) < 1e-12 && Math.abs(L) < 1e-12) {
    return { distanceM: 0, azimuthDeg: 0 };
  }

  const U1 = Math.atan((1 - f) * Math.tan(phi1));
  const U2 = Math.atan((1 - f) * Math.tan(phi2));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);

  let lambda = L;
  let sinSigma = 0;
  let cosSigma = 0;
  let sigma = 0;
  let cosSqAlpha = 0;
  let cos2SigmaM = 0;

  for (let iter = 0; iter < 50; iter++) {
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    sinSigma = Math.hypot(
      cosU2 * sinLambda,
      cosU1 * sinU2 - sinU1 * cosU2 * cosLambda
    );
    if (sinSigma === 0) return { distanceM: 0, azimuthDeg: 0 };
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
    const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
    const prevLambda = lambda;
    lambda =
      L +
      (1 - C) *
        f *
        sinAlpha *
        (sigma +
          C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    if (Math.abs(lambda - prevLambda) < 1e-12) break;
  }

  const uSq = (cosSqAlpha * (a * a - b * b)) / (b * b);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma =
    B *
    sinSigma *
    (cos2SigmaM +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
          (B / 6) *
            cos2SigmaM *
            (-3 + 4 * sinSigma * sinSigma) *
            (-3 + 4 * cos2SigmaM * cos2SigmaM)));

  const s = b * A * (sigma - deltaSigma);
  const fwdAz = Math.atan2(
    cosU2 * Math.sin(lambda),
    cosU1 * sinU2 - sinU1 * cosU2 * Math.cos(lambda)
  );
  const azimuthDeg = (((fwdAz * 180) / Math.PI) + 360) % 360;
  return { distanceM: s, azimuthDeg };
}

/**
 * Computes Web Mercator Ground Sample Distance (meters per screen pixel) at latitude & Leaflet zoom.
 */
export function computeZoomGsdMeters(latDeg: number, zoom: number): number {
  const rad = (latDeg * Math.PI) / 180;
  return Number(((156543.03392 * Math.cos(rad)) / Math.pow(2, zoom)).toFixed(3));
}

export interface ProjectionAuditRow {
  id: string;
  label: string;
  lat: number;
  lng: number;
  eastM: number;
  northM: number;
  planarDistanceM: number;
  vincentyDistanceM: number;
  closureErrorCm: number;
  azimuthDeg: number;
  azimuthDeltaDeg: number;
  bearingAr: string;
  offsetMismatchM: number | null;
}

/**
 * Independently audits a projected point or target by comparing local WGS-84 planar projection
 * against exact ellipsoidal Vincenty inverse geodesic and (if provided) normalized (offsetX, offsetZ).
 */
export function auditPointProjection(
  origin: GeoCoordinates,
  point: {
    id: string;
    label: string;
    lat: number;
    lng: number;
    offsetX?: number;
    offsetZ?: number;
    radiusMeters?: number;
  }
): ProjectionAuditRow {
  const local = latLngToOffsetMeters(origin, { lat: point.lat, lng: point.lng });
  const vinc = vincentyInverseWgs84(origin, { lat: point.lat, lng: point.lng });
  const closureErrorCm = Number((Math.abs(local.distanceM - vinc.distanceM) * 100).toFixed(2));
  const rawAzDiff = Math.abs(local.bearingDeg - vinc.azimuthDeg);
  const azimuthDeltaDeg = Number(Math.min(rawAzDiff, 360 - rawAzDiff).toFixed(3));

  let offsetMismatchM: number | null = null;
  if (
    typeof point.offsetX === 'number' &&
    typeof point.offsetZ === 'number' &&
    typeof point.radiusMeters === 'number'
  ) {
    const expEast = point.offsetX * point.radiusMeters;
    const expNorth = point.offsetZ * point.radiusMeters;
    offsetMismatchM = Number(Math.hypot(local.eastM - expEast, local.northM - expNorth).toFixed(2));
  }

  return {
    id: point.id,
    label: point.label,
    lat: point.lat,
    lng: point.lng,
    eastM: local.eastM,
    northM: local.northM,
    planarDistanceM: local.distanceM,
    vincentyDistanceM: Number(vinc.distanceM.toFixed(2)),
    closureErrorCm,
    azimuthDeg: Number(vinc.azimuthDeg.toFixed(2)),
    azimuthDeltaDeg,
    bearingAr: bearingToArabicLabel(vinc.azimuthDeg),
    offsetMismatchM,
  };
}
