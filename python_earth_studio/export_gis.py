"""
export_gis.py — Real GIS & Scientific Export Engine
===================================================
Exports verified North-Up terrain products compatible with QGIS, ArcGIS,
Golden Software Surfer, Google Earth, and Python notebooks:
  - Esri ASCII Raster (.asc)
  - CSV Grid (.csv)
  - GeoJSON (.geojson)
  - Google Earth KML (.kml)
  - Multi-panel Publication Map (.png)
"""

from __future__ import annotations

import csv
import json
from typing import Optional

import numpy as np

from dem_core import DemGrid, TerrainDerivatives


def export_esri_ascii(grid: DemGrid, filepath: str) -> None:
    """Export real DEM elevation raster as QGIS/Surfer-compatible Esri ASCII Grid (.asc)."""
    nrows, ncols = grid.elev.shape
    cellsize_deg = (grid.bounds.east - grid.bounds.west) / max(1, ncols - 1)
    with open(filepath, "w", encoding="utf-8") as fh:
        fh.write(f"ncols         {ncols}\n")
        fh.write(f"nrows         {nrows}\n")
        fh.write(f"xllcenter     {grid.bounds.west:.6f}\n")
        fh.write(f"yllcenter     {grid.bounds.south:.6f}\n")
        fh.write(f"cellsize      {cellsize_deg:.8f}\n")
        fh.write("NODATA_value  -9999\n")
        # Row 0 is North (top of file), Row nrows-1 is South (bottom) — standard Esri ASCII!
        for r in range(nrows):
            fh.write(" ".join(f"{grid.elev[r, c]:.3f}" for c in range(ncols)) + "\n")


def export_csv_grid(
    grid: DemGrid, deriv: TerrainDerivatives, filepath: str
) -> None:
    """Export every measured DEM cell and derived terrain metric to UTF-8 CSV."""
    nrows, ncols = grid.elev.shape
    with open(filepath, "w", newline="", encoding="utf-8-sig") as fh:
        writer = csv.writer(fh)
        writer.writerow(
            [
                "row_north_to_south",
                "col_west_to_east",
                "lat",
                "lng",
                "elevation_m",
                "slope_deg",
                "aspect_deg",
                "tpi_m",
                "curvature",
                "flow_accum_cells",
            ]
        )
        for r in range(nrows):
            for c in range(ncols):
                writer.writerow(
                    [
                        r,
                        c,
                        f"{grid.lats[r]:.6f}",
                        f"{grid.lngs[c]:.6f}",
                        f"{grid.elev[r, c]:.2f}",
                        f"{deriv.slope_deg[r, c]:.2f}",
                        f"{deriv.aspect_deg[r, c]:.1f}",
                        f"{deriv.tpi_m[r, c]:.3f}",
                        f"{deriv.curvature[r, c]:.5f}",
                        int(deriv.flow_accum[r, c]),
                    ]
                )


def export_geojson(
    grid: DemGrid, deriv: TerrainDerivatives, filepath: str
) -> None:
    """Export study footprint, real D8 drainage channels, and DEM points as GeoJSON (WGS-84)."""
    b = grid.bounds
    features = [
        {
            "type": "Feature",
            "properties": {
                "kind": "study_bounds",
                "source": grid.source_label,
                "min_elevation_m": deriv.stats["min_elevation_m"],
                "max_elevation_m": deriv.stats["max_elevation_m"],
                "relief_m": deriv.stats["relief_m"],
            },
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [
                        [b.west, b.north],
                        [b.east, b.north],
                        [b.east, b.south],
                        [b.west, b.south],
                        [b.west, b.north],
                    ]
                ],
            },
        }
    ]

    for idx, path in enumerate(deriv.drainage_paths, start=1):
        features.append(
            {
                "type": "Feature",
                "properties": {"kind": "d8_drainage_channel", "channel_id": idx},
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[round(lng, 6), round(lat, 6)] for lat, lng in path],
                },
            }
        )

    nrows, ncols = grid.elev.shape
    for r in range(nrows):
        for c in range(ncols):
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "kind": "dem_sample",
                        "elevation_m": round(float(grid.elev[r, c]), 2),
                        "slope_deg": round(float(deriv.slope_deg[r, c]), 2),
                        "tpi_m": round(float(deriv.tpi_m[r, c]), 3),
                    },
                    "geometry": {
                        "type": "Point",
                        "coordinates": [
                            round(float(grid.lngs[c]), 6),
                            round(float(grid.lats[r]), 6),
                        ],
                    },
                }
            )

    doc = {"type": "FeatureCollection", "features": features}
    with open(filepath, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=2)


def export_kml(
    grid: DemGrid, deriv: TerrainDerivatives, filepath: str, site_name: str = "Earth Studio Site"
) -> None:
    """Export study bounds and real D8 drainage channels to Google Earth KML."""
    b = grid.bounds
    drainage_xml = []
    for idx, path in enumerate(deriv.drainage_paths, start=1):
        coords = " ".join(f"{lng:.6f},{lat:.6f},0" for lat, lng in path)
        drainage_xml.append(
            f"""    <Placemark>
      <name>Drainage Channel #{idx}</name>
      <Style><LineStyle><color>ffffd438</color><width>2.5</width></LineStyle></Style>
      <LineString><tessellate>1</tessellate><coordinates>{coords}</coordinates></LineString>
    </Placemark>"""
        )

    kml = f"""<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>{site_name}</name>
    <Placemark>
      <name>Center ({grid.center_lat:.6f}, {grid.center_lng:.6f})</name>
      <Point><coordinates>{grid.center_lng:.6f},{grid.center_lat:.6f},0</coordinates></Point>
    </Placemark>
    <Placemark>
      <name>Study Area Bounds (North-Up WGS-84)</name>
      <Style>
        <LineStyle><color>ff269bd9</color><width>2</width></LineStyle>
        <PolyStyle><color>18269bd9</color></PolyStyle>
      </Style>
      <Polygon>
        <outerBoundaryIs><LinearRing><coordinates>
          {b.west:.6f},{b.north:.6f},0 {b.east:.6f},{b.north:.6f},0 {b.east:.6f},{b.south:.6f},0 {b.west:.6f},{b.south:.6f},0 {b.west:.6f},{b.north:.6f},0
        </coordinates></LinearRing></outerBoundaryIs>
      </Polygon>
    </Placemark>
    <Folder>
      <name>Real D8 Drainage Channels</name>
{chr(10).join(drainage_xml)}
    </Folder>
  </Document>
</kml>
"""
    with open(filepath, "w", encoding="utf-8") as fh:
        fh.write(kml)


def export_publication_figure(
    grid: DemGrid,
    deriv: TerrainDerivatives,
    filepath: str,
    sat_img: Optional[np.ndarray] = None,
    azimuth_deg: float = 315.0,
    altitude_deg: float = 25.0,
) -> None:
    """Render a crisp 6-panel North-Up scientific Earth analysis figure to PNG."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    b = grid.bounds
    extent = [b.west, b.east, b.south, b.north]  # origin='upper' maps row 0 -> b.north!

    fig = plt.figure(figsize=(16, 10), dpi=160, facecolor="#0B111A")
    fig.suptitle(
        f"Real Earth Terrain Analysis (North-Up WGS-84) | Center: {grid.center_lat:.5f}, {grid.center_lng:.5f} | "
        f"Relief: {deriv.stats['relief_m']} m | Source: {grid.source_label}",
        color="#F8FAFC",
        fontsize=12,
        fontweight="bold",
        y=0.97,
    )

    def _style_ax(ax, title: str):
        ax.set_facecolor("#0F172A")
        ax.set_title(title, color="#E2E8F0", fontsize=10, pad=6)
        ax.tick_params(colors="#94A3B8", labelsize=7.5)
        for sp in ax.spines.values():
            sp.set_color("#334155")
        ax.text(
            0.96,
            0.94,
            "N ↑",
            transform=ax.transAxes,
            ha="right",
            va="top",
            color="#FB7185",
            fontsize=9,
            fontweight="bold",
            bbox=dict(boxstyle="round,pad=0.2", fc="#080C12", ec="#F43F5E", alpha=0.85),
        )

    # Panel 1: Real Satellite Imagery
    ax1 = fig.add_subplot(2, 3, 1)
    if sat_img is not None:
        ax1.imshow(sat_img, extent=extent, origin="upper")
    else:
        ax1.imshow(grid.elev, cmap="terrain", extent=extent, origin="upper")
    ax1.plot(grid.center_lng, grid.center_lat, "+", color="#F59E0B", markersize=10, markeredgewidth=2)
    _style_ax(ax1, "1. Real Satellite Imagery (Esri North-Up)")

    # Panel 2: Real DEM Elevation + Contours
    ax2 = fig.add_subplot(2, 3, 2)
    im2 = ax2.imshow(grid.elev, cmap="terrain", extent=extent, origin="upper", interpolation="bilinear")
    X, Y = np.meshgrid(grid.lngs, grid.lats)
    ax2.contour(X, Y, grid.elev, levels=10, colors="#0F172A", linewidths=0.7, alpha=0.7)
    cb2 = fig.colorbar(im2, ax=ax2, fraction=0.046, pad=0.03)
    cb2.set_label("Elevation (m ASL)", color="#CBD5E1", fontsize=8)
    cb2.ax.tick_params(colors="#94A3B8", labelsize=7)
    _style_ax(ax2, "2. Real DEM Elevation & Contours")

    # Panel 3: Directional Hillshade
    ax3 = fig.add_subplot(2, 3, 3)
    ax3.imshow(deriv.hillshade, cmap="gray", vmin=0, vmax=1, extent=extent, origin="upper", interpolation="bilinear")
    _style_ax(ax3, f"3. Hillshade (Az {azimuth_deg:.0f}°, Alt {altitude_deg:.0f}°)")

    # Panel 4: Slope (degrees)
    ax4 = fig.add_subplot(2, 3, 4)
    im4 = ax4.imshow(deriv.slope_deg, cmap="inferno", extent=extent, origin="upper", interpolation="bilinear")
    cb4 = fig.colorbar(im4, ax=ax4, fraction=0.046, pad=0.03)
    cb4.set_label("Slope (°)", color="#CBD5E1", fontsize=8)
    cb4.ax.tick_params(colors="#94A3B8", labelsize=7)
    _style_ax(ax4, f"4. Terrain Slope (Mean {deriv.stats['mean_slope_deg']}°)")

    # Panel 5: TPI Relief + Real D8 Drainage Channels
    ax5 = fig.add_subplot(2, 3, 5)
    tpi_lim = max(0.5, float(np.max(np.abs(deriv.tpi_m))))
    im5 = ax5.imshow(
        deriv.tpi_m,
        cmap="RdBu",
        vmin=-tpi_lim,
        vmax=tpi_lim,
        extent=extent,
        origin="upper",
        interpolation="bilinear",
    )
    for path in deriv.drainage_paths:
        p_lats = [p[0] for p in path]
        p_lngs = [p[1] for p in path]
        ax5.plot(p_lngs, p_lats, color="#38BDF8", linewidth=1.6)
    cb5 = fig.colorbar(im5, ax=ax5, fraction=0.046, pad=0.03)
    cb5.set_label("TPI (m)  [-Depression / +Ridge]", color="#CBD5E1", fontsize=7.5)
    cb5.ax.tick_params(colors="#94A3B8", labelsize=7)
    _style_ax(ax5, "5. Real Surface Relief (TPI) + D8 Drainage")

    # Panel 6: 3D North-Up Terrain Surface (metric East/North coordinates)
    ax6 = fig.add_subplot(2, 3, 6, projection="3d")
    ax6.set_facecolor("#0B111A")
    nrows, ncols = grid.elev.shape
    east_m = np.linspace(-grid.radius_m, grid.radius_m, ncols)
    north_m = np.linspace(grid.radius_m, -grid.radius_m, nrows)  # row 0 = +North
    EX, NY = np.meshgrid(east_m, north_m)
    ax6.plot_surface(EX, NY, grid.elev, cmap="terrain", linewidth=0.15, edgecolor="#0F172A", antialiased=True)
    # Viewing from South (-Y) looking North (+Y): azim=-90 puts +North UP/BACK & +East RIGHT!
    ax6.view_init(elev=35, azim=-90)
    ax6.set_xlabel("East (m)", color="#CBD5E1", fontsize=8)
    ax6.set_ylabel("North (m)", color="#FB7185", fontsize=8)
    ax6.set_zlabel("Elev (m)", color="#CBD5E1", fontsize=8)
    ax6.set_title("6. 3D Terrain Surface (Strict North-Up)", color="#E2E8F0", fontsize=10, pad=6)
    ax6.tick_params(colors="#94A3B8", labelsize=7)

    plt.tight_layout(rect=[0, 0.01, 1, 0.94])
    fig.savefig(filepath, facecolor=fig.get_facecolor())
    plt.close(fig)
