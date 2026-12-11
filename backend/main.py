from __future__ import annotations

import shutil
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from backend.analysis_service import build_tactical_json
from backend.config import AWPY_MAPS_DIR, ICONS_DIR, MVP_MAP, RAW_DEMOS_DIR
from backend.demo_service import (
    get_demo_meta,
    get_round_payload,
    list_demos,
    parse_and_cache_demo,
    sanitize_demo_id,
)
from backend.llm_adapter import generate_coaching_report
from backend.map_registry import resolve_map_image_path

app = FastAPI(
    title="CS2 TactiQ Replay & Analysis API",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ReportRequest(BaseModel):
    demo_id: str
    round_num: int | None = None
    language: Literal["tr", "en"] = "tr"
    provider: Literal["api", "local"] = "api"


@app.get("/api/health")
def health() -> dict[str, object]:
    return {
        "status": "ok",
        "awpy_maps_ready": (AWPY_MAPS_DIR / "map-data.json").exists(),
        "mvp_map": MVP_MAP,
    }


@app.get("/api/demos")
def api_list_demos() -> dict[str, object]:
    return {"demos": list_demos()}


@app.post("/api/demos/upload")
async def api_upload_demo(file: UploadFile = File(...)) -> dict[str, object]:
    filename = Path(file.filename or "uploaded.dem").name
    if not filename.lower().endswith(".dem"):
        raise HTTPException(status_code=400, detail="Only .dem files are supported.")

    RAW_DEMOS_DIR.mkdir(parents=True, exist_ok=True)
    dest = RAW_DEMOS_DIR / filename
    with dest.open("wb") as out:
        shutil.copyfileobj(file.file, out)

    try:
        meta = parse_and_cache_demo(dest, force=True)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to parse uploaded demo: {exc}") from exc
    return {"demo_id": meta["demo_id"], "meta": meta}


@app.post("/api/demos/{demo_id}/parse")
def api_parse_demo(demo_id: str, force: bool = Query(default=False)) -> dict[str, object]:
    try:
        meta = parse_and_cache_demo(demo_id, force=force)
        return {"demo_id": meta["demo_id"], "meta": meta}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/demos/{demo_id}/meta")
def api_demo_meta(demo_id: str) -> dict[str, object]:
    try:
        return get_demo_meta(demo_id, auto_parse=True)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/demos/{demo_id}/rounds/{round_num}")
def api_round_payload(demo_id: str, round_num: int) -> dict[str, object]:
    try:
        return get_round_payload(demo_id, round_num)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/maps/{map_filename}")
def api_map_image(map_filename: str) -> FileResponse:
    stem = Path(map_filename).stem
    lower = stem.endswith("_lower")
    map_name = stem.removesuffix("_lower")
    img_path = resolve_map_image_path(map_name, lower=lower)
    if img_path is None or not img_path.exists():
        raise HTTPException(status_code=404, detail=f"Radar image not found for '{map_filename}'")
    return FileResponse(img_path, media_type="image/png")


@app.get("/api/icons/{icon_name}")
def api_icon_image(icon_name: str) -> FileResponse:
    safe_name = Path(icon_name).name
    icon_path = ICONS_DIR / safe_name
    if not icon_path.exists():
        raise HTTPException(status_code=404, detail=f"Icon not found: {safe_name}")
    return FileResponse(icon_path, media_type="image/png")


@app.get("/api/demos/{demo_id}/tactical-json")
def api_tactical_json(demo_id: str, round_num: int | None = Query(default=None)) -> dict[str, object]:
    clean_id = sanitize_demo_id(demo_id)
    try:
        return build_tactical_json(clean_id, round_num=round_num)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/analysis/report")
def api_analysis_report(req: ReportRequest) -> dict[str, object]:
    try:
        tactical_json = build_tactical_json(sanitize_demo_id(req.demo_id), round_num=req.round_num)
        report = generate_coaching_report(tactical_json, language=req.language, provider=req.provider)
        return {
            "tactical_json": tactical_json,
            "report": report,
        }
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
