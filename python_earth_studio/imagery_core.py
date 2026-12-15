"""
imagery_core.py — Real Satellite Imagery (Esri World Imagery & CAST CORONA 1960-1972)
=====================================================================================
Fetches strictly North-Up georeferenced raster imagery matching any WGS-84 GeoBounds:
  - Pixel row 0 (top)    = North (bounds.north)
  - Pixel row H-1 (bot)  = South (bounds.south)
  - Pixel col 0 (left)   = West  (bounds.west)
  - Pixel col W-1 (right)= East  (bounds.east)
"""

from __future__ import annotations

import io
import json
import math
import re
from dataclasses import dataclass
from typing import List, Optional, Tuple

import numpy as np
import requests
from PIL import Image

from dem_core import GeoBounds


@dataclass
class CoronaScene:
    layer_name: str
    mission_label: str
    year: int
    date_label: str
    frame_label: str
    wms_url: str = "https://geoserve.cast.uark.edu/geoserver/corona/wms"


def _lon_to_tile_x(lon_deg: float, zoom: int) -> float:
    return ((lon_deg + 180.0) / 360.0) * (2**zoom)


def _lat_to_tile_y(lat_deg: float, zoom: int) -> float:
    rad = math.radians(max(-85.0511, min(85.0511, lat_deg)))
    return (
        (1.0 - math.log(math.tan(rad) + 1.0 / math.cos(rad)) / math.pi) / 2.0
    ) * (2**zoom)


def fetch_esri_satellite_image(
    bounds: GeoBounds,
    out_size: int = 768,
    zoom: Optional[int] = None,
    timeout_sec: float = 12.0,
) -> Optional[np.ndarray]:
    """
    Fetch real Esri World Imagery tiles and crop strictly to WGS-84 `bounds`
    with verified North-Up orientation. Returns an RGB uint8 numpy array (H, W, 3).
    """
    span_deg = max(abs(bounds.north - bounds.south), abs(bounds.east - bounds.west))
    if zoom is None:
        if span_deg <= 0.004:
            zoom = 17
        elif span_deg <= 0.012:
            zoom = 16
        elif span_deg <= 0.03:
            zoom = 15
        else:
            zoom = 14

    x_min = _lon_to_tile_x(bounds.west, zoom)
    x_max = _lon_to_tile_x(bounds.east, zoom)
    # In Web Mercator XYZ tiles, y increases southward -> y_min is North, y_max is South!
    y_min = _lat_to_tile_y(bounds.north, zoom)
    y_max = _lat_to_tile_y(bounds.south, zoom)

    tx0, tx1 = int(math.floor(x_min)), int(math.floor(x_max))
    ty0, ty1 = int(math.floor(y_min)), int(math.floor(y_max))

    while (tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 36 and zoom > 10:
        zoom -= 1
        x_min = _lon_to_tile_x(bounds.west, zoom)
        x_max = _lon_to_tile_x(bounds.east, zoom)
        y_min = _lat_to_tile_y(bounds.north, zoom)
        y_max = _lat_to_tile_y(bounds.south, zoom)
        tx0, tx1 = int(math.floor(x_min)), int(math.floor(x_max))
        ty0, ty1 = int(math.floor(y_min)), int(math.floor(y_max))

    tile_px = 256
    mosaic_w = (tx1 - tx0 + 1) * tile_px
    mosaic_h = (ty1 - ty0 + 1) * tile_px
    mosaic = Image.new("RGB", (mosaic_w, mosaic_h), (12, 18, 28))

    session = requests.Session()
    session.headers.update({"User-Agent": "EarthStudioPython/1.0"})
    loaded_any = False

    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            url = (
                "https://server.arcgisonline.com/ArcGIS/rest/services/"
                f"World_Imagery/MapServer/tile/{zoom}/{ty}/{tx}"
            )
            try:
                resp = session.get(url, timeout=timeout_sec)
                if resp.status_code == 200:
                    tile = Image.open(io.BytesIO(resp.content)).convert("RGB")
                    mosaic.paste(tile, ((tx - tx0) * tile_px, (ty - ty0) * tile_px))
                    loaded_any = True
            except Exception:
                continue

    if not loaded_any:
        return None

    left = (x_min - tx0) * tile_px
    right = (x_max - tx0) * tile_px
    top = (y_min - ty0) * tile_px
    bottom = (y_max - ty0) * tile_px

    cropped = mosaic.crop((left, top, right, bottom)).resize(
        (out_size, out_size), Image.Resampling.BICUBIC
    )
    return np.asarray(cropped, dtype=np.uint8)


def _point_in_ring(lng: float, lat: float, ring: List[List[float]]) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = float(ring[i][0]), float(ring[i][1])
        xj, yj = float(ring[j][0]), float(ring[j][1])
        if (yi > lat) != (yj > lat):
            x_int = ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi
            if lng < x_int:
                inside = not inside
        j = i
    return inside


def lookup_corona_scenes(
    lat: float, lng: float, timeout_sec: float = 12.0
) -> List[CoronaScene]:
    """Query CAST University of Arkansas CORONA Atlas (1960–1972) for real historical scenes."""
    try:
        resp = requests.get(
            "https://corona.cast.uark.edu/corona/get_raster_names",
            headers={"User-Agent": "EarthStudioPython/1.0"},
            timeout=timeout_sec,
        )
        resp.raise_for_status()
        catalog = resp.json()
    except Exception:
        return []

    matches: List[CoronaScene] = []
    seen = set()
    for block_key, blk in catalog.items():
        if not isinstance(blk, dict):
            continue
        label = str(blk.get("label") or block_key)
        ym = re.search(r"(196\d|197\d)", label)
        year = int(ym.group(1)) if ym else 1968
        dm = re.search(r"\(([^)]+)\)", label)
        date_label = dm.group(1) if dm else str(year)

        for img in blk.get("images") or []:
            loc = img.get("location")
            if not loc:
                continue
            ex = img.get("extent")
            if ex:
                if (
                    lng < float(ex["minx"])
                    or lng > float(ex["maxx"])
                    or lat < float(ex["miny"])
                    or lat > float(ex["maxy"])
                ):
                    continue
            covers = False
            poly = img.get("polygon")
            try:
                if isinstance(poly, str):
                    poly = json.loads(poly)
                ring = poly.get("coordinates", [[]])[0]
                if len(ring) >= 3:
                    covers = _point_in_ring(lng, lat, ring)
            except Exception:
                covers = bool(ex)

            if covers:
                layer_name = f"corona:{loc}"
                if layer_name in seen:
                    continue
                seen.add(layer_name)
                matches.append(
                    CoronaScene(
                        layer_name=layer_name,
                        mission_label=label,
                        year=year,
                        date_label=date_label,
                        frame_label=str(img.get("label") or loc),
                    )
                )

    matches.sort(key=lambda s: s.year)
    return matches[:8]


def build_wms_111_bbox(bounds: GeoBounds) -> str:
    """
    Build strictly North-Up WMS 1.1.1 EPSG:4326 BBOX string:
      minx(west), miny(south), maxx(east), maxy(north)
    """
    return f"{bounds.west:.6f},{bounds.south:.6f},{bounds.east:.6f},{bounds.north:.6f}"


def fetch_corona_wms_image(
    scene: CoronaScene,
    bounds: GeoBounds,
    out_size: int = 768,
    timeout_sec: float = 15.0,
) -> Optional[np.ndarray]:
    """
    Fetch a strictly North-Up CAST CORONA (1960–1972) historical satellite image
    using WMS 1.1.1 EPSG:4326 matching the exact WGS-84 bounds of the DEM & Esri map.
    """
    params = {
        "SERVICE": "WMS",
        "VERSION": "1.1.1",
        "REQUEST": "GetMap",
        "FORMAT": "image/png",
        "TRANSPARENT": "true",
        "LAYERS": scene.layer_name,
        "SRS": "EPSG:4326",
        "WIDTH": str(out_size),
        "HEIGHT": str(out_size),
        "BBOX": build_wms_111_bbox(bounds),
    }
    try:
        resp = requests.get(
            scene.wms_url,
            params=params,
            headers={"User-Agent": "EarthStudioPython/1.0"},
            timeout=timeout_sec,
        )
        if resp.status_code != 200 or len(resp.content) < 2000:
            return None
        img = Image.open(io.BytesIO(resp.content)).convert("RGBA")
        return np.asarray(img, dtype=np.uint8)
    except Exception:
        return None
