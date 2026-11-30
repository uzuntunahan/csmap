# CS2 TactiQ — 2D Replay & Tactical AI Studio

Modern FastAPI + Polars/Parquet + React/TypeScript/Tailwind CS2 demo analyzer and 2D replay viewer.

## What Changed in Phase 1
- **Official Valve CS2 Radar Alignment:** Replaces demo-observed min/max bounding boxes with official `pos_x`, `pos_y`, `scale`, and `z_cutoff` projection (`~/.awpy/maps/map-data.json` + built-in verified fallbacks) so player, utility, and bomb positions match the `1024×1024` radar PNGs accurately.
- **FastAPI + Parquet Cache (`backend/`):** Parses `.dem` files once via `awpy` and stores Zstd-compressed Parquet tables under `data/cache/<demo_id>/`. Rounds load on-demand in milliseconds instead of loading 380 MB JSONs in the browser.
- **Modern Replay Studio (`frontend/`):** React + TypeScript + Tailwind CSS + 60 FPS interpolated HTML5 Canvas with pan/zoom, live scoreboard, kill feed, clickable timeline, deterministic tactical analysis, and a dual-mode **AI Coach** tab (Cloud API or Local ≤4GB VRAM 4-bit LLM).

## Quick Start (Windows)

1. Install backend dependencies:
   ```powershell
   py -m pip install -r backend/requirements.txt
   ```
2. Install frontend dependencies:
   ```powershell
   cd frontend
   npm install
   cd ..
   ```
3. Run both backend (`127.0.0.1:8000`) and frontend (`localhost:5173`) by double-clicking or running:
   ```cmd
   start_dev.bat
   ```

## AI Coach LLM Configuration (Optional)
- **Cloud API mode:** Set `LLM_API_KEY` (and optionally `LLM_API_BASE`, `LLM_MODEL` — defaults to OpenAI-compatible Gemini endpoint `gemini-2.5-flash`).
- **Local ≤4GB VRAM mode (4-bit GGUF):** Run e.g. `ollama run qwen2.5:3b` (uses ~2.3–2.6 GB VRAM, fits comfortably on RTX 3050 Ti 4 GB). Optionally set `LOCAL_LLM_URL` and `LOCAL_LLM_MODEL`.
- Without an active LLM, the AI Coach tab still generates a grounded deterministic TR/EN fallback summary from `tactical_json`.

## Roadmap (MVP Map: `de_mirage`)
- **Phase 1 (Done):** Official radar projection fix, FastAPI + Parquet backend, React/TS/Tailwind replay UI, dual-mode LLM adapter.
- **Phase 2:** Batch `awpy` + `polars` feature pipeline for `de_mirage` pro/FACEIT demos with exponential recency weighting ($w(t) = e^{-\lambda \cdot \text{days}}$).
- **Phase 3:** Colab GPU training of Win-Probability / Mistake Attribution (Temporal Transformer/GRU) + Strategy Clustering + Evidence-Backed Anti-Strat Matcher (local inference ≤350 MB VRAM).
- **Phase 4:** Direct DL outputs wired into `tactical_json` and QLoRA fine-tuned EN/TR local 4-bit LLM coach.

## Legacy CLI Exporter
`extract_demo_data.py` remains available for standalone JSON exports and now also embeds `meta.map_overview`.
