"""
dem_core.py — Real-Data Digital Elevation Model (DEM) & Geomorphometry Engine
=============================================================================
100% real measured elevation data (Open-Meteo Copernicus/SRTM DEM or local
Esri ASCII .asc / CSV files) + pure mathematical terrain derivatives.
Zero synthetic subsurface formations, zero fabricated targets.

STRICT CARDINAL ORIENTATION CONVENTION (Verified by verify_orientation.py):
  - Array layout: elev[row, col] with shape (nrows, ncols)
  - row = 0         -> NORTH edge (maximum latitude)
  - row = nrows - 1 -> SOUTH edge (minimum latitude)
  - col = 0         -> WEST edge  (minimum longitude)
  - col = ncols - 1 -> EAST edge  (maximum longitude)
"""

from __future__ import annotations

import csv
import math
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import numpy as np
import requests


@dataclass
class GeoBounds:
    north: float
    south: float
    west: float
    east: float


@dataclass
class DemGrid:
    center_lat: float
    center_lng: float
    radius_m: float
    bounds: GeoBounds
    elev: np.ndarray  # shape (nrows, ncols), row 0 = North, col 0 = West
    lats: np.ndarray  # shape (nrows,), strictly descending (North -> South)
    lngs: np.ndarray  # shape (ncols,), strictly ascending  (West -> East)
    cell_x_m: float
    cell_y_m: float
    source_label: str


@dataclass
class TerrainDerivatives:
    slope_deg: np.ndarray
    aspect_deg: np.ndarray
    hillshade: np.ndarray
    multi_hillshade: np.ndarray
    tpi_m: np.ndarray
    curvature: np.ndarray
    flow_accum: np.ndarray
    drainage_paths: List[List[Tuple[float, float]]]  # list of [(lat, lng), ...]
    stats: Dict[str, float]


def wgs84_meters_per_deg_lat(lat_deg: float) -> float:
    """Exact WGS-84 ellipsoidal meters per degree of latitude."""
    phi = math.radians(lat_deg)
    return (
        111132.92
        - 559.82 * math.cos(2.0 * phi)
        + 1.175 * math.cos(4.0 * phi)
        - 0.0023 * math.cos(6.0 * phi)
    )


def wgs84_meters_per_deg_lng(lat_deg: float) -> float:
    """Exact WGS-84 ellipsoidal meters per degree of longitude."""
    phi = math.radians(lat_deg)
    return max(
        100.0,
        111412.84 * math.cos(phi)
        - 93.5 * math.cos(3.0 * phi)
        + 0.118 * math.cos(5.0 * phi),
    )


def offset_meters_to_latlng(
    origin_lat: float, origin_lng: float, east_m: float, north_m: float
) -> Tuple[float, float]:
    """Convert local metric offsets (east_m, north_m) to WGS-84 (lat, lng)."""
    m_lat = wgs84_meters_per_deg_lat(origin_lat)
    m_lng = wgs84_meters_per_deg_lng(origin_lat)
    return (
        round(origin_lat + north_m / m_lat, 6),
        round(origin_lng + east_m / m_lng, 6),
    )


def latlng_to_offset_meters(
    origin_lat: float, origin_lng: float, target_lat: float, target_lng: float
) -> Tuple[float, float, float, float]:
    """Return (east_m, north_m, distance_m, bearing_deg_from_true_north)."""
    mid_lat = 0.5 * (origin_lat + target_lat)
    m_lat = wgs84_meters_per_deg_lat(mid_lat)
    m_lng = wgs84_meters_per_deg_lng(mid_lat)
    north_m = (target_lat - origin_lat) * m_lat
    east_m = (target_lng - origin_lng) * m_lng
    dist_m = math.hypot(east_m, north_m)
    bearing_deg = (math.degrees(math.atan2(east_m, north_m)) + 360.0) % 360.0
    return east_m, north_m, dist_m, bearing_deg


def fetch_real_dem_grid(
    lat: float,
    lng: float,
    radius_m: float = 150.0,
    grid_size: int = 17,
    timeout_sec: float = 15.0,
) -> DemGrid:
    """
    Fetch a real North-Up DEM grid from Open-Meteo Elevation API (Copernicus DEM GLO-30 / SRTM).
    Batches requests in chunks of 90 points to stay safely within API limits.
    """
    n = max(5, min(31, int(grid_size)))
    radius_m = max(15.0, float(radius_m))
    m_lat = wgs84_meters_per_deg_lat(lat)
    m_lng = wgs84_meters_per_deg_lng(lat)

    d_lat = radius_m / m_lat
    d_lng = radius_m / m_lng
    north = min(85.0, lat + d_lat)
    south = max(-85.0, lat - d_lat)
    west = max(-180.0, lng - d_lng)
    east = min(180.0, lng + d_lng)

    # Strictly North -> South (descending) and West -> East (ascending)
    lats = np.linspace(north, south, n)
    lngs = np.linspace(west, east, n)

    query_lats: List[float] = []
    query_lngs: List[float] = []
    for r in range(n):
        for c in range(n):
            query_lats.append(round(float(lats[r]), 6))
            query_lngs.append(round(float(lngs[c]), 6))

    elevations: List[float] = []
    batch_size = 90
    session = requests.Session()
    session.headers.update({"User-Agent": "EarthStudioPython/1.0"})

    for i in range(0, len(query_lats), batch_size):
        sub_lats = ",".join(f"{v:.6f}" for v in query_lats[i : i + batch_size])
        sub_lngs = ",".join(f"{v:.6f}" for v in query_lngs[i : i + batch_size])
        url = (
            f"https://api.open-meteo.com/v1/elevation"
            f"?latitude={sub_lats}&longitude={sub_lngs}"
        )
        resp = session.get(url, timeout=timeout_sec)
        resp.raise_for_status()
        payload = resp.json()
        chunk = payload.get("elevation")
        if not isinstance(chunk, list) or len(chunk) != len(query_lats[i : i + batch_size]):
            raise RuntimeError("Open-Meteo Elevation API returned an incomplete grid chunk.")
        elevations.extend(float(v) for v in chunk)

    elev = np.array(elevations, dtype=np.float64).reshape((n, n))
    cell_y_m = ((north - south) * m_lat) / max(1, n - 1)
    cell_x_m = ((east - west) * m_lng) / max(1, n - 1)

    return DemGrid(
        center_lat=lat,
        center_lng=lng,
        radius_m=radius_m,
        bounds=GeoBounds(north=north, south=south, west=west, east=east),
        elev=elev,
        lats=lats,
        lngs=lngs,
        cell_x_m=cell_x_m,
        cell_y_m=cell_y_m,
        source_label=f"Open-Meteo Copernicus/SRTM Real DEM ({n}x{n} points)",
    )


def load_esri_ascii_dem(filepath: str) -> DemGrid:
    """Load a real local Esri ASCII Grid (.asc) exported from QGIS, GDAL, or Surfer."""
    header: Dict[str, float] = {}
    rows: List[List[float]] = []
    with open(filepath, "r", encoding="utf-8") as fh:
        for line in fh:
            stripped = line.strip()
            if not stripped:
                continue
            parts = stripped.split()
            if len(parts) == 2 and parts[0].lower() in {
                "ncols",
                "nrows",
                "xllcorner",
                "yllcorner",
                "xllcenter",
                "yllcenter",
                "cellsize",
                "nodata_value",
            }:
                header[parts[0].lower()] = float(parts[1])
            else:
                rows.append([float(x) for x in parts])

    ncols = int(header["ncols"])
    nrows = int(header["nrows"])
    cellsize = float(header["cellsize"])
    nodata = header.get("nodata_value", -9999.0)

    elev = np.array(rows, dtype=np.float64)
    if elev.shape != (nrows, ncols):
        elev = elev.reshape((nrows, ncols))

    mask = np.isclose(elev, nodata) | ~np.isfinite(elev)
    if np.any(mask) and not np.all(mask):
        elev[mask] = float(np.median(elev[~mask]))

    west = header.get("xllcorner", header.get("xllcenter", 0.0))
    south = header.get("yllcorner", header.get("yllcenter", 0.0))
    east = west + cellsize * (ncols - 1)
    north = south + cellsize * (nrows - 1)
    center_lat = 0.5 * (north + south)
    center_lng = 0.5 * (west + east)

    # Detect whether coordinates are geographic degrees (WGS-84) or projected meters
    is_degrees = abs(north) <= 90.0 and abs(south) <= 90.0 and cellsize < 1.0
    if is_degrees:
        cell_y_m = cellsize * wgs84_meters_per_deg_lat(center_lat)
        cell_x_m = cellsize * wgs84_meters_per_deg_lng(center_lat)
    else:
        cell_x_m = cellsize
        cell_y_m = cellsize

    lats = np.linspace(north, south, nrows)
    lngs = np.linspace(west, east, ncols)
    radius_m = 0.5 * max(cell_x_m * (ncols - 1), cell_y_m * (nrows - 1))

    return DemGrid(
        center_lat=center_lat,
        center_lng=center_lng,
        radius_m=radius_m,
        bounds=GeoBounds(north=north, south=south, west=west, east=east),
        elev=elev,
        lats=lats,
        lngs=lngs,
        cell_x_m=cell_x_m,
        cell_y_m=cell_y_m,
        source_label=f"Local Esri ASCII Grid ({nrows}x{ncols})",
    )


def load_csv_xyz_dem(filepath: str, grid_size: int = 33) -> DemGrid:
    """
    Load real field survey XYZ points from a CSV file with columns
    (lat, lng, elevation) or (y, x, z) and interpolate onto a North-Up grid.
    """
    pts_lat: List[float] = []
    pts_lng: List[float] = []
    pts_z: List[float] = []

    with open(filepath, "r", encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        if not reader.fieldnames:
            raise ValueError("CSV file has no header row.")
        fields = {f.strip().lower(): f for f in reader.fieldnames}
        lat_col = fields.get("lat") or fields.get("latitude") or fields.get("y") or fields.get("northing")
        lng_col = fields.get("lng") or fields.get("lon") or fields.get("longitude") or fields.get("x") or fields.get("easting")
        z_col = fields.get("elevation") or fields.get("elev") or fields.get("elevation_m") or fields.get("z") or fields.get("height")
        if not (lat_col and lng_col and z_col):
            raise ValueError("CSV must include lat/y, lng/x, and elevation/z columns.")

        for row in reader:
            try:
                pts_lat.append(float(row[lat_col]))
                pts_lng.append(float(row[lng_col]))
                pts_z.append(float(row[z_col]))
            except (TypeError, ValueError):
                continue

    if len(pts_z) < 4:
        raise ValueError("CSV must contain at least 4 valid elevation points.")

    arr_lat = np.array(pts_lat, dtype=np.float64)
    arr_lng = np.array(pts_lng, dtype=np.float64)
    arr_z = np.array(pts_z, dtype=np.float64)

    north, south = float(np.max(arr_lat)), float(np.min(arr_lat))
    east, west = float(np.max(arr_lng)), float(np.min(arr_lng))
    n = max(9, min(129, int(grid_size)))
    lats = np.linspace(north, south, n)
    lngs = np.linspace(west, east, n)
    gx, gy = np.meshgrid(lngs, lats)

    # Inverse-distance weighting (IDW, power=2) — deterministic & requires zero extra deps
    elev = np.zeros((n, n), dtype=np.float64)
    span_lat = max(1e-9, north - south)
    span_lng = max(1e-9, east - west)
    n_arr_lat = (arr_lat - south) / span_lat
    n_arr_lng = (arr_lng - west) / span_lng

    for r in range(n):
        ny = (lats[r] - south) / span_lat
        for c in range(n):
            nx = (lngs[c] - west) / span_lng
            d2 = (n_arr_lat - ny) ** 2 + (n_arr_lng - nx) ** 2
            exact = np.where(d2 < 1e-12)[0]
            if len(exact) > 0:
                elev[r, c] = arr_z[exact[0]]
            else:
                w = 1.0 / d2
                elev[r, c] = float(np.sum(w * arr_z) / np.sum(w))

    center_lat = 0.5 * (north + south)
    center_lng = 0.5 * (west + east)
    is_degrees = abs(north) <= 90.0 and abs(south) <= 90.0 and (north - south) < 10.0
    if is_degrees:
        cell_y_m = ((north - south) * wgs84_meters_per_deg_lat(center_lat)) / max(1, n - 1)
        cell_x_m = ((east - west) * wgs84_meters_per_deg_lng(center_lat)) / max(1, n - 1)
    else:
        cell_y_m = (north - south) / max(1, n - 1)
        cell_x_m = (east - west) / max(1, n - 1)

    return DemGrid(
        center_lat=center_lat,
        center_lng=center_lng,
        radius_m=0.5 * max(cell_x_m * (n - 1), cell_y_m * (n - 1)),
        bounds=GeoBounds(north=north, south=south, west=west, east=east),
        elev=elev,
        lats=lats,
        lngs=lngs,
        cell_x_m=cell_x_m,
        cell_y_m=cell_y_m,
        source_label=f"Local CSV Survey ({len(arr_z)} measured points -> {n}x{n} IDW)",
    )


def compute_horn_gradients(
    elev: np.ndarray, cell_x_m: float, cell_y_m: float
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Horn (1981) 3x3 weighted finite-difference gradients on a North-Up raster.
      dz_deast  = partial(z) / partial(East)   (+East is col+1)
      dz_dnorth = partial(z) / partial(North)  (+North is row-1)
    """
    padded = np.pad(elev, pad_width=1, mode="edge")
    a = padded[:-2, :-2]
    b = padded[:-2, 1:-1]
    c = padded[:-2, 2:]
    d = padded[1:-1, :-2]
    f = padded[1:-1, 2:]
    g = padded[2:, :-2]
    h = padded[2:, 1:-1]
    i = padded[2:, 2:]

    dz_deast = ((c + 2.0 * f + i) - (a + 2.0 * d + g)) / (8.0 * max(1e-6, cell_x_m))
    # Row 0 is North, Row+1 is South -> (North - South) gives positive derivative toward North!
    dz_dnorth = ((a + 2.0 * b + c) - (g + 2.0 * h + i)) / (8.0 * max(1e-6, cell_y_m))
    return dz_deast, dz_dnorth


def compute_slope_and_aspect(
    elev: np.ndarray, cell_x_m: float, cell_y_m: float
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Return:
      slope_deg  in [0, 90]
      aspect_deg in [0, 360) clockwise from True North (downslope facing direction),
                 or -1.0 where terrain is completely flat.
    """
    dz_deast, dz_dnorth = compute_horn_gradients(elev, cell_x_m, cell_y_m)
    grad_mag = np.hypot(dz_deast, dz_dnorth)
    slope_deg = np.degrees(np.arctan(grad_mag))

    # Downslope vector is (-dz_deast, -dz_dnorth) in (East, North)
    aspect_rad = np.arctan2(-dz_deast, -dz_dnorth)
    aspect_deg = (np.degrees(aspect_rad) + 360.0) % 360.0
    aspect_deg = np.where(grad_mag < 1e-7, -1.0, aspect_deg)
    return slope_deg, aspect_deg


def compute_hillshade(
    elev: np.ndarray,
    cell_x_m: float,
    cell_y_m: float,
    azimuth_deg: float = 315.0,
    altitude_deg: float = 25.0,
    z_factor: float = 2.0,
) -> np.ndarray:
    """
    Exact Lambertian hillshade (0.0 .. 1.0) in True North-Up coordinates.
    azimuth_deg: 0 = North, 90 = East, 180 = South, 270 = West.
    altitude_deg: Sun elevation above horizon (degrees).
    """
    dz_deast, dz_dnorth = compute_horn_gradients(elev * z_factor, cell_x_m, cell_y_m)

    # Outward unit surface normal n = (-dz_deast, -dz_dnorth, 1) / ||...|| in (East, North, Up)
    norm_len = np.sqrt(dz_deast**2 + dz_dnorth**2 + 1.0)
    nx = -dz_deast / norm_len
    ny = -dz_dnorth / norm_len
    nz = 1.0 / norm_len

    # Unit sun direction vector pointing FROM ground TOWARD sun in (East, North, Up)
    az_rad = math.radians(azimuth_deg % 360.0)
    alt_rad = math.radians(max(1.0, min(89.0, altitude_deg)))
    sx = math.sin(az_rad) * math.cos(alt_rad)
    sy = math.cos(az_rad) * math.cos(alt_rad)
    sz = math.sin(alt_rad)

    shade = nx * sx + ny * sy + nz * sz
    return np.clip(shade, 0.0, 1.0)


def compute_multidirectional_hillshade(
    elev: np.ndarray,
    cell_x_m: float,
    cell_y_m: float,
    altitude_deg: float = 25.0,
    z_factor: float = 2.0,
) -> np.ndarray:
    """USGS/GDAL 4-azimuth weighted multidirectional hillshade (225, 270, 315, 360 deg)."""
    azimuths = [225.0, 270.0, 315.0, 360.0]
    acc = np.zeros_like(elev, dtype=np.float64)
    for az in azimuths:
        acc += compute_hillshade(
            elev, cell_x_m, cell_y_m, azimuth_deg=az, altitude_deg=altitude_deg, z_factor=z_factor
        )
    return acc / len(azimuths)


def compute_tpi_and_curvature(
    elev: np.ndarray, cell_m: float, radius_cells: int = 2
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Compute:
      - TPI (Topographic Position Index, meters): elev - mean(neighborhood)
        Negative = real surface depression / valley / channel
        Positive = real surface ridge / mound / terrace crest
      - Laplacian curvature (1/m): positive convex, negative concave
    """
    nrows, ncols = elev.shape
    r_win = max(1, min(radius_cells, min(nrows, ncols) // 3))
    padded = np.pad(elev, pad_width=r_win, mode="edge")
    neighbor_sum = np.zeros_like(elev, dtype=np.float64)
    count = 0
    for dr in range(-r_win, r_win + 1):
        for dc in range(-r_win, r_win + 1):
            if dr == 0 and dc == 0:
                continue
            neighbor_sum += padded[
                r_win + dr : r_win + dr + nrows, r_win + dc : r_win + dc + ncols
            ]
            count += 1
    tpi_m = elev - (neighbor_sum / max(1, count))

    p1 = np.pad(elev, pad_width=1, mode="edge")
    lap = (
        p1[:-2, 1:-1] + p1[2:, 1:-1] + p1[1:-1, :-2] + p1[1:-1, 2:] - 4.0 * elev
    ) / max(1e-6, cell_m**2)
    return tpi_m, lap


def compute_d8_drainage(
    grid: DemGrid,
) -> Tuple[np.ndarray, List[List[Tuple[float, float]]]]:
    """
    Deterministic D8 Hydrological Flow Direction & Flow Accumulation on real DEM.
    Returns (flow_accum_matrix, list_of_major_drainage_polylines_in_lat_lng).
    """
    elev = grid.elev
    nrows, ncols = elev.shape
    total = nrows * ncols

    # 8-connected neighbors: (dr, dc, step_distance_m)
    diag = math.hypot(grid.cell_x_m, grid.cell_y_m)
    dirs = [
        (-1, 0, grid.cell_y_m),   # N
        (-1, 1, diag),            # NE
        (0, 1, grid.cell_x_m),    # E
        (1, 1, diag),             # SE
        (1, 0, grid.cell_y_m),    # S
        (1, -1, diag),            # SW
        (0, -1, grid.cell_x_m),   # W
        (-1, -1, diag),           # NW
    ]

    flow_to = np.full(total, -1, dtype=np.int32)
    in_degree = np.zeros(total, dtype=np.int32)

    for r in range(nrows):
        for c in range(ncols):
            idx = r * ncols + c
            e0 = elev[r, c]
            best_slope = 0.0
            best_next = -1
            for dr, dc, dist_m in dirs:
                nr, nc = r + dr, c + dc
                if 0 <= nr < nrows and 0 <= nc < ncols:
                    slope = (e0 - elev[nr, nc]) / max(1e-6, dist_m)
                    if slope > best_slope:
                        best_slope = slope
                        best_next = nr * ncols + nc
            if best_next != -1:
                flow_to[idx] = best_next
                in_degree[best_next] += 1

    accum = np.ones(total, dtype=np.int32)
    queue = [i for i in range(total) if in_degree[i] == 0]
    rem = in_degree.copy()
    head = 0
    while head < len(queue):
        curr = queue[head]
        head += 1
        nxt = int(flow_to[curr])
        if nxt != -1:
            accum[nxt] += accum[curr]
            rem[nxt] -= 1
            if rem[nxt] == 0:
                queue.append(nxt)

    accum_2d = accum.reshape((nrows, ncols))
    max_acc = int(np.max(accum_2d))
    threshold = max(4, int(max_acc * 0.25))

    # Extract distinct major channels from ridge heads
    heads = sorted(
        [i for i in range(total) if in_degree[i] == 0],
        key=lambda idx: float(elev[idx // ncols, idx % ncols]),
        reverse=True,
    )
    used_edges = set()
    paths: List[List[Tuple[float, float]]] = []

    for start in heads:
        chain = [start]
        seen = {start}
        curr = start
        peak = int(accum[curr])
        while flow_to[curr] != -1 and len(chain) < nrows + ncols:
            nxt = int(flow_to[curr])
            if nxt in seen:
                break
            seen.add(nxt)
            chain.append(nxt)
            peak = max(peak, int(accum[nxt]))
            curr = nxt
        if peak < threshold or len(chain) < 4:
            continue

        trimmed = [c for c in chain if accum[c] >= 2]
        if len(trimmed) < 3:
            continue
        new_edges = sum(
            1
            for k in range(len(trimmed) - 1)
            if (trimmed[k], trimmed[k + 1]) not in used_edges
        )
        if new_edges < 2:
            continue
        for k in range(len(trimmed) - 1):
            used_edges.add((trimmed[k], trimmed[k + 1]))

        latlng_path = [
            (float(grid.lats[c // ncols]), float(grid.lngs[c % ncols]))
            for c in trimmed
        ]
        paths.append(latlng_path)
        if len(paths) >= 8:
            break

    return accum_2d, paths


def bilinear_sample_dem(grid: DemGrid, lat: float, lng: float) -> float:
    """Bilinearly sample exact elevation (m ASL) at any WGS-84 (lat, lng)."""
    nrows, ncols = grid.elev.shape
    u = (lng - grid.bounds.west) / max(1e-12, grid.bounds.east - grid.bounds.west)
    # Row 0 is North, Row nrows-1 is South
    v = (grid.bounds.north - lat) / max(1e-12, grid.bounds.north - grid.bounds.south)
    gx = max(0.0, min(ncols - 1.0, u * (ncols - 1)))
    gy = max(0.0, min(nrows - 1.0, v * (nrows - 1)))
    x0, y0 = int(math.floor(gx)), int(math.floor(gy))
    x1, y1 = min(ncols - 1, x0 + 1), min(nrows - 1, y0 + 1)
    fx, fy = gx - x0, gy - y0

    top = grid.elev[y0, x0] * (1.0 - fx) + grid.elev[y0, x1] * fx
    bot = grid.elev[y1, x0] * (1.0 - fx) + grid.elev[y1, x1] * fx
    return float(top * (1.0 - fy) + bot * fy)


def extract_elevation_profile(
    grid: DemGrid,
    p1_lat: float,
    p1_lng: float,
    p2_lat: float,
    p2_lng: float,
    samples: int = 120,
) -> Dict[str, object]:
    """Compute exact real terrain elevation cross-section between two WGS-84 points."""
    _, _, total_dist_m, bearing_deg = latlng_to_offset_meters(p1_lat, p1_lng, p2_lat, p2_lng)
    ts = np.linspace(0.0, 1.0, max(10, samples))
    dists = ts * total_dist_m
    lats = p1_lat + ts * (p2_lat - p1_lat)
    lngs = p1_lng + ts * (p2_lng - p1_lng)
    elevs = np.array([bilinear_sample_dem(grid, float(la), float(lo)) for la, lo in zip(lats, lngs)])

    diffs = np.diff(elevs)
    ascent_m = float(np.sum(diffs[diffs > 0]))
    descent_m = float(np.sum(-diffs[diffs < 0]))
    net_change_m = float(elevs[-1] - elevs[0])
    avg_grade_pct = (net_change_m / max(1e-3, total_dist_m)) * 100.0

    return {
        "distances_m": dists,
        "elevations_m": elevs,
        "lats": lats,
        "lngs": lngs,
        "total_distance_m": round(total_dist_m, 2),
        "bearing_deg": round(bearing_deg, 1),
        "min_elev_m": round(float(np.min(elevs)), 2),
        "max_elev_m": round(float(np.max(elevs)), 2),
        "relief_m": round(float(np.max(elevs) - np.min(elevs)), 2),
        "ascent_m": round(ascent_m, 2),
        "descent_m": round(descent_m, 2),
        "avg_grade_pct": round(avg_grade_pct, 2),
    }


def analyze_terrain(
    grid: DemGrid,
    azimuth_deg: float = 315.0,
    altitude_deg: float = 25.0,
    z_factor: float = 2.0,
) -> TerrainDerivatives:
    """Run all deterministic real-data terrain analyses on a DemGrid."""
    slope_deg, aspect_deg = compute_slope_and_aspect(grid.elev, grid.cell_x_m, grid.cell_y_m)
    hs = compute_hillshade(
        grid.elev,
        grid.cell_x_m,
        grid.cell_y_m,
        azimuth_deg=azimuth_deg,
        altitude_deg=altitude_deg,
        z_factor=z_factor,
    )
    mhs = compute_multidirectional_hillshade(
        grid.elev,
        grid.cell_x_m,
        grid.cell_y_m,
        altitude_deg=altitude_deg,
        z_factor=z_factor,
    )
    tpi_m, curvature = compute_tpi_and_curvature(
        grid.elev, 0.5 * (grid.cell_x_m + grid.cell_y_m), radius_cells=2
    )
    flow_accum, drainage_paths = compute_d8_drainage(grid)

    stats = {
        "min_elevation_m": round(float(np.min(grid.elev)), 2),
        "max_elevation_m": round(float(np.max(grid.elev)), 2),
        "mean_elevation_m": round(float(np.mean(grid.elev)), 2),
        "relief_m": round(float(np.max(grid.elev) - np.min(grid.elev)), 2),
        "mean_slope_deg": round(float(np.mean(slope_deg)), 2),
        "max_slope_deg": round(float(np.max(slope_deg)), 2),
        "min_tpi_m": round(float(np.min(tpi_m)), 2),
        "max_tpi_m": round(float(np.max(tpi_m)), 2),
        "max_flow_accum": int(np.max(flow_accum)),
    }
    return TerrainDerivatives(
        slope_deg=slope_deg,
        aspect_deg=aspect_deg,
        hillshade=hs,
        multi_hillshade=mhs,
        tpi_m=tpi_m,
        curvature=curvature,
        flow_accum=flow_accum,
        drainage_paths=drainage_paths,
        stats=stats,
    )
