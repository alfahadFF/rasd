"""
earth_cli.py — Headless Command-Line Earth Terrain & Satellite Mapper
=====================================================================
Usage:
  python earth_cli.py --lat 32.2808 --lng 35.8914 --radius 150 --grid 17 --out ./output
  python earth_cli.py --input-asc my_dem.asc --azimuth 315 --out ./output
"""

from __future__ import annotations

import argparse
import os

from dem_core import (
    analyze_terrain,
    fetch_real_dem_grid,
    load_csv_xyz_dem,
    load_esri_ascii_dem,
)
from export_gis import (
    export_csv_grid,
    export_esri_ascii,
    export_geojson,
    export_kml,
    export_publication_figure,
)
from imagery_core import fetch_esri_satellite_image


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Real-Data Earth Terrain & Satellite Analysis CLI (Strict North-Up, Zero Fake Targets)"
    )
    parser.add_argument("--lat", type=float, default=32.2808, help="Center latitude (WGS-84)")
    parser.add_argument("--lng", type=float, default=35.8914, help="Center longitude (WGS-84)")
    parser.add_argument("--radius", type=float, default=150.0, help="Half-span radius in meters")
    parser.add_argument("--grid", type=int, default=17, help="DEM grid resolution (e.g. 17 -> 17x17)")
    parser.add_argument("--azimuth", type=float, default=315.0, help="Hillshade sun azimuth (0=N, 90=E)")
    parser.add_argument("--altitude", type=float, default=25.0, help="Hillshade sun altitude (deg)")
    parser.add_argument("--z-factor", type=float, default=2.2, help="Hillshade vertical exaggeration")
    parser.add_argument("--input-asc", type=str, default="", help="Optional local Esri ASCII (.asc) DEM file")
    parser.add_argument("--input-csv", type=str, default="", help="Optional local XYZ CSV survey file")
    parser.add_argument("--no-satellite", action="store_true", help="Skip downloading Esri satellite tiles")
    parser.add_argument("--out", type=str, default="./earth_output", help="Output directory")
    args = parser.parse_args()

    os.makedirs(args.out, exist_ok=True)

    if args.input_asc:
        print(f"[1/3] Loading local Esri ASCII DEM: {args.input_asc}")
        grid = load_esri_ascii_dem(args.input_asc)
    elif args.input_csv:
        print(f"[1/3] Loading local CSV XYZ survey: {args.input_csv}")
        grid = load_csv_xyz_dem(args.input_csv, grid_size=max(17, args.grid))
    else:
        print(f"[1/3] Fetching real Copernicus/SRTM DEM ({args.grid}x{args.grid}) around {args.lat}, {args.lng}...")
        grid = fetch_real_dem_grid(args.lat, args.lng, radius_m=args.radius, grid_size=args.grid)

    print("[2/3] Computing real geomorphometry (Slope, Aspect, Hillshade, TPI, D8 Drainage)...")
    deriv = analyze_terrain(
        grid,
        azimuth_deg=args.azimuth,
        altitude_deg=args.altitude,
        z_factor=args.z_factor,
    )

    sat_img = None
    if not args.no_satellite and not args.input_asc and not args.input_csv:
        print("[2b/3] Fetching strictly North-Up Esri World Imagery tiles...")
        sat_img = fetch_esri_satellite_image(grid.bounds, out_size=768)

    print(f"[3/3] Writing GIS outputs to {args.out} ...")
    export_esri_ascii(grid, os.path.join(args.out, "dem_real.asc"))
    export_csv_grid(grid, deriv, os.path.join(args.out, "terrain_grid.csv"))
    export_geojson(grid, deriv, os.path.join(args.out, "terrain_features.geojson"))
    export_kml(grid, deriv, os.path.join(args.out, "terrain_overlay.kml"))
    export_publication_figure(
        grid,
        deriv,
        os.path.join(args.out, "terrain_analysis_6panel.png"),
        sat_img=sat_img,
        azimuth_deg=args.azimuth,
        altitude_deg=args.altitude,
    )

    print("\n--- REAL TERRAIN SUMMARY ---")
    for k, v in deriv.stats.items():
        print(f"  {k}: {v}")
    print(f"Done! Outputs saved in: {os.path.abspath(args.out)}")


if __name__ == "__main__":
    main()
