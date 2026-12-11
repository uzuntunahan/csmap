from __future__ import annotations

from collections import Counter
from typing import Any

from backend.config import MVP_MAP
from backend.demo_service import get_demo_meta, get_round_payload


def _summarize_match_signals(meta: dict[str, Any]) -> dict[str, Any]:
    features = meta.get("round_features", [])
    rule_rows = meta.get("round_rule_analysis", [])
    player_rounds = meta.get("round_player_analysis", [])

    total_rounds = len(features)
    ct_wins = sum(1 for r in meta.get("rounds", []) if r.get("winner") == "ct")
    t_wins = sum(1 for r in meta.get("rounds", []) if r.get("winner") == "t")

    entry_t = sum(1 for f in features if f.get("first_kill_team") == "t")
    entry_ct = sum(1 for f in features if f.get("first_kill_team") == "ct")
    plants_a = sum(1 for f in features if f.get("plant_happened") and "a" in str(f.get("plant_site", "")).lower())
    plants_b = sum(1 for f in features if f.get("plant_happened") and "b" in str(f.get("plant_site", "")).lower())
    untraded_rounds = sum(1 for f in features if f.get("first_kill_team") and not f.get("first_trade_happened"))

    rule_counts: Counter[str] = Counter()
    rule_examples: dict[str, dict[str, Any]] = {}
    for rr in rule_rows:
        rnum = rr.get("round_num")
        for rule in rr.get("rules", []):
            code = str(rule.get("code") or "")
            if not code or code == "R000":
                continue
            rule_counts[code] += 1
            if code not in rule_examples:
                rule_examples[code] = {
                    "code": code,
                    "side": rule.get("side"),
                    "judgement": rule.get("judgement"),
                    "severity": rule.get("severity"),
                    "text": rule.get("text"),
                    "sample_round": rnum,
                }

    player_agg: dict[str, dict[str, Any]] = {}
    for pr in player_rounds:
        for p in pr.get("players", []):
            sid = str(p.get("steamid") or p.get("name") or "")
            if not sid:
                continue
            row = player_agg.setdefault(
                sid,
                {
                    "steamid": sid,
                    "name": p.get("name") or sid,
                    "net_score_sum": 0.0,
                    "fault_rounds": 0,
                    "impact_rounds": 0,
                    "signals": Counter(),
                },
            )
            row["net_score_sum"] = round(row["net_score_sum"] + float(p.get("net_score") or 0), 2)
            if p.get("judgement") == "fault":
                row["fault_rounds"] += 1
            elif p.get("judgement") == "good":
                row["impact_rounds"] += 1
            for sig in p.get("signals", []):
                row["signals"][sig] += 1

    player_mistakes = []
    for p in sorted(player_agg.values(), key=lambda x: x["net_score_sum"]):
        top_signals = [{"signal": k, "count": v} for k, v in p["signals"].most_common(3)]
        player_mistakes.append({
            "steamid": p["steamid"],
            "name": p["name"],
            "net_score_total": p["net_score_sum"],
            "fault_rounds": p["fault_rounds"],
            "impact_rounds": p["impact_rounds"],
            "top_signals": top_signals,
        })

    detected_habits = [
        {
            "pattern_id": code,
            "occurrences": count,
            "confidence": round(min(0.95, count / max(1, total_rounds)), 2),
            "side": rule_examples[code]["side"],
            "judgement": rule_examples[code]["judgement"],
            "summary": rule_examples[code]["text"],
            "sample_round": rule_examples[code]["sample_round"],
        }
        for code, count in rule_counts.most_common(6)
    ]

    anti_strat_candidates = []
    if plants_b > plants_a and plants_b >= 2:
        anti_strat_candidates.append({
            "target_side": "t",
            "trigger": f"T side planted B site {plants_b}/{total_rounds} rounds",
            "counter_plan": "Shift early CT rotation / stack utility toward B choke points and fight for early info before execute timing.",
            "source": "deterministic_baseline",
        })
    elif plants_a >= plants_b and plants_a >= 2:
        anti_strat_candidates.append({
            "target_side": "t",
            "trigger": f"T side favored A site executes ({plants_a} plants)",
            "counter_plan": "Hold one CT anchor deep with late-round molotov/smoke delay and prioritize fast mid-to-A pinch.",
            "source": "deterministic_baseline",
        })
    if untraded_rounds >= 3:
        anti_strat_candidates.append({
            "target_side": "ct_t",
            "trigger": f"Opening duels went untraded in {untraded_rounds}/{total_rounds} rounds",
            "counter_plan": "Punish isolated peeks with aggressive off-angles or paired flashes rather than passive single holds.",
            "source": "deterministic_baseline",
        })

    return {
        "rounds_total": total_rounds,
        "score": {"ct": ct_wins, "t": t_wins},
        "entry_kills": {"ct": entry_ct, "t": entry_t},
        "site_plants": {"a": plants_a, "b": plants_b},
        "untraded_opening_rounds": untraded_rounds,
        "detected_habits": detected_habits,
        "player_mistakes": player_mistakes[:6],
        "anti_strat_candidates": anti_strat_candidates,
    }


def build_tactical_json(demo_id: str, round_num: int | None = None) -> dict[str, Any]:
    """Build structured tactical JSON ready for DL enrichment and LLM EN/TR reporting."""
    meta = get_demo_meta(demo_id, auto_parse=True)
    map_name = meta.get("map_name", "unknown")

    payload: dict[str, Any] = {
        "schema_version": "1.0",
        "mvp_target_map": MVP_MAP,
        "is_mvp_map": map_name == MVP_MAP,
        "match_meta": {
            "demo_id": meta["demo_id"],
            "demo_file": meta["demo_file"],
            "map_name": map_name,
            "server_name": meta.get("server_name"),
            "score": meta.get("score"),
            "rounds_count": len(meta.get("rounds", [])),
        },
        "model_pipeline_status": {
            "dl_win_prob_model": "pending_phase_3_training",
            "dl_strategy_cluster_model": "pending_phase_3_training",
            "signal_source": "deterministic_rule_engine_v1",
        },
        "match_aggregates": _summarize_match_signals(meta),
    }

    if round_num is not None:
        r_data = get_round_payload(demo_id, round_num)
        evidence_ticks = [
            {
                "type": "kill",
                "tick": k.get("tick"),
                "attacker": k.get("attacker_name"),
                "victim": k.get("victim_name"),
                "weapon": k.get("weapon"),
                "headshot": bool(k.get("headshot") or k.get("is_headshot")),
            }
            for k in (r_data.get("kills") or [])[:8]
        ]
        for b in r_data.get("bomb") or []:
            evidence_ticks.append({
                "type": f"bomb_{b.get('event')}",
                "tick": b.get("tick"),
                "player": b.get("name"),
                "bombsite": b.get("bombsite"),
            })
        evidence_ticks.sort(key=lambda x: int(x.get("tick") or 0))

        payload["focus_round"] = {
            "round_num": round_num,
            "round_info": r_data.get("round"),
            "round_features": r_data.get("round_features"),
            "round_rule_analysis": r_data.get("round_rule_analysis"),
            "round_player_analysis": r_data.get("round_player_analysis"),
            "evidence_ticks": evidence_ticks,
        }

    return payload
