import { Shield, Bomb } from 'lucide-react';
import type { KillRow, PreRoundKda, TickRow } from '../types/replay';
import { normalizeSide, shortWeaponName } from '../lib/projection';

interface ScoreboardPanelProps {
  playerSnap: Record<string, TickRow>;
  preRoundKda: PreRoundKda;
  roundKills: KillRow[];
  currentTick: number;
}

interface PlayerDisplayRow {
  steamid: string;
  name: string;
  side: 'ct' | 't';
  hp: number;
  alive: boolean;
  armor: number;
  helmet: boolean;
  defuser: boolean;
  hasBomb: boolean;
  weapon: string;
  cash: number | null;
  kills: number;
  deaths: number;
  assists: number;
}

export function ScoreboardPanel({
  playerSnap,
  preRoundKda,
  roundKills,
  currentTick,
}: ScoreboardPanelProps) {
  const liveK: Record<string, number> = {};
  const liveD: Record<string, number> = {};
  const liveA: Record<string, number> = {};

  for (const k of roundKills) {
    if (Number(k.tick) > currentTick) continue;
    const atk = k.attacker_steamid ? String(k.attacker_steamid) : '';
    const vic = k.victim_steamid ? String(k.victim_steamid) : '';
    const ast = k.assister_steamid ? String(k.assister_steamid) : '';
    if (atk) liveK[atk] = (liveK[atk] || 0) + 1;
    if (vic) liveD[vic] = (liveD[vic] || 0) + 1;
    if (ast) liveA[ast] = (liveA[ast] || 0) + 1;
  }

  const rows: PlayerDisplayRow[] = Object.entries(playerSnap).map(([sid, row]) => {
    const side = normalizeSide(row.team_name ?? row.side) ?? 'ct';
    const hp = Number(row.health ?? 0);
    const alive = row.is_alive === false ? false : hp > 0;
    const nameKey = String(row.name || '').trim().toLowerCase();
    const base = preRoundKda.by_steamid[sid] || preRoundKda.by_name[nameKey] || {
      kills: 0,
      deaths: 0,
      assists: 0,
    };

    return {
      steamid: sid,
      name: row.name || sid,
      side,
      hp: Math.max(0, Math.min(100, Math.round(hp))),
      alive,
      armor: Number(row.armor_value ?? 0),
      helmet: Boolean(row.has_helmet),
      defuser: Boolean(row.has_defuser),
      hasBomb: Boolean(row.has_bomb),
      weapon: shortWeaponName(row.active_weapon),
      cash: row.cash != null ? Number(row.cash) : null,
      kills: base.kills + (liveK[sid] || 0),
      deaths: base.deaths + (liveD[sid] || 0),
      assists: base.assists + (liveA[sid] || 0),
    };
  });

  const sortTeam = (a: PlayerDisplayRow, b: PlayerDisplayRow) =>
    Number(b.alive) - Number(a.alive) || b.kills - a.kills || a.name.localeCompare(b.name);

  const ctPlayers = rows.filter((r) => r.side === 'ct').sort(sortTeam);
  const tPlayers = rows.filter((r) => r.side === 't').sort(sortTeam);

  const renderTeam = (title: string, side: 'ct' | 't', list: PlayerDisplayRow[]) => {
    const isCt = side === 'ct';
    return (
      <div className="border-b border-slate-800/80 last:border-b-0">
        <div
          className={`px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider flex items-center justify-between ${
            isCt ? 'bg-sky-500/10 text-sky-300' : 'bg-orange-500/10 text-orange-300'
          }`}
        >
          <span>{title}</span>
          <span className="font-mono text-[10px] text-slate-400">
            {list.filter((p) => p.alive).length}/{list.length} Alive
          </span>
        </div>

        <div className="divide-y divide-slate-800/50">
          {list.map((p) => (
            <div
              key={p.steamid}
              className={`px-3 py-1.5 text-xs flex items-center gap-2 transition-opacity ${
                p.alive ? 'opacity-100' : 'opacity-40'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="font-medium text-slate-100 truncate">{p.name}</span>
                  {p.hasBomb && <Bomb className="w-3 h-3 text-amber-400 shrink-0" />}
                  {p.defuser && (
                    <span className="text-[9px] px-1 rounded bg-sky-500/20 text-sky-300 font-mono shrink-0">
                      KIT
                    </span>
                  )}
                  {p.armor > 0 && (
                    <span className="inline-flex items-center text-[9px] text-slate-400 shrink-0" title={p.helmet ? 'Kevlar + Helmet' : 'Kevlar'}>
                      <Shield className={`w-2.5 h-2.5 ${p.helmet ? 'text-slate-200' : 'text-slate-500'}`} />
                    </span>
                  )}
                </div>
                <div className="mt-1 h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      p.hp > 50 ? 'bg-emerald-400' : p.hp > 25 ? 'bg-amber-400' : 'bg-rose-500'
                    }`}
                    style={{ width: `${p.alive ? p.hp : 0}%` }}
                  />
                </div>
              </div>

              <div className="w-7 text-right font-mono text-[11px] font-semibold text-slate-200">
                {p.alive ? p.hp : 0}
              </div>

              <div className="w-16 text-right font-mono text-[10px] text-slate-300 truncate bg-slate-800/70 px-1.5 py-0.5 rounded">
                {p.weapon}
              </div>

              <div className="w-12 text-right font-mono text-[10px] text-emerald-400">
                {p.cash != null ? `$${p.cash}` : '-'}
              </div>

              <div className="w-14 text-right font-mono text-[11px] text-slate-200">
                {p.kills}/{p.deaths}/{p.assists}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="border-b border-slate-800/80 bg-[#0d1017] shrink-0">
      <div className="px-3 py-1.5 bg-slate-900/70 border-b border-slate-800/80 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
        <span>Scoreboard</span>
        <span className="font-mono">HP • WPN • CASH • K/D/A</span>
      </div>
      {renderTeam('Counter-Terrorists', 'ct', ctPlayers)}
      {renderTeam('Terrorists', 't', tPlayers)}
    </div>
  );
}
