import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { LayerToggles, RoundPayload, TickRow } from '../types/replay';
import {
  type ManualCalibration,
  normalizeGrenadeType,
  normalizeSide,
  shortWeaponName,
  worldRadiusToRadar,
  worldToRadar,
} from '../lib/projection';

interface ReplayCanvasProps {
  payload: RoundPayload;
  tickIdx: number;
  ticksInRound: number[];
  interpAlpha: number;
  layers: LayerToggles;
  calibration: ManualCalibration;
  playerRowsBySid: Record<string, TickRow[]>;
  playerSnap: Record<string, TickRow>;
  playerSnapNext: Record<string, TickRow>;
}

const RADAR_SIZE = 1024;
const SMOKE_WORLD_RADIUS = 144;
const INFERNO_WORLD_RADIUS = 92;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  return a + diff * t;
}

function latestRowAtOrBefore(rows: TickRow[], tick: number): TickRow | null {
  if (!rows || !rows.length) return null;
  let lo = 0;
  let hi = rows.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].tick <= tick) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? rows[ans] : null;
}

export function ReplayCanvas({
  payload,
  tickIdx,
  ticksInRound,
  interpAlpha,
  layers,
  calibration,
  playerRowsBySid,
  playerSnap,
  playerSnapNext,
}: ReplayCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapImgRef = useRef<HTMLImageElement | null>(null);
  const lowerImgRef = useRef<HTMLImageElement | null>(null);
  const [imgReadyTick, setImgReadyTick] = useState(0);

  const [cam, setCam] = useState({ zoom: 1, panX: 0, panY: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; panX: number; panY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    panX: 0,
    panY: 0,
  });

  // Load official radar image (and optional lower image for Nuke/Vertigo)
  useEffect(() => {
    const url = payload.map_overview.image_url;
    if (!url) {
      mapImgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      mapImgRef.current = img;
      setImgReadyTick((n) => n + 1);
    };
    img.onerror = () => {
      mapImgRef.current = null;
      setImgReadyTick((n) => n + 1);
    };
    img.src = url;

    const lowUrl = payload.map_overview.lower_image_url;
    if (lowUrl) {
      const low = new Image();
      low.onload = () => {
        lowerImgRef.current = low;
        setImgReadyTick((n) => n + 1);
      };
      low.src = lowUrl;
    } else {
      lowerImgRef.current = null;
    }
  }, [payload.map_overview.image_url, payload.map_overview.lower_image_url]);

  // Draw frame whenever tick, interpolation, camera, or layers change
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));

    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#07090e';
    ctx.fillRect(0, 0, w, h);

    // Base radar fit + interactive zoom/pan
    const baseScale = (Math.min(w, h) * 0.96) / RADAR_SIZE;
    const totalScale = baseScale * cam.zoom;
    const originX = w / 2 - (RADAR_SIZE * totalScale) / 2 + cam.panX;
    const originY = h / 2 - (RADAR_SIZE * totalScale) / 2 + cam.panY;

    ctx.translate(originX, originY);
    ctx.scale(totalScale, totalScale);

    // Subtle radar frame
    ctx.fillStyle = '#0c1018';
    ctx.fillRect(0, 0, RADAR_SIZE, RADAR_SIZE);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.5 / totalScale;
    ctx.strokeRect(0, 0, RADAR_SIZE, RADAR_SIZE);

    if (mapImgRef.current) {
      ctx.drawImage(mapImgRef.current, 0, 0, RADAR_SIZE, RADAR_SIZE);
    }

    const overview = payload.map_overview;
    const currentTick = ticksInRound[Math.min(tickIdx, ticksInRound.length - 1)] ?? payload.round.freeze_end;
    const nextTick = ticksInRound[Math.min(tickIdx + 1, ticksInRound.length - 1)] ?? currentTick;
    const interpTick = currentTick + (nextTick - currentTick) * interpAlpha;

    // 1. Bomb carrier path & bomb events
    if (layers.bombPath && payload.bomb_carrier_path.length > 1) {
      const pathPts = payload.bomb_carrier_path.filter((p) => p.tick <= currentTick && p.X != null && p.Y != null);
      if (pathPts.length > 1) {
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
        ctx.lineWidth = 2;
        pathPts.forEach((pt, idx) => {
          const [px, py] = worldToRadar(Number(pt.X), Number(pt.Y), overview, calibration);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2. Utility: Smokes & Infernos
    if (layers.utility) {
      const activeSmokes = payload.smokes.filter(
        (s) => s.start_tick <= currentTick && (s.end_tick == null || s.end_tick >= currentTick),
      );
      const smokeR = worldRadiusToRadar(SMOKE_WORLD_RADIUS, overview, calibration);
      for (const s of activeSmokes) {
        if (s.X == null || s.Y == null) continue;
        const [px, py] = worldToRadar(Number(s.X), Number(s.Y), overview, calibration);
        const grad = ctx.createRadialGradient(px, py, smokeR * 0.2, px, py, smokeR);
        grad.addColorStop(0, 'rgba(203, 213, 225, 0.55)');
        grad.addColorStop(1, 'rgba(148, 163, 184, 0.16)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, smokeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      const activeInfernos = payload.infernos.filter(
        (inf) => inf.start_tick <= currentTick && inf.end_tick >= currentTick,
      );
      const infR = worldRadiusToRadar(INFERNO_WORLD_RADIUS, overview, calibration);
      for (const inf of activeInfernos) {
        if (inf.X == null || inf.Y == null) continue;
        const [px, py] = worldToRadar(Number(inf.X), Number(inf.Y), overview, calibration);
        const grad = ctx.createRadialGradient(px, py, infR * 0.15, px, py, infR);
        grad.addColorStop(0, 'rgba(251, 146, 60, 0.65)');
        grad.addColorStop(1, 'rgba(239, 68, 68, 0.18)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, infR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Recent grenade landings (last 3 seconds = 192 ticks)
      for (const gl of payload.grenade_landings) {
        const lt = Number(gl.land_tick);
        if (!Number.isFinite(lt) || lt > currentTick || currentTick - lt > 192) continue;
        if (gl.land_X == null || gl.land_Y == null) continue;
        const [px, py] = worldToRadar(Number(gl.land_X), Number(gl.land_Y), overview, calibration);
        const kind = normalizeGrenadeType(gl.grenade_type);
        const fade = Math.max(0.2, 1 - (currentTick - lt) / 192);
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.fillStyle =
          kind === 'flashbang'
            ? '#fde047'
            : kind === 'hegrenade'
              ? '#f87171'
              : kind === 'molotov'
                ? '#fb923c'
                : '#cbd5e1';
        ctx.beginPath();
        ctx.arc(px, py, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#090b10';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      // In-flight grenades
      const inFlight = payload.grenades.filter((g) => Math.abs(Number(g.tick) - currentTick) <= 4);
      for (const g of inFlight) {
        if (g.X == null || g.Y == null) continue;
        const [px, py] = worldToRadar(Number(g.X), Number(g.Y), overview, calibration);
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(px, py, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Player trails (last ~256 ticks = 4s)
    if (layers.trails) {
      for (const [sid, rows] of Object.entries(playerRowsBySid)) {
        const snap = playerSnap[sid];
        if (!snap || snap.is_alive === false || (snap.health ?? 0) <= 0) continue;
        const side = normalizeSide(snap.team_name ?? snap.side);
        const trailRows = rows.filter(
          (r) => r.tick <= currentTick && r.tick >= currentTick - 256 && r.X != null && r.Y != null && (r.health ?? 1) > 0,
        );
        if (trailRows.length < 2) continue;

        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = side === 'ct' ? 'rgba(56, 189, 248, 0.38)' : 'rgba(249, 115, 22, 0.38)';
        ctx.lineWidth = 2.2;
        trailRows.forEach((r, idx) => {
          const [px, py] = worldToRadar(Number(r.X), Number(r.Y), overview, calibration);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      }
    }

    // 4. Planted bomb marker
    const bombEventsSoFar = payload.bomb.filter((b) => b.tick <= currentTick);
    const planted = bombEventsSoFar.find((b) => String(b.event || '').toLowerCase() === 'plant');
    const endedBomb = bombEventsSoFar.find((b) => ['defuse', 'explode'].includes(String(b.event || '').toLowerCase()));
    if (planted && !endedBomb && planted.X != null && planted.Y != null) {
      const [bx, by] = worldToRadar(Number(planted.X), Number(planted.Y), overview, calibration);
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.fillStyle = 'rgba(251, 191, 36, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef3c7';
      ctx.font = 'bold 10px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('C4', bx, by + 3.5);
      ctx.restore();
    }

    // 5. Dead markers from kills so far
    for (const k of payload.kills) {
      if (Number(k.tick) > currentTick) continue;
      if (k.victim_X == null || k.victim_Y == null) continue;
      const [dx, dy] = worldToRadar(Number(k.victim_X), Number(k.victim_Y), overview, calibration);
      const vSide = normalizeSide(k.victim_team_name ?? k.victim_side);
      ctx.save();
      ctx.strokeStyle = vSide === 'ct' ? 'rgba(56, 189, 248, 0.5)' : 'rgba(249, 115, 22, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(dx - 4.5, dy - 4.5);
      ctx.lineTo(dx + 4.5, dy + 4.5);
      ctx.moveTo(dx + 4.5, dy - 4.5);
      ctx.lineTo(dx - 4.5, dy + 4.5);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Alive players with interpolation & view cones
    const blindedNow = new Set<string>();
    for (const ev of payload.flash_blind_events) {
      if (interpTick >= ev.tick && interpTick <= ev.tick + ev.duration_ticks && ev.intensity >= 0.2) {
        blindedNow.add(String(ev.victim_steamid));
      }
    }

    for (const [sid, curr] of Object.entries(playerSnap)) {
      if (curr.X == null || curr.Y == null) continue;
      const hp = Number(curr.health ?? 0);
      const alive = curr.is_alive === false ? false : hp > 0;
      if (!alive) continue;

      const next = playerSnapNext[sid];
      let wx = Number(curr.X);
      let wy = Number(curr.Y);
      let yaw = Number(curr.yaw ?? 0);
      if (next && next.X != null && next.Y != null && (next.health ?? 0) > 0) {
        wx = lerp(wx, Number(next.X), interpAlpha);
        wy = lerp(wy, Number(next.Y), interpAlpha);
        if (next.yaw != null) yaw = lerpAngleDeg(yaw, Number(next.yaw), interpAlpha);
      }

      const [px, py] = worldToRadar(wx, wy, overview, calibration);
      const side = normalizeSide(curr.team_name ?? curr.side) ?? 'ct';
      const primary = side === 'ct' ? '#38bdf8' : '#f97316';
      const isLower = overview.z_cutoff != null && curr.Z != null && Number(curr.Z) < overview.z_cutoff;

      // View cone
      if (layers.viewCones && curr.yaw != null) {
        const rad = (-yaw * Math.PI) / 180;
        const coneLen = 28;
        const halfSpread = 0.42;
        ctx.save();
        ctx.fillStyle = side === 'ct' ? 'rgba(56, 189, 248, 0.14)' : 'rgba(249, 115, 22, 0.14)';
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.arc(px, py, coneLen, rad - halfSpread, rad + halfSpread);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Flash blind halo
      if (blindedNow.has(sid)) {
        ctx.save();
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(px, py, 12.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Player body circle
      ctx.save();
      ctx.fillStyle = primary;
      ctx.strokeStyle = isLower ? '#fde047' : '#090b10';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // HP arc
      const hpRatio = Math.max(0, Math.min(1, hp / 100));
      ctx.strokeStyle = hp > 50 ? '#34d399' : hp > 25 ? '#fbbf24' : '#f43f5e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 9.8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hpRatio);
      ctx.stroke();

      // Bomb carrier inner dot
      if (curr.has_bomb) {
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(px, py, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Name & active weapon tag
      if (layers.names) {
        const label = curr.name || sid.slice(-4);
        ctx.font = '600 10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(9, 11, 16, 0.85)';
        ctx.fillText(label, px + 1, py - 13);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(label, px, py - 14);
        if (curr.active_weapon) {
          ctx.font = '500 8.5px JetBrains Mono, monospace';
          ctx.fillStyle = '#cbd5e1';
          ctx.fillText(shortWeaponName(curr.active_weapon), px, py + 19);
        }
      }
      ctx.restore();
    }

    ctx.restore();
  }, [payload, tickIdx, ticksInRound, interpAlpha, layers, calibration, cam, imgReadyTick, playerRowsBySid, playerSnap, playerSnapNext]);

  // Recent kill feed overlay (up to 4 kills in current round <= currentTick)
  const currentTick = ticksInRound[Math.min(tickIdx, ticksInRound.length - 1)] ?? payload.round.freeze_end;
  const recentKills = payload.kills
    .filter((k) => Number(k.tick) <= currentTick && currentTick - Number(k.tick) <= 640)
    .slice(-4);

  return (
    <div
      ref={containerRef}
      onWheel={(e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        setCam((c) => ({
          ...c,
          zoom: Math.max(0.7, Math.min(4.5, c.zoom * factor)),
        }));
      }}
      onMouseDown={(e) => {
        dragRef.current = {
          active: true,
          startX: e.clientX,
          startY: e.clientY,
          panX: cam.panX,
          panY: cam.panY,
        };
      }}
      onMouseMove={(e) => {
        if (!dragRef.current.active) return;
        setCam((c) => ({
          ...c,
          panX: dragRef.current.panX + (e.clientX - dragRef.current.startX),
          panY: dragRef.current.panY + (e.clientY - dragRef.current.startY),
        }));
      }}
      onMouseUp={() => {
        dragRef.current.active = false;
      }}
      onMouseLeave={() => {
        dragRef.current.active = false;
      }}
      onDoubleClick={() => setCam({ zoom: 1, panX: 0, panY: 0 })}
      className="relative flex-1 min-h-0 bg-[#07090e] overflow-hidden cursor-grab active:cursor-grabbing select-none"
    >
      <canvas ref={canvasRef} className="block w-full h-full" />

      {/* Top-left camera pill */}
      <div className="absolute top-3 left-3 flex items-center gap-1.5">
        <span className="px-2 py-1 rounded-md bg-slate-950/80 border border-slate-800 text-[10px] font-mono text-slate-300">
          {Math.round(cam.zoom * 100)}%
        </span>
        {(cam.zoom !== 1 || cam.panX !== 0 || cam.panY !== 0) && (
          <button
            type="button"
            onClick={() => setCam({ zoom: 1, panX: 0, panY: 0 })}
            className="px-2 py-1 rounded-md bg-slate-950/80 border border-slate-700 text-[10px] text-amber-300 hover:bg-slate-900 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        )}
      </div>

      {/* Top-right CS2-style live kill feed */}
      {recentKills.length > 0 && (
        <div className="absolute top-3 right-3 flex flex-col items-end gap-1 pointer-events-none">
          {recentKills.map((k, idx) => {
            const atkSide = normalizeSide(k.attacker_team_name ?? k.attacker_side);
            const vicSide = normalizeSide(k.victim_team_name ?? k.victim_side);
            return (
              <div
                key={`kf-${k.tick}-${idx}`}
                className="px-2.5 py-1 rounded bg-slate-950/85 border border-slate-800 text-[11px] font-medium flex items-center gap-1.5 shadow-lg"
              >
                <span className={atkSide === 'ct' ? 'text-sky-400' : 'text-orange-400'}>
                  {k.attacker_name || '?'}
                </span>
                <span className="text-[9px] font-mono text-amber-300 bg-slate-900 px-1 rounded">
                  {shortWeaponName(k.weapon)}
                  {k.headshot || k.is_headshot ? ' HS' : ''}
                </span>
                <span className={vicSide === 'ct' ? 'text-sky-400' : 'text-orange-400'}>
                  {k.victim_name || '?'}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Keep unused helper referenced only if needed by future lower-level rendering
export { latestRowAtOrBefore };
