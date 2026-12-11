import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { BombRow, KillRow, LayerToggles } from '../types/replay';

interface PlaybackBarProps {
  playing: boolean;
  speed: number;
  tickIdx: number;
  ticksInRound: number[];
  tickrate: number;
  freezeEndTick: number;
  kills: KillRow[];
  bombEvents: BombRow[];
  layers: LayerToggles;
  onTogglePlay: () => void;
  onChangeSpeed: (speed: number) => void;
  onSeekIdx: (idx: number) => void;
  onPrevRound: () => void;
  onNextRound: () => void;
  onToggleLayer: (key: keyof LayerToggles) => void;
}

function formatRoundClock(currentTick: number, freezeEndTick: number, tickrate: number): string {
  const elapsedSec = Math.max(0, (currentTick - freezeEndTick) / (tickrate || 64));
  const m = Math.floor(elapsedSec / 60);
  const s = Math.floor(elapsedSec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PlaybackBar({
  playing,
  speed,
  tickIdx,
  ticksInRound,
  tickrate,
  freezeEndTick,
  kills,
  bombEvents,
  layers,
  onTogglePlay,
  onChangeSpeed,
  onSeekIdx,
  onPrevRound,
  onNextRound,
  onToggleLayer,
}: PlaybackBarProps) {
  const maxIdx = Math.max(0, ticksInRound.length - 1);
  const firstTick = ticksInRound[0] ?? 0;
  const lastTick = ticksInRound[maxIdx] ?? firstTick + 1;
  const currentTick = ticksInRound[Math.min(tickIdx, maxIdx)] ?? firstTick;
  const tickSpan = Math.max(1, lastTick - firstTick);

  const plantEvent = bombEvents.find((b) => String(b.event || '').toLowerCase() === 'plant');

  const layerItems: { key: keyof LayerToggles; label: string }[] = [
    { key: 'trails', label: 'Trails' },
    { key: 'names', label: 'Names' },
    { key: 'viewCones', label: 'Cones' },
    { key: 'utility', label: 'Utility' },
    { key: 'bombPath', label: 'Bomb Path' },
  ];

  return (
    <div className="shrink-0 border-t border-slate-800/80 bg-[#0d1017] px-4 py-2.5 flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onPrevRound}
            title="Previous Round"
            className="p-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            title="Play / Pause (Space)"
            className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 flex items-center justify-center cursor-pointer shadow-sm shadow-amber-500/20"
          >
            {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={onNextRound}
            title="Next Round"
            className="p-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-0.5">
          {[0.25, 0.5, 1, 2, 4].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChangeSpeed(s)}
              className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                speed === s ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              {s}x
            </button>
          ))}
        </div>

        <div className="font-mono text-xs text-slate-200 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 shrink-0">
          {formatRoundClock(currentTick, freezeEndTick, tickrate)}
          <span className="text-slate-500 ml-2 text-[10px]">T{currentTick}</span>
        </div>

        {/* Scrubber with inline event markers */}
        <div className="relative flex-1 flex items-center h-6">
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5 bg-slate-800 rounded-full pointer-events-none">
            <div
              className="h-full bg-amber-400/80 rounded-full"
              style={{ width: `${maxIdx > 0 ? (tickIdx / maxIdx) * 100 : 0}%` }}
            />
          </div>

          {kills.map((k, i) => {
            const pct = Math.max(0, Math.min(100, ((Number(k.tick) - firstTick) / tickSpan) * 100));
            const isCtKill = String(k.attacker_team_name || k.attacker_side || '').toLowerCase().includes('ct');
            return (
              <span
                key={`k-${i}-${k.tick}`}
                title={`Kill: ${k.attacker_name || '?'} -> ${k.victim_name || '?'}`}
                style={{ left: `${pct}%` }}
                className={`absolute top-1 -translate-x-1/2 w-1.5 h-1.5 rounded-full pointer-events-none ${
                  isCtKill ? 'bg-sky-400' : 'bg-orange-400'
                }`}
              />
            );
          })}

          {plantEvent && (
            <span
              title={`Bomb Plant (${plantEvent.bombsite || '?'})`}
              style={{
                left: `${Math.max(0, Math.min(100, ((Number(plantEvent.tick) - firstTick) / tickSpan) * 100))}%`,
              }}
              className="absolute bottom-0.5 -translate-x-1/2 w-2 h-2 rotate-45 bg-amber-300 border border-slate-950 pointer-events-none"
            />
          )}

          <input
            type="range"
            min={0}
            max={maxIdx}
            value={Math.min(tickIdx, maxIdx)}
            onChange={(e) => onSeekIdx(Number(e.target.value))}
            className="relative z-10 w-full appearance-none bg-transparent cursor-pointer accent-amber-400"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] uppercase tracking-wider text-slate-500 mr-1">Layers:</span>
          {layerItems.map((item) => {
            const active = layers[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onToggleLayer(item.key)}
                className={`px-2 py-0.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-slate-800 border-amber-400/50 text-amber-200'
                    : 'bg-slate-900/60 border-slate-800 text-slate-500 hover:text-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <div className="text-[10px] text-slate-500 font-mono hidden sm:block">
          Scroll to zoom • Drag to pan • Double-click to reset view
        </div>
      </div>
    </div>
  );
}
