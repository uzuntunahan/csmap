from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any

import numpy as np

SAMPLE_HZ = 2
CS2_TICKRATE = 64
MAX_PLAYERS = 10
MAX_ACTIVE_UTILITY = 12
PLAYER_FEAT_DIM = 16
UTILITY_FEAT_DIM = 7
GLOBAL_FEAT_DIM = 8

SMOKE_DURATION_SEC = 18.0
INFERNO_DURATION_SEC = 7.0

# 3D world boundaries per map for consistent [0, 1] normalization + multi-floor z_cutoff.
MAP_3D_BOUNDS: dict[str, dict[str, Any]] = {
    "de_dust2": {"x": (-2476.0, 2127.0), "y": (-1281.0, 3819.0), "z": (-200.0, 600.0), "z_cutoff": None},
    "de_mirage": {"x": (-3230.0, 1890.0), "y": (-3407.0, 1713.0), "z": (-350.0, 450.0), "z_cutoff": None},
    "de_inferno": {"x": (-2087.0, 2943.0), "y": (-1142.0, 4358.0), "z": (-200.0, 600.0), "z_cutoff": None},
    "de_nuke": {"x": (-3453.0, 3750.0), "y": (-4200.0, 2800.0), "z": (-900.0, 400.0), "z_cutoff": -495.0},
    "de_vertigo": {"x": (-3168.0, 1000.0), "y": (-2200.0, 2200.0), "z": (11000.0, 12400.0), "z_cutoff": 11700.0},
    "de_ancient": {"x": (-2953.0, 2200.0), "y": (-2900.0, 2200.0), "z": (-300.0, 500.0), "z_cutoff": None},
    "de_anubis": {"x": (-2796.0, 2500.0), "y": (-3300.0, 3000.0), "z": (-300.0, 500.0), "z_cutoff": None},
    "de_overpass": {"x": (-4831.0, 503.0), "y": (-3592.0, 1820.0), "z": (-600.0, 700.0), "z_cutoff": None},
    "de_train": {"x": (-2308.0, 2100.0), "y": (-2100.0, 2100.0), "z": (-400.0, 500.0), "z_cutoff": None},
}

WEAPON_BUCKETS = {
    "unknown": 0,
    "pistol": 1,
    "smg": 2,
    "shotgun": 3,
    "rifle": 4,
    "sniper": 5,
    "lmg": 6,
    "utility": 7,
    "knife": 8,
}

TARGET_SITE_MAP = {"none": 0, "a": 1, "b": 2}


def normalize_bounds(val: float, bounds: tuple[float, float]) -> float:
    lo, hi = bounds
    if hi <= lo:
        return 0.5
    return float(np.clip((float(val) - lo) / (hi - lo), 0.0, 1.0))


def compute_floor_id(map_name: str, z: float) -> float:
    z_cut = MAP_3D_BOUNDS.get(map_name, {}).get("z_cutoff")
    if z_cut is None:
        return 1.0
    return 1.0 if float(z) >= float(z_cut) else 0.0


def callout_to_id(place_name: str | None, vocab_size: int = 256) -> int:
    """Deterministic compact ID for CS2 callout names (0 reserved for unknown)."""
    clean = str(place_name or "").strip().lower()
    if not clean:
        return 0
    digest = hashlib.blake2b(clean.encode("utf-8"), digest_size=4).digest()
    return 1 + (int.from_bytes(digest, "little") % (vocab_size - 1))


def categorize_weapon_id(weapon: str | int | None) -> int:
    if weapon is None:
        return WEAPON_BUCKETS["unknown"]
    w = str(weapon).lower().replace("weapon_", "")
    if not w:
        return WEAPON_BUCKETS["unknown"]
    if any(k in w for k in ("awp", "ssg08", "scar20", "g3sg1")):
        return WEAPON_BUCKETS["sniper"]
    if any(k in w for k in ("ak47", "m4", "famas", "galil", "aug", "sg55")):
        return WEAPON_BUCKETS["rifle"]
    if any(k in w for k in ("glock", "usp", "hkp2000", "p250", "deagle", "fiveseven", "tec9", "cz75", "elite", "revolver")):
        return WEAPON_BUCKETS["pistol"]
    if any(k in w for k in ("mp9", "mp7", "mp5", "mac10", "ump", "p90", "bizon")):
        return WEAPON_BUCKETS["smg"]
    if any(k in w for k in ("nova", "xm1014", "mag7", "sawedoff")):
        return WEAPON_BUCKETS["shotgun"]
    if any(k in w for k in ("smoke", "flash", "hegrenade", "molotov", "incgrenade", "decoy", "c4")):
        return WEAPON_BUCKETS["utility"]
    if any(k in w for k in ("knife", "bayonet", "taser")):
        return WEAPON_BUCKETS["knife"]
    return WEAPON_BUCKETS["unknown"]


def compute_recency_weight(
    match_date: str | date | datetime | None,
    reference_date: str | date | datetime | None = None,
    half_life_days: float = 90.0,
    min_weight: float = 0.15,
) -> float:
    """Exponential decay weight w(t) = exp(-ln(2) * age_days / half_life_days)."""
    if match_date is None:
        return min_weight

    def to_date(v: str | date | datetime) -> date:
        if isinstance(v, datetime):
            return v.date()
        if isinstance(v, date):
            return v
        return datetime.fromisoformat(str(v).strip()[:10]).date()

    try:
        m_date = to_date(match_date)
        ref_date = to_date(reference_date) if reference_date is not None else date.today()
    except ValueError:
        return min_weight

    age_days = max(0, (ref_date - m_date).days)
    decay = math.exp(-math.log(2.0) * age_days / max(1.0, half_life_days))
    return float(max(min_weight, min(1.0, decay)))


@dataclass
class RoundTensorSample:
    match_id: str
    round_num: int
    map_name: str
    split: str
    winner_ct: int
    target_site: int
    recency_weight: float
    elapsed_sec: np.ndarray        # (T,) float32
    players_x: np.ndarray          # (T, 10, 16) float32
    players_place_id: np.ndarray   # (T, 10) int32
    players_weapon_id: np.ndarray  # (T, 10) int32
    utility_x: np.ndarray          # (T, 12, 7) float32
    global_x: np.ndarray           # (T, 8) float32
    player_keys: list[str]

    def validate(self) -> None:
        t_steps = int(self.elapsed_sec.shape[0])
        assert self.players_x.shape == (t_steps, MAX_PLAYERS, PLAYER_FEAT_DIM)
        assert self.players_place_id.shape == (t_steps, MAX_PLAYERS)
        assert self.players_weapon_id.shape == (t_steps, MAX_PLAYERS)
        assert self.utility_x.shape == (t_steps, MAX_ACTIVE_UTILITY, UTILITY_FEAT_DIM)
        assert self.global_x.shape == (t_steps, GLOBAL_FEAT_DIM)
        assert self.winner_ct in (0, 1)
        assert self.target_site in (0, 1, 2)
        assert 0.0 < self.recency_weight <= 1.0


def build_player_feature_vector(
    map_name: str,
    side_ct: bool,
    alive: bool,
    x: float,
    y: float,
    z: float,
    vx: float = 0.0,
    vy: float = 0.0,
    yaw_deg: float = 0.0,
    pitch_deg: float = 0.0,
    health: float = 0.0,
    armor: float = 0.0,
    has_helmet: bool = False,
    has_bomb_or_defuser: bool = False,
    flash_duration: float = 0.0,
) -> np.ndarray:
    bounds = MAP_3D_BOUNDS.get(map_name, MAP_3D_BOUNDS["de_dust2"])
    yaw_rad = math.radians(float(yaw_deg))
    return np.array(
        [
            1.0 if side_ct else 0.0,
            1.0 if alive else 0.0,
            normalize_bounds(x, bounds["x"]),
            normalize_bounds(y, bounds["y"]),
            normalize_bounds(z, bounds["z"]),
            compute_floor_id(map_name, z),
            float(np.clip(vx / 300.0, -1.0, 1.0)),
            float(np.clip(vy / 300.0, -1.0, 1.0)),
            math.sin(yaw_rad),
            math.cos(yaw_rad),
            float(np.clip(pitch_deg / 90.0, -1.0, 1.0)),
            float(np.clip(health / 100.0, 0.0, 1.0)),
            float(np.clip(armor / 100.0, 0.0, 1.0)),
            1.0 if has_helmet else 0.0,
            1.0 if has_bomb_or_defuser else 0.0,
            float(np.clip(flash_duration / 3.0, 0.0, 1.0)),
        ],
        dtype=np.float32,
    )


def build_utility_feature_vector(
    map_name: str,
    is_smoke: bool,
    x: float,
    y: float,
    z: float,
    remaining_sec: float,
    thrower_side_ct: float = 0.5,
) -> np.ndarray:
    bounds = MAP_3D_BOUNDS.get(map_name, MAP_3D_BOUNDS["de_dust2"])
    return np.array(
        [
            1.0,
            1.0 if is_smoke else 0.0,
            normalize_bounds(x, bounds["x"]),
            normalize_bounds(y, bounds["y"]),
            normalize_bounds(z, bounds["z"]),
            float(np.clip(remaining_sec / 20.0, 0.0, 1.0)),
            float(np.clip(thrower_side_ct, 0.0, 1.0)),
        ],
        dtype=np.float32,
    )


def save_round_samples_npz(samples: list[RoundTensorSample], out_path: Path) -> None:
    """Pack variable-length round sequences into a compressed NPZ shard for Colab training."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if not samples:
        raise ValueError("Cannot save empty sample list.")

    max_t = max(int(s.elapsed_sec.shape[0]) for s in samples)
    n = len(samples)

    elapsed = np.zeros((n, max_t), dtype=np.float32)
    seq_mask = np.zeros((n, max_t), dtype=np.bool_)
    players_x = np.zeros((n, max_t, MAX_PLAYERS, PLAYER_FEAT_DIM), dtype=np.float32)
    players_place = np.zeros((n, max_t, MAX_PLAYERS), dtype=np.int32)
    players_weapon = np.zeros((n, max_t, MAX_PLAYERS), dtype=np.int32)
    utility_x = np.zeros((n, max_t, MAX_ACTIVE_UTILITY, UTILITY_FEAT_DIM), dtype=np.float32)
    global_x = np.zeros((n, max_t, GLOBAL_FEAT_DIM), dtype=np.float32)

    winner_ct = np.zeros((n,), dtype=np.int64)
    target_site = np.zeros((n,), dtype=np.int64)
    recency_w = np.zeros((n,), dtype=np.float32)
    round_nums = np.zeros((n,), dtype=np.int32)
    match_ids = np.array([s.match_id for s in samples], dtype=object)
    splits = np.array([s.split for s in samples], dtype=object)

    for i, s in enumerate(samples):
        s.validate()
        t = int(s.elapsed_sec.shape[0])
        elapsed[i, :t] = s.elapsed_sec
        seq_mask[i, :t] = True
        players_x[i, :t] = s.players_x
        players_place[i, :t] = s.players_place_id
        players_weapon[i, :t] = s.players_weapon_id
        utility_x[i, :t] = s.utility_x
        global_x[i, :t] = s.global_x
        winner_ct[i] = s.winner_ct
        target_site[i] = s.target_site
        recency_w[i] = s.recency_weight
        round_nums[i] = s.round_num

    np.savez_compressed(
        out_path,
        elapsed_sec=elapsed,
        seq_mask=seq_mask,
        players_x=players_x,
        players_place_id=players_place,
        players_weapon_id=players_weapon,
        utility_x=utility_x,
        global_x=global_x,
        winner_ct=winner_ct,
        target_site=target_site,
        recency_weight=recency_w,
        round_num=round_nums,
        match_id=match_ids,
        split=splits,
    )
