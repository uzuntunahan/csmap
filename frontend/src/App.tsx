import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchDemoMeta,
  fetchDemos,
  fetchRoundPayload,
  parseDemo,
  uploadDemo,
} from './lib/api';
import {
  loadMapCalibration,
  type ManualCalibration,
  saveMapCalibration,
} from './lib/projection';
import type {
  DemoListItem,
  LayerToggles,
  MatchMeta,
  RoundPayload,
  TickRow,
} from './types/replay';
import { TopBar } from './components/TopBar';
import { RoundStrip } from './components/RoundStrip';
import { ReplayCanvas, latestRowAtOrBefore } from './components/ReplayCanvas';
import { PlaybackBar } from './components/PlaybackBar';
import { ScoreboardPanel } from './components/ScoreboardPanel';
import { TacticalPanel } from './components/TacticalPanel';

export default function App() {
  const [demos, setDemos] = useState<DemoListItem[]>([]);
  const [selectedDemoId, setSelectedDemoId] = useState<string>('');
  const [meta, setMeta] = useState<MatchMeta | null>(null);
  const [roundNum, setRoundNum] = useState<number>(1);
  const [roundPayload, setRoundPayload] = useState<RoundPayload | null>(null);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [tickIdx, setTickIdx] = useState(0);
  const [interpAlpha, setInterpAlpha] = useState(0);
  const playTickRef = useRef<number | null>(null);

  const [layers, setLayers] = useState<LayerToggles>({
    trails: true,
    names: true,
    viewCones: true,
    utility: true,
    bombPath: true,
  });

  const [showCalibrate, setShowCalibrate] = useState(false);
  const [calibration, setCalibration] = useState<ManualCalibration>({
    dx: 0,
    dy: 0,
    scaleMul: 1,
  });

  const loadDemoAndFirstRound = useCallback(async (demoId: string) => {
    setPlaying(false);
    setErrorMsg(null);
    setBusyLabel(`Loading ${demoId}...`);
    try {
      const m = await fetchDemoMeta(demoId);
      setMeta(m);
      setCalibration(loadMapCalibration(m.map_name));
      const firstRound = m.rounds[0]?.round_num ?? 1;
      setRoundNum(firstRound);
      const rp = await fetchRoundPayload(demoId, firstRound);
      setRoundPayload(rp);
      setTickIdx(0);
      setInterpAlpha(0);
      playTickRef.current = null;
      const updatedList = await fetchDemos();
      setDemos(updatedList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load demo');
    } finally {
      setBusyLabel(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const list = await fetchDemos();
        setDemos(list);
        const preferred = list.find((d) => d.cached) || list[0];
        if (preferred) {
          setSelectedDemoId(preferred.demo_id);
          await loadDemoAndFirstRound(preferred.demo_id);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Cannot reach FastAPI backend');
      }
    })();
  }, [loadDemoAndFirstRound]);

  const handleSelectRound = useCallback(
    async (targetRound: number) => {
      if (!selectedDemoId) return;
      setPlaying(false);
      setErrorMsg(null);
      setBusyLabel(`Round ${targetRound}...`);
      try {
        const rp = await fetchRoundPayload(selectedDemoId, targetRound);
        setRoundNum(targetRound);
        setRoundPayload(rp);
        setTickIdx(0);
        setInterpAlpha(0);
        playTickRef.current = null;
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load round');
      } finally {
        setBusyLabel(null);
      }
    },
    [selectedDemoId],
  );

  const handleForceReparse = async () => {
    if (!selectedDemoId) return;
    setPlaying(false);
    setErrorMsg(null);
    setBusyLabel(`Parsing ${selectedDemoId}...`);
    try {
      await parseDemo(selectedDemoId, true);
      await loadDemoAndFirstRound(selectedDemoId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reparse failed');
      setBusyLabel(null);
    }
  };

  const handleUploadFile = async (file: File) => {
    setPlaying(false);
    setErrorMsg(null);
    setBusyLabel(`Uploading & parsing ${file.name}...`);
    try {
      const m = await uploadDemo(file);
      setSelectedDemoId(m.demo_id);
      await loadDemoAndFirstRound(m.demo_id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed');
      setBusyLabel(null);
    }
  };

  // Build sorted ticks & per-player lookup for active round
  const { ticksInRound, playerRowsBySid } = useMemo(() => {
    if (!roundPayload) return { ticksInRound: [] as number[], playerRowsBySid: {} as Record<string, TickRow[]> };
    const freezeEnd = roundPayload.round.freeze_end;
    const roundEnd = roundPayload.round.end;
    const tickSet = new Set<number>();
    const bySid: Record<string, TickRow[]> = {};

    for (const t of roundPayload.ticks) {
      if (t.tick < freezeEnd || t.tick > roundEnd) continue;
      tickSet.add(t.tick);
      const sid = String(t.steamid);
      if (!bySid[sid]) bySid[sid] = [];
      bySid[sid].push(t);
    }
    for (const sid of Object.keys(bySid)) {
      bySid[sid].sort((a, b) => a.tick - b.tick);
    }
    return {
      ticksInRound: Array.from(tickSet).sort((a, b) => a - b),
      playerRowsBySid: bySid,
    };
  }, [roundPayload]);

  // Playback loop (60 FPS interpolation over real CS2 tickrate)
  useEffect(() => {
    if (!playing || ticksInRound.length === 0) return;
    let rafId = 0;
    let lastTs: number | null = null;
    const tickrate = roundPayload?.tickrate || 64;

    if (playTickRef.current == null) {
      playTickRef.current = ticksInRound[Math.min(tickIdx, ticksInRound.length - 1)] ?? ticksInRound[0];
    }

    const step = (ts: number) => {
      if (lastTs == null) {
        lastTs = ts;
        rafId = requestAnimationFrame(step);
        return;
      }
      const dtMs = Math.min(100, ts - lastTs);
      lastTs = ts;

      const advance = dtMs * ((speed * tickrate) / 1000);
      const nextVal = (playTickRef.current ?? ticksInRound[0]) + advance;
      const lastTick = ticksInRound[ticksInRound.length - 1];

      if (nextVal >= lastTick) {
        playTickRef.current = lastTick;
        setTickIdx(ticksInRound.length - 1);
        setInterpAlpha(0);
        setPlaying(false);
        return;
      }

      playTickRef.current = nextVal;
      let lo = 0;
      let hi = ticksInRound.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ticksInRound[mid] <= nextVal) lo = mid;
        else hi = mid - 1;
      }
      const curr = ticksInRound[lo];
      const next = ticksInRound[Math.min(lo + 1, ticksInRound.length - 1)];
      const alpha = next > curr ? (nextVal - curr) / (next - curr) : 0;
      setTickIdx(lo);
      setInterpAlpha(Math.max(0, Math.min(1, alpha)));
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, speed, ticksInRound, roundPayload?.tickrate]);

  // Spacebar play/pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      e.preventDefault();
      setPlaying((p) => !p);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const currentTick = ticksInRound[Math.min(tickIdx, ticksInRound.length - 1)] ?? roundPayload?.round.freeze_end ?? 0;
  const nextTick = ticksInRound[Math.min(tickIdx + 1, ticksInRound.length - 1)] ?? currentTick;

  const { playerSnap, playerSnapNext } = useMemo(() => {
    const snap: Record<string, TickRow> = {};
    const snapNext: Record<string, TickRow> = {};
    for (const [sid, rows] of Object.entries(playerRowsBySid)) {
      const r1 = latestRowAtOrBefore(rows, currentTick);
      if (r1) snap[sid] = r1;
      const r2 = latestRowAtOrBefore(rows, nextTick);
      if (r2) snapNext[sid] = r2;
    }
    return { playerSnap: snap, playerSnapNext: snapNext };
  }, [playerRowsBySid, currentTick, nextTick]);

  const seekToTick = (targetTick: number) => {
    if (!ticksInRound.length) return;
    setPlaying(false);
    let bestIdx = 0;
    for (let i = 0; i < ticksInRound.length; i++) {
      if (ticksInRound[i] <= targetTick) bestIdx = i;
      else break;
    }
    setTickIdx(bestIdx);
    setInterpAlpha(0);
    playTickRef.current = ticksInRound[bestIdx];
  };

  const updateCal = (patch: Partial<ManualCalibration>) => {
    if (!meta) return;
    const next = { ...calibration, ...patch };
    setCalibration(next);
    saveMapCalibration(meta.map_name, next);
  };

  const roundNumbers = meta?.rounds.map((r) => r.round_num) ?? [];
  const currRoundPos = roundNumbers.indexOf(roundNum);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090b10] text-slate-100 overflow-hidden">
      <TopBar
        demos={demos}
        selectedDemoId={selectedDemoId}
        meta={meta}
        busyLabel={busyLabel}
        onSelectDemo={(id) => {
          setSelectedDemoId(id);
          void loadDemoAndFirstRound(id);
        }}
        onForceReparse={() => void handleForceReparse()}
        onUploadFile={(file) => void handleUploadFile(file)}
        showCalibrate={showCalibrate}
        onToggleCalibrate={() => setShowCalibrate((v) => !v)}
      />

      {errorMsg && (
        <div className="shrink-0 bg-rose-500/15 border-b border-rose-500/30 px-4 py-2 text-xs text-rose-200 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-300 underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {showCalibrate && meta && (
        <div className="shrink-0 bg-slate-900/95 border-b border-slate-800 px-4 py-2 flex flex-wrap items-center gap-4 text-xs">
          <span className="text-sky-300 font-semibold">
            Fine Alignment ({meta.map_name} • {meta.map_overview.source})
          </span>
          <label className="flex items-center gap-1.5 font-mono">
            dX:
            <input
              type="number"
              value={calibration.dx}
              onChange={(e) => updateCal({ dx: Number(e.target.value) || 0 })}
              className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5"
            />
          </label>
          <label className="flex items-center gap-1.5 font-mono">
            dY:
            <input
              type="number"
              value={calibration.dy}
              onChange={(e) => updateCal({ dy: Number(e.target.value) || 0 })}
              className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5"
            />
          </label>
          <label className="flex items-center gap-1.5 font-mono">
            ScaleMul:
            <input
              type="number"
              step="0.01"
              value={calibration.scaleMul}
              onChange={(e) => updateCal({ scaleMul: Number(e.target.value) || 1 })}
              className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5"
            />
          </label>
          <button
            type="button"
            onClick={() => updateCal({ dx: 0, dy: 0, scaleMul: 1 })}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          >
            Reset Official
          </button>
        </div>
      )}

      {meta && (
        <RoundStrip
          rounds={meta.rounds}
          activeRoundNum={roundNum}
          onSelectRound={(rn) => void handleSelectRound(rn)}
        />
      )}

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left/Main Viewport: Canvas + Playback Bar */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          {roundPayload ? (
            <>
              <ReplayCanvas
                payload={roundPayload}
                tickIdx={tickIdx}
                ticksInRound={ticksInRound}
                interpAlpha={interpAlpha}
                layers={layers}
                calibration={calibration}
                playerRowsBySid={playerRowsBySid}
                playerSnap={playerSnap}
                playerSnapNext={playerSnapNext}
              />
              <PlaybackBar
                playing={playing}
                speed={speed}
                tickIdx={tickIdx}
                ticksInRound={ticksInRound}
                tickrate={roundPayload.tickrate}
                freezeEndTick={roundPayload.round.freeze_end}
                kills={roundPayload.kills}
                bombEvents={roundPayload.bomb}
                layers={layers}
                onTogglePlay={() => setPlaying((p) => !p)}
                onChangeSpeed={(s) => setSpeed(s)}
                onSeekIdx={(idx) => {
                  setPlaying(false);
                  setTickIdx(idx);
                  setInterpAlpha(0);
                  playTickRef.current = ticksInRound[idx] ?? null;
                }}
                onPrevRound={() => {
                  if (currRoundPos > 0) void handleSelectRound(roundNumbers[currRoundPos - 1]);
                }}
                onNextRound={() => {
                  if (currRoundPos >= 0 && currRoundPos + 1 < roundNumbers.length) {
                    void handleSelectRound(roundNumbers[currRoundPos + 1]);
                  }
                }}
                onToggleLayer={(key) =>
                  setLayers((prev) => ({ ...prev, [key]: !prev[key] }))
                }
              />
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
              {busyLabel || 'Select or upload a .dem file to start 2D replay.'}
            </div>
          )}
        </div>

        {/* Right Sidebar: Scoreboard + Tactical Analysis / AI Coach */}
        {roundPayload && (
          <aside className="w-full lg:w-[390px] xl:w-[420px] shrink-0 border-t lg:border-t-0 lg:border-l border-slate-800/80 flex flex-col min-h-0 overflow-hidden">
            <ScoreboardPanel
              playerSnap={playerSnap}
              preRoundKda={roundPayload.pre_round_kda}
              roundKills={roundPayload.kills}
              currentTick={currentTick}
            />
            <TacticalPanel
              demoId={roundPayload.demo_id}
              roundNum={roundNum}
              kills={roundPayload.kills}
              bombEvents={roundPayload.bomb}
              roundFeatures={roundPayload.round_features}
              roundRuleAnalysis={roundPayload.round_rule_analysis}
              roundPlayerAnalysis={roundPayload.round_player_analysis}
              onSeekTick={seekToTick}
            />
          </aside>
        )}
      </div>
    </div>
  );
}
