import type { GeoCoordinates } from '../types/geo';

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeCoordText(raw: string): string {
  return raw
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch)
    .replace(/[٫]/g, '.')
    .replace(/[،؛;]/g, ',')
    .replace(/[−–—]/g, '-')
    .replace(/[″”]/g, '"')
    .replace(/[′’]/g, "'")
    .trim();
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -85 &&
    lat <= 85 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Parses a single latitude or longitude token.
 * Supports decimal degrees (`32.2808`, `32,2808`), cardinal markers (`32.2808° N`, `35.8914 W`, `جنوب`, `غرب`),
 * and DMS / DDM formats (`32°16'50.8"N`, `32 16 50.8 N`).
 */
export function parseSingleCoordinate(raw: string, axis: 'lat' | 'lng'): number | null {
  let text = normalizeCoordText(raw);
  if (!text) return null;

  // Detect negative cardinal markers before stripping letters
  let sign = 1;
  const upper = text.toUpperCase();
  if (
    /\b[SW]\b/.test(upper) ||
    /[SW]$/.test(upper) ||
    /^[SW]/.test(upper) ||
    text.includes('جنوب') ||
    text.includes('غرب')
  ) {
    sign = -1;
  }

  // Strip cardinal letters and Arabic direction words
  text = text
    .replace(/شمال|جنوب|شرق|غرب/g, '')
    .replace(/[NSEWnsew]/g, '')
    .trim();

  // Check DMS / DDM pattern: deg° min' sec" (or space-separated 2-3 parts)
  const dmsMatch = text.match(
    /^([+-]?\d+(?:\.\d+)?)\s*[°\s]\s*(\d+(?:\.\d+)?)\s*(?:['\s]\s*(\d+(?:\.\d+)?)\s*"?)?$/
  );
  let value: number;
  if (dmsMatch) {
    const deg = Number(dmsMatch[1]);
    const min = Number(dmsMatch[2] || '0');
    const sec = Number(dmsMatch[3] || '0');
    if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
    const degSign = deg < 0 ? -1 : 1;
    value = degSign * (Math.abs(deg) + min / 60 + sec / 3600);
  } else {
    // Plain decimal: allow single comma as decimal separator if no dot exists
    const cleaned = text.replace(/°/g, '').trim();
    const decimalNormalized =
      cleaned.includes(',') && !cleaned.includes('.')
        ? cleaned.replace(',', '.')
        : cleaned.replace(/,/g, '');
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(decimalNormalized)) return null;
    value = Number(decimalNormalized);
  }

  if (!Number.isFinite(value)) return null;
  if (sign < 0 && value > 0) value = -value;

  const limit = axis === 'lat' ? 85 : 180;
  if (value < -limit || value > limit) return null;
  return Number(value.toFixed(6));
}

/**
 * Parses a full coordinate pair from freeform text or a Google Maps URL.
 * Supports:
 * - "32.2808, 35.8914" or "٣٢.٢٨٠٨، ٣٥.٨٩١٤"
 * - "32.2808 35.8914"
 * - "32.2808° N, 35.8914° E"
 * - "32°16'50.8\"N 35°53'29.0\"E"
 * - Google Maps URLs: ".../@32.2808,35.8914,15z", "...?q=32.2808,35.8914", "...!3d32.2808!4d35.8914"
 */
export function parseCoordinatePair(raw: string): GeoCoordinates | null {
  const text = normalizeCoordText(raw);
  if (!text) return null;

  // 1. Google Maps !3dLAT!4dLNG pattern (exact pin coordinates in Google Maps share links)
  const pinMatch = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pinMatch) {
    const lat = Number(pinMatch[1]);
    const lng = Number(pinMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }

  // 2. Google Maps @lat,lng or q=lat,lng or ll=lat,lng
  const urlCoordMatch = text.match(/(?:@|[?&](?:q|ll|query)=)(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (urlCoordMatch) {
    const lat = Number(urlCoordMatch[1]);
    const lng = Number(urlCoordMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    }
  }

  // 3. Explicit comma-separated pair (including DMS or cardinal markers)
  const commaParts = text.split(',').map((s) => s.trim()).filter(Boolean);
  if (commaParts.length === 2) {
    const lat = parseSingleCoordinate(commaParts[0], 'lat');
    const lng = parseSingleCoordinate(commaParts[1], 'lng');
    if (lat !== null && lng !== null) {
      return { lat, lng };
    }
  }

  // 4. Two DMS / cardinal tokens separated by whitespace (e.g. 32°16'50"N 35°53'29"E)
  const cardinalPair = text.match(/^(.+?[NSns]|.+?(?:شمال|جنوب))\s+(.+?[EWew]|.+?(?:شرق|غرب))$/);
  if (cardinalPair) {
    const lat = parseSingleCoordinate(cardinalPair[1], 'lat');
    const lng = parseSingleCoordinate(cardinalPair[2], 'lng');
    if (lat !== null && lng !== null) {
      return { lat, lng };
    }
  }

  // 5. Simple whitespace-separated decimal pair ("32.2808 35.8914" or "32.2808° 35.8914°")
  const spacePair = text.match(/^([+-]?\d+(?:\.\d+)?°?)\s+([+-]?\d+(?:\.\d+)?°?)$/);
  if (spacePair) {
    const lat = parseSingleCoordinate(spacePair[1], 'lat');
    const lng = parseSingleCoordinate(spacePair[2], 'lng');
    if (lat !== null && lng !== null) {
      return { lat, lng };
    }
  }

  return null;
}
