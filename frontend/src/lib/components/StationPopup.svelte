<script lang="ts">
  import type { Station, TideResponse, TideEvent, Conditions } from '$lib/api';
  import { findSeaPartingSpot } from '$lib/api';
  import { getLunarInfo } from '$lib/lunar';
  import { createEventDispatcher } from 'svelte';
  import TideCurve from './TideCurve.svelte';

  export let station: Station;
  export let tide: TideResponse | null = null;
  export let conditions: Conditions | null = null;
  export let selectedDate: string;  // YYYYMMDD
  export let loading = false;
  export let error: string | null = null;
  /** 하단 시트 안에서는 폭을 화면에 맞춘다. */
  export let fluid = false;

  const dispatch = createEventDispatcher<{ dateChange: string; openMonth: undefined }>();

  function ymdToDate(ymd: string): Date {
    return new Date(
      parseInt(ymd.slice(0, 4)),
      parseInt(ymd.slice(4, 6)) - 1,
      parseInt(ymd.slice(6, 8))
    );
  }

  function dateToYmd(d: Date): string {
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }

  function shiftDate(days: number) {
    const d = ymdToDate(selectedDate);
    d.setDate(d.getDate() + days);
    dispatch('dateChange', dateToYmd(d));
  }

  function isToday(ymd: string): boolean {
    return ymd === dateToYmd(new Date());
  }

  $: dateObj = ymdToDate(selectedDate);
  $: lunar = getLunarInfo(dateObj, station.region);
  $: dateLabel = `${dateObj.getMonth() + 1}월 ${dateObj.getDate()}일 (${['일','월','화','수','목','금','토'][dateObj.getDay()]})`;
  $: seaPartingSpot = findSeaPartingSpot(station.code);
  $: lowestLow = (tide?.events ?? [])
    .filter((e) => e.kind === 'low')
    .reduce<TideEvent | null>(
      (acc, cur) => (acc === null || cur.level_cm < acc.level_cm ? cur : acc),
      null
    );

  // 바람: API는 km/h → 바다 예보에서 쓰는 m/s로. 세기 구간과 색은 지도 바람 범례와 같다
  $: windMs = conditions?.wind_speed != null ? conditions.wind_speed / 3.6 : null;
  function windBand(ms: number): { label: string; color: string; bg: string } {
    if (ms < 4) return { label: '약함', color: '#00796B', bg: '#E0F2F1' };
    if (ms < 8) return { label: '보통', color: '#8D6E00', bg: '#FFF8E1' };
    if (ms < 14) return { label: '강함', color: '#E65100', bg: '#FFF3E0' };
    return { label: '매우 강함', color: '#C62828', bg: '#FFEBEE' };
  }
  $: band = windMs != null ? windBand(windMs) : null;

  function kindLabel(e: TideEvent): string {
    return e.kind === 'high' ? '만조' : e.kind === 'low' ? '간조' : e.kind;
  }

  function kindColor(e: TideEvent): string {
    return e.kind === 'high' ? '#1E88E5' : '#EF6C00';
  }
</script>

<div class="popup" class:fluid>
  <header>
    <div>
      <h3>{station.name}</h3>
      <span class="region">{station.region}</span>
    </div>
  </header>

  <!-- 날짜 네비게이션 -->
  <div class="date-nav">
    <button class="nav-btn" on:click={() => shiftDate(-1)} aria-label="이전">‹</button>
    <div class="date-info">
      <div class="date-main">
        {dateLabel}
        {#if isToday(selectedDate)}<span class="today-tag">오늘</span>{/if}
      </div>
      <div class="lunar-info">
        음력 {lunar.day}일
        {#if lunar.mul}
          <span class="badge" style="background: {lunar.badgeColor}">{lunar.mul}</span>
        {/if}
      </div>
    </div>
    <button class="nav-btn" on:click={() => shiftDate(1)} aria-label="다음">›</button>
  </div>

  <button class="month-trigger" on:click={() => dispatch('openMonth')}>
    📅 한 달 한눈에 보기
  </button>

  {#if loading}
    <div class="state">로딩 중…</div>
  {:else if error}
    <div class="state error">⚠️ {error}</div>
  {:else}
    <!-- 날씨/수온 — 날짜에 맞춘 데이터 -->
    {#if conditions}
      <div class="now">
        {#if conditions.source === 'forecast'}
          <div class="live-tag forecast">📅 이 날짜의 예보</div>
        {:else if conditions.source === 'archive'}
          <div class="live-tag archive">📊 이 날짜의 기록</div>
        {:else if !isToday(selectedDate)}
          <div class="live-tag">🟢 현재 (실시간)</div>
        {/if}
        <div class="now-cell">
          <span class="emo">{conditions.weather_emoji}</span>
          <div>
            <div class="big">{conditions.temperature?.toFixed(1) ?? '—'}°</div>
            <div class="lbl">{conditions.weather_label}</div>
          </div>
        </div>
        <div class="now-cell">
          <span class="emo">🌊</span>
          <div>
            <div class="big">{conditions.sea_temperature?.toFixed(1) ?? '—'}°</div>
            <div class="lbl">수온</div>
          </div>
        </div>
        <div class="now-cell wind" style={band ? `--wc: ${band.color}; --wbg: ${band.bg}` : ''}>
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
              {conditions.wind_label ? `${conditions.wind_label}풍` : '바람'}
              {#if band}<span class="band">{band.label}</span>{/if}
            </div>
          </div>
        </div>
        <div class="now-cell">
          <span class="emo">〰️</span>
          <div>
            <div class="big">{conditions.wave_height?.toFixed(1) ?? '—'}<small>m</small></div>
            <div class="lbl">파고</div>
          </div>
        </div>
        <div class="now-meta">
          습도 {conditions.humidity ?? '—'}%
          {#if conditions.source !== 'live'} · 날씨는 12시 기준{/if}
        </div>
      </div>
    {/if}

    <!-- 만조/간조 -->
    {#if tide}
      <TideCurve events={tide.events} isToday={isToday(selectedDate)} />
      <ul class="events">
        {#each tide.events as e}
          <li>
            <span class="kind" style="color: {kindColor(e)}">{kindLabel(e)}</span>
            <span class="time">{e.time}</span>
            <span class="level">{e.level_cm}cm</span>
          </li>
        {/each}
      </ul>

      <!-- 바다갈라짐 -->
      {#if seaPartingSpot && lowestLow && lowestLow.level_cm < 30}
        <div class="sea-parting">
          🌊 <strong>{seaPartingSpot.name}</strong> · {lowestLow.time} 갈라짐 가능 ✨
        </div>
      {/if}
    {/if}
  {/if}
</div>

<style>
  .popup {
    width: 320px;
    max-width: 100%;
    font-family: inherit;
    padding: 4px;
  }
  .popup.fluid {
    width: auto;
  }
  .popup.fluid header {
    padding-right: 44px; /* 시트의 닫기 버튼 자리 */
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    padding: 0 4px 10px 4px;
    border-bottom: 1px solid #f0f0f0;
    margin-bottom: 10px;
  }
  header h3 {
    font-size: 18px;
    margin: 0 0 4px 0;
    color: #003D5C;
  }
  .region {
    background: #E3F2FD;
    color: #0077BE;
    padding: 2px 8px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 500;
  }
  .date-nav {
    display: grid;
    grid-template-columns: 36px 1fr 36px;
    align-items: center;
    background: #f4f7fa;
    border-radius: 10px;
    padding: 6px;
    margin-bottom: 12px;
  }
  .nav-btn {
    background: transparent;
    border: none;
    font-size: 24px;
    color: #003D5C;
    cursor: pointer;
    line-height: 1;
    border-radius: 6px;
    padding: 4px 0;
    transition: background 0.15s;
  }
  .nav-btn:hover { background: #e3edf4; }

  .date-info {
    text-align: center;
  }
  .date-main {
    font-size: 14px;
    font-weight: 600;
    color: #003D5C;
  }
  .today-tag {
    background: #FFB800;
    color: #fff;
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 8px;
    margin-left: 4px;
    font-weight: 600;
  }
  .lunar-info {
    font-size: 11px;
    color: #888;
    margin-top: 2px;
  }
  .badge {
    color: #fff;
    padding: 1px 6px;
    border-radius: 8px;
    font-size: 10px;
    font-weight: 600;
    margin-left: 4px;
  }

  /* 현재 상태 */
  .now {
    background: linear-gradient(135deg, #E3F2FD 0%, #F3E5F5 100%);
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
    background: rgba(255,255,255,0.7);
    border-radius: 8px;
    padding: 6px 8px;
  }
  .live-tag {
    grid-column: 1 / -1;
    font-size: 10px;
    color: #2E7D32;
    font-weight: 600;
    text-align: center;
    background: rgba(255,255,255,0.6);
    padding: 3px 8px;
    border-radius: 6px;
  }
  .live-tag.forecast { color: #1565C0; background: rgba(227, 242, 253, 0.85); }
  .live-tag.archive { color: #6A1B9A; background: rgba(243, 229, 245, 0.85); }
  .now-cell .emo { font-size: 22px; line-height: 1; }
  .big small { font-size: 11px; font-weight: 600; margin-left: 1px; color: #557; }
  .now-cell.wind { background: var(--wbg, rgba(255,255,255,0.7)); }
  .now-cell .arrow {
    width: 24px;
    height: 24px;
    flex: none;
    color: var(--wc, #556);
  }
  .now-cell .arrow svg { width: 24px; height: 24px; display: block; }
  .now-cell.wind .big { color: var(--wc, #003D5C); }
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
  .big { font-size: 17px; font-weight: 600; color: #003D5C; line-height: 1; }
  .lbl { font-size: 10px; color: #666; margin-top: 2px; }
  .now-meta {
    grid-column: 1 / -1;
    font-size: 10px;
    color: #555;
    text-align: center;
    background: rgba(255,255,255,0.5);
    padding: 4px 8px;
    border-radius: 6px;
  }

  /* 만조/간조 */
  .events {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .events li {
    display: grid;
    grid-template-columns: 50px 70px 1fr;
    align-items: center;
    padding: 6px 4px;
    border-bottom: 1px solid #f5f5f5;
    font-size: 13px;
  }
  .events li:last-child { border-bottom: none; }
  .kind { font-weight: 600; font-size: 12px; }
  .time { font-family: ui-monospace, monospace; font-size: 14px; color: #333; }
  .level { color: #777; text-align: right; font-size: 12px; }

  .sea-parting {
    margin-top: 8px;
    background: #FFF8E1;
    border-left: 3px solid #FFB800;
    border-radius: 6px;
    padding: 6px 10px;
    font-size: 11px;
    color: #555;
  }

  .state {
    padding: 20px 0;
    text-align: center;
    color: #888;
    font-size: 13px;
  }
  .state.error { color: #d32f2f; }

  .month-trigger {
    width: 100%;
    background: linear-gradient(90deg, #003D5C 0%, #0077BE 100%);
    color: #fff;
    border: none;
    border-radius: 10px;
    padding: 8px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    margin-bottom: 10px;
    font-family: inherit;
    transition: filter 0.15s, transform 0.15s;
  }
  .month-trigger:hover { filter: brightness(1.1); }
  .month-trigger:active { transform: scale(0.98); }
</style>
