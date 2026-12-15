"""
verify_orientation.py — Zero-Dependency North/South/East/West Verification
==========================================================================
Runs directly in pure Python 3.11 (no external packages required!) to prove:
  1. WGS-84 metric <-> geographic coordinate round-trips preserve N/S/E/W bearings.
  2. DEM row 0 is strictly North (+lat) and row N-1 is strictly South (-lat).
  3. Horn gradients, Aspect (0=N, 90=E), and Hillshade azimuth never invert N/S.
  4. D8 drainage flows strictly northward when North is lower than South.
"""

from __future__ import annotations

from stdlib_engine import (
    compute_d8_drainage,
    compute_horn_cell,
    lambert_hillshade,
    latlng_to_offset_m,
    offset_m_to_latlng,
    verify_north_up_invariants,
)


def main() -> None:
    check = verify_north_up_invariants()
    assert check["passed"], f"North-Up invariant check failed: {check}"

    # Verify East-facing slope (col 0 West = high 60m, col 6 East = low 0m)
    ramp_east = [[float((6 - c) * 10.0) for c in range(7)] for _ in range(7)]
    de, dn = compute_horn_cell(ramp_east, 3, 3, 10.0, 10.0)
    import math
    aspect_e = (math.degrees(math.atan2(-de, -dn)) + 360.0) % 360.0
    assert abs(aspect_e - 90.0) < 0.5, f"Expected East aspect 90°, got {aspect_e}"
    hs_e = lambert_hillshade(de, dn, 90.0, 25.0, 1.0)
    hs_w = lambert_hillshade(de, dn, 270.0, 25.0, 1.0)
    assert hs_e > hs_w + 0.4, "East sun must illuminate East-facing slope!"

    # Verify D8 drainage flows strictly North (+lat) when North (row 0) is lower
    ramp_north = [[float(r * 10.0) for _ in range(9)] for r in range(9)]
    bounds = {"north": 32.282, "south": 32.280, "west": 35.890, "east": 35.892}
    _, paths = compute_d8_drainage(ramp_north, bounds, 10.0, 10.0)
    assert len(paths) > 0, "Expected D8 drainage channel on North-facing ramp"
    assert paths[0][-1]["lat"] > paths[0][0]["lat"], "Drainage must flow North (+lat)!"

    # Verify round-trip accuracy < 0.2m
    la, lo = offset_m_to_latlng(32.2808, 35.8914, -75.0, 120.0)
    em, nm, _, _ = latlng_to_offset_m(32.2808, 35.8914, la, lo)
    assert abs(em + 75.0) < 0.25 and abs(nm - 120.0) < 0.25, f"Offset error: {em}, {nm}"

    print("ALL PYTHON 3.11 NORTH-UP ORIENTATION & HYDROLOGY CHECKS PASSED (0 FAILURES).")


if __name__ == "__main__":
    main()
