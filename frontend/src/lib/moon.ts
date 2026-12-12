// 달 위상·밝기·월출·월몰 (한국 표준시). 외부 API 없이 천문 근사식으로 계산한다.
// 달 위치는 간단한 평균 궤도 근사(오차 몇 분), 뜨고 지는 시각은 1시간 간격 고도를 2차 보간해 찾는다.

const PI = Math.PI;
const rad = PI / 180;
const DAY_MS = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = rad * 23.4397;
const KST_MS = 9 * 3600_000;

const toDays = (ms: number) => ms / DAY_MS - 0.5 + J1970 - J2000;
const rightAscension = (l: number, b: number) => Math.atan2(Math.sin(l) * Math.cos(OBLIQUITY) - Math.tan(b) * Math.sin(OBLIQUITY), Math.cos(l));
const declination = (l: number, b: number) => Math.asin(Math.sin(b) * Math.cos(OBLIQUITY) + Math.cos(b) * Math.sin(OBLIQUITY) * Math.sin(l));
const siderealTime = (d: number, lw: number) => rad * (280.16 + 360.9856235 * d) - lw;
const altitude = (H: number, phi: number, dec: number) => Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));

function sunCoords(d: number) {
  const M = rad * (357.5291 + 0.98560028 * d);
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + rad * 102.9372 + PI;
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

function moonCoords(d: number) {
  const L = rad * (218.316 + 13.176396 * d); // 평균 황경
  const M = rad * (134.963 + 13.064993 * d); // 평균 근점이각
  const F = rad * (93.272 + 13.22935 * d); // 평균 승교점 이각
  const l = L + rad * 6.289 * Math.sin(M);
  const b = rad * 5.128 * Math.sin(F);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

function moonAltitude(ms: number, lat: number, lon: number): number {
  const d = toDays(ms);
  const c = moonCoords(d);
  const H = siderealTime(d, rad * -lon) - c.ra;
  let h = altitude(H, rad * lat, c.dec);
  // 대기 굴절 보정
  const hh = Math.max(h, 0);
  h += 0.0002967 / Math.tan(hh + 0.00312536 / (hh + 0.08901179));
  return h;
}

/** 그 순간의 달 밝기(0~1)와 위상(0=삭, 0.25=상현, 0.5=망, 0.75=하현) */
export function moonIllumination(ms: number): { fraction: number; phase: number } {
  const d = toDays(ms);
  const s = sunCoords(d);
  const m = moonCoords(d);
  const sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(
    Math.cos(s.dec) * Math.sin(s.ra - m.ra),
    Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra)
  );
  return { fraction: (1 + Math.cos(inc)) / 2, phase: 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / PI };
}

/** 그날(KST) 월출·월몰 (0시부터 분). 그날 안에 없으면 null */
export function moonTimes(y: number, m: number, d: number, lat: number, lon: number): { rise: number | null; set: number | null } {
  const t0 = Date.UTC(y, m - 1, d) - KST_MS; // KST 0시
  const hc = 0.133 * rad; // 달 반지름 보정
  const at = (h: number) => moonAltitude(t0 + h * 3600_000, lat, lon) - hc;
  let h0 = at(0);
  let rise: number | null = null;
  let set: number | null = null;
  for (let i = 1; i <= 24; i += 2) {
    const h1 = at(i);
    const h2 = at(i + 1);
    const a = (h0 + h2) / 2 - h1;
    const b = (h2 - h0) / 2;
    const xe = -b / (2 * a);
    const ye = (a * xe + b) * xe + h1;
    const disc = b * b - 4 * a * h1;
    let roots = 0;
    let x1 = 0;
    let x2 = 0;
    if (disc >= 0) {
      const dx = Math.sqrt(disc) / (Math.abs(a) * 2);
      x1 = xe - dx;
      x2 = xe + dx;
      if (Math.abs(x1) <= 1) roots++;
      if (Math.abs(x2) <= 1) roots++;
      if (x1 < -1) x1 = x2;
    }
    if (roots === 1) {
      if (h0 < 0) rise = i + x1;
      else set = i + x1;
    } else if (roots === 2) {
      rise = i + (ye < 0 ? x2 : x1);
      set = i + (ye < 0 ? x1 : x2);
    }
    if (rise != null && set != null) break;
    h0 = h2;
  }
  const toMin = (h: number | null) => (h == null ? null : Math.round(h * 60));
  return { rise: toMin(rise), set: toMin(set) };
}

const NAMES: [number, string, string][] = [
  [0.03, '🌑', '삭 (달 없음)'],
  [0.22, '🌒', '초승달'],
  [0.28, '🌓', '상현달'],
  [0.47, '🌔', '차오르는 달'],
  [0.53, '🌕', '보름달'],
  [0.72, '🌖', '기우는 달'],
  [0.78, '🌗', '하현달'],
  [0.97, '🌘', '그믐달'],
  [1.01, '🌑', '삭 (달 없음)']
];

export interface MoonInfo {
  emoji: string;
  name: string;
  /** 밝기 % (그날 21시 기준) */
  percent: number;
  rise: number | null;
  set: number | null;
}

/** 그날(KST)의 달: 밤낚시에 쓰기 좋게 21시 기준 밝기 */
export function moonInfo(y: number, m: number, d: number, lat: number, lon: number): MoonInfo {
  const ill = moonIllumination(Date.UTC(y, m - 1, d, 21) - KST_MS);
  const [, emoji, name] = NAMES.find(([lim]) => ill.phase < lim) ?? NAMES[0];
  return { emoji, name, percent: Math.round(ill.fraction * 100), ...moonTimes(y, m, d, lat, lon) };
}
