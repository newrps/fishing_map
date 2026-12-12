// 공유 링크: 지금 보는 관측소·날짜·어종(또는 지도 지점)을 주소 하나로.
//   /?st=DT_0037&d=20261213&f=gamseongdom   관측소 + 날짜 + 어종
//   /?lat=35.9&lon=126.3&f=gamseongdom      지도 아무 지점 + 어종
// 받는 쪽에서는 값을 검사한 뒤에만 쓴다 (없는 관측소·이상한 날짜·범위 밖 좌표는 무시).

import { ALL_ID, findSpecies } from './fishing';

export interface ShareTarget {
  station?: string;
  date?: string;
  species?: string;
  point?: { lat: number; lon: number };
}

function base(): URL {
  return new URL('/', window.location.origin);
}

export function stationLink(code: string, ymd: string, species: string): string {
  const u = base();
  u.searchParams.set('st', code);
  u.searchParams.set('d', ymd);
  if (species !== ALL_ID) u.searchParams.set('f', species);
  return u.toString();
}

export function pointLink(lat: number, lon: number, species: string): string {
  const u = base();
  u.searchParams.set('lat', lat.toFixed(4));
  u.searchParams.set('lon', lon.toFixed(4));
  if (species !== ALL_ID) u.searchParams.set('f', species);
  return u.toString();
}

function validYmd(s: string): boolean {
  if (!/^\d{8}$/.test(s)) return false;
  const d = new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)));
  return d.getFullYear() === Number(s.slice(0, 4)) && d.getMonth() === Number(s.slice(4, 6)) - 1 && d.getDate() === Number(s.slice(6, 8));
}

/** 주소의 공유 값 읽기 (관측소 코드는 목록에 있을 때만) */
export function readShare(search: string, stationCodes: Set<string>): ShareTarget {
  const p = new URLSearchParams(search);
  const t: ShareTarget = {};
  const st = p.get('st');
  if (st && stationCodes.has(st)) t.station = st;
  const d = p.get('d');
  if (d && validYmd(d)) t.date = d;
  const f = p.get('f');
  if (f && findSpecies(f)) t.species = f;
  const lat = Number(p.get('lat'));
  const lon = Number(p.get('lon'));
  if (p.has('lat') && p.has('lon') && lat >= 30 && lat <= 42 && lon >= 120 && lon <= 135) t.point = { lat, lon };
  return t;
}

/** 휴대폰은 공유 창, 안 되면 링크 복사 */
export async function shareOrCopy(title: string, url: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (navigator.share) {
      await navigator.share({ title, url });
      return 'shared';
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') return 'failed'; // 사용자가 공유 창을 닫음
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}
