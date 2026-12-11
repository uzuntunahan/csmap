from __future__ import annotations

import re
from typing import Any

import numpy as np


def _safe_roc_auc(y_true: np.ndarray, y_score: np.ndarray) -> float | None:
    """Rank-based ROC-AUC without requiring scikit-learn."""
    y_true = np.asarray(y_true, dtype=np.int64)
    y_score = np.asarray(y_score, dtype=np.float64)
    n_pos = int(np.sum(y_true == 1))
    n_neg = int(np.sum(y_true == 0))
    if n_pos == 0 or n_neg == 0:
        return None

    order = np.argsort(y_score, kind="mergesort")
    sorted_scores = y_score[order]
    sorted_labels = y_true[order]

    ranks = np.empty(len(sorted_scores), dtype=np.float64)
    i = 0
    while i < len(sorted_scores):
        j = i + 1
        while j < len(sorted_scores) and sorted_scores[j] == sorted_scores[i]:
            j += 1
        avg_rank = 0.5 * (i + 1 + j)
        ranks[i:j] = avg_rank
        i = j

    pos_rank_sum = float(np.sum(ranks[sorted_labels == 1]))
    auc = (pos_rank_sum - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg)
    return round(float(auc), 4)


def compute_ece(y_true: np.ndarray, y_prob: np.ndarray, n_bins: int = 10) -> float:
    """10-bin Expected Calibration Error."""
    y_true = np.asarray(y_true, dtype=np.float64)
    y_prob = np.clip(np.asarray(y_prob, dtype=np.float64), 0.0, 1.0)
    if len(y_true) == 0:
        return 0.0

    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = float(len(y_true))
    for b in range(n_bins):
        lo, hi = bins[b], bins[b + 1]
        if b == n_bins - 1:
            mask = (y_prob >= lo) & (y_prob <= hi)
        else:
            mask = (y_prob >= lo) & (y_prob < hi)
        cnt = int(np.sum(mask))
        if cnt == 0:
            continue
        acc = float(np.mean(y_true[mask]))
        conf = float(np.mean(y_prob[mask]))
        ece += (cnt / n) * abs(acc - conf)
    return round(float(ece), 4)


def compute_win_prob_metrics(
    y_true: np.ndarray,
    y_prob: np.ndarray,
    sample_weights: np.ndarray | None = None,
    elapsed_sec: np.ndarray | None = None,
) -> dict[str, Any]:
    y_true = np.asarray(y_true, dtype=np.float64)
    y_prob = np.clip(np.asarray(y_prob, dtype=np.float64), 1e-6, 1.0 - 1e-6)
    w = np.ones_like(y_true) if sample_weights is None else np.asarray(sample_weights, dtype=np.float64)
    w_sum = max(1e-9, float(np.sum(w)))

    brier = float(np.sum(w * (y_prob - y_true) ** 2) / w_sum)
    logloss = float(-np.sum(w * (y_true * np.log(y_prob) + (1.0 - y_true) * np.log(1.0 - y_prob))) / w_sum)
    acc = float(np.sum(w * ((y_prob >= 0.5) == (y_true >= 0.5))) / w_sum)

    out: dict[str, Any] = {
        "n_samples": int(len(y_true)),
        "brier_score": round(brier, 4),
        "log_loss": round(logloss, 4),
        "accuracy": round(acc, 4),
        "roc_auc": _safe_roc_auc(y_true, y_prob),
        "ece_10bin": compute_ece(y_true, y_prob, n_bins=10),
    }

    if elapsed_sec is not None:
        elapsed = np.asarray(elapsed_sec, dtype=np.float64)
        mid_mask = (elapsed >= 15.0) & (elapsed <= 45.0)
        if int(np.sum(mid_mask)) >= 10:
            out["mid_round_15_45s"] = {
                "n_samples": int(np.sum(mid_mask)),
                "brier_score": round(float(np.mean((y_prob[mid_mask] - y_true[mid_mask]) ** 2)), 4),
                "roc_auc": _safe_roc_auc(y_true[mid_mask], y_prob[mid_mask]),
            }
    return out


def compute_player_footprint_retrieval(
    query_embeddings: np.ndarray,
    query_player_ids: list[str] | np.ndarray,
    gallery_embeddings: np.ndarray,
    gallery_player_ids: list[str] | np.ndarray,
) -> dict[str, Any]:
    """Measure whether a player's early-half embedding retrieves the same player in later rounds."""
    q = np.asarray(query_embeddings, dtype=np.float32)
    g = np.asarray(gallery_embeddings, dtype=np.float32)
    if len(q) == 0 or len(g) == 0:
        return {"n_queries": 0, "top1_acc": None, "top3_acc": None, "mrr": None}

    q_norm = q / np.maximum(1e-8, np.linalg.norm(q, axis=1, keepdims=True))
    g_norm = g / np.maximum(1e-8, np.linalg.norm(g, axis=1, keepdims=True))
    sim = q_norm @ g_norm.T

    q_ids = [str(x) for x in query_player_ids]
    g_ids = [str(x) for x in gallery_player_ids]

    top1 = 0
    top3 = 0
    mrr_sum = 0.0
    for i, qid in enumerate(q_ids):
        ranked = np.argsort(-sim[i])
        ranked_ids = [g_ids[j] for j in ranked]
        if ranked_ids[0] == qid:
            top1 += 1
        if qid in ranked_ids[:3]:
            top3 += 1
        if qid in ranked_ids:
            mrr_sum += 1.0 / (ranked_ids.index(qid) + 1)

    n = len(q_ids)
    unique_gallery = max(1, len(set(g_ids)))
    return {
        "n_queries": n,
        "unique_players": unique_gallery,
        "random_baseline_top1": round(1.0 / unique_gallery, 4),
        "top1_acc": round(top1 / n, 4),
        "top3_acc": round(top3 / n, 4),
        "mrr": round(mrr_sum / n, 4),
    }


def compute_strategy_metrics(
    site_true: np.ndarray,
    site_probs: np.ndarray,
    n_classes: int = 3,
) -> dict[str, Any]:
    y_true = np.asarray(site_true, dtype=np.int64)
    probs = np.asarray(site_probs, dtype=np.float64)
    if len(y_true) == 0:
        return {"n_samples": 0, "site_top1_acc": None, "site_macro_f1": None}

    y_pred = np.argmax(probs, axis=1)
    acc = float(np.mean(y_pred == y_true))
    f1s: list[float] = []
    for c in range(n_classes):
        tp = int(np.sum((y_pred == c) & (y_true == c)))
        fp = int(np.sum((y_pred == c) & (y_true != c)))
        fn = int(np.sum((y_pred != c) & (y_true == c)))
        denom = 2 * tp + fp + fn
        if denom > 0:
            f1s.append((2.0 * tp) / denom)

    return {
        "n_samples": int(len(y_true)),
        "site_top1_acc": round(acc, 4),
        "site_macro_f1": round(float(np.mean(f1s)) if f1s else 0.0, 4),
    }


def compute_antistrat_lift(
    counter_win_flags: np.ndarray,
    baseline_win_flags: np.ndarray,
) -> dict[str, Any]:
    c_flags = np.asarray(counter_win_flags, dtype=np.float64)
    b_flags = np.asarray(baseline_win_flags, dtype=np.float64)
    if len(c_flags) == 0 or len(b_flags) == 0:
        return {"counter_n": int(len(c_flags)), "baseline_n": int(len(b_flags)), "win_rate_lift": None}
    c_wr = float(np.mean(c_flags))
    b_wr = float(np.mean(b_flags))
    return {
        "counter_n": int(len(c_flags)),
        "baseline_n": int(len(b_flags)),
        "counter_win_rate": round(c_wr, 4),
        "baseline_win_rate": round(b_wr, 4),
        "win_rate_lift": round(c_wr - b_wr, 4),
    }


def check_llm_grounding(report_text: str, tactical_json: dict[str, Any]) -> dict[str, Any]:
    """Verify every cited tick (T1234) and Round (#/R12) in the LLM report exists in tactical_json."""
    valid_rounds: set[int] = set()
    valid_ticks: set[int] = set()

    focus = tactical_json.get("focus_round") or {}
    if focus.get("round_num") is not None:
        valid_rounds.add(int(focus["round_num"]))
    for ev in focus.get("evidence_ticks") or []:
        if ev.get("tick") is not None:
            valid_ticks.add(int(ev["tick"]))

    agg = tactical_json.get("match_aggregates") or {}
    for h in agg.get("detected_habits") or []:
        if h.get("sample_round") is not None:
            valid_rounds.add(int(h["sample_round"]))

    cited_ticks = [int(x) for x in re.findall(r"\bT(\d{3,7})\b", report_text)]
    cited_rounds = [int(x) for x in re.findall(r"\b(?:Round|R)\s*#?(\d{1,2})\b", report_text, flags=re.I)]

    bad_ticks = [t for t in cited_ticks if valid_ticks and t not in valid_ticks]
    bad_rounds = [r for r in cited_rounds if valid_rounds and r not in valid_rounds]

    total_citations = len(cited_ticks) + len(cited_rounds)
    bad_count = len(bad_ticks) + len(bad_rounds)
    return {
        "cited_ticks": cited_ticks,
        "cited_rounds": cited_rounds,
        "hallucinated_ticks": bad_ticks,
        "hallucinated_rounds": bad_rounds,
        "grounding_rate": round(1.0 - (bad_count / max(1, total_citations)), 4),
    }
