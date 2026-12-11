// 일출·일몰 시각 (한국 표준시, 0시부터 분). 외부 API 없이 천문 근사식으로 계산한다
// (Almanac for Computers 방식, 오차 1~2분). 극지방처럼 해가 안 뜨거나 지지 않는 날은 null.

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const norm = (v: number, m: number) => ((v % m) + m) % m;

function dayOfYear(y: number, m: number, d: number): number {
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86_400_000);
}

function event(n: number, lat: number, lon: number, rising: boolean): number | null {
  const zenith = 90.833; // 대기 굴절과 해 반지름 보정
  const lngHour = lon / 15;
  const t = n + ((rising ? 6 : 18) - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  const L = norm(M + 1.916 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 282.634, 360);
  let RA = norm(deg(Math.atan(0.91764 * Math.tan(rad(L)))), 360);
  RA = (RA + Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90) / 15;
  const sinDec = 0.39782 * Math.sin(rad(L));
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(rad(zenith)) - sinDec * Math.sin(rad(lat))) / (cosDec * Math.cos(rad(lat)));
  if (cosH > 1 || cosH < -1) return null;
  const H = (rising ? 360 - deg(Math.acos(cosH)) : deg(Math.acos(cosH))) / 15;
  const T = H + RA - 0.06571 * t - 6.622;
  const ut = norm(T - lngHour, 24);
  return Math.round(norm(ut + 9, 24) * 60); // KST = UTC+9
}

/** 그날(y, m=1~12, d)의 일출·일몰 (KST, 분) */
export function sunTimes(
  y: number,
  m: number,
  d: number,
  lat: number,
  lon: number
): { rise: number; set: number } | null {
  const n = dayOfYear(y, m, d);
  const rise = event(n, lat, lon, true);
  const set = event(n, lat, lon, false);
  return rise == null || set == null ? null : { rise, set };
}

export function fmtMin(min: number): string {
  const m = norm(Math.round(min), 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
