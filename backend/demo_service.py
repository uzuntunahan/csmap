from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

import polars as pl
from awpy import Demo

from backend.config import (
    CACHE_DIR,
    DEFAULT_GRENADE_SAMPLE,
    DEFAULT_TICK_SAMPLE,
    RAW_DEMOS_DIR,
)
from backend.map_registry import get_map_overview
from extract_demo_data import (
    BASE_PLAYER_PROPS,
    OPTIONAL_PLAYER_PROPS,
    make_bomb_carrier_path,
    make_flash_blind_events,
    make_grenade_landings,
    make_player_stats,
    make_round_features,
    make_round_player_analysis,
    make_round_rule_analysis,
    normalize_side,
    rows_to_records,
    safe_record_value,
    safe_value,
    sample_ticks_preserving_players,
)


PARQUET_TABLES = (
    "ticks",
    "kills",
    "damages",
    "grenades",
    "smokes",
    "infernos",
    "bomb",
    "grenade_landings",
    "bomb_carrier_path",
    "flash_blind_events",
)


def sanitize_demo_id(filename: str) -> str:
    stem = Path(filename).stem
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", stem).strip("_")
    return cleaned or "demo"


def _find_raw_demo(demo_id: str) -> Path | None:
    if not RAW_DEMOS_DIR.exists():
        return None
    for path in sorted(RAW_DEMOS_DIR.glob("*.dem")):
        if sanitize_demo_id(path.name) == demo_id or path.stem == demo_id:
            return path
    return None


def _cast_steamids_to_utf8(df: pl.DataFrame | None) -> pl.DataFrame:
    if df is None:
        return pl.DataFrame()
    exprs: list[pl.Expr] = []
    for col in df.columns:
        low = col.lower()
        if low == "steamid" or low.endswith("_steamid"):
            exprs.append(pl.col(col).cast(pl.Utf8, strict=False).alias(col))
    if not exprs:
        return df
    return df.with_columns(exprs)


def _records_to_df(rows: list[dict[str, Any]]) -> pl.DataFrame:
    if not rows:
        return pl.DataFrame()
    sanitized = rows_to_records(rows)
    df = pl.from_dicts(sanitized, infer_schema_length=None)
    return _cast_steamids_to_utf8(df)


def _write_parquet(df: pl.DataFrame | None, path: Path) -> None:
    if df is None or df.is_empty():
        if path.exists():
            path.unlink()
        return
    clean_df = _cast_steamids_to_utf8(df)
    clean_df.write_parquet(path, compression="zstd")


def _read_round_table(cache_dir: Path, table_name: str, round_num: int) -> list[dict[str, Any]]:
    parquet_path = cache_dir / f"{table_name}.parquet"
    if not parquet_path.exists():
        return []
    lf = pl.scan_parquet(parquet_path)
    schema = lf.collect_schema()
    if "round_num" in schema.names():
        df = lf.filter(pl.col("round_num") == round_num).collect()
    else:
        df = lf.collect()
    if df.is_empty():
        return []
    return rows_to_records(df.to_dicts())


def _compute_rounds_with_scores(rounds_df: pl.DataFrame | None) -> list[dict[str, Any]]:
    if rounds_df is None or rounds_df.is_empty():
        return []
    rows = rows_to_records(rounds_df.sort("round_num").to_dicts())
    ct_score = 0
    t_score = 0
    enriched: list[dict[str, Any]] = []
    for r in rows:
        winner = normalize_side(r.get("winner"))
        if winner == "ct":
            ct_score += 1
        elif winner == "t":
            t_score += 1
        r_out = dict(r)
        r_out["winner"] = winner or (str(r.get("winner") or "").lower() or None)
        r_out.setdefault("ct_score", ct_score)
        r_out.setdefault("t_score", t_score)
        enriched.append(r_out)
    return enriched


def _parse_with_profiles(demo_path: Path, verbose: bool = False) -> Demo:
    parse_profiles: list[list[str] | None] = [
        BASE_PLAYER_PROPS + OPTIONAL_PLAYER_PROPS,
        BASE_PLAYER_PROPS,
        None,
    ]
    last_exc: Exception | None = None
    for profile in parse_profiles:
        demo = Demo(str(demo_path), verbose=verbose)
        try:
            if profile is None:
                demo.parse()
            else:
                demo.parse(player_props=profile)
            return demo
        except Exception as exc:
            last_exc = exc
    raise RuntimeError(f"Demo parse failed for {demo_path.name}: {last_exc}")


def parse_and_cache_demo(
    demo_id_or_path: str | Path,
    force: bool = False,
    tick_sample: int = DEFAULT_TICK_SAMPLE,
    grenade_sample: int = DEFAULT_GRENADE_SAMPLE,
) -> dict[str, Any]:
    if isinstance(demo_id_or_path, Path) or str(demo_id_or_path).lower().endswith(".dem"):
        demo_path = Path(demo_id_or_path)
        demo_id = sanitize_demo_id(demo_path.name)
    else:
        demo_id = sanitize_demo_id(str(demo_id_or_path))
        demo_path = _find_raw_demo(demo_id)
        if demo_path is None:
            raise FileNotFoundError(f"Demo not found for id '{demo_id}'")

    if not demo_path.exists():
        raise FileNotFoundError(f"Demo file not found: {demo_path}")

    cache_dir = CACHE_DIR / demo_id
    meta_path = cache_dir / "meta.json"
    if meta_path.exists() and not force:
        return json.loads(meta_path.read_text(encoding="utf-8"))

    cache_dir.mkdir(parents=True, exist_ok=True)
    demo = _parse_with_profiles(demo_path)

    header = demo.header or {}
    map_name = str(header.get("map_name") or "unknown")
    server_name = str(header.get("server_name") or "unknown")
    # CS2 runs at 64 tickrate; AWPy 2.0.2 reports legacy 128 on some CS2 demos.
    tickrate = 64 if header.get("demo_version_name") == "valve_demo_2" else int(getattr(demo, "tickrate", None) or 64)

    ticks_sampled = sample_ticks_preserving_players(demo.ticks, max(1, tick_sample))
    grenades_sampled = (
        demo.grenades[:: max(1, grenade_sample)]
        if demo.grenades is not None and not demo.grenades.is_empty()
        else demo.grenades
    )

    bomb_carrier_path = make_bomb_carrier_path(demo.ticks)
    grenade_landings = make_grenade_landings(demo.grenades)
    flash_blind_events = make_flash_blind_events(demo.ticks)
    player_stats = make_player_stats(demo.kills)
    round_features = make_round_features(demo.rounds, demo.ticks, demo.kills, demo.bomb, demo.grenades)
    round_rule_analysis = make_round_rule_analysis(round_features)
    round_player_analysis = make_round_player_analysis(demo.rounds, demo.ticks, demo.kills)
    rounds = _compute_rounds_with_scores(demo.rounds)

    _write_parquet(ticks_sampled, cache_dir / "ticks.parquet")
    _write_parquet(demo.kills, cache_dir / "kills.parquet")
    _write_parquet(demo.damages, cache_dir / "damages.parquet")
    _write_parquet(grenades_sampled, cache_dir / "grenades.parquet")
    _write_parquet(demo.smokes, cache_dir / "smokes.parquet")
    _write_parquet(demo.infernos, cache_dir / "infernos.parquet")
    _write_parquet(demo.bomb, cache_dir / "bomb.parquet")
    _write_parquet(_records_to_df(grenade_landings), cache_dir / "grenade_landings.parquet")
    _write_parquet(_records_to_df(bomb_carrier_path), cache_dir / "bomb_carrier_path.parquet")
    _write_parquet(_records_to_df(flash_blind_events), cache_dir / "flash_blind_events.parquet")

    final_ct = rounds[-1]["ct_score"] if rounds else 0
    final_t = rounds[-1]["t_score"] if rounds else 0

    meta: dict[str, Any] = {
        "demo_id": demo_id,
        "demo_file": demo_path.name,
        "map_name": map_name,
        "server_name": server_name,
        "tickrate": tickrate,
        "tick_sample": max(1, tick_sample),
        "grenade_sample": max(1, grenade_sample),
        "score": {"ct": final_ct, "t": final_t},
        "map_overview": get_map_overview(map_name),
        "rounds": rounds,
        "player_stats": rows_to_records(player_stats),
        "round_features": rows_to_records(round_features),
        "round_rule_analysis": rows_to_records(round_rule_analysis),
        "round_player_analysis": rows_to_records(round_player_analysis),
    }
    meta = safe_value(meta)
    meta_path.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    return meta


def get_demo_meta(demo_id: str, auto_parse: bool = True) -> dict[str, Any]:
    clean_id = sanitize_demo_id(demo_id)
    meta_path = CACHE_DIR / clean_id / "meta.json"
    if meta_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        # Always refresh map_overview in case local/awpy map assets were updated.
        meta["map_overview"] = get_map_overview(meta.get("map_name", "unknown"))
        if meta.get("tickrate") == 128:
            meta["tickrate"] = 64
        return meta
    if auto_parse:
        return parse_and_cache_demo(clean_id)
    raise FileNotFoundError(f"Cached metadata not found for '{clean_id}'")


def list_demos() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    if not RAW_DEMOS_DIR.exists():
        return items

    for path in sorted(RAW_DEMOS_DIR.glob("*.dem")):
        demo_id = sanitize_demo_id(path.name)
        meta_path = CACHE_DIR / demo_id / "meta.json"
        size_mb = round(path.stat().st_size / (1024 * 1024), 1)
        if meta_path.exists():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                items.append({
                    "demo_id": demo_id,
                    "filename": path.name,
                    "size_mb": size_mb,
                    "map_name": meta.get("map_name", "unknown"),
                    "server_name": meta.get("server_name", "unknown"),
                    "cached": True,
                    "rounds_count": len(meta.get("rounds", [])),
                    "score": meta.get("score", {"ct": 0, "t": 0}),
                })
                continue
            except Exception:
                pass

        map_name = "unknown"
        server_name = "unknown"
        try:
            header = Demo(str(path), verbose=False).parse_header() or {}
            map_name = str(header.get("map_name") or "unknown")
            server_name = str(header.get("server_name") or "unknown")
        except Exception:
            pass

        items.append({
            "demo_id": demo_id,
            "filename": path.name,
            "size_mb": size_mb,
            "map_name": map_name,
            "server_name": server_name,
            "cached": False,
            "rounds_count": None,
            "score": None,
        })
    return items


def _compute_pre_round_kda(cache_dir: Path, round_num: int) -> dict[str, Any]:
    kills_path = cache_dir / "kills.parquet"
    by_sid: dict[str, dict[str, int]] = {}
    by_name: dict[str, dict[str, int]] = {}
    if not kills_path.exists():
        return {"by_steamid": by_sid, "by_name": by_name}

    lf = pl.scan_parquet(kills_path)
    schema = lf.collect_schema()
    if "round_num" not in schema.names():
        return {"by_steamid": by_sid, "by_name": by_name}

    prior_kills = lf.filter(pl.col("round_num") < round_num).collect()
    if prior_kills.is_empty():
        return {"by_steamid": by_sid, "by_name": by_name}

    def bump(bucket: dict[str, dict[str, int]], key: str | None, field: str) -> None:
        if not key:
            return
        entry = bucket.setdefault(key, {"kills": 0, "deaths": 0, "assists": 0})
        entry[field] += 1

    for row in prior_kills.to_dicts():
        atk_sid = safe_record_value("attacker_steamid", row.get("attacker_steamid"))
        vic_sid = safe_record_value("victim_steamid", row.get("victim_steamid"))
        ast_sid = safe_record_value("assister_steamid", row.get("assister_steamid"))

        atk_name = str(row.get("attacker_name") or "").strip().lower() or None
        vic_name = str(row.get("victim_name") or "").strip().lower() or None
        ast_name = str(row.get("assister_name") or "").strip().lower() or None

        bump(by_sid, atk_sid, "kills")
        bump(by_sid, vic_sid, "deaths")
        bump(by_sid, ast_sid, "assists")
        bump(by_name, atk_name, "kills")
        bump(by_name, vic_name, "deaths")
        bump(by_name, ast_name, "assists")

    return {"by_steamid": by_sid, "by_name": by_name}


def get_round_payload(demo_id: str, round_num: int) -> dict[str, Any]:
    meta = get_demo_meta(demo_id, auto_parse=True)
    clean_id = meta["demo_id"]
    cache_dir = CACHE_DIR / clean_id

    rounds = meta.get("rounds", [])
    round_info = next((r for r in rounds if int(r.get("round_num", -1)) == round_num), None)
    if round_info is None:
        raise KeyError(f"Round {round_num} not found in demo '{clean_id}'")

    tables = {
        name: _read_round_table(cache_dir, name, round_num)
        for name in PARQUET_TABLES
    }
    pre_round_kda = _compute_pre_round_kda(cache_dir, round_num)

    round_features = next(
        (r for r in meta.get("round_features", []) if int(r.get("round_num", -1)) == round_num),
        None,
    )
    round_rule_analysis = next(
        (r for r in meta.get("round_rule_analysis", []) if int(r.get("round_num", -1)) == round_num),
        None,
    )
    round_player_analysis = next(
        (r for r in meta.get("round_player_analysis", []) if int(r.get("round_num", -1)) == round_num),
        None,
    )

    payload = {
        "demo_id": clean_id,
        "tickrate": meta.get("tickrate", 64),
        "tick_sample": meta.get("tick_sample", DEFAULT_TICK_SAMPLE),
        "round": round_info,
        "map_overview": meta["map_overview"],
        "pre_round_kda": pre_round_kda,
        "round_features": round_features,
        "round_rule_analysis": round_rule_analysis,
        "round_player_analysis": round_player_analysis,
        **tables,
    }
    return safe_value(payload)
