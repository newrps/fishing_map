// 출조 지수: 어종별로 "낚시하기 좋은 조건"을 경험 기준으로 점수화한다.
//
// 기준은 낚시 잡지·선상낚시 안내·낚시인 경험담에서 공통으로 쓰는 대략적인 범위이며
// 과학적으로 검증된 예측이 아니다. 화면에도 "참고용"으로만 보여 준다.
// 안전(바람 10m/s, 파고 2m 이상)은 어종과 상관없이 가장 먼저 적용한다.

import { writable } from 'svelte/store';
import type { Conditions, Region, TideEvent } from './api';
import type { Tier } from './lunar';
import { ko, type Tr } from './i18n';

/** 조류: strong=사리 쪽, weak=조금 쪽, medium=중간 물때, any=영향 적음 */
type TidePref = 'strong' | 'medium' | 'weak' | 'any';
/** 시간대: dawnDusk=해 뜰·질 무렵, morning=아침, day=낮, night=밤, lowlight=해 뜰·질 무렵+밤 */
type TimePref = 'dawnDusk' | 'morning' | 'day' | 'night' | 'lowlight';
/** 물 상태: rough=약간 파도·흐린 물색, clear=맑고 잔잔, calm=잔잔, null=영향 적음 */
type WaterPref = 'rough' | 'clear' | 'calm' | null;

export interface Species {
  id: string;
  name: string;
  /** 제철 달 */
  peak: number[];
  /** 시즌 앞뒤 달 (그 밖은 비시즌) */
  shoulder: number[];
  /** 선호 수온 (°C) */
  sst: [number, number];
  tide: TidePref;
  time: TimePref;
  /** 들물을 특히 좋아함 */
  flood: boolean;
  water: WaterPref;
  regions: Region[];
}

export const ALL_ID = 'all';

// ── 금어기·금지체장 (법적 기준) ──────────────────────────────────────
// 출처: 수산자원관리법 시행령 [별표 1] 포획·채취 금지 기간·구역(2026. 6. 23. 개정),
//       [별표 2] 포획·채취 금지 체장(2024. 6. 4. 개정), 시행 2026. 7. 1. — 법제처 원문에서 옮김.
// 시행령이 바뀌면 이 표를 다시 맞춘다. 시·도 고시로 따로 정한 기간이 있을 수 있어 화면에 원문 링크를 둔다.
export const LAW_SOURCE = '수산자원관리법 시행령 별표 1·2 (2026. 7. 1. 시행)';
export const LAW_URL = 'https://www.law.go.kr/법령/수산자원관리법시행령';

export interface Closed {
  /** [월, 일] — 이 기간(양 끝 포함)이 금어기. exact=false면 기간이 고시로 정해져 날짜로 막지 않고 안내만 */
  from: [number, number];
  to: [number, number];
  exact: boolean;
  text: string;
}
export interface Rule {
  closed?: Closed;
  /** 금지체장 안내 ("25cm 이하 방류") */
  size?: string;
}

export const RULES: Record<string, Rule> = {
  gamseongdom: { closed: { from: [5, 1], to: [5, 31], exact: true, text: '5.1~5.31' }, size: '25cm 이하' },
  chamdom: { size: '24cm 이하' },
  bengedom: {},
  ureok: { size: '23cm 이하 (조피볼락)' },
  bollak: { size: '15cm 이하' },
  nongeo: { size: '30cm 이하' },
  gwangeo: { size: '35cm 이하 (넙치)' },
  gabojingeo: {},
  jjukkumi: { closed: { from: [5, 11], to: [8, 31], exact: true, text: '5.11~8.31' } },
  munuiojingeo: {},
  galchi: {
    closed: { from: [7, 1], to: [7, 31], exact: true, text: '7.1~7.31 (북위 33도 이북, 근해채낚기·연안복합어업 제외)' },
    size: '항문장 18cm 이하'
  },
  godeungeo: {
    closed: { from: [4, 1], to: [6, 30], exact: false, text: '4~6월 중 1개월 (해양수산부 고시 기간)' },
    size: '21cm 이하'
  },
  jwinoraemi: {
    closed: { from: [11, 1], to: [12, 31], exact: true, text: '11.1~12.31 (백령도 주변 일부 해역 11.15~12.14)' },
    size: '20cm 이하'
  },
  bangeo: { size: '30cm 이하' }
};

/** 그날이 확정된 금어기 안이면 그 규정 */
export function closedOn(speciesIdValue: string, date: Date): Closed | null {
  const c = RULES[speciesIdValue]?.closed;
  if (!c || !c.exact) return null;
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  const from = c.from[0] * 100 + c.from[1];
  const to = c.to[0] * 100 + c.to[1];
  return (from <= to ? md >= from && md <= to : md >= from || md <= to) ? c : null;
}

export const SPECIES: Species[] = [
  { id: 'gamseongdom', name: '감성돔', peak: [10, 11, 12], shoulder: [1, 3, 4, 9], sst: [12, 18], tide: 'medium', time: 'dawnDusk', flood: true, water: 'rough', regions: ['서해', '남해'] },
  { id: 'chamdom', name: '참돔', peak: [4, 5, 6, 10, 11], shoulder: [3, 7, 9, 12], sst: [15, 22], tide: 'strong', time: 'morning', flood: false, water: null, regions: ['남해', '서해', '제주'] },
  { id: 'bengedom', name: '벵에돔', peak: [7, 8, 9, 10, 11], shoulder: [6, 12], sst: [16, 22], tide: 'medium', time: 'day', flood: false, water: 'rough', regions: ['제주', '남해', '동해'] },
  { id: 'ureok', name: '우럭', peak: [4, 5, 10, 11], shoulder: [1, 2, 3, 6, 7, 8, 9, 12], sst: [10, 18], tide: 'weak', time: 'day', flood: false, water: null, regions: ['서해'] },
  { id: 'bollak', name: '볼락', peak: [11, 12, 1, 2, 3, 4], shoulder: [5, 10], sst: [10, 16], tide: 'medium', time: 'night', flood: true, water: 'calm', regions: ['남해'] },
  { id: 'nongeo', name: '농어', peak: [6, 7, 8, 9, 10], shoulder: [5, 11], sst: [15, 25], tide: 'strong', time: 'lowlight', flood: false, water: 'rough', regions: ['서해', '남해'] },
  { id: 'gwangeo', name: '광어', peak: [4, 5, 6, 9, 10, 11], shoulder: [3, 7, 8, 12], sst: [13, 20], tide: 'medium', time: 'day', flood: false, water: 'clear', regions: ['서해'] },
  { id: 'gabojingeo', name: '갑오징어', peak: [4, 5, 6, 9, 10, 11], shoulder: [3, 7, 8], sst: [13, 20], tide: 'weak', time: 'day', flood: false, water: 'clear', regions: ['서해'] },
  { id: 'jjukkumi', name: '주꾸미', peak: [9, 10, 11], shoulder: [4, 12], sst: [15, 22], tide: 'weak', time: 'day', flood: false, water: 'clear', regions: ['서해'] },
  { id: 'munuiojingeo', name: '무늬오징어', peak: [9, 10, 11], shoulder: [4, 5, 6, 8, 12], sst: [16, 24], tide: 'medium', time: 'lowlight', flood: false, water: 'clear', regions: ['남해', '제주', '동해'] },
  { id: 'galchi', name: '갈치', peak: [8, 9, 10, 11], shoulder: [6, 12], sst: [18, 25], tide: 'medium', time: 'night', flood: false, water: null, regions: ['남해', '제주'] },
  { id: 'godeungeo', name: '고등어', peak: [7, 8, 9, 10], shoulder: [6, 11], sst: [15, 22], tide: 'any', time: 'dawnDusk', flood: false, water: null, regions: ['남해', '동해'] },
  { id: 'jwinoraemi', name: '쥐노래미', peak: [1, 2, 3], shoulder: [4, 10], sst: [8, 15], tide: 'any', time: 'day', flood: false, water: null, regions: ['서해', '동해'] },
  { id: 'bangeo', name: '방어', peak: [11, 12, 1, 2], shoulder: [3, 10], sst: [14, 20], tide: 'strong', time: 'morning', flood: false, water: null, regions: ['제주', '동해'] }
];

export function findSpecies(id: string): Species | null {
  return SPECIES.find((s) => s.id === id) ?? null;
}

// ── 선택한 어종 (이 브라우저에서 기억) ──────────────────────────────
const KEY = 'fishing-map:species';
function initial(): string {
  try {
    const v = localStorage.getItem(KEY);
    if (v && (v === ALL_ID || findSpecies(v))) return v;
  } catch {
    // SSR 또는 저장소를 못 쓰는 브라우저
  }
  return ALL_ID;
}
export const speciesId = writable<string>(typeof window === 'undefined' ? ALL_ID : initial());
speciesId.subscribe((v) => {
  try {
    if (typeof window !== 'undefined') localStorage.setItem(KEY, v);
  } catch {
    // 기억만 못 할 뿐
  }
});

// ── 출조 지수 ──────────────────────────────────────────────────
export type Grade = 'good' | 'fair' | 'poor' | 'danger';
export type Tone = 'good' | 'bad' | 'neutral';
export interface Reason {
  text: string;
  tone: Tone;
}
export interface Assessment {
  grade: Grade;
  /** 금어기라 포획 금지 */
  closed?: Closed | null;
  /** 순위 매기기용 점수 (높을수록 좋음) */
  score: number;
  reasons: Reason[];
}

export const GRADE_LABEL: Record<Grade, string> = {
  good: '좋음',
  fair: '보통',
  poor: '별로',
  danger: '출조 주의'
};

/** 안전 기준: 이 이상이면 어종과 상관없이 "출조 주의" */
export const DANGER_WIND_MS = 10;
export const DANGER_WAVE_M = 2;

const TIER_NAME: Record<Tier, string> = {
  sari: '사리',
  shoulder: '어깨 물때',
  normal: '중간 물때',
  jogeum: '조금',
  mushi: '무시'
};

function tideScore(pref: TidePref, tier: Tier, tr: Tr): [number, string] {
  const name = tr(TIER_NAME[tier]);
  const weakSide = tier === 'jogeum' || tier === 'mushi';
  switch (pref) {
    case 'strong':
      if (tier === 'sari' || tier === 'shoulder') return [1, tr('{name} · 조류가 잘 감', { name })];
      if (weakSide) return [-1, tr('{name} · 조류가 약함', { name })];
      return [0, name];
    case 'weak':
      if (weakSide) return [1, tr('{name} · 조류가 약해 바닥 공략 좋음', { name })];
      if (tier === 'sari' || tier === 'shoulder') return [-1, tr('{name} · 조류가 셈', { name })];
      return [0, name];
    case 'medium':
      if (tier === 'normal' || tier === 'shoulder') return [1, tr('{name} · 조류가 적당함', { name })];
      if (weakSide) return [-1, tr('{name} · 조류가 약함', { name })];
      return [0, tr('{name} · 조류가 셈', { name })];
    case 'any':
      return [0, tr('{name} · 물때 영향 적음', { name })];
  }
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * 하루(또는 지금)의 출조 지수.
 * month: 1~12, tier: 그날 물때 구분, region: 관측소 해역(바다 지점이면 가장 가까운 관측소 해역)
 */
export function assess(opts: {
  speciesId: string;
  month: number;
  region: Region | null;
  tier: Tier | null;
  conditions: Conditions | null;
  /** 지금 발효 중인 기상특보 ("풍랑주의보 · 동해중부안쪽먼바다"). 있으면 무조건 출조 주의 */
  alerts?: string[];
  /** 그날 날짜 (금어기 확인용). 없으면 금어기를 보지 않는다 */
  date?: Date;
  /** 이유 문장 번역 (기본 한국어) */
  tr?: Tr;
}): Assessment {
  const tr = opts.tr ?? ko;
  const sp = findSpecies(opts.speciesId);
  const c = opts.conditions;
  const reasons: Reason[] = [];
  let score = 0;
  let danger = false;
  const add = (pts: number, text: string) => {
    score += pts;
    reasons.push({ text, tone: pts > 0 ? 'good' : pts < 0 ? 'bad' : 'neutral' });
  };

  // 0. 금어기 (법적 기준이라 다른 조건과 상관없이 맨 앞)
  const closed = sp && opts.date ? closedOn(sp.id, opts.date) : null;
  if (closed) {
    danger = true;
    reasons.push({ text: tr('금어기 {period} · 포획 금지', { period: tr(closed.text) }), tone: 'bad' });
  }

  // 0. 기상특보
  for (const a of opts.alerts ?? []) {
    danger = true;
    reasons.push({ text: tr('{alert} 발효 중', { alert: a }), tone: 'bad' });
  }

  // 1. 안전
  // 날짜를 고른 경우엔 낮(05~19시) 최댓값으로 판단한다 (안전 쪽으로 보수적으로)
  const windKmh = c?.wind_speed_max ?? c?.wind_speed ?? null;
  const waveRaw = c?.wave_height_max ?? c?.wave_height ?? null;
  const usesMax = c?.wind_speed_max != null || c?.wave_height_max != null;
  const pre = usesMax ? tr('낮 최대 ') : '';
  const windMs = windKmh != null ? r1(windKmh / 3.6) : null;
  const wave = waveRaw != null ? r1(waveRaw) : null;
  if (windMs != null && windMs >= DANGER_WIND_MS) {
    danger = true;
    reasons.push({ text: pre + tr('바람 {v}m/s · 위험', { v: windMs }), tone: 'bad' });
  }
  if (wave != null && wave >= DANGER_WAVE_M) {
    danger = true;
    reasons.push({ text: pre + tr('파고 {v}m · 갯바위·배 위험', { v: wave }), tone: 'bad' });
  }

  // 2. 시즌
  if (sp) {
    if (sp.peak.includes(opts.month)) add(2, tr('{m}월 제철', { m: opts.month }));
    else if (sp.shoulder.includes(opts.month)) add(0, tr('{m}월 시즌 앞뒤', { m: opts.month }));
    else add(-2, tr('{m}월 비시즌', { m: opts.month }));
  }

  // 3. 수온
  const sst = c?.sea_temperature;
  if (sp && sst != null) {
    const [lo, hi] = sp.sst;
    const t = r1(sst);
    if (t >= lo && t <= hi) add(2, tr('수온 {t}° 적정 ({lo}~{hi}°)', { t, lo, hi }));
    else if (t >= lo - 2 && t <= hi + 2) add(0, tr(t < lo ? '수온 {t}° 약간 낮음 (적정 {lo}~{hi}°)' : '수온 {t}° 약간 높음 (적정 {lo}~{hi}°)', { t, lo, hi }));
    else add(-2, tr(t < lo ? '수온 {t}° 낮음 (적정 {lo}~{hi}°)' : '수온 {t}° 높음 (적정 {lo}~{hi}°)', { t, lo, hi }));
  }

  // 4. 물때
  if (opts.tier) {
    const [pts, text] = tideScore(sp?.tide ?? 'medium', opts.tier, tr);
    add(pts, text);
  }

  // 5. 바람
  if (windMs != null && !danger) {
    if (windMs < 4) add(1, pre + tr('바람 {v}m/s 약함', { v: windMs }));
    else if (windMs >= 8) add(-1, pre + tr('바람 {v}m/s 강함', { v: windMs }));
  }

  // 6. 파도·물 상태
  if (wave != null && wave < DANGER_WAVE_M) {
    switch (sp?.water ?? null) {
      case 'rough':
        if (wave >= 0.5 && wave <= 1.5) add(1, pre + tr('파고 {v}m · 적당한 파도로 물색 흐림', { v: wave }));
        else if (wave < 0.3) add(0, pre + tr('파고 {v}m · 너무 잔잔함', { v: wave }));
        break;
      case 'clear':
        if (wave < 0.8) add(1, pre + tr('파고 {v}m · 잔잔해 물이 맑을 때', { v: wave }));
        else if (wave >= 1.2) add(-1, pre + tr('파고 {v}m · 물색이 흐려짐', { v: wave }));
        break;
      case 'calm':
        if (wave < 0.5) add(1, pre + tr('파고 {v}m · 잔잔함', { v: wave }));
        else if (wave >= 1) add(-1, pre + tr('파고 {v}m · 일렁임', { v: wave }));
        break;
      default:
        if (wave >= 1.5) add(-1, pre + tr('파고 {v}m · 높음', { v: wave }));
    }
  }

  // 7. 주 해역
  if (sp && opts.region && !sp.regions.includes(opts.region)) {
    add(-1, tr('주 해역 아님 (주로 {regions})', { regions: sp.regions.map((r) => tr(r)).join('·') }));
  }

  let grade: Grade;
  if (danger) grade = 'danger';
  // 어종: 제철(+2)·적정 수온(+2)·물때(+1)에 날씨(바람 약함 또는 맞는 물 상태 +1)까지 맞아야 좋음.
  // 날씨를 모르는 먼 날짜는 좋음이 될 수 없다
  else if (sp) grade = score >= 6 ? 'good' : score >= 1 ? 'fair' : 'poor';
  else grade = score >= 2 ? 'good' : score >= 0 ? 'fair' : 'poor';
  return { grade, closed, score: danger ? -99 : score, reasons };
}

// ── 입질 시간대 ────────────────────────────────────────────────
/** 만조·간조 전후 이 시간(분)은 물이 거의 멈춘 정조로 본다 */
const SLACK_MIN = 45;
const HALF_CYCLE = 372; // 반일주조 반 주기 ≈ 6시간 12분
const DAY = 1440;

export type Ext = { t: number; level: number; kind: string };

function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** 시간순 극값 + 하루 양 끝을 덮는 가상 극값 (첫/마지막에서 반 주기 떨어진 반대 극값) */
export function tideExtremes(events: TideEvent[]): Ext[] {
  const xs: Ext[] = events
    .filter((e) => e.kind === 'high' || e.kind === 'low')
    .map((e) => ({ t: toMin(e.time), level: e.level_cm, kind: e.kind }))
    .sort((a, b) => a.t - b.t);
  if (xs.length < 2) return xs;
  const first = xs[0];
  const last = xs[xs.length - 1];
  return [
    { t: first.t - HALF_CYCLE, level: xs[1].level, kind: xs[1].kind },
    ...xs,
    { t: last.t + HALF_CYCLE, level: xs[xs.length - 2].level, kind: xs[xs.length - 2].kind }
  ];
}

type Span = [number, number];

function intersect(a: Span[], b: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a0, a1] of a)
    for (const [b0, b1] of b) {
      const s = Math.max(a0, b0);
      const e = Math.min(a1, b1);
      if (e - s >= 20) out.push([s, e]); // 20분 미만 조각은 버린다
    }
  return out.sort((x, y) => x[0] - y[0]);
}

function timeSpans(pref: TimePref, rise: number, set: number): Span[] {
  const dawn: Span = [rise - 60, rise + 120];
  const dusk: Span = [set - 120, set + 60];
  const night: Span[] = [[0, rise - 30], [set + 30, DAY]];
  switch (pref) {
    case 'dawnDusk': return [dawn, dusk];
    case 'morning': return [[rise - 60, 11 * 60]];
    case 'day': return [[rise + 60, set - 60]];
    case 'night': return night;
    case 'lowlight': return [[0, rise + 120], [set - 120, DAY]];
  }
}

export interface BiteWindows {
  spans: Span[];
  /** 무엇을 기준으로 골랐는지 (화면 설명용) */
  basis: string;
}

/**
 * 입질 시간대: 물이 움직이는 시간(정조 전후 45분 제외, 들물을 좋아하는 어종은 들물만)과
 * 어종이 좋아하는 시간대가 겹치는 구간. 어종 "전체"는 해 뜰·질 무렵 기준.
 */
export function biteWindows(
  events: TideEvent[],
  speciesIdValue: string,
  sun: { rise: number; set: number } | null,
  tr: Tr = ko
): BiteWindows {
  const sp = findSpecies(speciesIdValue);
  const exts = tideExtremes(events);
  const flood = sp?.flood ?? false;
  const moving: Span[] = [];
  for (let i = 0; i < exts.length - 1; i++) {
    const a = exts[i];
    const b = exts[i + 1];
    if (flood && b.kind !== 'high') continue;
    const s = Math.max(0, a.t + SLACK_MIN);
    const e = Math.min(DAY, b.t - SLACK_MIN);
    if (e > s) moving.push([s, e]);
  }
  const pref: TimePref = sp?.time ?? 'dawnDusk';
  const label: Record<TimePref, string> = {
    dawnDusk: '해 뜰·질 무렵',
    morning: '아침',
    day: '낮',
    night: '밤',
    lowlight: '해 뜰·질 무렵과 밤'
  };
  const tideLabel = tr(flood ? '들물' : '물이 움직이는 때');
  if (!sun) return { spans: moving, basis: tideLabel };
  return {
    spans: intersect(moving, timeSpans(pref, sun.rise, sun.set)),
    basis: `${tr(label[pref])} + ${tideLabel}`
  };
}

/** 그날 제철인 어종이 먼저 오도록 정렬 (금어기인 어종은 제철에서 뺀다) */
export function speciesByMonth(date: Date): { inSeason: Species[]; others: Species[] } {
  const month = date.getMonth() + 1;
  const ok = (s: Species) => s.peak.includes(month) && !closedOn(s.id, date);
  return { inSeason: SPECIES.filter(ok), others: SPECIES.filter((s) => !ok(s)) };
}

export const GRADE_COLOR: Record<Grade, string> = {
  good: '#2E7D32',
  fair: '#F9A825',
  poor: '#90A4AE',
  danger: '#C62828'
};
