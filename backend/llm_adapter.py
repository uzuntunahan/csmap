from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from typing import Any, Literal


def _build_prompt(tactical_json: dict[str, Any], language: Literal["tr", "en"]) -> tuple[str, str]:
    lang_instruction = (
        "Write the coaching report in natural, sharp Turkish using standard CS2 terminology (entry, trade, post-plant, retake, utility, eco, anti-strat). Cite exact round numbers and ticks from the JSON."
        if language == "tr"
        else "Write the coaching report in crisp, actionable English using standard CS2 coaching terminology. Cite exact round numbers and ticks from the JSON."
    )
    system_prompt = (
        "You are an elite Counter-Strike 2 tactical analyst and head coach. "
        "You ONLY cite numbers, player names, round numbers, and ticks present in the provided JSON—never invent events. "
        f"{lang_instruction}\n"
        "Structure your response with these 4 concise markdown sections:\n"
        "1. Match / Round Executive Summary\n"
        "2. Hidden Habits & Team Tendencies\n"
        "3. Key Player Mistakes & Impact\n"
        "4. Actionable Anti-Strat Gameplan"
    )
    user_prompt = (
        "Analyze this CS2 tactical JSON and produce the coaching report:\n\n"
        f"{json.dumps(tactical_json, ensure_ascii=False)}"
    )
    return system_prompt, user_prompt


def _deterministic_fallback_report(
    tactical_json: dict[str, Any],
    language: Literal["tr", "en"],
    note: str,
) -> str:
    meta = tactical_json.get("match_meta", {})
    agg = tactical_json.get("match_aggregates", {})
    score = meta.get("score") or {}
    habits = agg.get("detected_habits") or []
    mistakes = agg.get("player_mistakes") or []
    anti_strats = agg.get("anti_strat_candidates") or []
    focus = tactical_json.get("focus_round")

    if language == "tr":
        lines = [
            f"> **Fallback Rapor ({note})**",
            "",
            f"### 1. Genel Özet — `{meta.get('map_name', '?')}` ({meta.get('demo_file', '?')})",
            f"- **Skor:** CT {score.get('ct', 0)} : {score.get('t', 0)} T ({agg.get('rounds_total', 0)} round)",
            f"- **Entry Dağılımı:** CT `{agg.get('entry_kills', {}).get('ct', 0)}` | T `{agg.get('entry_kills', {}).get('t', 0)}`",
            f"- **Site Plantleri:** A `{agg.get('site_plants', {}).get('a', 0)}` | B `{agg.get('site_plants', {}).get('b', 0)}`",
            "",
            "### 2. Tekrarlayan Eğilimler & Takım Sinyalleri",
        ]
        if habits:
            for h in habits[:4]:
                lines.append(f"- **{h['pattern_id']}** ({h['occurrences']}x, örnek R{h['sample_round']}): {h['summary']}")
        else:
            lines.append("- Belirgin tekrarlayan kural sinyali bulunamadı.")

        lines.extend(["", "### 3. Oyuncu Hataları & Etki Özeti"])
        if mistakes:
            for p in mistakes[:4]:
                sigs = ", ".join(f"{s['signal']} ({s['count']}x)" for s in p.get("top_signals", [])) or "Sinyal yok"
                lines.append(f"- **{p['name']}**: Net `{p['net_score_total']}` | Hata roundu `{p['fault_rounds']}` | {sigs}")

        lines.extend(["", "### 4. Anti-Strat Önerileri (Kural Tabanlı)"])
        if anti_strats:
            for a in anti_strats:
                lines.append(f"- **[{a['target_side'].upper()}]** {a['trigger']} → {a['counter_plan']}")
        else:
            lines.append("- Daha fazla round/maç verisi ile anti-strat eşleşmesi güçlenecektir.")

        if focus:
            rinfo = focus.get("round_info") or {}
            lines.extend([
                "",
                f"### Odak Round #{focus.get('round_num')} (Kazanan: {str(rinfo.get('winner', '?')).upper()} — {rinfo.get('reason', '')})",
                f"- {(focus.get('round_rule_analysis') or {}).get('summary', '')}",
            ])
        return "\n".join(lines)

    lines = [
        f"> **Deterministic Fallback Report ({note})**",
        "",
        f"### 1. Executive Summary — `{meta.get('map_name', '?')}` ({meta.get('demo_file', '?')})",
        f"- **Score:** CT {score.get('ct', 0)} : {score.get('t', 0)} T ({agg.get('rounds_total', 0)} rounds)",
        f"- **Opening Kills:** CT `{agg.get('entry_kills', {}).get('ct', 0)}` | T `{agg.get('entry_kills', {}).get('t', 0)}`",
        f"- **Bombsites Planted:** A `{agg.get('site_plants', {}).get('a', 0)}` | B `{agg.get('site_plants', {}).get('b', 0)}`",
        "",
        "### 2. Recurring Habits & Team Signals",
    ]
    if habits:
        for h in habits[:4]:
            lines.append(f"- **{h['pattern_id']}** ({h['occurrences']}x, sample R{h['sample_round']}): {h['summary']}")
    else:
        lines.append("- No strong recurring deterministic rules detected.")

    lines.extend(["", "### 3. Player Mistakes & Impact"])
    if mistakes:
        for p in mistakes[:4]:
            sigs = ", ".join(f"{s['signal']} ({s['count']}x)" for s in p.get("top_signals", [])) or "No signal"
            lines.append(f"- **{p['name']}**: Net `{p['net_score_total']}` | Fault rounds `{p['fault_rounds']}` | {sigs}")

    lines.extend(["", "### 4. Actionable Anti-Strat Gameplan"])
    if anti_strats:
        for a in anti_strats:
            lines.append(f"- **[{a['target_side'].upper()}]** {a['trigger']} -> {a['counter_plan']}")
    else:
        lines.append("- More rounds/demos needed for strong anti-strat recommendations.")

    if focus:
        rinfo = focus.get("round_info") or {}
        lines.extend([
            "",
            f"### Focus Round #{focus.get('round_num')} (Winner: {str(rinfo.get('winner', '?')).upper()} — {rinfo.get('reason', '')})",
            f"- {(focus.get('round_rule_analysis') or {}).get('summary', '')}",
        ])
    return "\n".join(lines)


def _post_chat_completion(
    base_url: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    api_key: str | None = None,
    timeout: int = 45,
) -> str:
    url = base_url.rstrip("/") + "/chat/completions"
    body = json.dumps({
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.3,
        "max_tokens": 900,
    }).encode("utf-8")

    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["choices"][0]["message"]["content"].strip()


def generate_coaching_report(
    tactical_json: dict[str, Any],
    language: Literal["tr", "en"] = "tr",
    provider: Literal["api", "local"] = "api",
) -> dict[str, Any]:
    system_prompt, user_prompt = _build_prompt(tactical_json, language)

    if provider == "api":
        api_key = os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY") or os.getenv("GEMINI_API_KEY")
        api_base = os.getenv("LLM_API_BASE", "https://generativelanguage.googleapis.com/v1beta/openai")
        model = os.getenv("LLM_MODEL", "gemini-2.5-flash")

        if not api_key:
            note = "LLM_API_KEY / GEMINI_API_KEY / OPENAI_API_KEY ayarlı değil" if language == "tr" else "LLM_API_KEY not configured"
            return {
                "status": "not_configured",
                "provider": "api",
                "model": model,
                "language": language,
                "hint": "Set LLM_API_KEY (and optional LLM_API_BASE / LLM_MODEL) environment variable to enable cloud LLM reports.",
                "report_markdown": _deterministic_fallback_report(tactical_json, language, note),
            }

        try:
            content = _post_chat_completion(api_base, model, system_prompt, user_prompt, api_key=api_key)
            return {
                "status": "ok",
                "provider": "api",
                "model": model,
                "language": language,
                "report_markdown": content,
            }
        except Exception as exc:
            return {
                "status": "error",
                "provider": "api",
                "model": model,
                "language": language,
                "hint": str(exc),
                "report_markdown": _deterministic_fallback_report(tactical_json, language, f"API error: {exc}"),
            }

    # Local 4-bit LLM mode (e.g. Ollama / llama.cpp OpenAI-compatible server, <=3GB VRAM)
    local_url = os.getenv("LOCAL_LLM_URL", "http://127.0.0.1:11434/v1")
    local_model = os.getenv("LOCAL_LLM_MODEL", "qwen2.5:3b")
    try:
        content = _post_chat_completion(local_url, local_model, system_prompt, user_prompt, api_key="local", timeout=60)
        return {
            "status": "ok",
            "provider": "local",
            "model": local_model,
            "language": language,
            "report_markdown": content,
        }
    except Exception as exc:
        note = "Local LLM sunucusu kapalı (örn: ollama run qwen2.5:3b)" if language == "tr" else "Local LLM server offline (e.g. ollama run qwen2.5:3b)"
        return {
            "status": "local_server_offline",
            "provider": "local",
            "model": local_model,
            "language": language,
            "hint": f"Start local 4-bit LLM server at {local_url} (e.g., `ollama run {local_model}`). Detail: {exc}",
            "report_markdown": _deterministic_fallback_report(tactical_json, language, note),
        }
