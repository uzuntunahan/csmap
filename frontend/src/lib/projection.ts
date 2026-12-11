import type { MapOverview } from '../types/replay';

export interface ManualCalibration {
  dx: number;
  dy: number;
  scaleMul: number;
}

const DEFAULT_CAL: ManualCalibration = { dx: 0, dy: 0, scaleMul: 1 };

export function loadMapCalibration(mapName: string): ManualCalibration {
  try {
    const raw = localStorage.getItem(`cs2_tactiq_cal_${mapName}`);
    if (!raw) return DEFAULT_CAL;
    const parsed = JSON.parse(raw);
    return {
      dx: Number(parsed?.dx) || 0,
      dy: Number(parsed?.dy) || 0,
      scaleMul: Number(parsed?.scaleMul) > 0 ? Number(parsed.scaleMul) : 1,
    };
  } catch {
    return DEFAULT_CAL;
  }
}

export function saveMapCalibration(mapName: string, cal: ManualCalibration): void {
  try {
    localStorage.setItem(`cs2_tactiq_cal_${mapName}`, JSON.stringify(cal));
  } catch {
    // ignore storage errors
  }
}

export function worldToRadar(
  x: number,
  y: number,
  overview: MapOverview,
  cal: ManualCalibration = DEFAULT_CAL,
): [number, number] {
  const effectiveScale = overview.scale * (cal.scaleMul || 1);
  const px = (x - overview.pos_x) / effectiveScale + cal.dx;
  const py = (overview.pos_y - y) / effectiveScale + cal.dy;
  return [px, py];
}

export function worldRadiusToRadar(
  radiusWorld: number,
  overview: MapOverview,
  cal: ManualCalibration = DEFAULT_CAL,
): number {
  const effectiveScale = overview.scale * (cal.scaleMul || 1);
  return radiusWorld / effectiveScale;
}

export function normalizeSide(value?: string | null): 'ct' | 't' | null {
  const s = String(value || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'ct' || s.includes('counter')) return 'ct';
  if (s === 't' || s.includes('terrorist')) return 't';
  return null;
}

export function normalizeGrenadeType(value?: string | null): 'smoke' | 'flashbang' | 'hegrenade' | 'molotov' | 'decoy' | 'other' {
  const s = String(value || '').toLowerCase().replace('weapon_', '');
  if (s.includes('smoke')) return 'smoke';
  if (s.includes('flash')) return 'flashbang';
  if (s.includes('he') || s.includes('frag')) return 'hegrenade';
  if (s.includes('molotov') || s.includes('inc')) return 'molotov';
  if (s.includes('decoy')) return 'decoy';
  return 'other';
}

export function shortWeaponName(weapon?: string | null): string {
  if (!weapon) return '-';
  return String(weapon)
    .replace(/^weapon_/i, '')
    .replace('m4a1_silencer', 'M4A1-S')
    .replace('usp_silencer', 'USP-S')
    .toUpperCase();
}
