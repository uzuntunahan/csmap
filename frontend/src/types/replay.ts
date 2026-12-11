export interface MapOverview {
  map_name: string;
  pos_x: number;
  pos_y: number;
  scale: number;
  z_cutoff: number | null;
  radar_size: number;
  image_url: string | null;
  lower_image_url: string | null;
  source: string;
}

export interface DemoListItem {
  demo_id: string;
  filename: string;
  size_mb: number;
  map_name: string;
  server_name: string;
  cached: boolean;
  rounds_count: number | null;
  score: { ct: number; t: number } | null;
}

export interface RoundMeta {
  round_num: number;
  start: number;
  freeze_end: number;
  end: number;
  winner: string | null;
  reason: string | null;
  bomb_plant?: number | null;
  bomb_site?: string | null;
  ct_score: number;
  t_score: number;
}

export interface PlayerStat {
  steamid: string;
  name: string | null;
  team_name: string | null;
  kills: number;
  deaths: number;
  assists: number;
}

export interface RoundFeature {
  round_num: number;
  winner: string;
  reason: string;
  duration_ticks: number;
  first_kill_team: string | null;
  first_kill_tick_offset: number | null;
  first_kill_headshot: boolean;
  first_kill_weapon_bucket: string;
  first_trade_happened: boolean;
  first_trade_delay_ticks: number | null;
  kills_ct: number;
  kills_t: number;
  ct_smokes: number;
  t_smokes: number;
  ct_flashes: number;
  t_flashes: number;
  ct_molotovs: number;
  t_molotovs: number;
  plant_happened: boolean;
  plant_site: string;
  plant_tick_offset: number | null;
  defused: boolean;
  exploded: boolean;
  post_plant_ticks: number | null;
  ct_avg_cash_start: number | null;
  t_avg_cash_start: number | null;
  ct_avg_equip_start: number | null;
  t_avg_equip_start: number | null;
}

export interface RuleSignal {
  code: string;
  severity: 'info' | 'medium' | 'high' | string;
  side: 'ct' | 't' | 'ct_t' | string;
  judgement: 'good' | 'fault' | 'neutral' | string;
  text: string;
}

export interface RoundRuleAnalysis {
  round_num: number;
  score: number;
  summary: string;
  rules: RuleSignal[];
}

export interface RoundPlayerRow {
  steamid: string;
  name: string;
  side: string;
  kills: number;
  deaths: number;
  assists: number;
  impact_score: number;
  fault_score: number;
  net_score: number;
  judgement: 'good' | 'fault' | 'neutral' | string;
  signals: string[];
}

export interface RoundPlayerAnalysis {
  round_num: number;
  top_impact_player: RoundPlayerRow | null;
  top_fault_player: RoundPlayerRow | null;
  players: RoundPlayerRow[];
}

export interface MatchMeta {
  demo_id: string;
  demo_file: string;
  map_name: string;
  server_name: string;
  tickrate: number;
  tick_sample: number;
  grenade_sample: number;
  score: { ct: number; t: number };
  map_overview: MapOverview;
  rounds: RoundMeta[];
  player_stats: PlayerStat[];
  round_features: RoundFeature[];
  round_rule_analysis: RoundRuleAnalysis[];
  round_player_analysis: RoundPlayerAnalysis[];
}

export interface TickRow {
  tick: number;
  round_num: number;
  steamid: string;
  name?: string | null;
  team_name?: string | null;
  side?: string | null;
  X: number | null;
  Y: number | null;
  Z?: number | null;
  yaw?: number | null;
  pitch?: number | null;
  health?: number | null;
  armor_value?: number | null;
  has_helmet?: boolean | null;
  has_defuser?: boolean | null;
  has_bomb?: boolean | null;
  is_alive?: boolean | null;
  active_weapon?: string | null;
  cash?: number | null;
  current_equip_value?: number | null;
  last_place_name?: string | null;
  place?: string | null;
  flash_duration?: number | null;
}

export interface KillRow {
  tick: number;
  round_num: number;
  attacker_steamid?: string | null;
  attacker_name?: string | null;
  attacker_team_name?: string | null;
  attacker_side?: string | null;
  attacker_X?: number | null;
  attacker_Y?: number | null;
  victim_steamid?: string | null;
  victim_name?: string | null;
  victim_team_name?: string | null;
  victim_side?: string | null;
  victim_X?: number | null;
  victim_Y?: number | null;
  assister_steamid?: string | null;
  assister_name?: string | null;
  weapon?: string | null;
  headshot?: boolean | null;
  is_headshot?: boolean | null;
}

export interface SmokeRow {
  round_num: number;
  start_tick: number;
  end_tick?: number | null;
  X: number | null;
  Y: number | null;
  Z?: number | null;
  thrower_side?: string | null;
}

export interface InfernoRow {
  round_num: number;
  start_tick: number;
  end_tick: number;
  X: number | null;
  Y: number | null;
  Z?: number | null;
}

export interface BombRow {
  round_num: number;
  tick: number;
  event: string;
  name?: string | null;
  steamid?: string | null;
  bombsite?: string | null;
  X?: number | null;
  Y?: number | null;
}

export interface GrenadeRow {
  round_num: number;
  tick: number;
  entity_id: number | string;
  grenade_type?: string | null;
  thrower_name?: string | null;
  thrower_steamid?: string | null;
  X: number | null;
  Y: number | null;
  Z?: number | null;
}

export interface GrenadeLandingRow {
  round_num: number;
  entity_id: number | string;
  start_tick: number;
  land_tick: number;
  grenade_type?: string | null;
  thrower_name?: string | null;
  land_X: number | null;
  land_Y: number | null;
}

export interface BombCarrierPoint {
  tick: number;
  round_num: number;
  steamid?: string | null;
  X: number | null;
  Y: number | null;
}

export interface FlashBlindEvent {
  round_num: number;
  tick: number;
  victim_steamid: string;
  victim_name?: string | null;
  intensity: number;
  duration_ticks: number;
}

export interface PreRoundKda {
  by_steamid: Record<string, { kills: number; deaths: number; assists: number }>;
  by_name: Record<string, { kills: number; deaths: number; assists: number }>;
}

export interface RoundPayload {
  demo_id: string;
  tickrate: number;
  tick_sample: number;
  round: RoundMeta;
  map_overview: MapOverview;
  pre_round_kda: PreRoundKda;
  round_features: RoundFeature | null;
  round_rule_analysis: RoundRuleAnalysis | null;
  round_player_analysis: RoundPlayerAnalysis | null;
  ticks: TickRow[];
  kills: KillRow[];
  smokes: SmokeRow[];
  infernos: InfernoRow[];
  bomb: BombRow[];
  grenades: GrenadeRow[];
  grenade_landings: GrenadeLandingRow[];
  bomb_carrier_path: BombCarrierPoint[];
  flash_blind_events: FlashBlindEvent[];
}

export interface LayerToggles {
  trails: boolean;
  names: boolean;
  viewCones: boolean;
  utility: boolean;
  bombPath: boolean;
}

export interface CoachingReportResponse {
  tactical_json: Record<string, unknown>;
  report: {
    status: string;
    provider: 'api' | 'local';
    model: string;
    language: 'tr' | 'en';
    hint?: string;
    report_markdown: string;
  };
}
