// 다국어 (한국어 · English · 日本語 · 中文). 번역 열쇠는 한국어 문장 그대로다.
//   $t('수온 {t}° 적정', { t: 12.4 })  →  언어별 사전에서 찾고, 없으면 한국어 그대로
// 사전은 i18n-dict.ts. 관측소 이름은 STATION_NAMES, 그 밖의 지명(V-WORLD 주소 등)은 로마자로 바꾼다.

import { derived, get, writable } from 'svelte/store';
import { DICT } from './i18n-dict';

export type Lang = 'ko' | 'en' | 'ja' | 'zh';
export const LANGS: { id: Lang; label: string; html: string; locale: string }[] = [
  { id: 'ko', label: '한국어', html: 'ko', locale: 'ko-KR' },
  { id: 'en', label: 'English', html: 'en', locale: 'en-US' },
  { id: 'ja', label: '日本語', html: 'ja', locale: 'ja-JP' },
  { id: 'zh', label: '中文', html: 'zh-Hans', locale: 'zh-CN' }
];

const KEY = 'fishing-map:lang';

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && LANGS.some((l) => l.id === saved)) return saved as Lang;
  } catch {
    // 저장소를 못 쓰는 브라우저
  }
  const nav = (typeof navigator !== 'undefined' ? navigator.language : 'ko').toLowerCase();
  if (nav.startsWith('ko')) return 'ko';
  if (nav.startsWith('ja')) return 'ja';
  if (nav.startsWith('zh')) return 'zh';
  return 'en';
}

export const lang = writable<Lang>(typeof window === 'undefined' ? 'ko' : detect());
lang.subscribe((l) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // 기억만 못 할 뿐
  }
  document.documentElement.lang = LANGS.find((x) => x.id === l)?.html ?? 'ko';
});

export type Params = Record<string, string | number>;
export type Tr = (key: string, params?: Params) => string;

function fill(s: string, p?: Params): string {
  return p ? s.replace(/\{(\w+)\}/g, (m, k) => (k in p ? String(p[k]) : m)) : s;
}

export function translate(l: Lang, key: string, params?: Params): string {
  if (l === 'ko') return fill(key, params);
  return fill(DICT[l][key] ?? key, params);
}

/** 한국어 그대로 채우기 (로직 모듈의 기본값) */
export const ko: Tr = (key, params) => fill(key, params);

/** 컴포넌트에서 $t('…') */
export const t = derived(lang, (l): Tr => (key, params) => translate(l, key, params));

/** 지금 언어의 번역 함수 (스토어 밖에서) */
export function tNow(): Tr {
  const l = get(lang);
  return (key, params) => translate(l, key, params);
}

export function localeOf(l: Lang): string {
  return LANGS.find((x) => x.id === l)?.locale ?? 'ko-KR';
}

// ── 날짜 ─────────────────────────────────────────────────────────
/** "12월 13일 (일)" / "Sun, Dec 13" / "12月13日(日)" / "12月13日 周日" */
export function fmtDate(l: Lang, d: Date): string {
  if (l === 'ko') return `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`;
  return new Intl.DateTimeFormat(localeOf(l), { month: 'short', day: 'numeric', weekday: 'short' }).format(d);
}
/** 요일 한 글자 (0=일요일) */
export function weekdayShort(l: Lang, day: number): string {
  if (l === 'ko') return '일월화수목금토'[day];
  // 2023-01-01은 일요일
  return new Intl.DateTimeFormat(localeOf(l), { weekday: 'short' }).format(new Date(2023, 0, 1 + day));
}
/** "2026년 12월" / "December 2026" / "2026年12月" */
export function fmtMonth(l: Lang, y: number, m: number): string {
  if (l === 'ko') return `${y}년 ${m}월`;
  return new Intl.DateTimeFormat(localeOf(l), { year: 'numeric', month: 'long' }).format(new Date(y, m - 1, 1));
}

// ── 한글 → 로마자 (국어의 로마자 표기법, 음절 단위 기본 규칙) ─────────────
const INITIAL = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const MEDIAL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const FINAL = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];

export function romanize(text: string): string {
  let out = '';
  let prevFinal = -1;
  for (const ch of text) {
    const c = ch.charCodeAt(0) - 0xac00;
    if (c < 0 || c > 11171) {
      out += ch;
      prevFinal = -1;
      continue;
    }
    const ini = Math.floor(c / 588);
    const med = Math.floor((c % 588) / 28);
    const fin = c % 28;
    let i = INITIAL[ini];
    // 받침 ㄹ 뒤 ㄹ은 l, 첫소리 ㄹ은 r
    if (ini === 5 && prevFinal === 8) i = 'l';
    // 첫 글자가 대문자가 되도록 나중에 처리
    out += i + MEDIAL[med] + (fin === 8 ? 'l' : FINAL[fin]);
    prevFinal = fin;
  }
  // 단어 첫 글자 대문자
  return out.replace(/(^|[\s(·-])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
}

// ── 관측소 이름 ───────────────────────────────────────────────────
// 영어는 로마자. 일본어·중국어는 한자가 확실한 곳만 한자, 아니면 로마자 (틀린 한자보다 낫다)
const STATION_NAMES: Record<string, { en: string; ja?: string; zh?: string }> = {
  DT_0059: { en: 'Baengnyeongdo', ja: '白翎島', zh: '白翎岛' },
  DT_0036: { en: 'Daecheongdo', ja: '大青島', zh: '大青岛' },
  DT_0064: { en: 'Gyodong Bridge', ja: '喬桐大橋', zh: '乔桐大桥' },
  DT_0032: { en: 'Ganghwa Bridge', ja: '江華大橋', zh: '江华大桥' },
  DT_0060: { en: 'Yeonpyeongdo', ja: '延坪島', zh: '延坪岛' },
  DT_0058: { en: 'Gyeongin Port', ja: '京仁港', zh: '京仁港' },
  DT_0044: { en: 'Yeongjong Bridge', ja: '永宗大橋', zh: '永宗大桥' },
  DT_0001: { en: 'Incheon', ja: '仁川', zh: '仁川' },
  DT_0093: { en: 'Somuuido', ja: '小舞衣島', zh: '小舞衣岛' },
  DT_0052: { en: 'Incheon Songdo', ja: '仁川松島', zh: '仁川松岛' },
  DT_0043: { en: 'Yeongheungdo', ja: '霊興島', zh: '灵兴岛' },
  DT_0065: { en: 'Deokjeokdo', ja: '徳積島', zh: '德积岛' },
  DT_0038: { en: 'Gureopdo' },
  DT_0008: { en: 'Ansan', ja: '安山', zh: '安山' },
  DT_0017: { en: 'Daesan', ja: '大山', zh: '大山' },
  DT_0002: { en: 'Pyeongtaek', ja: '平沢', zh: '平泽' },
  DT_0050: { en: 'Taean', ja: '泰安', zh: '泰安' },
  DT_0067: { en: 'Anheung', ja: '安興', zh: '安兴' },
  DT_0025: { en: 'Boryeong', ja: '保寧', zh: '保宁' },
  DT_0051: { en: 'Seocheon Maryang' },
  DT_0037: { en: 'Eocheongdo' },
  DT_0024: { en: 'Janghang', ja: '長項', zh: '长项' },
  DT_0018: { en: 'Gunsan', ja: '群山', zh: '群山' },
  DT_0068: { en: 'Wido' },
  DT_0003: { en: 'Yeonggwang', ja: '霊光', zh: '灵光' },
  DT_0066: { en: 'Hyanghwado' },
  DT_0007: { en: 'Mokpo', ja: '木浦', zh: '木浦' },
  DT_0035: { en: 'Heuksando', ja: '黒山島', zh: '黑山岛' },
  DT_0028: { en: 'Jindo', ja: '珍島', zh: '珍岛' },
  DT_0027: { en: 'Wando', ja: '莞島', zh: '莞岛' },
  DT_0094: { en: 'Seogeochado', ja: '西巨次島', zh: '西巨次岛' },
  DT_0041: { en: 'Boksacho' },
  DT_0062: { en: 'Masan', ja: '馬山', zh: '马山' },
  DT_0054: { en: 'Jinhae', ja: '鎮海', zh: '镇海' },
  DT_0005: { en: 'Busan', ja: '釜山', zh: '釜山' },
  DT_0056: { en: 'Busan New Port', ja: '釜山新港', zh: '釜山新港' },
  DT_0063: { en: 'Gadeokdo', ja: '加徳島', zh: '加德岛' },
  DT_0061: { en: 'Samcheonpo', ja: '三千浦', zh: '三千浦' },
  DT_0049: { en: 'Gwangyang', ja: '光陽', zh: '光阳' },
  DT_0014: { en: 'Tongyeong', ja: '統営', zh: '统营' },
  DT_0029: { en: 'Geojedo', ja: '巨済島', zh: '巨济岛' },
  DT_0016: { en: 'Yeosu', ja: '麗水', zh: '丽水' },
  DT_0042: { en: 'Gyobon Reef' },
  DT_0092: { en: 'Yeoho Port' },
  DT_0026: { en: 'Goheung Balpo' },
  DT_0031: { en: 'Geomundo', ja: '巨文島', zh: '巨文岛' },
  DT_0048: { en: 'Sokcho Beacon' },
  DT_0012: { en: 'Sokcho', ja: '束草', zh: '束草' },
  DT_0006: { en: 'Mukho', ja: '墨湖', zh: '墨湖' },
  DT_0046: { en: 'Ssangjeong Reef' },
  DT_0013: { en: 'Ulleungdo', ja: '鬱陵島', zh: '郁陵岛' },
  DT_0057: { en: 'Donghae Port', ja: '東海港', zh: '东海港' },
  DT_0040: { en: 'Dokdo', ja: '独島', zh: '独岛' },
  DT_0039: { en: 'Wangdol Reef' },
  DT_0011: { en: 'Hupo', ja: '厚浦', zh: '厚浦' },
  DT_0091: { en: 'Pohang', ja: '浦項', zh: '浦项' },
  DT_0020: { en: 'Ulsan', ja: '蔚山', zh: '蔚山' },
  DT_0021: { en: 'Chujado', ja: '楸子島', zh: '楸子岛' },
  DT_0004: { en: 'Jeju', ja: '済州', zh: '济州' },
  DT_0022: { en: 'Seongsanpo', ja: '城山浦', zh: '城山浦' },
  DT_0010: { en: 'Seogwipo', ja: '西帰浦', zh: '西归浦' },
  DT_0023: { en: 'Moseulpo', ja: '摹瑟浦', zh: '摹瑟浦' },
  DT_0047: { en: 'Donongtan' }
};

/** 관측소 이름 (code로 찾고, 표에 없으면 한국어 이름을 로마자로) */
export function stationName(l: Lang, code: string, koName: string): string {
  if (l === 'ko') return koName;
  const n = STATION_NAMES[code];
  if (!n) return romanize(koName);
  return (l === 'ja' ? n.ja : l === 'zh' ? n.zh : undefined) ?? n.en;
}

/** V-WORLD 지점 이름("군산", "군산 앞바다", "부산 먼바다") 번역 */
export function placeName(l: Lang, ko: string): string {
  if (l === 'ko') return ko;
  const m = ko.match(/^(.*?)\s*(앞바다|먼바다)$/);
  const town = romanize((m ? m[1] : ko).trim());
  if (!m) return town;
  return translate(l, m[2] === '앞바다' ? '{town} 앞바다' : '{town} 먼바다', { town });
}

/** 해역 이름 */
export function regionName(l: Lang, r: string): string {
  return translate(l, r);
}

/** 기상특보 구역 이름("동해중부안쪽먼바다") → 부분별 번역 */
export function zoneName(l: Lang, ko: string): string {
  if (l === 'ko') return ko;
  const parts: [RegExp, string][] = [
    [/^(서해|남해|동해)(중부|남부|서부|동부)/, ''],
    [/(북쪽|남쪽|서쪽|동쪽|남서쪽|남동쪽)/, ''],
    [/(안쪽먼바다|바깥먼바다|먼바다|앞바다)$/, '']
  ];
  let rest = ko;
  const out: string[] = [];
  const m1 = rest.match(parts[0][0]);
  if (m1) {
    out.push(translate(l, m1[0]));
    rest = rest.slice(m1[0].length);
  } else {
    const m = rest.match(/^(제주도|울릉도|독도|서해5도)/);
    if (m) {
      out.push(translate(l, m[0]));
      rest = rest.slice(m[0].length);
    }
  }
  const m2 = rest.match(parts[1][0]);
  if (m2 && m2.index === 0) {
    out.push(translate(l, m2[0]));
    rest = rest.slice(m2[0].length);
  }
  const m3 = rest.match(parts[2][0]);
  if (m3) {
    rest = rest.slice(0, m3.index);
    if (rest) out.push(romanize(rest));
    out.push(translate(l, m3[0]));
    rest = '';
  }
  if (rest) out.push(romanize(rest));
  return out.join(l === 'en' ? ' ' : '');
}
