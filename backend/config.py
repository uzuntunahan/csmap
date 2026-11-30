from __future__ import annotations

from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
RAW_DEMOS_DIR = DATA_DIR / "raw_demos"
CACHE_DIR = DATA_DIR / "cache"
LOCAL_MAPS_DIR = ROOT_DIR / "maps"
ICONS_DIR = ROOT_DIR / "icons"
AWPY_MAPS_DIR = Path.home() / ".awpy" / "maps"

MVP_MAP = "de_mirage"
DEFAULT_TICK_SAMPLE = 4
DEFAULT_GRENADE_SAMPLE = 2

RAW_DEMOS_DIR.mkdir(parents=True, exist_ok=True)
CACHE_DIR.mkdir(parents=True, exist_ok=True)
