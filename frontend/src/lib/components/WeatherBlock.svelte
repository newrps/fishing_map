<script lang="ts">
  // 기온·수온·바람·파고 칸. 관측소 팝업과 지도 아무 곳 팝업이 함께 쓴다.
  import type { Conditions } from '$lib/api';
  import { t } from '$lib/i18n';

  export let conditions: Conditions;
  /** 오늘이 아닌 날짜를 보다가 실시간 값을 보여 줄 때 "현재 (실시간)" 표시 */
  export let liveTag = false;
  /** 육지에서는 수온·파고 칸을 숨긴다 (바다 예보 격자가 내륙까지 값을 줄 때가 있다) */
  export let showSea = true;

  // 바람: API는 km/h → 바다 예보에서 쓰는 m/s로. 세기 구간과 색은 지도 바람 범례와 같다
  $: windMs = conditions?.wind_speed != null ? conditions.wind_speed / 3.6 : null;
  function windBand(ms: number): { label: string; color: string; bg: string } {
    if (ms < 4) return { label: '약함', color: '#00796B', bg: '#E0F2F1' };
    if (ms < 8) return { label: '보통', color: '#8D6E00', bg: '#FFF8E1' };
    if (ms < 14) return { label: '강함', color: '#E65100', bg: '#FFF3E0' };
    return { label: '매우 강함', color: '#C62828', bg: '#FFEBEE' };
  }
  // 구간은 화면에 보이는 값(소수 첫째 자리 반올림)으로 나눈다 (1.0m인데 '1m 미만'으로 보이지 않게)
  const r1 = (x: number) => Math.round(x * 10) / 10;
  $: band = windMs != null ? windBand(r1(windMs)) : null;

  type Band = { label: string; color: string; bg: string };
  // 파고: 기상청 풍랑특보 기준 (파고 3m 이상이면 풍랑주의보)
  function waveBand(m: number): Band {
    if (m < 0.5) return { label: '잔잔', color: '#00796B', bg: '#E0F2F1' };
    if (m < 1) return { label: '낮음', color: '#2E7D32', bg: '#E8F5E9' };
    if (m < 2) return { label: '보통', color: '#8D6E00', bg: '#FFF8E1' };
    if (m < 3) return { label: '높음', color: '#E65100', bg: '#FFF3E0' };
    return { label: '매우 높음', color: '#C62828', bg: '#FFEBEE' };
  }
  // 수온: 차가운 색 → 따뜻한 색 (온도 느낌만, 조황 판단은 하지 않음)
  function sstBand(t: number): Band {
    if (t < 8) return { label: '매우 차가움', color: '#1A237E', bg: '#E8EAF6' };
    if (t < 12) return { label: '차가움', color: '#1565C0', bg: '#E3F2FD' };
    if (t < 16) return { label: '서늘함', color: '#00838F', bg: '#E0F7FA' };
    if (t < 20) return { label: '적당함', color: '#2E7D32', bg: '#E8F5E9' };
    if (t < 25) return { label: '따뜻함', color: '#E65100', bg: '#FFF3E0' };
    return { label: '매우 따뜻함', color: '#C62828', bg: '#FFEBEE' };
  }
  $: wave = conditions?.wave_height != null ? waveBand(r1(conditions.wave_height)) : null;
  $: sst = conditions?.sea_temperature != null ? sstBand(r1(conditions.sea_temperature)) : null;
  const tint = (b: Band | null) => (b ? `--wc: ${b.color}; --wbg: ${b.bg}` : '');
</script>

  <div class="now">
    {#if conditions.source === 'forecast'}
      <div class="live-tag forecast">📅 {$t('이 날짜의 예보')}</div>
    {:else if conditions.source === 'archive'}
      <div class="live-tag archive">📊 {$t('이 날짜의 기록')}</div>
    {:else if liveTag}
      <div class="live-tag">🟢 {$t('현재 (실시간)')}</div>
    {/if}
    <div class="now-cell">
      <span class="emo">{conditions.weather_emoji}</span>
      <div>
        <div class="big">{conditions.temperature?.toFixed(1) ?? '—'}°</div>
        <div class="lbl">{$t(conditions.weather_label)}</div>
      </div>
    </div>
    {#if showSea}
    <div class="now-cell tinted" style={tint(sst)}>
      <span class="emo">🌊</span>
      <div>
        <div class="big">{conditions.sea_temperature?.toFixed(1) ?? '—'}°</div>
        <div class="lbl">{$t('수온')} {#if sst}<span class="band">{$t(sst.label)}</span>{/if}</div>
      </div>
    </div>
    {/if}
    <div class="now-cell wind tinted" style={tint(band)}>
      <span class="arrow" aria-hidden="true">
        {#if conditions.wind_direction != null}
          <!-- 바람이 불어 가는 방향(풍향 + 180°)으로 화살표를 돌린다 -->
          <svg viewBox="0 0 24 24" style="transform: rotate({conditions.wind_direction + 180}deg)">
            <path d="M12 3 L18 15 L12 12 L6 15 Z" fill="currentColor" />
            <path d="M12 12 V21" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
          </svg>
        {/if}
      </span>
      <div>
        <div class="big">
          {windMs != null ? windMs.toFixed(1) : '—'}<small>m/s</small>
        </div>
        <div class="lbl">
          {conditions.wind_label ? $t('{dir}풍', { dir: $t(conditions.wind_label) }) : $t('바람')}
          {#if band}<span class="band">{$t(band.label)}</span>{/if}
        </div>
      </div>
    </div>
    {#if showSea}
    <div class="now-cell tinted" style={tint(wave)}>
      <span class="emo">〰️</span>
      <div>
        <div class="big">{conditions.wave_height?.toFixed(1) ?? '—'}<small>m</small></div>
        <div class="lbl">{$t('파고')} {#if wave}<span class="band">{$t(wave.label)}</span>{/if}</div>
      </div>
    </div>
    {/if}
    <div class="now-meta">
      {$t('습도')} {conditions.humidity ?? '—'}%
      {#if conditions.source !== 'live'} · {$t('날씨는 12시 기준')}{/if}
    </div>
  </div>

<style>

  /* 현재 상태 */
  .now {
    background: var(--c-sky);
    border-radius: 10px;
    padding: 10px;
    margin-bottom: 10px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .now-cell {
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--c-glass);
    border-radius: 8px;
    padding: 6px 8px;
  }
  .live-tag {
    grid-column: 1 / -1;
    font-size: 10px;
    color: var(--c-good-fg);
    font-weight: 600;
    text-align: center;
    background: var(--c-glass);
    padding: 3px 8px;
    border-radius: 6px;
  }
  .live-tag.forecast { color: #1565C0; background: rgba(227, 242, 253, 0.85); }
  .live-tag.archive { color: #6A1B9A; background: rgba(243, 229, 245, 0.85); }
  .now-cell .emo { font-size: 22px; line-height: 1; }
  .big small { font-size: 11px; font-weight: 600; margin-left: 1px; color: var(--c-muted); }
  .now-cell.tinted { background: var(--wbg, rgba(255,255,255,0.7)); }
  .now-cell.tinted .big { color: var(--wc, #003D5C); }
  .now-cell .arrow {
    width: 24px;
    height: 24px;
    flex: none;
    color: var(--wc, #556);
  }
  .now-cell .arrow svg { width: 24px; height: 24px; display: block; }
  .band {
    display: inline-block;
    margin-left: 3px;
    padding: 0 5px;
    border-radius: 6px;
    font-size: 9.5px;
    font-weight: 700;
    color: #fff;
    background: var(--wc, #889);
  }
  .big { font-size: 17px; font-weight: 600; color: var(--c-text); line-height: 1; }
  .lbl { font-size: 10px; color: var(--c-muted); margin-top: 2px; }
  /* 어두운 화면: 밝은 띠 색 대신 띠 색을 어두운 바탕에 옅게 섞는다 */
  @media (prefers-color-scheme: dark) {
    .now-cell.tinted { background: color-mix(in srgb, var(--wc, #889) 22%, var(--c-surface)); }
    .now-cell.tinted .big,
    .now-cell .arrow { color: color-mix(in srgb, var(--wc, #889) 55%, #ffffff); }
    .band { color: #0b1a24; background: color-mix(in srgb, var(--wc, #889) 60%, #ffffff); }
    .live-tag.forecast,
    .live-tag.archive { background: var(--c-glass); color: var(--c-accent); }
  }
  .now-meta {
    grid-column: 1 / -1;
    font-size: 10px;
    color: var(--c-text-2);
    text-align: center;
    background: var(--c-glass);
    padding: 4px 8px;
    border-radius: 6px;
  }
</style>
