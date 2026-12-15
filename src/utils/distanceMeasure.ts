import {
  bearingToArabicLabel,
  bilinearSampleDemAtLatLng,
  wgs84MetersPerDegLat,
  wgs84MetersPerDegLng,
} from './geodesy';
import type { DemGridData, GeoCoordinates } from '../types/geo';

export type DistanceMeasureMode = 'two_point' | 'multi_point';

export interface MeasurePoint {
  id: string;
  lat: number;
  lng: number;
  label?: string;
}

export interface ElevationProfileSample {
  distanceFromStartM: number;
  elevationM: number;
  lat: number;
  lng: number;
}

export interface LiveElevationProfileData {
  sourceLabel: string;
  vertexElevationsM: number[];
  profile: ElevationProfileSample[];
  minElevationM: number;
  maxElevationM: number;
  totalAscentM: number;
  totalDescentM: number;
  maxLocalSlopeDeg: number;
}

export interface MeasureSegmentMetrics {
  index: number;
  from: MeasurePoint;
  to: MeasurePoint;
  distanceM: number;
  eastM: number;
  northM: number;
  bearingDeg: number;
  backBearingDeg: number;
  bearingAr: string;
  fromElevM: number | null;
  toElevM: number | null;
  deltaElevM: number | null;
  slopeDistanceM: number | null;
  slopeAngleDeg: number | null;
  signedSlopeAngleDeg: number | null;
  gradePct: number | null;
  slopeClassAr: string | null;
}

export interface MeasurePathSummary {
  segments: MeasureSegmentMetrics[];
  totalDistanceM: number;
  totalSlopeDistanceM: number | null;
  directDistanceM: number;
  directBearingDeg: number;
  directBackBearingDeg: number;
  directBearingAr: string;
  directEastM: number;
  directNorthM: number;
  startElevM: number | null;
  endElevM: number | null;
  netDeltaElevM: number | null;
  directSlopeAngleDeg: number | null;
  directSignedSlopeAngleDeg: number | null;
  directGradePct: number | null;
  directSlopeClassAr: string | null;
}

const EARTH_MEAN_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export const ARABIC_POINT_LETTERS = [
  'أ',
  'ب',
  'ج',
  'د',
  'هـ',
  'و',
  'ز',
  'ح',
  'ط',
  'ي',
  'ك',
  'ل',
] as const;

export function getMeasurePointTag(index: number): string {
  return ARABIC_POINT_LETTERS[index] ?? String(index + 1);
}

export function classifyTopographicSlopeAr(absSlopeDeg: number): string {
  if (absSlopeDeg < 1.5) return 'أرض شبه مستوية';
  if (absSlopeDeg < 5) return 'انحدار لطيف';
  if (absSlopeDeg < 12) return 'انحدار متوسط';
  if (absSlopeDeg < 25) return 'منحدر حاد';
  return 'جرف شديد الانحدار';
}

/**
 * Checks whether a geographic coordinate lies inside the loaded DEM grid's actual bounding box.
 */
export function isPointInsideDemBounds(
  dem: DemGridData | null | undefined,
  pt: GeoCoordinates
): boolean {
  if (!dem || !dem.points || dem.points.length < 4) return false;
  const n = dem.gridSize;
  if (n < 2 || dem.points.length < n * n) return false;
  const topLeft = dem.points[0];
  const botRight = dem.points[n * n - 1];
  const north = Math.max(topLeft.lat, botRight.lat);
  const south = Math.min(topLeft.lat, botRight.lat);
  const west = Math.min(topLeft.lng, botRight.lng);
  const east = Math.max(topLeft.lng, botRight.lng);
  return pt.lat >= south && pt.lat <= north && pt.lng >= west && pt.lng <= east;
}

/**
 * Exact point-to-point geodesic distance, local metric ΔE/ΔN, and true-north azimuth.
 * Uses WGS-84 ellipsoidal tangent expansion for local distances (< 15 km) for sub-cm precision,
 * and spherical geodesic Haversine + forward azimuth for long distances (>= 15 km).
 */
export function computePointToPointGeodesic(
  from: GeoCoordinates,
  to: GeoCoordinates
): {
  distanceM: number;
  eastM: number;
  northM: number;
  bearingDeg: number;
  backBearingDeg: number;
  bearingAr: string;
} {
  const dLatDeg = to.lat - from.lat;
  const dLngDeg = to.lng - from.lng;
  const midLat = (from.lat + to.lat) / 2;

  const mLat = wgs84MetersPerDegLat(midLat);
  const mLng = wgs84MetersPerDegLng(midLat);
  const northM = dLatDeg * mLat;
  const eastM = dLngDeg * mLng;
  const localDistM = Math.hypot(eastM, northM);

  let distanceM = localDistM;
  let bearingDeg = ((Math.atan2(eastM, northM) * RAD_TO_DEG) + 360) % 360;

  if (localDistM >= 15000) {
    const phi1 = from.lat * DEG_TO_RAD;
    const phi2 = to.lat * DEG_TO_RAD;
    const dPhi = (to.lat - from.lat) * DEG_TO_RAD;
    const dLambda = (to.lng - from.lng) * DEG_TO_RAD;

    const sinHalfPhi = Math.sin(dPhi / 2);
    const sinHalfLam = Math.sin(dLambda / 2);
    const a =
      sinHalfPhi * sinHalfPhi +
      Math.cos(phi1) * Math.cos(phi2) * sinHalfLam * sinHalfLam;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
    distanceM = EARTH_MEAN_RADIUS_M * c;

    const y = Math.sin(dLambda) * Math.cos(phi2);
    const x =
      Math.cos(phi1) * Math.sin(phi2) -
      Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
    bearingDeg = ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
  }

  if (distanceM < 1e-6) {
    bearingDeg = 0;
  }

  const roundedBearing = Number(bearingDeg.toFixed(1)) % 360;
  const backBearingDeg = Number(((roundedBearing + 180) % 360).toFixed(1));

  return {
    distanceM: Number(distanceM.toFixed(2)),
    eastM: Number(eastM.toFixed(2)),
    northM: Number(northM.toFixed(2)),
    bearingDeg: roundedBearing,
    backBearingDeg,
    bearingAr: bearingToArabicLabel(roundedBearing),
  };
}

/**
 * Computes full segment-by-segment and cumulative measurements for an ordered list of points,
 * including live elevation difference (ΔZ in meters), topographic slope angle (°), gradient (%),
 * and 3D slope distance using live Copernicus 30m DEM elevations or local DEM bilinear fallback.
 */
export function computeMeasurePathSummary(
  points: MeasurePoint[],
  dem?: DemGridData | null,
  demOrigin?: GeoCoordinates,
  liveVertexElevations?: number[] | null
): MeasurePathSummary {
  const resolveElev = (idx: number, pt: GeoCoordinates): number | null => {
    if (
      liveVertexElevations &&
      liveVertexElevations.length === points.length &&
      typeof liveVertexElevations[idx] === 'number' &&
      Number.isFinite(liveVertexElevations[idx])
    ) {
      return Number(liveVertexElevations[idx].toFixed(1));
    }
    if (isPointInsideDemBounds(dem, pt)) {
      return bilinearSampleDemAtLatLng(dem, pt.lat, pt.lng, demOrigin);
    }
    return null;
  };

  if (points.length < 2) {
    const singleElev = points.length === 1 ? resolveElev(0, points[0]) : null;
    return {
      segments: [],
      totalDistanceM: 0,
      totalSlopeDistanceM: null,
      directDistanceM: 0,
      directBearingDeg: 0,
      directBackBearingDeg: 180,
      directBearingAr: 'شمال (N)',
      directEastM: 0,
      directNorthM: 0,
      startElevM: singleElev,
      endElevM: null,
      netDeltaElevM: null,
      directSlopeAngleDeg: null,
      directSignedSlopeAngleDeg: null,
      directGradePct: null,
      directSlopeClassAr: null,
    };
  }

  const segments: MeasureSegmentMetrics[] = [];
  let totalDistanceM = 0;
  let totalSlopeAcc = 0;
  let allHaveSlope = true;

  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i];
    const to = points[i + 1];
    const geo = computePointToPointGeodesic(from, to);
    const fromElevM = resolveElev(i, from);
    const toElevM = resolveElev(i + 1, to);

    let deltaElevM: number | null = null;
    let slopeDistanceM: number | null = null;
    let slopeAngleDeg: number | null = null;
    let signedSlopeAngleDeg: number | null = null;
    let gradePct: number | null = null;
    let slopeClassAr: string | null = null;

    if (fromElevM !== null && toElevM !== null) {
      deltaElevM = Number((toElevM - fromElevM).toFixed(1));
      slopeDistanceM = Number(Math.hypot(geo.distanceM, deltaElevM).toFixed(2));
      if (geo.distanceM >= 0.2) {
        const absDeg = (Math.atan2(Math.abs(deltaElevM), geo.distanceM) * RAD_TO_DEG);
        slopeAngleDeg = Number(absDeg.toFixed(1));
        signedSlopeAngleDeg = Number(
          ((Math.atan2(deltaElevM, geo.distanceM) * RAD_TO_DEG)).toFixed(1)
        );
        gradePct = Number(((Math.abs(deltaElevM) / geo.distanceM) * 100).toFixed(1));
        slopeClassAr = classifyTopographicSlopeAr(absDeg);
      } else {
        slopeAngleDeg = 0;
        signedSlopeAngleDeg = 0;
        gradePct = 0;
        slopeClassAr = 'أرض شبه مستوية';
      }
      totalSlopeAcc += slopeDistanceM;
    } else {
      allHaveSlope = false;
    }

    totalDistanceM += geo.distanceM;
    segments.push({
      index: i,
      from,
      to,
      distanceM: geo.distanceM,
      eastM: geo.eastM,
      northM: geo.northM,
      bearingDeg: geo.bearingDeg,
      backBearingDeg: geo.backBearingDeg,
      bearingAr: geo.bearingAr,
      fromElevM,
      toElevM,
      deltaElevM,
      slopeDistanceM,
      slopeAngleDeg,
      signedSlopeAngleDeg,
      gradePct,
      slopeClassAr,
    });
  }

  const first = points[0];
  const last = points[points.length - 1];
  const direct = computePointToPointGeodesic(first, last);
  const startElevM = resolveElev(0, first);
  const endElevM = resolveElev(points.length - 1, last);
  const netDeltaElevM =
    startElevM !== null && endElevM !== null ? Number((endElevM - startElevM).toFixed(1)) : null;

  let directSlopeAngleDeg: number | null = null;
  let directSignedSlopeAngleDeg: number | null = null;
  let directGradePct: number | null = null;
  let directSlopeClassAr: string | null = null;

  if (netDeltaElevM !== null) {
    if (direct.distanceM >= 0.2) {
      const absDeg = (Math.atan2(Math.abs(netDeltaElevM), direct.distanceM) * RAD_TO_DEG);
      directSlopeAngleDeg = Number(absDeg.toFixed(1));
      directSignedSlopeAngleDeg = Number(
        (Math.atan2(netDeltaElevM, direct.distanceM) * RAD_TO_DEG).toFixed(1)
      );
      directGradePct = Number(((Math.abs(netDeltaElevM) / direct.distanceM) * 100).toFixed(1));
      directSlopeClassAr = classifyTopographicSlopeAr(absDeg);
    } else {
      directSlopeAngleDeg = 0;
      directSignedSlopeAngleDeg = 0;
      directGradePct = 0;
      directSlopeClassAr = 'أرض شبه مستوية';
    }
  }

  return {
    segments,
    totalDistanceM: Number(totalDistanceM.toFixed(2)),
    totalSlopeDistanceM: allHaveSlope ? Number(totalSlopeAcc.toFixed(2)) : null,
    directDistanceM: direct.distanceM,
    directBearingDeg: direct.bearingDeg,
    directBackBearingDeg: direct.backBearingDeg,
    directBearingAr: direct.bearingAr,
    directEastM: direct.eastM,
    directNorthM: direct.northM,
    startElevM,
    endElevM,
    netDeltaElevM,
    directSlopeAngleDeg,
    directSignedSlopeAngleDeg,
    directGradePct,
    directSlopeClassAr,
  };
}

/**
 * Formats a metric distance into clean Arabic units:
 * - < 1 m: centimeters (`85 سم`)
 * - 1 m .. 999.99 m: meters (`42.85 م` or `245.4 م`)
 * - >= 1000 m: kilometers (`1.425 كم`)
 */
export function formatDistanceAr(meters: number): { value: string; unit: string; compact: string } {
  if (!Number.isFinite(meters) || meters < 0) {
    return { value: '0.00', unit: 'م', compact: '0.00 م' };
  }
  if (meters < 1) {
    const cm = Math.round(meters * 100);
    return { value: String(cm), unit: 'سم', compact: `${cm} سم` };
  }
  if (meters < 100) {
    const v = meters.toFixed(2);
    return { value: v, unit: 'م', compact: `${v} م` };
  }
  if (meters < 1000) {
    const v = meters.toFixed(1);
    return { value: v, unit: 'م', compact: `${v} م` };
  }
  const km = meters / 1000;
  const v = km >= 100 ? km.toFixed(1) : km >= 10 ? km.toFixed(2) : km.toFixed(3);
  return { value: v, unit: 'كم', compact: `${v} كم` };
}

/**
 * Parses a pasted coordinate string like "32.280812, 35.891405" or "32.280812 35.891405".
 */
export function parseManualCoordInput(raw: string): GeoCoordinates | null {
  const cleaned = raw.trim().replace(/[،;]/g, ',');
  const match = cleaned.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,\s]+\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  };
}

/**
 * Builds a clean Arabic plain-text measurement summary for clipboard copy.
 */
export function buildMeasureClipboardText(
  points: MeasurePoint[],
  summary: MeasurePathSummary,
  elevationProfile?: LiveElevationProfileData | null
): string {
  if (points.length < 2) return '';
  const lines: string[] = [];
  const totalFmt = formatDistanceAr(summary.totalDistanceM);
  lines.push(`قياس المسافة والانحدار الطبوغرافي (WGS-84) — راصد ألفا`);
  lines.push(
    points.length === 2
      ? `المسافة الأفقية بين (${getMeasurePointTag(0)}) و (${getMeasurePointTag(1)}): ${totalFmt.compact} (${summary.totalDistanceM} م)`
      : `إجمالي طول المسار (${points.length} نقاط): ${totalFmt.compact} (${summary.totalDistanceM} م) | الخط المباشر: ${formatDistanceAr(summary.directDistanceM).compact}`
  );
  lines.push(
    `السمت (الاتجاه): ${summary.directBearingDeg}° (${summary.directBearingAr}) | السمت العكسي: ${summary.directBackBearingDeg}°`
  );
  lines.push(
    `الإزاحة المترية: ΔE ${summary.directEastM >= 0 ? '+' : ''}${summary.directEastM} م | ΔN ${summary.directNorthM >= 0 ? '+' : ''}${summary.directNorthM} م`
  );
  if (
    summary.netDeltaElevM !== null &&
    summary.directSlopeAngleDeg !== null &&
    summary.totalSlopeDistanceM !== null
  ) {
    const dirLabel =
      summary.netDeltaElevM > 0 ? 'صعوداً' : summary.netDeltaElevM < 0 ? 'هبوطاً' : 'مستوٍ';
    lines.push(
      `فرق الارتفاع ΔZ: ${summary.netDeltaElevM >= 0 ? '+' : ''}${summary.netDeltaElevM} م (${dirLabel}) | زاوية الميل الطبوغرافي: ${summary.directSlopeAngleDeg}° (${summary.directGradePct}% · ${summary.directSlopeClassAr})`
    );
    lines.push(
      `المسافة المائلة 3D: ${formatDistanceAr(summary.totalSlopeDistanceM).compact} | منسوب (${getMeasurePointTag(0)}): ${summary.startElevM}م ← منسوب (${getMeasurePointTag(points.length - 1)}): ${summary.endElevM}م`
    );
    if (elevationProfile) {
      lines.push(
        `إجمالي الصعود: +${elevationProfile.totalAscentM}م | إجمالي الهبوط: -${elevationProfile.totalDescentM}م | أقصى ميل محلي: ${elevationProfile.maxLocalSlopeDeg}°`
      );
    }
  }
  points.forEach((p, idx) => {
    const elev =
      elevationProfile?.vertexElevationsM?.[idx] ??
      (idx === 0 ? summary.startElevM : idx === points.length - 1 ? summary.endElevM : null);
    lines.push(
      `نقطة ${getMeasurePointTag(idx)}: ${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}${elev !== null ? ` (منسوب ${elev}م)` : ''}`
    );
  });
  return lines.join('\n');
}
