from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from backend.config import AWPY_MAPS_DIR, LOCAL_MAPS_DIR

# Verified Valve CS2 radar overview parameters (1024x1024 radar space).
FALLBACK_MAP_DATA: dict[str, dict[str, Any]] = {
    "de_mirage": {"pos_x": -3230.0, "pos_y": 1713.0, "scale": 5.0},
    "de_dust2": {"pos_x": -2476.0, "pos_y": 3239.0, "scale": 4.4},
    "de_inferno": {"pos_x": -2087.0, "pos_y": 3870.0, "scale": 4.9},
    "de_ancient": {"pos_x": -2953.0, "pos_y": 2164.0, "scale": 5.0},
    "de_anubis": {"pos_x": -2796.0, "pos_y": 3328.0, "scale": 5.22},
    "de_nuke": {"pos_x": -3453.0, "pos_y": 2887.0, "scale": 7.0, "z_cutoff": -495.0},
    "de_overpass": {"pos_x": -4831.0, "pos_y": 1781.0, "scale": 5.2},
    "de_vertigo": {"pos_x": -3168.0, "pos_y": 1762.0, "scale": 4.0, "z_cutoff": 11700.0},
    "de_train": {"pos_x": -2308.0, "pos_y": 2078.0, "scale": 4.08},
}


def load_awpy_map_data() -> dict[str, dict[str, Any]]:
    """Load AWPy's map-data.json if available in ~/.awpy/maps."""
    json_path = AWPY_MAPS_DIR / "map-data.json"
    if not json_path.exists():
        return {}
    try:
        raw = json.loads(json_path.read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except Exception:
        return {}


def resolve_map_image_path(map_name: str, lower: bool = False) -> Path | None:
    """Resolve radar PNG path, preferring ~/.awpy/maps to match official map-data.json."""
    clean = (map_name or "").strip().removesuffix(".png")
    if not clean or clean == "unknown":
        return None
    suffix = "_lower.png" if lower else ".png"
    awpy_candidate = AWPY_MAPS_DIR / f"{clean}{suffix}"
    if awpy_candidate.exists():
        return awpy_candidate

    local_candidate = LOCAL_MAPS_DIR / f"{clean}{suffix}"
    if local_candidate.exists():
        return local_candidate
    return None


def get_map_overview(map_name: str) -> dict[str, Any]:
    """Return official CS2 overview projection parameters for a map."""
    clean = (map_name or "unknown").strip()
    awpy_data = load_awpy_map_data()
    if clean in awpy_data and isinstance(awpy_data[clean], dict):
        entry = awpy_data[clean]
        source = "awpy"
    elif clean in FALLBACK_MAP_DATA:
        entry = FALLBACK_MAP_DATA[clean]
        source = "fallback"
    else:
        entry = {"pos_x": -2500.0, "pos_y": 2500.0, "scale": 5.0}
        source = "generic"

    main_img = resolve_map_image_path(clean, lower=False)
    lower_img = resolve_map_image_path(clean, lower=True)

    z_cutoff = entry.get("z_cutoff")
    fallback_z = FALLBACK_MAP_DATA.get(clean, {}).get("z_cutoff")
    if fallback_z is not None and (z_cutoff is None or abs(float(z_cutoff)) >= 9999.0):
        z_cutoff = fallback_z

    return {
        "map_name": clean,
        "pos_x": float(entry.get("pos_x", -2500.0)),
        "pos_y": float(entry.get("pos_y", 2500.0)),
        "scale": float(entry.get("scale", 5.0)),
        "z_cutoff": float(z_cutoff) if z_cutoff is not None else None,
        "radar_size": 1024,
        "image_url": f"/api/maps/{clean}.png" if main_img else None,
        "lower_image_url": f"/api/maps/{clean}_lower.png" if lower_img else None,
        "source": source,
    }


def world_to_pixel(map_name: str, x: float, y: float) -> tuple[float, float]:
    """Convert CS2 world (X, Y) coordinates to 1024x1024 radar pixel coordinates."""
    overview = get_map_overview(map_name)
    px = (float(x) - overview["pos_x"]) / overview["scale"]
    py = (overview["pos_y"] - float(y)) / overview["scale"]
    return px, py
