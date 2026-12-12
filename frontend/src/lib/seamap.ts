// 바다 칸(0.5°)과 관측소마다 오늘 출조 지수를 계산한다.
// 수온·파고는 /api/sea-grid(3시간 캐시), 바람은 /api/wind-grid(1시간 캐시)를 보간해서 쓴다.
// 시즌·물때는 해역 전체에 같게 들어가고, 칸마다 다른 건 수온·파고·바람이다.

import type { Conditions, Region, Station, WindGrid } from './api';
import { assess, type Assessment } from './fishing';
import { getLunarInfo } from './lunar';
import { alertText, pointAlerts, stationAlerts, type ZoneInfo } from './warnings';

export interface SeaGrid {
  lat0: number;
  lon0: number;
  step: number;
  nlat: number;
  nlon: number;
  sst: (number | null)[];
  wave: (number | null)[];
  time: string;
}

export async function fetchSeaGrid(): Promise<SeaGrid> {
  const res = await fetch('/api/sea-grid');
  if (!res.ok) throw new Error(`sea-grid: ${res.status}`);
  return res.json();
}

/** 바람 격자에서 (lat, lon)의 풍속(m/s). 격자 밖이면 null */
function windSpeedAt(g: WindGrid, lat: number, lon: number): number | null {
  const fy = (lat - g.lat0) / g.step;
  const fx = (lon - g.lon0) / g.step;
  if (fy < 0 || fx < 0 || fy > g.nlat - 1 || fx > g.nlon - 1) return null;
  const i = Math.min(Math.floor(fy), g.nlat - 2);
  const j = Math.min(Math.floor(fx), g.nlon - 2);
  const ty = fy - i;
  const tx = fx - j;
  const at = (ii: number, jj: number) => g.speed[ii * g.nlon + jj];
  return (at(i, j) * (1 - tx) + at(i, j + 1) * tx) * (1 - ty) + (at(i + 1, j) * (1 - tx) + at(i + 1, j + 1) * tx) * ty;
}

/** 관측소 목록과 같은 해역 구분 (위·경도 기준) */
export function regionOf(lat: number, lon: number): Region {
  if (lat < 33.5) return '제주';
  if (lon >= 129 && lat >= 35) return '동해';
  if (lon < 127) return '서해';
  return '남해';
}

function conditionsAt(sea: SeaGrid, wind: WindGrid | null, k: number, lat: number, lon: number): Conditions {
  const ms = wind ? windSpeedAt(wind, lat, lon) : null;
  return {
    temperature: null,
    humidity: null,
    weather_code: null,
    weather_label: '',
    weather_emoji: '',
    wind_speed: ms != null ? ms * 3.6 : null, // Conditions는 km/h
    wind_direction: null,
    wind_label: '',
    sea_temperature: sea.sst[k],
    wave_height: sea.wave[k],
    wave_period: null,
    wave_direction: null,
    time: sea.time,
    source: 'live'
  };
}

function assessAt(sea: SeaGrid, wind: WindGrid | null, k: number, lat: number, lon: number, speciesId: string, today: Date, region: Region, alerts: ZoneInfo[]): Assessment {
  return assess({
    speciesId,
    month: today.getMonth() + 1,
    region,
    tier: getLunarInfo(today, region).tier,
    conditions: conditionsAt(sea, wind, k, lat, lon),
    alerts: alerts.map(alertText),
    date: today
  });
}

/** 특보 구역만 칠할 때 (어종 "전체"): 특보가 걸린 바다 칸만 주의, 나머지는 칠하지 않음 */
export function warnCells(sea: SeaGrid, zones: ZoneInfo[], stations: Station[]): (Assessment | null)[] {
  const out: (Assessment | null)[] = [];
  for (let i = 0; i < sea.nlat; i++) {
    for (let j = 0; j < sea.nlon; j++) {
      const k = i * sea.nlon + j;
      const lat = sea.lat0 + i * sea.step;
      const lon = sea.lon0 + j * sea.step;
      const hit = sea.sst[k] != null && pointAlerts(zones, stations, lat, lon).length > 0;
      out.push(hit ? { grade: 'danger', score: -99, reasons: [] } : null);
    }
  }
  return out;
}

/** 칸마다 출조 지수 (육지 칸은 null). 순서는 SeaGrid와 같다 */
export function gradeCells(sea: SeaGrid, wind: WindGrid | null, speciesId: string, zones: ZoneInfo[] = [], stations: Station[] = [], today = new Date()): (Assessment | null)[] {
  const out: (Assessment | null)[] = [];
  for (let i = 0; i < sea.nlat; i++) {
    for (let j = 0; j < sea.nlon; j++) {
      const k = i * sea.nlon + j;
      if (sea.sst[k] == null) {
        out.push(null);
        continue;
      }
      const lat = sea.lat0 + i * sea.step;
      const lon = sea.lon0 + j * sea.step;
      out.push(assessAt(sea, wind, k, lat, lon, speciesId, today, regionOf(lat, lon), pointAlerts(zones, stations, lat, lon)));
    }
  }
  return out;
}

/** 관측소에서 가장 가까운 바다 칸 번호 (관측소 칸이 육지면 이웃 칸 중 가장 가까운 바다) */
function nearestSeaCell(sea: SeaGrid, lat: number, lon: number): number | null {
  const ci = Math.round((lat - sea.lat0) / sea.step);
  const cj = Math.round((lon - sea.lon0) / sea.step);
  let best: number | null = null;
  let bestD = Infinity;
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      const i = ci + di;
      const j = cj + dj;
      if (i < 0 || j < 0 || i >= sea.nlat || j >= sea.nlon) continue;
      const k = i * sea.nlon + j;
      if (sea.sst[k] == null) continue;
      const d = (sea.lat0 + i * sea.step - lat) ** 2 + (sea.lon0 + j * sea.step - lon) ** 2;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
  }
  return best;
}

/** 관측소마다 오늘 출조 지수 (가까운 바다 칸 값 사용). 바다 칸을 못 찾으면 빠진다 */
export function gradeStations(sea: SeaGrid, wind: WindGrid | null, stations: Station[], speciesId: string, zones: ZoneInfo[] = [], today = new Date()): Record<string, Assessment> {
  const out: Record<string, Assessment> = {};
  for (const s of stations) {
    const k = nearestSeaCell(sea, s.lat, s.lon);
    if (k == null) continue;
    out[s.code] = assessAt(sea, wind, k, s.lat, s.lon, speciesId, today, s.region, stationAlerts(zones, s.code));
  }
  return out;
}
