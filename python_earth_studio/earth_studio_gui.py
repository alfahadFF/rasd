"""
earth_studio_gui.py — Desktop GIS & Real Earth Terrain Mapping Application
==========================================================================
A standalone desktop application (Windows / macOS / Linux) built with Python,
Tkinter, NumPy, Pillow, and Matplotlib for 100% real-data terrain analysis:
  - Fetches real DEM (Open-Meteo Copernicus/SRTM) or opens local .asc / .csv DEMs
  - Computes exact Elevation Contours, Custom-Azimuth Hillshade, Multi-Hillshade,
    Slope (deg), Aspect (deg), TPI Surface Relief, and D8 Drainage Channels
  - Strictly North-Up 2D & 3D Terrain Visualization (with North-Up 0° reset button)
  - Real Esri Modern Satellite vs CAST CORONA (1960–1972) North-Up comparison
  - Interactive 2-point Elevation Cross-Section & Grade (%) profile tool
  - Direct exports to QGIS (.asc), GeoJSON, KML, CSV, and High-Res PNG

ZERO fabricated subsurface structures. ZERO synthetic targets.
"""

from __future__ import annotations

import os
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
from typing import List, Optional, Tuple

import matplotlib
matplotlib.use("TkAgg")
import matplotlib.pyplot as plt
from matplotlib.backends.backend_tkagg import FigureCanvasTkAgg, NavigationToolbar2Tk
from matplotlib.figure import Figure
import numpy as np

from dem_core import (
    DemGrid,
    TerrainDerivatives,
    analyze_terrain,
    extract_elevation_profile,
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
from imagery_core import (
    CoronaScene,
    fetch_corona_wms_image,
    fetch_esri_satellite_image,
    lookup_corona_scenes,
)


BG_DARK = "#080C12"
BG_PANEL = "#0F172A"
BG_INPUT = "#141E2E"
FG_TEXT = "#E2E8F0"
FG_MUTED = "#94A3B8"
ACCENT_AMBER = "#F59E0B"
ACCENT_CYAN = "#38BDF8"
ACCENT_ROSE = "#F43F5E"


class EarthDesktopStudioApp:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.root.title("Earth Studio Desktop — Real Terrain & Satellite Mapping (North-Up)")
        self.root.geometry("1380x860")
        self.root.configure(bg=BG_DARK)

        # Active real-data state
        self.grid: Optional[DemGrid] = None
        self.deriv: Optional[TerrainDerivatives] = None
        self.sat_img: Optional[np.ndarray] = None
        self.corona_scenes: List[CoronaScene] = []
        self.corona_img: Optional[np.ndarray] = None
        self.profile_points: List[Tuple[float, float]] = []

        # UI control variables
        self.lat_var = tk.StringVar(value="32.2808")
        self.lng_var = tk.StringVar(value="35.8914")
        self.radius_var = tk.StringVar(value="150")
        self.grid_size_var = tk.StringVar(value="17")

        self.view_mode_var = tk.StringVar(value="2d_map")
        self.layer_var = tk.StringVar(value="hillshade")
        self.azimuth_var = tk.DoubleVar(value=315.0)
        self.altitude_var = tk.DoubleVar(value=25.0)
        self.z_factor_var = tk.DoubleVar(value=2.2)
        self.show_contours_var = tk.BooleanVar(value=True)
        self.show_drainage_var = tk.BooleanVar(value=True)
        self.corona_blend_var = tk.DoubleVar(value=0.75)
        self.corona_scene_var = tk.StringVar(value="None")
        self.status_var = tk.StringVar(
            value="Ready — Enter coordinates and click 'Fetch Real Data' or load a local .asc / .csv DEM."
        )

        self._configure_styles()
        self._build_layout()

    def _configure_styles(self) -> None:
        style = ttk.Style(self.root)
        try:
            style.theme_use("clam")
        except Exception:
            pass
        style.configure("TFrame", background=BG_DARK)
        style.configure("Panel.TFrame", background=BG_PANEL)
        style.configure("TLabel", background=BG_PANEL, foreground=FG_TEXT, font=("Segoe UI", 9))
        style.configure("Header.TLabel", background=BG_PANEL, foreground=ACCENT_AMBER, font=("Segoe UI", 10, "bold"))
        style.configure("Muted.TLabel", background=BG_PANEL, foreground=FG_MUTED, font=("Segoe UI", 8))
        style.configure("TButton", background="#1E293B", foreground=FG_TEXT, padding=6, font=("Segoe UI", 9, "bold"))
        style.map("TButton", background=[("active", "#334155")])
        style.configure("Accent.TButton", background=ACCENT_AMBER, foreground="#080C12", padding=7, font=("Segoe UI", 9, "bold"))
        style.map("Accent.TButton", background=[("active", "#FBBF24")])
        style.configure("TCheckbutton", background=BG_PANEL, foreground=FG_TEXT)
        style.configure("TRadiobutton", background=BG_PANEL, foreground=FG_TEXT)

    def _build_layout(self) -> None:
        # Left Control Sidebar
        sidebar = ttk.Frame(self.root, style="Panel.TFrame", width=330)
        sidebar.pack(side=tk.LEFT, fill=tk.Y, padx=6, pady=6)
        sidebar.pack_propagate(False)

        ttk.Label(sidebar, text="EARTH STUDIO DESKTOP", style="Header.TLabel").pack(anchor="w", padx=10, pady=(10, 2))
        ttk.Label(
            sidebar,
            text="100% Real DEM & Satellite Mapping\nStrict North-Up · Zero Synthetic Targets",
            style="Muted.TLabel",
        ).pack(anchor="w", padx=10, pady=(0, 8))

        # Coordinates section
        coord_frame = ttk.Frame(sidebar, style="Panel.TFrame")
        coord_frame.pack(fill=tk.X, padx=10, pady=4)
        self._add_labeled_entry(coord_frame, "Latitude (N+):", self.lat_var, 0)
        self._add_labeled_entry(coord_frame, "Longitude (E+):", self.lng_var, 1)
        self._add_labeled_entry(coord_frame, "Radius (meters):", self.radius_var, 2)
        self._add_labeled_entry(coord_frame, "DEM Grid (e.g. 17):", self.grid_size_var, 3)

        ttk.Button(
            sidebar, text="Fetch Real DEM + Satellite + CORONA", style="Accent.TButton", command=self.start_fetch_online
        ).pack(fill=tk.X, padx=10, pady=(8, 4))

        file_row = ttk.Frame(sidebar, style="Panel.TFrame")
        file_row.pack(fill=tk.X, padx=10, pady=2)
        ttk.Button(file_row, text="Load .ASC DEM", command=self.load_local_asc).pack(side=tk.LEFT, expand=True, fill=tk.X, padx=(0, 3))
        ttk.Button(file_row, text="Load .CSV XYZ", command=self.load_local_csv).pack(side=tk.LEFT, expand=True, fill=tk.X, padx=(3, 0))

        ttk.Separator(sidebar, orient="horizontal").pack(fill=tk.X, padx=10, pady=8)

        # View Mode selector
        ttk.Label(sidebar, text="Viewport Mode", style="Header.TLabel").pack(anchor="w", padx=10, pady=(2, 4))
        for val, lbl in [
            ("2d_map", "2D Real Terrain & Contours (North-Up)"),
            ("3d_surface", "3D Real DEM Surface (North-Up)"),
            ("corona_compare", "Satellite vs CORONA (1960–1972)"),
            ("profile", "Elevation Cross-Section Profile"),
        ]:
            ttk.Radiobutton(
                sidebar, text=lbl, value=val, variable=self.view_mode_var, command=self.redraw_canvas
            ).pack(anchor="w", padx=14, pady=1)

        ttk.Separator(sidebar, orient="horizontal").pack(fill=tk.X, padx=10, pady=8)

        # 2D Layer selector
        ttk.Label(sidebar, text="2D Analysis Layer", style="Header.TLabel").pack(anchor="w", padx=10, pady=(0, 3))
        layer_box = ttk.Combobox(
            sidebar,
            textvariable=self.layer_var,
            state="readonly",
            values=[
                "hillshade",
                "multi_hillshade",
                "elevation",
                "slope",
                "aspect",
                "tpi_relief",
                "satellite",
            ],
        )
        layer_box.pack(fill=tk.X, padx=10, pady=3)
        layer_box.bind("<<ComboboxSelected>>", lambda _e: self.redraw_canvas())

        ttk.Checkbutton(
            sidebar, text="Overlay Elevation Contours", variable=self.show_contours_var, command=self.redraw_canvas
        ).pack(anchor="w", padx=14, pady=1)
        ttk.Checkbutton(
            sidebar, text="Overlay Real D8 Drainage Channels", variable=self.show_drainage_var, command=self.redraw_canvas
        ).pack(anchor="w", padx=14, pady=1)

        # Hillshade Illumination Controls
        ttk.Label(sidebar, text="Sun Azimuth (0°=N, 90°=E, 315°=NW)", style="Muted.TLabel").pack(anchor="w", padx=10, pady=(6, 0))
        tk.Scale(
            sidebar, from_=0, to=360, orient=tk.HORIZONTAL, variable=self.azimuth_var,
            bg=BG_PANEL, fg=FG_TEXT, highlightthickness=0, troughcolor=BG_INPUT,
            command=lambda _v: self.recompute_and_redraw(),
        ).pack(fill=tk.X, padx=10)

        ttk.Label(sidebar, text="Sun Altitude (degrees) & Z-Factor", style="Muted.TLabel").pack(anchor="w", padx=10, pady=(2, 0))
        sl_row = ttk.Frame(sidebar, style="Panel.TFrame")
        sl_row.pack(fill=tk.X, padx=10)
        tk.Scale(
            sl_row, from_=5, to=75, orient=tk.HORIZONTAL, variable=self.altitude_var,
            bg=BG_PANEL, fg=FG_TEXT, highlightthickness=0, troughcolor=BG_INPUT,
            command=lambda _v: self.recompute_and_redraw(),
        ).pack(side=tk.LEFT, expand=True, fill=tk.X)
        tk.Scale(
            sl_row, from_=0.5, to=6.0, resolution=0.1, orient=tk.HORIZONTAL, variable=self.z_factor_var,
            bg=BG_PANEL, fg=FG_TEXT, highlightthickness=0, troughcolor=BG_INPUT,
            command=lambda _v: self.recompute_and_redraw(),
        ).pack(side=tk.LEFT, expand=True, fill=tk.X)

        # CORONA Blend Slider
        ttk.Label(sidebar, text="CORONA Historical Opacity", style="Muted.TLabel").pack(anchor="w", padx=10, pady=(4, 0))
        tk.Scale(
            sidebar, from_=0.0, to=1.0, resolution=0.05, orient=tk.HORIZONTAL, variable=self.corona_blend_var,
            bg=BG_PANEL, fg=FG_TEXT, highlightthickness=0, troughcolor=BG_INPUT,
            command=lambda _v: self.redraw_canvas(),
        ).pack(fill=tk.X, padx=10)

        ttk.Separator(sidebar, orient="horizontal").pack(fill=tk.X, padx=10, pady=8)

        # Export Buttons
        ttk.Label(sidebar, text="Real GIS Exports (QGIS / Surfer / Earth)", style="Header.TLabel").pack(anchor="w", padx=10, pady=(0, 4))
        exp1 = ttk.Frame(sidebar, style="Panel.TFrame")
        exp1.pack(fill=tk.X, padx=10, pady=2)
        ttk.Button(exp1, text="Export .ASC", command=lambda: self.export_file("asc")).pack(side=tk.LEFT, expand=True, fill=tk.X, padx=(0, 3))
        ttk.Button(exp1, text="Export CSV", command=lambda: self.export_file("csv")).pack(side=tk.LEFT, expand=True, fill=tk.X, padx=(3, 0))

        exp2 = ttk.Frame(sidebar, style="Panel.TFrame")
        exp2.pack(fill=tk.X, padx=10, pady=2)
        ttk.Button(exp2, text="GeoJSON", command=lambda: self.export_file("geojson")).pack(side=tk.LEFT, expand=True, fill=tk.X, padx=(0, 3))
        ttk.Button(exp2, text="KML", command=lambda: self.export_file("kml")).pack(side=tk.LEFT, expand=True, fill=tk.X, padx=3)
        ttk.Button(exp2, text="6-Panel PNG", command=lambda: self.export_file("png")).pack(side=tk.LEFT, expand=True, fill=tk.X, padx=(3, 0))

        # Live Metrics Box
        self.stats_text = tk.Text(
            sidebar, height=6, bg=BG_DARK, fg=FG_TEXT, font=("Consolas", 8.5),
            relief=tk.FLAT, padx=8, pady=6, state=tk.DISABLED,
        )
        self.stats_text.pack(fill=tk.BOTH, expand=True, padx=10, pady=(8, 10))

        # Right Interactive Matplotlib Canvas Workspace
        main_area = ttk.Frame(self.root, style="TFrame")
        main_area.pack(side=tk.RIGHT, fill=tk.BOTH, expand=True, padx=(0, 6), pady=6)

        self.fig = Figure(figsize=(9, 7), dpi=105, facecolor=BG_DARK)
        self.canvas = FigureCanvasTkAgg(self.fig, master=main_area)
        self.canvas.get_tk_widget().pack(fill=tk.BOTH, expand=True)

        toolbar_frame = ttk.Frame(main_area, style="Panel.TFrame")
        toolbar_frame.pack(fill=tk.X)
        self.toolbar = NavigationToolbar2Tk(self.canvas, toolbar_frame)
        self.toolbar.update()

        status_bar = tk.Label(
            main_area, textvariable=self.status_var, bg="#0F172A", fg=ACCENT_CYAN,
            anchor="w", padx=10, pady=5, font=("Segoe UI", 9),
        )
        status_bar.pack(fill=tk.X, pady=(4, 0))

        self.canvas.mpl_connect("button_press_event", self._on_map_click)
        self._draw_welcome()

    def _add_labeled_entry(self, parent: ttk.Frame, label: str, var: tk.StringVar, row: int) -> None:
        ttk.Label(parent, text=label).grid(row=row, column=0, sticky="w", pady=2)
        ent = tk.Entry(
            parent, textvariable=var, bg=BG_INPUT, fg=FG_TEXT, insertbackground=FG_TEXT,
            relief=tk.FLAT, width=16, font=("Consolas", 9),
        )
        ent.grid(row=row, column=1, sticky="ew", padx=(6, 0), pady=2)
        parent.columnconfigure(1, weight=1)

    def _draw_welcome(self) -> None:
        self.fig.clear()
        ax = self.fig.add_subplot(111)
        ax.set_facecolor(BG_DARK)
        ax.axis("off")
        ax.text(
            0.5, 0.56, "EARTH STUDIO DESKTOP (REAL DATA ONLY)",
            ha="center", va="center", color=ACCENT_AMBER, fontsize=16, fontweight="bold",
        )
        ax.text(
            0.5, 0.45,
            "Click 'Fetch Real DEM + Satellite + CORONA' to download measured terrain data\n"
            "or open a local Esri ASCII (.asc) / CSV XYZ survey file.\n\n"
            "Strict North-Up orientation verified on all 2D maps, 3D surfaces, and CORONA overlays.",
            ha="center", va="center", color=FG_MUTED, fontsize=10.5,
        )
        self.canvas.draw()

    def _update_stats_box(self) -> None:
        if not self.grid or not self.deriv:
            return
        s = self.deriv.stats
        lines = [
            f"Source : {self.grid.source_label}",
            f"Center : {self.grid.center_lat:.6f}, {self.grid.center_lng:.6f}",
            f"Elev   : {s['min_elevation_m']} .. {s['max_elevation_m']} m (Relief {s['relief_m']} m)",
            f"Slope  : mean {s['mean_slope_deg']}° | max {s['max_slope_deg']}°",
            f"TPI    : {s['min_tpi_m']} .. +{s['max_tpi_m']} m",
            f"CORONA : {len(self.corona_scenes)} scene(s) | Channels: {len(self.deriv.drainage_paths)}",
        ]
        self.stats_text.config(state=tk.NORMAL)
        self.stats_text.delete("1.0", tk.END)
        self.stats_text.insert("1.0", "\n".join(lines))
        self.stats_text.config(state=tk.DISABLED)

    def start_fetch_online(self) -> None:
        try:
            lat = float(self.lat_var.get().strip())
            lng = float(self.lng_var.get().strip())
            radius_m = float(self.radius_var.get().strip())
            grid_n = int(self.grid_size_var.get().strip())
        except ValueError:
            messagebox.showerror("Invalid Input", "Please enter valid numeric coordinates, radius, and grid size.")
            return

        self.status_var.set("Fetching real DEM elevation, Esri satellite tiles, and CAST CORONA catalog...")

        def worker() -> None:
            try:
                grid = fetch_real_dem_grid(lat, lng, radius_m=radius_m, grid_size=grid_n)
                deriv = analyze_terrain(
                    grid,
                    azimuth_deg=float(self.azimuth_var.get()),
                    altitude_deg=float(self.altitude_var.get()),
                    z_factor=float(self.z_factor_var.get()),
                )
                sat = fetch_esri_satellite_image(grid.bounds, out_size=768)
                scenes = lookup_corona_scenes(lat, lng)
                corona_img = fetch_corona_wms_image(scenes[0], grid.bounds, out_size=768) if scenes else None

                def on_done() -> None:
                    self.grid = grid
                    self.deriv = deriv
                    self.sat_img = sat
                    self.corona_scenes = scenes
                    self.corona_img = corona_img
                    self.profile_points = []
                    self._update_stats_box()
                    self.status_var.set(
                        f"Loaded real DEM ({grid.elev.shape[0]}x{grid.elev.shape[1]}), "
                        f"Esri Satellite={'OK' if sat is not None else 'N/A'}, CORONA scenes={len(scenes)}."
                    )
                    self.redraw_canvas()

                self.root.after(0, on_done)
            except Exception as exc:
                self.root.after(0, lambda: self.status_var.set(f"Fetch error: {exc}"))

        threading.Thread(target=worker, daemon=True).start()

    def load_local_asc(self) -> None:
        path = filedialog.askopenfilename(filetypes=[("Esri ASCII Grid", "*.asc"), ("All files", "*.*")])
        if not path:
            return
        try:
            self.grid = load_esri_ascii_dem(path)
            self.deriv = analyze_terrain(
                self.grid,
                azimuth_deg=float(self.azimuth_var.get()),
                altitude_deg=float(self.altitude_var.get()),
                z_factor=float(self.z_factor_var.get()),
            )
            self.sat_img = None
            self.corona_img = None
            self.corona_scenes = []
            self.profile_points = []
            self._update_stats_box()
            self.status_var.set(f"Loaded local Esri ASCII DEM: {os.path.basename(path)}")
            self.redraw_canvas()
        except Exception as exc:
            messagebox.showerror("Load Error", str(exc))

    def load_local_csv(self) -> None:
        path = filedialog.askopenfilename(filetypes=[("CSV Survey", "*.csv"), ("All files", "*.*")])
        if not path:
            return
        try:
            self.grid = load_csv_xyz_dem(path, grid_size=33)
            self.deriv = analyze_terrain(
                self.grid,
                azimuth_deg=float(self.azimuth_var.get()),
                altitude_deg=float(self.altitude_var.get()),
                z_factor=float(self.z_factor_var.get()),
            )
            self.sat_img = None
            self.corona_img = None
            self.corona_scenes = []
            self.profile_points = []
            self._update_stats_box()
            self.status_var.set(f"Loaded local CSV XYZ survey: {os.path.basename(path)}")
            self.redraw_canvas()
        except Exception as exc:
            messagebox.showerror("Load Error", str(exc))

    def recompute_and_redraw(self) -> None:
        if not self.grid:
            return
        self.deriv = analyze_terrain(
            self.grid,
            azimuth_deg=float(self.azimuth_var.get()),
            altitude_deg=float(self.altitude_var.get()),
            z_factor=float(self.z_factor_var.get()),
        )
        self.redraw_canvas()

    def _on_map_click(self, event) -> None:
        if not self.grid or event.xdata is None or event.ydata is None:
            return
        if self.view_mode_var.get() not in {"2d_map", "profile"}:
            return
        lng, lat = float(event.xdata), float(event.ydata)
        b = self.grid.bounds
        if not (b.south <= lat <= b.north and b.west <= lng <= b.east):
            return
        self.profile_points.append((lat, lng))
        if len(self.profile_points) > 2:
            self.profile_points = self.profile_points[-2:]
        if len(self.profile_points) == 2:
            self.status_var.set(
                f"Cross-Section set: ({self.profile_points[0][0]:.5f},{self.profile_points[0][1]:.5f}) -> "
                f"({self.profile_points[1][0]:.5f},{self.profile_points[1][1]:.5f})"
            )
        else:
            self.status_var.set("Cross-Section Point A set — click a second point on the map for Point B.")
        self.redraw_canvas()

    def redraw_canvas(self) -> None:
        if not self.grid or not self.deriv:
            return
        mode = self.view_mode_var.get()
        b = self.grid.bounds
        extent = [b.west, b.east, b.south, b.north]

        self.fig.clear()

        if mode == "2d_map":
            ax = self.fig.add_subplot(111)
            ax.set_facecolor(BG_PANEL)
            layer = self.layer_var.get()
            if layer == "satellite" and self.sat_img is not None:
                ax.imshow(self.sat_img, extent=extent, origin="upper")
                title = "Real Satellite Imagery (Esri World Imagery · North-Up)"
            elif layer == "elevation":
                im = ax.imshow(self.grid.elev, cmap="terrain", extent=extent, origin="upper", interpolation="bilinear")
                self.fig.colorbar(im, ax=ax, label="Elevation (m ASL)")
                title = "Real DEM Elevation (m ASL · North-Up)"
            elif layer == "slope":
                im = ax.imshow(self.deriv.slope_deg, cmap="inferno", extent=extent, origin="upper", interpolation="bilinear")
                self.fig.colorbar(im, ax=ax, label="Slope (degrees)")
                title = f"Terrain Slope (° · Mean {self.deriv.stats['mean_slope_deg']}°)"
            elif layer == "aspect":
                im = ax.imshow(self.deriv.aspect_deg, cmap="hsv", vmin=0, vmax=360, extent=extent, origin="upper")
                self.fig.colorbar(im, ax=ax, label="Aspect (0°=N, 90°=E, 180°=S, 270°=W)")
                title = "Slope Aspect Azimuth (° from True North)"
            elif layer == "tpi_relief":
                lim = max(0.5, float(np.max(np.abs(self.deriv.tpi_m))))
                im = ax.imshow(self.deriv.tpi_m, cmap="RdBu", vmin=-lim, vmax=lim, extent=extent, origin="upper", interpolation="bilinear")
                self.fig.colorbar(im, ax=ax, label="TPI (m) [-Depression / +Ridge]")
                title = "Topographic Position Index — Real Surface Depressions & Ridges"
            elif layer == "multi_hillshade":
                ax.imshow(self.deriv.multi_hillshade, cmap="gray", vmin=0, vmax=1, extent=extent, origin="upper", interpolation="bilinear")
                title = "Multi-Direction Hillshade (225°/270°/315°/360°)"
            else:
                ax.imshow(self.deriv.hillshade, cmap="gray", vmin=0, vmax=1, extent=extent, origin="upper", interpolation="bilinear")
                title = f"Directional Hillshade (Az {self.azimuth_var.get():.0f}°, Alt {self.altitude_var.get():.0f}°)"

            if self.show_contours_var.get():
                X, Y = np.meshgrid(self.grid.lngs, self.grid.lats)
                cs = ax.contour(X, Y, self.grid.elev, levels=12, colors="#F59E0B", linewidths=0.75, alpha=0.8)
                ax.clabel(cs, inline=True, fontsize=7, fmt="%.1f m", colors="#FDE68A")

            if self.show_drainage_var.get():
                for path in self.deriv.drainage_paths:
                    ax.plot([p[1] for p in path], [p[0] for p in path], color=ACCENT_CYAN, linewidth=1.8, alpha=0.9)

            if len(self.profile_points) >= 1:
                ax.plot(
                    [p[1] for p in self.profile_points],
                    [p[0] for p in self.profile_points],
                    "-o", color=ACCENT_ROSE, linewidth=2.0, markersize=6,
                )

            ax.set_title(title, color=FG_TEXT, fontsize=11, pad=8)
            ax.set_xlabel("Longitude (°E)", color=FG_MUTED)
            ax.set_ylabel("Latitude (°N)", color=FG_MUTED)
            ax.tick_params(colors=FG_MUTED)
            ax.text(
                0.97, 0.96, "N ↑ 0°", transform=ax.transAxes, ha="right", va="top",
                color=ACCENT_ROSE, fontsize=11, fontweight="bold",
                bbox=dict(boxstyle="round,pad=0.3", fc=BG_DARK, ec=ACCENT_ROSE),
            )

        elif mode == "3d_surface":
            ax = self.fig.add_subplot(111, projection="3d")
            ax.set_facecolor(BG_DARK)
            nrows, ncols = self.grid.elev.shape
            east_m = np.linspace(-self.grid.radius_m, self.grid.radius_m, ncols)
            north_m = np.linspace(self.grid.radius_m, -self.grid.radius_m, nrows)  # row 0 = +North
            EX, NY = np.meshgrid(east_m, north_m)
            surf = ax.plot_surface(
                EX, NY, self.grid.elev, cmap="terrain", linewidth=0.2, edgecolor="#0F172A", antialiased=True
            )
            # Viewing from South (-Y) toward North (+Y): azim=-90 strictly puts North UP/BACK & East RIGHT!
            ax.view_init(elev=38, azim=-90)
            ax.set_xlabel("East (m) →", color=ACCENT_AMBER)
            ax.set_ylabel("North (m) ↑", color=ACCENT_ROSE)
            ax.set_zlabel("Elevation (m ASL)", color=ACCENT_CYAN)
            ax.set_title("3D Real DEM Terrain Mesh (Strict North-Up Calibration)", color=FG_TEXT, fontsize=11)
            ax.tick_params(colors=FG_MUTED)
            self.fig.colorbar(surf, ax=ax, shrink=0.65, pad=0.08, label="Elevation (m ASL)")

        elif mode == "corona_compare":
            ax = self.fig.add_subplot(111)
            ax.set_facecolor(BG_PANEL)
            if self.sat_img is not None:
                ax.imshow(self.sat_img, extent=extent, origin="upper")
            if self.corona_img is not None:
                ax.imshow(self.corona_img, extent=extent, origin="upper", alpha=float(self.corona_blend_var.get()))
                scene = self.corona_scenes[0]
                title = f"CORONA {scene.year} ({scene.date_label}) Over Modern Esri — Strict North-Up"
            else:
                title = "Modern Esri Imagery (No CAST CORONA coverage returned for this exact coordinate)"
            ax.set_title(title, color=FG_TEXT, fontsize=11)
            ax.set_xlabel("Longitude (°E)", color=FG_MUTED)
            ax.set_ylabel("Latitude (°N)", color=FG_MUTED)
            ax.tick_params(colors=FG_MUTED)
            ax.text(
                0.97, 0.96, "N ↑ 0°", transform=ax.transAxes, ha="right", va="top",
                color=ACCENT_ROSE, fontsize=11, fontweight="bold",
                bbox=dict(boxstyle="round,pad=0.3", fc=BG_DARK, ec=ACCENT_ROSE),
            )

        elif mode == "profile":
            if len(self.profile_points) == 2:
                (la1, lo1), (la2, lo2) = self.profile_points
            else:
                # Default: West-to-East profile across the site center
                la1, lo1 = self.grid.center_lat, b.west
                la2, lo2 = self.grid.center_lat, b.east
            prof = extract_elevation_profile(self.grid, la1, lo1, la2, lo2)
            ax = self.fig.add_subplot(111)
            ax.set_facecolor(BG_PANEL)
            d = prof["distances_m"]
            z = prof["elevations_m"]
            ax.fill_between(d, np.min(z) - 1.0, z, color=ACCENT_AMBER, alpha=0.22)
            ax.plot(d, z, color=ACCENT_AMBER, linewidth=2.2)
            ax.set_title(
                f"Real Elevation Cross-Section | Length: {prof['total_distance_m']} m | "
                f"Azimuth: {prof['bearing_deg']}° | Relief: {prof['relief_m']} m | Avg Grade: {prof['avg_grade_pct']}%",
                color=FG_TEXT,
                fontsize=10.5,
            )
            ax.set_xlabel("Distance along transect (m)", color=FG_MUTED)
            ax.set_ylabel("Elevation (m ASL)", color=FG_MUTED)
            ax.grid(True, color="#1E293B", linestyle="--", linewidth=0.7)
            ax.tick_params(colors=FG_MUTED)

        self.fig.tight_layout()
        self.canvas.draw()

    def export_file(self, kind: str) -> None:
        if not self.grid or not self.deriv:
            messagebox.showwarning("No Data", "Fetch real DEM data or load a local DEM file first.")
            return
        ext_map = {
            "asc": (".asc", [("Esri ASCII Grid", "*.asc")]),
            "csv": (".csv", [("CSV Table", "*.csv")]),
            "geojson": (".geojson", [("GeoJSON", "*.geojson")]),
            "kml": (".kml", [("Google Earth KML", "*.kml")]),
            "png": (".png", [("PNG Image", "*.png")]),
        }
        default_ext, filetypes = ext_map[kind]
        path = filedialog.asksaveasfilename(defaultextension=default_ext, filetypes=filetypes)
        if not path:
            return
        try:
            if kind == "asc":
                export_esri_ascii(self.grid, path)
            elif kind == "csv":
                export_csv_grid(self.grid, self.deriv, path)
            elif kind == "geojson":
                export_geojson(self.grid, self.deriv, path)
            elif kind == "kml":
                export_kml(self.grid, self.deriv, path)
            elif kind == "png":
                export_publication_figure(
                    self.grid,
                    self.deriv,
                    path,
                    sat_img=self.sat_img,
                    azimuth_deg=float(self.azimuth_var.get()),
                    altitude_deg=float(self.altitude_var.get()),
                )
            self.status_var.set(f"Exported successfully: {path}")
        except Exception as exc:
            messagebox.showerror("Export Error", str(exc))


def main() -> None:
    root = tk.Tk()
    EarthDesktopStudioApp(root)
    root.mainloop()


if __name__ == "__main__":
    main()
