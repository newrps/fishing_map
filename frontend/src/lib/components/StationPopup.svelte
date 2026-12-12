<script lang="ts">
  import type { Station, TideResponse, TideEvent, Conditions } from '$lib/api';
  import { findSeaPartingSpot } from '$lib/api';
  import { getLunarInfo, mulLabel } from '$lib/lunar';
  import { fmtDate, lang, regionName, stationName, t, zoneName } from '$lib/i18n';
  import { createEventDispatcher } from 'svelte';
  import TideCurve from './TideCurve.svelte';
  import WeatherBlock from './WeatherBlock.svelte';
  import FishIndex from './FishIndex.svelte';
  import AlertBanner from './AlertBanner.svelte';
  import ShareButton from './ShareButton.svelte';
  import ObservedBlock from './ObservedBlock.svelte';
  import { fetchObserved, type Observed } from '$lib/api';
  import { stationLink } from '$lib/share';
  import { alertZones, stationAlerts } from '$lib/warnings';
  import { biteWindows, speciesId } from '$lib/fishing';
  import { fmtMin, sunTimes } from '$lib/sun';
  import { moonInfo } from '$lib/moon';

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
  $: dateLabel = fmtDate($lang, dateObj);
  $: name = stationName($lang, station.code, station.name);
  $: seaPartingSpot = findSeaPartingSpot(station.code);
  // 기상특보는 지금 발효 중인 것만 알 수 있어 오늘에만 적용
  $: alerts = isToday(selectedDate) ? stationAlerts($alertZones, station.code) : [];
  $: sun = sunTimes(dateObj.getFullYear(), dateObj.getMonth() + 1, dateObj.getDate(), station.lat, station.lon);
  $: bite = tide ? biteWindows(tide.events, $speciesId, sun, $t) : null;
  // 관측소 실측값: 오늘만, 관측소가 바뀔 때 한 번 받는다 (서버 10분 캐시)
  let obs: Observed | null = null;
  let obsFor = '';
  $: if (isToday(selectedDate) && obsFor !== station.code) loadObserved(station.code);
  async function loadObserved(code: string) {
    obsFor = code;
    obs = null;
    try {
      const o = await fetchObserved(code);
      if (obsFor === code) obs = o;
    } catch {
      // 실측값이 없어도 나머지는 그대로 보여 준다
    }
  }
  $: obsToday = isToday(selectedDate) && obs?.time ? obs : null;
  // 오늘 출조 지수의 수온은 실측값이 있으면 그걸 쓴다
  $: indexConditions = conditions && obsToday?.water_temp != null ? { ...conditions, sea_temperature: obsToday.water_temp } : conditions;
  $: moon = moonInfo(dateObj.getFullYear(), dateObj.getMonth() + 1, dateObj.getDate(), station.lat, station.lon);
  $: lowestLow = (tide?.events ?? [])
    .filter((e) => e.kind === 'low')
    .reduce<TideEvent | null>(
      (acc, cur) => (acc === null || cur.level_cm < acc.level_cm ? cur : acc),
      null
    );


  function kindLabel(e: TideEvent): string {
    return e.kind === 'high' ? $t('만조') : e.kind === 'low' ? $t('간조') : e.kind;
  }

  function kindColor(e: TideEvent): string {
    return e.kind === 'high' ? '#1E88E5' : '#EF6C00';
  }
</script>

<div class="popup" class:fluid>
  <header>
    <div>
      <h3>{name}</h3>
      <span class="region">{regionName($lang, station.region)}</span>
    </div>
    <ShareButton title={$t('{name} 물때 · {date}', { name, date: dateLabel })} link={() => stationLink(station.code, selectedDate, $speciesId)} />
  </header>

  <!-- 날짜 네비게이션 -->
  <div class="date-nav">
    <button class="nav-btn" on:click={() => shiftDate(-1)} aria-label={$t('이전')}>‹</button>
    <div class="date-info">
      <div class="date-main">
        {dateLabel}
        {#if isToday(selectedDate)}<span class="today-tag">{$t('오늘')}</span>{/if}
      </div>
      <div class="lunar-info">
        {$t('음력 {d}일', { d: lunar.day })}
        {#if lunar.mul}
          <span class="badge" style="background: {lunar.badgeColor}">{mulLabel($lang, lunar.mul, lunar.tier)}</span>
        {/if}
      </div>
    </div>
    <button class="nav-btn" on:click={() => shiftDate(1)} aria-label={$t('다음')}>›</button>
  </div>

  <button class="month-trigger" on:click={() => dispatch('openMonth')}>
    📅 {$t('한 달 한눈에 보기')}
  </button>

  <AlertBanner {alerts} />

  {#if loading}
    <div class="state">{$t('로딩 중…')}</div>
  {:else if error}
    <div class="state error">⚠️ {error}</div>
  {:else}
    <!-- 날씨·바람·수온·파고 -->
    {#if conditions}
      <WeatherBlock {conditions} liveTag={!isToday(selectedDate)} />
    {/if}
    {#if obsToday}
      <ObservedBlock obs={obsToday} />
    {/if}

    <!-- 출조 지수 (어종별 경험 기준) -->
    <FishIndex
      month={dateObj.getMonth() + 1}
      date={dateObj}
      region={station.region}
      tier={lunar.tier}
      conditions={indexConditions}
      alerts={alerts.map((z) => `${$t(z.kind)} · ${zoneName($lang, z.name)}`)}
      basis={!conditions ? '날씨 정보 없이 계산' : conditions.source === 'live' ? (obsToday?.water_temp != null ? '지금 날씨 · 수온은 관측소 실측' : '지금 날씨 기준') : '12시 날씨 기준'}
    />

    <!-- 만조/간조 -->
    {#if tide}
      <TideCurve events={tide.events} isToday={isToday(selectedDate)} {bite} {sun} />
      <p class="moon">
        <span class="moon-emoji" aria-hidden="true">{moon.emoji}</span>
        <b>{$t(moon.name)}</b> · {$t('밝기 {p}%', { p: moon.percent })}
        · {$t('월출 {t}', { t: moon.rise == null ? $t('없음') : fmtMin(moon.rise) })} · {$t('월몰 {t}', { t: moon.set == null ? $t('없음') : fmtMin(moon.set) })}
      </p>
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
          🌊 <strong>{seaPartingSpot.name}</strong> · {$t('{time} 갈라짐 가능', { time: lowestLow.time })} ✨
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

  .moon {
    margin: -4px 0 10px;
    padding: 6px 10px;
    font-size: 12px;
    color: var(--c-text-2);
    background: var(--c-surface-2);
    border-radius: 10px;
    font-variant-numeric: tabular-nums;
  }
  .moon b { color: var(--c-text); }
  .moon-emoji { font-size: 14px; margin-right: 2px; }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    padding: 0 4px 10px 4px;
    border-bottom: 1px solid var(--c-line);
    margin-bottom: 10px;
  }
  header h3 {
    font-size: 18px;
    margin: 0 0 4px 0;
    color: var(--c-text);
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
    background: var(--c-surface-2);
    border-radius: 10px;
    padding: 6px;
    margin-bottom: 12px;
  }
  .nav-btn {
    background: transparent;
    border: none;
    font-size: 24px;
    color: var(--c-text);
    cursor: pointer;
    line-height: 1;
    border-radius: 6px;
    padding: 4px 0;
    transition: background 0.15s;
  }
  .nav-btn:hover { background: var(--c-surface-2); }

  .date-info {
    text-align: center;
  }
  .date-main {
    font-size: 14px;
    font-weight: 600;
    color: var(--c-text);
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
    color: var(--c-muted);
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
    border-bottom: 1px solid var(--c-line);
    font-size: 13px;
  }
  .events li:last-child { border-bottom: none; }
  .kind { font-weight: 600; font-size: 12px; }
  .time { font-family: ui-monospace, monospace; font-size: 14px; color: var(--c-text-2); }
  .level { color: var(--c-muted); text-align: right; font-size: 12px; }

  .sea-parting {
    margin-top: 8px;
    background: var(--c-fair-bg);
    border-left: 3px solid #FFB800;
    border-radius: 6px;
    padding: 6px 10px;
    font-size: 11px;
    color: var(--c-text-2);
  }

  .state {
    padding: 20px 0;
    text-align: center;
    color: var(--c-muted);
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
