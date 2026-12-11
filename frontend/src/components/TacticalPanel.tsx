import { useState } from 'react';
import { Activity, Bot, Clock, Sparkles, ChevronDown, ChevronRight } from 'lucide-react';
import type {
  BombRow,
  CoachingReportResponse,
  KillRow,
  RoundFeature,
  RoundPlayerAnalysis,
  RoundRuleAnalysis,
} from '../types/replay';
import { generateCoachingReport } from '../lib/api';
import { shortWeaponName } from '../lib/projection';

interface TacticalPanelProps {
  demoId: string;
  roundNum: number;
  kills: KillRow[];
  bombEvents: BombRow[];
  roundFeatures: RoundFeature | null;
  roundRuleAnalysis: RoundRuleAnalysis | null;
  roundPlayerAnalysis: RoundPlayerAnalysis | null;
  onSeekTick: (tick: number) => void;
}

type TabKey = 'timeline' | 'analysis' | 'ai';

export function TacticalPanel({
  demoId,
  roundNum,
  kills,
  bombEvents,
  roundFeatures,
  roundRuleAnalysis,
  roundPlayerAnalysis,
  onSeekTick,
}: TacticalPanelProps) {
  const [tab, setTab] = useState<TabKey>('analysis');
  const [language, setLanguage] = useState<'tr' | 'en'>('tr');
  const [provider, setProvider] = useState<'api' | 'local'>('api');
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportData, setReportData] = useState<CoachingReportResponse | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);

  const timelineEvents = [
    ...kills.map((k) => ({
      tick: Number(k.tick),
      kind: 'kill' as const,
      title: `${k.attacker_name || '?'} -> ${k.victim_name || '?'}`,
      detail: `${shortWeaponName(k.weapon)}${k.headshot || k.is_headshot ? ' (HS)' : ''}`,
    })),
    ...bombEvents.map((b) => ({
      tick: Number(b.tick),
      kind: 'bomb' as const,
      title: `Bomb ${b.event || 'event'}`,
      detail: `${b.name || ''} ${b.bombsite || ''}`.trim(),
    })),
  ].sort((a, b) => a.tick - b.tick);

  const handleGenerateReport = async () => {
    setLoadingReport(true);
    setReportError(null);
    try {
      const res = await generateCoachingReport({
        demo_id: demoId,
        round_num: roundNum,
        language,
        provider,
      });
      setReportData(res);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Failed to generate report');
    } finally {
      setLoadingReport(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0d1017]">
      <div className="shrink-0 grid grid-cols-3 border-b border-slate-800/80 bg-slate-900/60">
        {[
          { key: 'timeline' as const, label: 'Timeline', icon: Clock },
          { key: 'analysis' as const, label: 'Analysis', icon: Activity },
          { key: 'ai' as const, label: 'AI Coach', icon: Bot },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`py-2 px-2 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-amber-400 text-amber-300 bg-slate-900/90'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {tab === 'timeline' && (
          <div className="space-y-1.5">
            {timelineEvents.length === 0 && (
              <div className="text-xs text-slate-500">No kill or bomb events in Round {roundNum}.</div>
            )}
            {timelineEvents.map((ev, idx) => (
              <button
                key={`${ev.tick}-${idx}`}
                type="button"
                onClick={() => onSeekTick(ev.tick)}
                className="w-full text-left px-2.5 py-2 rounded-lg bg-slate-900/70 hover:bg-slate-800/90 border border-slate-800/80 flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100 truncate">{ev.title}</div>
                  <div className="text-[10px] text-slate-400 font-mono">{ev.detail}</div>
                </div>
                <span className="text-[10px] font-mono text-amber-300 bg-amber-500/10 border border-amber-400/20 px-1.5 py-0.5 rounded shrink-0">
                  T{ev.tick}
                </span>
              </button>
            ))}
          </div>
        )}

        {tab === 'analysis' && (
          <div className="space-y-3">
            {roundFeatures && (
              <div className="flex flex-wrap gap-1.5">
                <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-300">
                  Entry: {(roundFeatures.first_kill_team || '-').toUpperCase()}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-300">
                  Trade: {roundFeatures.first_trade_happened ? 'YES' : 'NO'}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-300">
                  Plant: {roundFeatures.plant_happened ? roundFeatures.plant_site || 'YES' : 'NO'}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-300">
                  Util CT/T:{' '}
                  {(roundFeatures.ct_smokes || 0) + (roundFeatures.ct_flashes || 0) + (roundFeatures.ct_molotovs || 0)}/
                  {(roundFeatures.t_smokes || 0) + (roundFeatures.t_flashes || 0) + (roundFeatures.t_molotovs || 0)}
                </span>
              </div>
            )}

            {roundPlayerAnalysis && (
              <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded bg-emerald-500/10 border border-emerald-500/25 p-2">
                    <div className="text-[10px] text-emerald-300 uppercase font-bold">Top Impact</div>
                    <div className="text-xs font-semibold text-white truncate mt-0.5">
                      {roundPlayerAnalysis.top_impact_player?.name || '-'}
                    </div>
                    <div className="text-[10px] font-mono text-emerald-200">
                      Net {roundPlayerAnalysis.top_impact_player?.net_score ?? '-'}
                    </div>
                  </div>
                  <div className="rounded bg-rose-500/10 border border-rose-500/25 p-2">
                    <div className="text-[10px] text-rose-300 uppercase font-bold">Top Fault</div>
                    <div className="text-xs font-semibold text-white truncate mt-0.5">
                      {roundPlayerAnalysis.top_fault_player?.name || 'None'}
                    </div>
                    <div className="text-[10px] font-mono text-rose-200">
                      Net {roundPlayerAnalysis.top_fault_player?.net_score ?? '-'}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  {roundPlayerAnalysis.players.slice(0, 5).map((p) => (
                    <div
                      key={p.steamid}
                      className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-slate-950/60"
                    >
                      <div className="min-w-0 pr-2">
                        <span className="font-medium text-slate-200">{p.name}</span>
                        <span className="text-slate-400 ml-1.5">
                          {p.signals[0] || 'No strong signal'}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-slate-300 shrink-0">
                        Net {p.net_score}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {roundRuleAnalysis && (
              <div className="space-y-1.5">
                {roundRuleAnalysis.rules.map((r, i) => {
                  const badgeColor =
                    r.judgement === 'good'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      : r.judgement === 'fault'
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                        : 'bg-slate-800 text-slate-300 border-slate-700';
                  return (
                    <div
                      key={`${r.code}-${i}`}
                      className="rounded-lg bg-slate-900/70 border border-slate-800/80 p-2 text-[11px] text-slate-300"
                    >
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase ${badgeColor}`}>
                          {r.judgement}
                        </span>
                        <span className="font-mono text-[10px] text-amber-300">{r.code}</span>
                        <span className="text-[10px] text-slate-500 uppercase">{r.severity}</span>
                      </div>
                      <div>{r.text}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'ai' && (
          <div className="space-y-3">
            <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-2.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-300">Language</span>
                <div className="flex gap-1 bg-slate-950 p-0.5 rounded-md border border-slate-800">
                  {(['tr', 'en'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setLanguage(lang)}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono uppercase cursor-pointer ${
                        language === lang ? 'bg-amber-400 text-slate-950 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-300">LLM Engine</span>
                <div className="flex gap-1 bg-slate-950 p-0.5 rounded-md border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setProvider('api')}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      provider === 'api' ? 'bg-sky-400 text-slate-950 font-bold' : 'text-slate-400'
                    }`}
                  >
                    Cloud API
                  </button>
                  <button
                    type="button"
                    onClick={() => setProvider('local')}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                      provider === 'local' ? 'bg-sky-400 text-slate-950 font-bold' : 'text-slate-400'
                    }`}
                  >
                    Local ≤4GB
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGenerateReport}
                disabled={loadingReport}
                className="w-full py-2 px-3 rounded-lg bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {loadingReport
                    ? 'Generating...'
                    : language === 'tr'
                      ? `Round ${roundNum} Koç Raporu Üret`
                      : `Generate Round ${roundNum} Coach Report`}
                </span>
              </button>
            </div>

            {reportError && (
              <div className="rounded-lg bg-rose-500/15 border border-rose-500/30 p-2.5 text-xs text-rose-200">
                {reportError}
              </div>
            )}

            {reportData && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>
                    Status: <strong className="text-amber-300">{reportData.report.status}</strong>
                  </span>
                  <span>
                    {reportData.report.provider} / {reportData.report.model}
                  </span>
                </div>

                {reportData.report.hint && (
                  <div className="rounded bg-amber-500/10 border border-amber-400/25 p-2 text-[11px] text-amber-200">
                    {reportData.report.hint}
                  </div>
                )}

                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-200 bg-slate-900/70 border border-slate-800 rounded-lg p-3">
                  {reportData.report.report_markdown}
                </pre>

                <button
                  type="button"
                  onClick={() => setShowRawJson((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  {showRawJson ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  <span>Inspect Tactical JSON Schema (DL + LLM Input)</span>
                </button>

                {showRawJson && (
                  <pre className="max-h-64 overflow-auto text-[10px] font-mono text-sky-200 bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                    {JSON.stringify(reportData.tactical_json, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
