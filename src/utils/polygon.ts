import type { GeoCoordinates, PolygonAOI } from '../types/geo';

const METERS_PER_LAT_DEG = 111320;

export function haversineMeters(a: GeoCoordinates, b: GeoCoordinates): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

export function isPointInPolygon(pt: GeoCoordinates, vertices: GeoCoordinates[]): boolean {
  if (vertices.length < 3) return false;
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].lng;
    const yi = vertices[i].lat;
    const xj = vertices[j].lng;
    const yj = vertices[j].lat;

    const intersect =
      yi > pt.lat !== yj > pt.lat &&
      pt.lng < ((xj - xi) * (pt.lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function computePolygonMetrics(vertices: GeoCoordinates[]): PolygonAOI | null {
  if (vertices.length < 3) return null;

  const clean = vertices.map((v) => ({
    lat: Number(v.lat.toFixed(6)),
    lng: Number(v.lng.toFixed(6)),
  }));

  const meanLat = clean.reduce((s, v) => s + v.lat, 0) / clean.length;
  const meanLng = clean.reduce((s, v) => s + v.lng, 0) / clean.length;
  const cosLat = Math.max(0.15, Math.cos((meanLat * Math.PI) / 180));
  const mPerLng = METERS_PER_LAT_DEG * cosLat;

  // Local planar projection in meters around mean center for accurate shoelace area & centroid
  const pts = clean.map((v) => ({
    x: (v.lng - meanLng) * mPerLng,
    y: (v.lat - meanLat) * METERS_PER_LAT_DEG,
  }));

  let signedArea2 = 0;
  let cxAcc = 0;
  let cyAcc = 0;
  let perimeterMeters = 0;

  for (let i = 0; i < pts.length; i++) {
    const next = (i + 1) % pts.length;
    const cross = pts[i].x * pts[next].y - pts[next].x * pts[i].y;
    signedArea2 += cross;
    cxAcc += (pts[i].x + pts[next].x) * cross;
    cyAcc += (pts[i].y + pts[next].y) * cross;
    perimeterMeters += haversineMeters(clean[i], clean[next]);
  }

  const areaSqMeters = Math.abs(signedArea2) * 0.5;
  let centroidLat = meanLat;
  let centroidLng = meanLng;

  if (Math.abs(signedArea2) > 1e-4) {
    const cx = cxAcc / (3 * signedArea2);
    const cy = cyAcc / (3 * signedArea2);
    centroidLat = meanLat + cy / METERS_PER_LAT_DEG;
    centroidLng = meanLng + cx / mPerLng;
  }

  const centroid: GeoCoordinates = {
    lat: Number(centroidLat.toFixed(6)),
    lng: Number(centroidLng.toFixed(6)),
  };

  let maxDist = 25;
  for (const v of clean) {
    const d = haversineMeters(centroid, v);
    if (d > maxDist) maxDist = d;
  }

  return {
    vertices: clean,
    areaSqMeters: Math.round(areaSqMeters),
    areaDonums: Number((areaSqMeters / 1000).toFixed(2)),
    perimeterMeters: Math.round(perimeterMeters),
    centroid,
    boundingRadiusMeters: Math.round(maxDist),
  };
}

export function buildSquarePolygonAround(
  center: GeoCoordinates,
  halfSideMeters: number
): GeoCoordinates[] {
  const cosLat = Math.max(0.15, Math.cos((center.lat * Math.PI) / 180));
  const dLat = halfSideMeters / METERS_PER_LAT_DEG;
  const dLng = halfSideMeters / (METERS_PER_LAT_DEG * cosLat);

  return [
    { lat: Number((center.lat + dLat).toFixed(6)), lng: Number((center.lng - dLng).toFixed(6)) },
    { lat: Number((center.lat + dLat).toFixed(6)), lng: Number((center.lng + dLng).toFixed(6)) },
    { lat: Number((center.lat - dLat).toFixed(6)), lng: Number((center.lng + dLng).toFixed(6)) },
    { lat: Number((center.lat - dLat).toFixed(6)), lng: Number((center.lng - dLng).toFixed(6)) },
  ];
}

export function buildPolygonKml(polygon: PolygonAOI, title: string): string {
  const ring = [...polygon.vertices, polygon.vertices[0]]
    .map((v) => `${v.lng.toFixed(6)},${v.lat.toFixed(6)},0`)
    .join(' ');
  const safeTitle = title.replace(/[<>&]/g, '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${safeTitle}</name>
    <Placemark>
      <name>${safeTitle} (${polygon.areaSqMeters} m²)</name>
      <description>Area: ${polygon.areaSqMeters} m² (${polygon.areaDonums} donums) | Perimeter: ${polygon.perimeterMeters} m</description>
      <Style>
        <LineStyle><color>ff269bd9</color><width>2.5</width></LineStyle>
        <PolyStyle><color>33269bd9</color></PolyStyle>
      </Style>
      <Polygon>
        <outerBoundaryIs>
          <LinearRing>
            <coordinates>${ring}</coordinates>
          </LinearRing>
        </outerBoundaryIs>
      </Polygon>
    </Placemark>
  </Document>
</kml>`;
}
