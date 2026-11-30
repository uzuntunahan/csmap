import { useRef } from 'react';
import { RefreshCw, Upload, Crosshair, Layers } from 'lucide-react';
import type { DemoListItem, MatchMeta } from '../types/replay';

interface TopBarProps {
  demos: DemoListItem[];
  selectedDemoId: string;
  meta: MatchMeta | null;
  busyLabel: string | null;
  onSelectDemo: (demoId: string) => void;
  onForceReparse: () => void;
  onUploadFile: (file: File) => void;
  showCalibrate: boolean;
  onToggleCalibrate: () => void;
}

export function TopBar({
  demos,
  selectedDemoId,
  meta,
  busyLabel,
  onSelectDemo,
  onForceReparse,
  onUploadFile,
  showCalibrate,
  onToggleCalibrate,
}: TopBarProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <header className="h-14 shrink-0 border-b border-slate-800/80 bg-[#0d1017]/95 backdrop-blur px-4 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-slate-950 shadow-lg shadow-amber-500/20">
            <Crosshair className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white leading-none">
              CS2 <span className="text-amber-400">TactiQ</span>
            </div>
            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
              2D REPLAY & AI STUDIO
            </div>
          </div>
        </div>

        <div className="h-6 w-px bg-slate-800 mx-1 shrink-0" />

        <div className="flex items-center gap-2 min-w-0">
          <select
            value={selectedDemoId}
            onChange={(e) => onSelectDemo(e.target.value)}
            disabled={Boolean(busyLabel) || demos.length === 0}
            className="bg-slate-900/90 border border-slate-700/80 text-slate-100 text-xs rounded-lg px-3 py-1.5 focus:outline-none focus:border-amber-400/70 max-w-[280px] truncate cursor-pointer"
          >
            {demos.length === 0 && <option value="">No .dem files in data/raw_demos</option>}
            {demos.map((d) => (
              <option key={d.demo_id} value={d.demo_id}>
                {d.cached ? '● ' : '○ '}
                {d.filename} ({d.map_name}, {d.size_mb} MB)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onForceReparse}
            disabled={!selectedDemoId || Boolean(busyLabel)}
            title="Re-parse & refresh Parquet cache"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900 border border-slate-700/80 text-slate-200 hover:bg-slate-800 hover:border-slate-600 disabled:opacity-40 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyLabel ? 'animate-spin text-amber-400' : ''}`} />
            <span className="hidden sm:inline">Reparse</span>
          </button>

          <input
            ref={fileRef}
            type="file"
            accept=".dem"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={Boolean(busyLabel)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-50 cursor-pointer transition-colors shadow-sm shadow-amber-500/20"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload .dem</span>
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {busyLabel && (
          <div className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[11px] font-medium animate-pulse">
            {busyLabel}
          </div>
        )}

        {meta && (
          <div className="hidden md:flex items-center gap-2.5 px-3 py-1 rounded-lg bg-slate-900/90 border border-slate-800 text-xs">
            <span className="font-mono font-semibold text-amber-300">{meta.map_name}</span>
            <span className="text-slate-600">|</span>
            <span className="font-mono">
              <span className="text-sky-400 font-bold">CT {meta.score.ct}</span>
              <span className="text-slate-500 mx-1.5">:</span>
              <span className="text-orange-400 font-bold">{meta.score.t} T</span>
            </span>
            <span className="text-slate-600">|</span>
            <span className="text-[11px] text-slate-400 font-mono" title={`Projection source: ${meta.map_overview.source}`}>
              scale {meta.map_overview.scale}
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={onToggleCalibrate}
          title="Fine-tune radar offset (defaults to official Valve projection)"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
            showCalibrate
              ? 'bg-sky-500/15 border-sky-400/50 text-sky-300'
              : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:bg-slate-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Align</span>
        </button>
      </div>
    </header>
  );
}
