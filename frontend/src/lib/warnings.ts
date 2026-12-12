// 기상특보(바다)를 관측소·바다 칸·지도 지점에 대응시킨다.
//
// 기상청은 특보구역 경계(모양)를 쉽게 받을 수 있는 형태로 주지 않아서, 구역 이름을 넓은 해역
// (서해중부·서해남부·남해서부·남해동부·동해중부·동해남부·제주도·울릉도독도)으로 묶고
// 앞바다(해안 가까이)/먼바다로만 나눈다. 경계에 걸친 관측소는 양쪽 해역을 모두 보고,
// 섬 관측소는 먼바다 특보도 적용한다. 놓치는 것보다 넓게 경고하는 쪽으로 잡았다.

import { writable } from 'svelte/store';
import type { Station } from './api';
import { LAND, isLandPx } from './landmask';

export interface WarningItem {
  kind: string;
  zones: string[];
}
export interface WarningsResponse {
  issued: string;
  effective: string;
  warnings: WarningItem[];
  note: string;
}

export async function fetchWarnings(): Promise<WarningsResponse> {
  const res = await fetch('/api/warnings');
  if (!res.ok) throw new Error(`warnings: ${res.status}`);
  return res.json();
}

type Key = '서해중부' | '서해남부' | '남해서부' | '남해동부' | '동해중부' | '동해남부' | '제주도' | '울릉도독도';

const BROAD: Key[] = ['서해중부', '서해남부', '남해서부', '남해동부', '동해중부', '동해남부', '제주도'];
// 세부 앞바다 구역 이름(도·시 단위) → 넓은 해역
const COAST: [string, Key][] = [
  ['서해5도', '서해중부'],
  ['인천', '서해중부'],
  ['경기', '서해중부'],
  ['충남', '서해중부'],
  ['전북', '서해남부'],
  ['전남북부서해', '서해남부'],
  ['전남중부서해', '서해남부'],
  ['전남남부서해', '서해남부'],
  ['전남서부남해', '남해서부'],
  ['전남동부남해', '남해서부'],
  ['경남', '남해동부'],
  ['거제', '남해동부'],
  ['부산', '남해동부'],
  ['울산', '동해남부'],
  ['경북', '동해남부'],
  ['강원', '동해중부'],
  ['울릉', '울릉도독도'],
  ['독도', '울릉도독도'],
  ['제주', '제주도']
];

/** 지금 발효 중인 바다 특보 구역 (페이지가 채우고 팝업들이 읽는다) */
export const alertZones = writable<ZoneInfo[]>([]);

/** 바다 특보에 쓰는 종류 (한파·건조 같은 육상 특보는 뺀다) */
const MARINE_KINDS = ['풍랑', '강풍', '폭풍해일', '태풍'];

export interface ZoneInfo {
  name: string;
  kind: string;
  key: Key | null; // 넓은 해역을 못 찾으면 null (목록에만 보인다)
  far: boolean; // 먼바다 구역
}

function isMarineZone(name: string): boolean {
  return name.includes('바다') || /서해5도|울릉|독도/.test(name);
}

export function zoneInfo(name: string, kind: string): ZoneInfo | null {
  if (!isMarineZone(name) || !MARINE_KINDS.some((k) => kind.includes(k))) return null;
  const far = name.includes('먼바다');
  const broad = BROAD.find((b) => name.startsWith(b));
  if (broad) return { name, kind, key: broad, far };
  const coast = COAST.find(([k]) => name.includes(k));
  return { name, kind, key: coast ? coast[1] : null, far };
}

/** 지금 발효 중인 바다 특보 구역들 */
export function marineZones(w: WarningsResponse | null): ZoneInfo[] {
  if (!w) return [];
  return w.warnings.flatMap((it) => it.zones.map((z) => zoneInfo(z, it.kind)).filter((z): z is ZoneInfo => z != null));
}

// 관측소 → 해역. 두 번째 이후는 경계에 걸쳐 함께 보는 해역, island=먼바다 특보도 적용
const STATION_ZONES: Record<string, { keys: Key[]; island?: boolean }> = {
  DT_0059: { keys: ['서해중부'], island: true }, // 백령도
  DT_0036: { keys: ['서해중부'], island: true }, // 대청도
  DT_0060: { keys: ['서해중부'], island: true }, // 연평도
  DT_0064: { keys: ['서해중부'] }, // 교동대교
  DT_0032: { keys: ['서해중부'] }, // 강화대교
  DT_0058: { keys: ['서해중부'] }, // 경인항
  DT_0044: { keys: ['서해중부'] }, // 영종대교
  DT_0001: { keys: ['서해중부'] }, // 인천
  DT_0093: { keys: ['서해중부'] }, // 소무의도
  DT_0052: { keys: ['서해중부'] }, // 인천송도
  DT_0043: { keys: ['서해중부'] }, // 영흥도
  DT_0065: { keys: ['서해중부'], island: true }, // 덕적도
  DT_0038: { keys: ['서해중부'], island: true }, // 굴업도
  DT_0008: { keys: ['서해중부'] }, // 안산
  DT_0017: { keys: ['서해중부'] }, // 대산
  DT_0002: { keys: ['서해중부'] }, // 평택
  DT_0050: { keys: ['서해중부'] }, // 태안
  DT_0067: { keys: ['서해중부'] }, // 안흥
  DT_0025: { keys: ['서해중부'] }, // 보령
  DT_0051: { keys: ['서해중부'] }, // 서천마량
  DT_0024: { keys: ['서해중부', '서해남부'] }, // 장항 (금강 하구, 군산과 마주 봄)
  DT_0037: { keys: ['서해남부', '서해중부'], island: true }, // 어청도
  DT_0018: { keys: ['서해남부', '서해중부'] }, // 군산
  DT_0068: { keys: ['서해남부'], island: true }, // 위도
  DT_0003: { keys: ['서해남부'] }, // 영광
  DT_0066: { keys: ['서해남부'] }, // 향화도
  DT_0007: { keys: ['서해남부'] }, // 목포
  DT_0035: { keys: ['서해남부'], island: true }, // 흑산도
  DT_0028: { keys: ['서해남부', '남해서부'] }, // 진도
  DT_0094: { keys: ['서해남부', '남해서부'], island: true }, // 서거차도
  DT_0041: { keys: ['서해남부', '남해서부'], island: true }, // 복사초
  DT_0027: { keys: ['남해서부', '서해남부'] }, // 완도
  DT_0092: { keys: ['남해서부'] }, // 여호항
  DT_0026: { keys: ['남해서부'] }, // 고흥발포
  DT_0031: { keys: ['남해서부'], island: true }, // 거문도
  DT_0016: { keys: ['남해서부'] }, // 여수
  DT_0049: { keys: ['남해서부', '남해동부'] }, // 광양
  DT_0061: { keys: ['남해동부', '남해서부'] }, // 삼천포
  DT_0014: { keys: ['남해동부'] }, // 통영
  DT_0042: { keys: ['남해동부'] }, // 교본초
  DT_0029: { keys: ['남해동부'] }, // 거제도
  DT_0062: { keys: ['남해동부'] }, // 마산
  DT_0054: { keys: ['남해동부'] }, // 진해
  DT_0056: { keys: ['남해동부'] }, // 부산항신항
  DT_0063: { keys: ['남해동부'] }, // 가덕도
  DT_0005: { keys: ['남해동부', '동해남부'] }, // 부산
  DT_0020: { keys: ['동해남부', '남해동부'] }, // 울산
  DT_0091: { keys: ['동해남부'] }, // 포항
  DT_0011: { keys: ['동해남부', '동해중부'] }, // 후포
  DT_0039: { keys: ['동해남부'], island: true }, // 왕돌초
  DT_0048: { keys: ['동해중부'] }, // 속초등표
  DT_0012: { keys: ['동해중부'] }, // 속초
  DT_0006: { keys: ['동해중부'] }, // 묵호
  DT_0057: { keys: ['동해중부'] }, // 동해항
  DT_0013: { keys: ['동해중부', '울릉도독도'], island: true }, // 울릉도
  DT_0046: { keys: ['동해중부', '울릉도독도'], island: true }, // 쌍정초
  DT_0040: { keys: ['동해중부', '울릉도독도'], island: true }, // 독도
  DT_0004: { keys: ['제주도'] }, // 제주
  DT_0022: { keys: ['제주도'] }, // 성산포
  DT_0010: { keys: ['제주도'] }, // 서귀포
  DT_0023: { keys: ['제주도'] }, // 모슬포
  DT_0047: { keys: ['제주도'], island: true }, // 도농탄
  DT_0021: { keys: ['제주도', '남해서부', '서해남부'], island: true } // 추자도
};

function matches(zones: ZoneInfo[], keys: Key[], near: boolean, far: boolean): ZoneInfo[] {
  return zones.filter((z) => z.key != null && keys.includes(z.key) && ((z.far && far) || (!z.far && near)));
}

/** 관측소에 해당하는 특보 (앞바다 특보, 섬이면 먼바다 특보까지) */
export function stationAlerts(zones: ZoneInfo[], code: string): ZoneInfo[] {
  const s = STATION_ZONES[code];
  if (!s || !zones.length) return [];
  return matches(zones, s.keys, true, !!s.island);
}

// 육지 지도에서 (lat, lon) 주변 r도 안에 육지가 있는지
function landWithin(lat: number, lon: number, r: number): boolean {
  const n = Math.ceil(r / LAND.step);
  const r0 = Math.round((LAND.lat0 + (LAND.nlat - 1) * LAND.step - lat) / LAND.step);
  const c0 = Math.round((lon - LAND.lon0) / LAND.step);
  for (let dr = -n; dr <= n; dr++) {
    for (let dc = -n; dc <= n; dc++) {
      const rr = r0 + dr;
      const cc = c0 + dc;
      if (rr < 0 || cc < 0 || rr >= LAND.nlat || cc >= LAND.nlon) continue;
      if (dr * dr + dc * dc <= n * n && isLandPx(rr, cc)) return true;
    }
  }
  return false;
}

/**
 * 바다 위 아무 지점의 특보: 가장 가까운 관측소의 주 해역(첫 번째)으로 묶고,
 * 해안에서 약 25km 안이면 앞바다, 약 10km 밖이면 먼바다 특보를 적용한다 (겹치는 띠는 둘 다).
 */
export function pointAlerts(zones: ZoneInfo[], stations: Station[], lat: number, lon: number): ZoneInfo[] {
  if (!zones.length || !stations.length) return [];
  let best: Station | null = null;
  let bestD = Infinity;
  for (const s of stations) {
    const d = (s.lat - lat) ** 2 + ((s.lon - lon) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  // 지도 칸은 경계용 보조 해역까지 넓히면 엉뚱한 바다(예: 부산 → 대한해협 전체)가 칠해져서 주 해역만 쓴다
  const primary = best ? STATION_ZONES[best.code]?.keys[0] : undefined;
  const keys: Key[] = primary ? [primary] : [];
  const near = landWithin(lat, lon, 0.25);
  const far = !landWithin(lat, lon, 0.1);
  return matches(zones, keys, near, far);
}

/** 화면 안내용: "풍랑주의보 · 동해중부안쪽먼바다" */
export function alertText(z: ZoneInfo): string {
  return `${z.kind} · ${z.name}`;
}

export function fmtKmaTime(t: string, lang: 'ko' | 'en' | 'ja' | 'zh' = 'ko'): string {
  // YYYYMMDDHHMM → "12일 02:00" / "Dec 12, 02:00" / "12日 02:00"
  if (t.length < 12) return t;
  const day = Number(t.slice(6, 8));
  const hm = `${t.slice(8, 10)}:${t.slice(10, 12)}`;
  if (lang === 'ko') return `${day}일 ${hm}`;
  if (lang === 'en') {
    const mon = new Date(2000, Number(t.slice(4, 6)) - 1, 1).toLocaleString('en-US', { month: 'short' });
    return `${mon} ${day}, ${hm}`;
  }
  return `${day}日 ${hm}`;
}
