import type { RoundMeta } from '../types/replay';

interface RoundStripProps {
  rounds: RoundMeta[];
  activeRoundNum: number | null;
  onSelectRound: (roundNum: number) => void;
}

export function RoundStrip({ rounds, activeRoundNum, onSelectRound }: RoundStripProps) {
  if (!rounds.length) return null;

  return (
    <div className="shrink-0 border-b border-slate-800/80 bg-[#0b0e15] px-4 py-2 flex items-center gap-1.5 overflow-x-auto">
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-2 shrink-0">
        Rounds
      </span>
      {rounds.map((r, idx) => {
        const isCt = r.winner === 'ct';
        const isActive = r.round_num === activeRoundNum;
        const showHalfBreak = idx === 12;

        return (
          <div key={r.round_num} className="flex items-center gap-1.5 shrink-0">
            {showHalfBreak && <div className="w-px h-5 bg-slate-700 mx-1" title="Halftime" />}
            <button
              type="button"
              onClick={() => onSelectRound(r.round_num)}
              title={`Round ${r.round_num} | Winner: ${(r.winner || '?').toUpperCase()} (${r.reason || '-'}) | Score ${r.ct_score}:${r.t_score}`}
              className={`h-7 min-w-[28px] px-1.5 rounded-md font-mono text-[11px] font-bold border transition-all cursor-pointer ${
                isActive
                  ? 'ring-2 ring-amber-400 border-amber-400 scale-105 shadow-md shadow-amber-500/20 ' +
                    (isCt ? 'bg-sky-500/30 text-sky-200' : 'bg-orange-500/30 text-orange-200')
                  : isCt
                    ? 'bg-sky-500/12 border-sky-500/30 text-sky-300 hover:bg-sky-500/25'
                    : 'bg-orange-500/12 border-orange-500/30 text-orange-300 hover:bg-orange-500/25'
              }`}
            >
              {r.round_num}
            </button>
          </div>
        );
      })}
    </div>
  );
}
