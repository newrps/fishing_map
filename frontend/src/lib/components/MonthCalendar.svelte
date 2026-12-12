<script lang="ts">
  import { createEventDispatcher, onMount } from 'svelte';
  import type { Station, TideResponse, TideEvent, Conditions } from '$lib/api';
  import { tideClass, lunarDay, REGION_SYSTEM, mulLabel } from '$lib/lunar';
  import { fmtDate, fmtMonth, lang, regionName, stationName, t, weekdayShort } from '$lib/i18n';
  import { GRADE_LABEL, assess, findSpecies, speciesId, type Grade } from '$lib/fishing';

  export let station: Station;
  export let selectedDate: string; // YYYYMMDD — 시작 월 결정
  export let ensureTide: (code: string, ymd: string) => Promise<TideResponse>;
  export let ensureConditions: (code: string, ymd: string) => Promise<Conditions>;

  const dispatch = createEventDispatcher<{ close: undefined; pick: string }>();

  type Cell = {
    ymd: string;
    date: Date;
    inMonth: boolean;
    tide: TideResponse | null;
    conditions: Conditions | null;
    loading: boolean;
    error: boolean;
  };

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
  function todayYMD(): string {
    return dateToYmd(new Date());
  }

  let viewYear = 0;
  let viewMonth = 0;
  let cells: Cell[] = [];
  let loadToken = 0; // 빠른 월 변경 시 스테일 응답 무시

  function buildCells(year: number, month: number): Cell[] {
    const first = new Date(year, month, 1);
    const startDow = first.getDay(); // 0=일
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startDow + daysInMonth) / 7) * 7;
    const result: Cell[] = [];
    for (let i = 0; i < totalCells; i++) {
      const dayNum = i - startDow + 1;
      const d = new Date(year, month, dayNum);
      result.push({
        ymd: dateToYmd(d),
        date: d,
        inMonth: dayNum >= 1 && dayNum <= daysInMonth,
        tide: null,
        conditions: null,
        loading: dayNum >= 1 && dayNum <= daysInMonth,
        error: false
      });
    }
    return result;
  }

  function loadAll() {
    const token = ++loadToken;
    cells.forEach((c, idx) => {
      if (!c.inMonth) return;
      ensureTide(station.code, c.ymd)
        .then((t) => {
          if (token !== loadToken) return;
          cells[idx] = { ...cells[idx], tide: t, loading: false };
          cells = cells;
        })
        .catch(() => {
          if (token !== loadToken) return;
          cells[idx] = { ...cells[idx], loading: false, error: true };
          cells = cells;
        });
      // 날씨 이모지 — 실패해도 셀은 정상 표시
      ensureConditions(station.code, c.ymd)
        .then((cond) => {
          if (token !== loadToken) return;
          cells[idx] = { ...cells[idx], conditions: cond };
          cells = cells;
        })
        .catch(() => {/* silent */});
    });
  }

  function setView(year: number, month: number) {
    viewYear = year;
    viewMonth = month;
    cells = buildCells(year, month);
    loadAll();
  }

  function prevMonth() {
    const d = new Date(viewYear, viewMonth - 1, 1);
    setView(d.getFullYear(), d.getMonth());
  }
  function nextMonth() {
    const d = new Date(viewYear, viewMonth + 1, 1);
    setView(d.getFullYear(), d.getMonth());
  }
  function gotoCurrentMonth() {
    const t = new Date();
    setView(t.getFullYear(), t.getMonth());
  }

  function lowestLow(events: TideEvent[]): TideEvent | null {
    return events
      .filter((e) => e.kind === 'low')
      .reduce<TideEvent | null>(
        (acc, cur) => (acc === null || cur.level_cm < acc.level_cm ? cur : acc),
        null
      );
  }

  function pick(ymd: string) {
    dispatch('pick', ymd);
  }

  function close() {
    dispatch('close');
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') prevMonth();
    else if (e.key === 'ArrowRight') nextMonth();
  }

  onMount(() => {
    const d = ymdToDate(selectedDate);
    setView(d.getFullYear(), d.getMonth());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  $: today = todayYMD();
  $: monthLabel = fmtMonth($lang, viewYear, viewMonth + 1);
  $: name = stationName($lang, station.code, station.name);
  $: isCurrentMonth = (() => {
    const t = new Date();
    return t.getFullYear() === viewYear && t.getMonth() === viewMonth;
  })();
  $: DOW = [0, 1, 2, 3, 4, 5, 6].map((i) => weekdayShort($lang, i));

  // 조차(그날 가장 높은 만조 - 가장 낮은 간조). 막대 길이는 이번 달 최대 조차 기준
  function range(t: TideResponse | null): number | null {
    if (!t) return null;
    const hs = t.events.filter((e) => e.kind === 'high').map((e) => e.level_cm);
    const ls = t.events.filter((e) => e.kind === 'low').map((e) => e.level_cm);
    if (!hs.length || !ls.length) return null;
    return Math.max(...hs) - Math.min(...ls);
  }
  $: maxRange = Math.max(1, ...cells.filter((c) => c.inMonth).map((c) => range(c.tide) ?? 0));

  // 이번 달 요약: 물이 가장 많이 빠지는 날, 사리 기간
  $: loadedAll = cells.filter((c) => c.inMonth).every((c) => !c.loading);
  $: lowestDay = cells
    .filter((c) => c.inMonth && c.tide)
    .map((c) => ({ c, ll: lowestLow(c.tide!.events) }))
    .filter((x) => x.ll)
    .reduce<{ c: Cell; ll: TideEvent } | null>(
      (acc, cur) => (acc === null || cur.ll!.level_cm < acc.ll.level_cm ? { c: cur.c, ll: cur.ll! } : acc),
      null
    );
  $: sariRanges = (() => {
    const days = cells
      .filter((c) => c.inMonth && tideClass(lunarDay(c.date), station.region).isFishingPrime)
      .map((c) => c.date.getDate());
    const out: string[] = [];
    let start = -1;
    let prev = -1;
    for (const d of days) {
      if (d !== prev + 1) {
        if (start > 0) out.push(start === prev ? $t('{d}일', { d: start }) : $t('{a}~{b}일', { a: start, b: prev }));
        start = d;
      }
      prev = d;
    }
    if (start > 0) out.push(start === prev ? $t('{d}일', { d: start }) : $t('{a}~{b}일', { a: start, b: prev }));
    return out;
  })();

  // 날짜별 출조 지수 (그날 12시 날씨 + 물때 + 시즌). 날씨가 아직 없으면 물때·시즌만으로
  function gradeOf(cell: Cell, sid: string): Grade {
    return assess({
      speciesId: sid,
      month: cell.date.getMonth() + 1,
      region: station.region,
      tier: tideClass(lunarDay(cell.date), station.region).tier,
      conditions: cell.conditions,
      date: cell.date
    }).grade;
  }
  $: goodDays = cells
    .filter((c) => c.inMonth && gradeOf(c, $speciesId) === 'good')
    .map((c) => c.date.getDate());
  $: spName = findSpecies($speciesId)?.name ?? null;

  function cellLabel(cell: Cell, mul: string, ll: TideEvent | null): string {
    const d = cell.date;
    let label = fmtDate($lang, d);
    label += ', ' + $t('출조 지수 {g}', { g: $t(GRADE_LABEL[gradeOf(cell, $speciesId)]) });
    if (mul) label += `, ${mul}`;
    if (ll) label += ', ' + $t('간조 {time} {cm}cm', { time: ll.time, cm: ll.level_cm });
    if (cell.conditions?.weather_label) label += `, ${$t(cell.conditions.weather_label)}`;
    return label;
  }
</script>

<div class="backdrop" on:click={close} role="presentation"></div>
<div class="modal" role="dialog" aria-modal="true" aria-label={$t('{name} 한 달 물때', { name })}>
  <header>
    <div class="title">
      <span class="station">{name}</span>
      <span class="region">{regionName($lang, station.region)}</span>
    </div>
    <button class="close" on:click={close} aria-label={$t('닫기')}>✕</button>
  </header>

  <div class="month-nav">
    <button class="nav-btn" on:click={prevMonth} aria-label={$t('이전 달')}>‹</button>
    <span class="month-label" aria-live="polite">{monthLabel}</span>
    <button class="nav-btn" on:click={nextMonth} aria-label={$t('다음 달')}>›</button>
    {#if !isCurrentMonth}
      <button class="today-btn" on:click={gotoCurrentMonth}>{$t('오늘')}</button>
    {/if}
  </div>

  <div class="summary" aria-live="polite">
    {#if lowestDay}
      <span>
        <b>{$t('물이 가장 많이 빠지는 날')}</b>
        {fmtDate($lang, lowestDay.c.date)} {lowestDay.ll.time}
        <em class:minus={lowestDay.ll.level_cm < 0}>{lowestDay.ll.level_cm}cm</em>
        {#if !loadedAll}<small>({$t('불러오는 중')})</small>{/if}
      </span>
    {:else}
      <span class="muted">{$t('물때 불러오는 중…')}</span>
    {/if}
    {#if sariRanges.length}
      <span><b class="sari">{$t('사리')}</b> {sariRanges.join(', ')}</span>
    {/if}
    <span class="fish-pick">
      <b class="good">🎣 {$t('{name} 출조 좋은 날', { name: spName ? $t(spName) : $t('어종 전체') })}</b>
      {goodDays.length ? goodDays.map((d) => $t('{d}일', { d })).join(', ') : $t('없음')}
    </span>
  </div>

  <div class="dow-row" aria-hidden="true">
    {#each DOW as d, i}
      <div class="dow" class:sun={i === 0} class:sat={i === 6}>{d}</div>
    {/each}
  </div>

  <div class="grid">
    {#each cells as cell}
      {@const ll = cell.tide ? lowestLow(cell.tide.events) : null}
      {@const lun = tideClass(lunarDay(cell.date), station.region)}
      {@const isToday = cell.ymd === today}
      {@const isSelected = cell.ymd === selectedDate}
      {@const dow = cell.date.getDay()}
      {@const r = range(cell.tide)}
      <button
        class="cell"
        class:out={!cell.inMonth}
        class:today={isToday}
        class:selected={isSelected}
        class:sun={dow === 0}
        class:sat={dow === 6}
        class:prime={lun.isFishingPrime && cell.inMonth}
        disabled={!cell.inMonth}
        aria-label={cell.inMonth ? cellLabel(cell, mulLabel($lang, lun.mul, lun.tier), ll) : undefined}
        aria-current={isToday ? 'date' : undefined}
        on:click={() => cell.inMonth && pick(cell.ymd)}
        style={lun.badgeColor ? `--phase: ${lun.badgeColor}` : ''}
      >
        <div class="row1">
          <span class="day">{cell.date.getDate()}</span>
          {#if cell.inMonth}
            {@const g = gradeOf(cell, $speciesId)}
            <span class="fdot {g}" title={$t('출조 지수 {g}', { g: $t(GRADE_LABEL[g]) })} aria-hidden="true"></span>
          {/if}
          {#if cell.inMonth && cell.conditions?.weather_emoji}
            <span class="wx" title={cell.conditions.weather_label}>{cell.conditions.weather_emoji}</span>
          {/if}
        </div>
        {#if cell.inMonth}
          <div class="phase">
            {#if lun.mul}<span class="mul">{mulLabel($lang, lun.mul, lun.tier)}</span>{/if}
            {#if lun.day}<span class="lunar">{$t('음{d}', { d: lun.day })}</span>{/if}
          </div>
          {#if cell.loading}
            <span class="skeleton" aria-hidden="true"></span>
            <span class="skeleton short" aria-hidden="true"></span>
          {:else if cell.error}
            <span class="placeholder err">—</span>
          {:else if ll}
            <span class="low-time">{ll.time}</span>
            <span class="low-cm" class:tiny={ll.level_cm < 50} class:minus={ll.level_cm < 0}>{ll.level_cm}cm</span>
          {/if}
          {#if r !== null}
            <span class="range" title={$t('조차 {r}cm', { r })} aria-hidden="true">
              <i style="width: {Math.max(8, (r / maxRange) * 100)}%"></i>
            </span>
          {/if}
        {/if}
      </button>
    {/each}
  </div>

  <footer class="legend">
    {#if REGION_SYSTEM[station.region] === '7물때식'}
      <span><i style="background:#E53935"></i>{$t('사리(6·7·8물)')}</span>
      <span><i style="background:#FB8C00"></i>{$t('어깨(4·5·9물)')}</span>
      <span><i style="background:#1E88E5"></i>{$t('조금')}</span>
      <span><i style="background:#64B5F6"></i>{$t('무시')}</span>
    {:else}
      <span><i style="background:#E53935"></i>{$t('사리(7·8·9물)')}</span>
      <span><i style="background:#FB8C00"></i>{$t('어깨(5·6·10물)')}</span>
      <span><i style="background:#1E88E5"></i>{$t('조금')}</span>
    {/if}
    <span><i class="bar"></i>{$t('조차(물 높낮이 차이)')}</span>
    <span class="fish-legend">
      {$t('출조 지수')}{spName ? ` (${$t(spName)})` : ''}
      <i class="fdot good"></i>{$t('좋음')} <i class="fdot fair"></i>{$t('보통')} <i class="fdot poor"></i>{$t('별로')} <i class="fdot danger"></i>{$t('주의·금어기')}
    </span>
    <span class="region-note">
      {$t('시간·cm = 가장 낮은 간조')} ·
      {#if station.region === '동해'}
        {$t('8물때식 (동해 조차 작음)')}
      {:else}
        {$t(REGION_SYSTEM[station.region])} ({regionName($lang, station.region)})
      {/if}
    </span>
  </footer>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 30, 50, 0.55);
    z-index: 1000;
    backdrop-filter: blur(2px);
  }
  .modal {
    position: fixed;
    z-index: 1001;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    background: var(--c-surface);
    border-radius: 16px;
    box-shadow: 0 12px 48px rgba(0, 61, 92, 0.35);
    width: min(760px, 96vw);
    max-height: 94vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px 10px;
    border-bottom: 1px solid var(--c-line);
  }
  .title { display: flex; align-items: center; gap: 8px; }
  .station { font-size: 18px; font-weight: 700; color: var(--c-text); }
  .region {
    background: #E3F2FD;
    color: #0077BE;
    padding: 2px 8px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 600;
  }
  .close {
    background: transparent;
    border: none;
    font-size: 18px;
    color: var(--c-muted);
    cursor: pointer;
    width: 40px;
    height: 40px;
    border-radius: 10px;
  }
  .close:hover { background: var(--c-surface-2); }

  .month-nav {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 10px 0 6px;
    background: var(--c-surface-2);
  }
  .nav-btn {
    background: var(--c-surface);
    border: 1px solid var(--c-line);
    font-size: 22px;
    color: var(--c-text);
    cursor: pointer;
    width: 40px;
    height: 40px;
    border-radius: 10px;
    line-height: 1;
  }
  .nav-btn:hover { background: var(--c-surface-2); }
  .month-label {
    font-size: 18px;
    font-weight: 700;
    color: var(--c-text);
    min-width: 132px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .today-btn {
    position: absolute;
    right: 14px;
    background: var(--c-accent);
    color: var(--c-on-accent);
    border: none;
    border-radius: 16px;
    padding: 6px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
  }
  button:focus-visible { outline: 2px solid #FFB800; outline-offset: 2px; }

  .summary {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 4px 16px;
    padding: 4px 12px 8px;
    background: var(--c-surface-2);
    font-size: 12px;
    color: var(--c-text-2);
    font-variant-numeric: tabular-nums;
  }
  .summary b { color: var(--c-text); margin-right: 4px; }
  .summary b.sari { color: #E53935; }
  .summary em { font-style: normal; font-weight: 700; color: #EF6C00; }
  .summary small, .summary .muted { color: var(--c-muted); }

  .dow-row {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    padding: 0 8px;
    background: var(--c-surface-2);
    border-bottom: 1px solid var(--c-line);
  }
  .dow {
    text-align: center;
    font-size: 12px;
    font-weight: 600;
    color: var(--c-muted);
    padding: 6px 0;
  }
  .dow.sun { color: #E53935; }
  .dow.sat { color: #1E88E5; }

  .grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 4px;
    padding: 8px;
    background: var(--c-surface);
    overflow-y: auto;
  }
  .cell {
    background: var(--c-surface);
    border: 1px solid var(--c-line);
    border-radius: 10px;
    padding: 6px 6px 5px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    min-height: 86px;
    min-width: 0;
    text-align: left;
    transition: background 0.12s, border-color 0.12s;
    font-family: inherit;
    position: relative;
    overflow: hidden;
  }
  .cell:not(:disabled):hover {
    background: var(--c-surface-2);
    border-color: var(--c-border);
  }
  .cell.out { background: var(--c-surface-2); cursor: default; opacity: 0.45; }
  .cell.prime::before {
    content: '';
    position: absolute;
    inset: 0 0 auto 0;
    height: 3px;
    background: var(--phase);
  }
  .cell.today {
    background: var(--c-fair-bg);
    border-color: #FFB800;
  }
  .cell.selected {
    box-shadow: 0 0 0 2px var(--c-accent);
    border-color: var(--c-accent);
  }

  .row1 {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2px;
  }
  .day { font-size: 15px; font-weight: 700; color: var(--c-text); font-variant-numeric: tabular-nums; }
  .cell.sun .day { color: #E53935; }
  .cell.sat .day { color: #1E88E5; }
  .wx { font-size: 14px; line-height: 1; }
  .fdot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
    background: #b0bec5;
  }
  .fdot.good { background: #2e7d32; }
  .fdot.fair { background: #f9a825; }
  .fdot.poor { background: #b0bec5; }
  .fdot.danger { background: #c62828; }
  .row1 .fdot { margin-left: 3px; margin-right: auto; }
  .fish-pick { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .summary b.good { color: var(--c-good-fg); }
  .fish-legend { display: inline-flex; align-items: center; gap: 3px; }
  footer.legend .fish-legend i.fdot { width: 8px; height: 8px; border-radius: 50%; margin-left: 4px; }

  .phase {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 2px;
    white-space: nowrap;
  }
  .mul {
    font-size: 11px;
    font-weight: 700;
    color: var(--phase, #9E9E9E);
  }
  .lunar { font-size: 9px; color: var(--c-muted); }

  .low-time {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    color: var(--c-text-2);
    margin-top: auto;
  }
  .low-cm {
    font-size: 10px;
    color: var(--c-muted);
    font-variant-numeric: tabular-nums;
  }
  .low-cm.tiny { color: #EF6C00; font-weight: 700; }
  .low-cm.minus { color: #D84315; }

  .range {
    display: block;
    height: 4px;
    margin-top: 3px;
    border-radius: 2px;
    background: var(--c-line);
    overflow: hidden;
  }
  .range i {
    display: block;
    height: 100%;
    border-radius: 2px;
    background: var(--phase, #90A4AE);
    opacity: 0.85;
  }

  .skeleton {
    display: block;
    height: 9px;
    border-radius: 4px;
    margin-top: auto;
    background: linear-gradient(90deg, var(--c-line) 25%, var(--c-surface-2) 50%, var(--c-line) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.2s infinite linear;
  }
  .skeleton.short { width: 60%; margin-top: 3px; }
  @keyframes shimmer {
    from { background-position: 200% 0; }
    to { background-position: -200% 0; }
  }
  @media (prefers-reduced-motion: reduce) {
    .skeleton { animation: none; }
  }
  .placeholder { font-size: 11px; color: var(--c-muted); margin-top: auto; }
  .placeholder.err { color: #d32f2f; }

  footer.legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    padding: 8px 12px;
    border-top: 1px solid var(--c-line);
    background: var(--c-surface-2);
    font-size: 11px;
    color: var(--c-muted);
  }
  footer.legend span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  footer.legend i {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    display: inline-block;
  }
  footer.legend i.bar {
    width: 18px;
    height: 4px;
    border-radius: 2px;
    background: #90A4AE;
  }
  footer .region-note {
    margin-left: auto;
    color: var(--c-muted);
    font-size: 10px;
  }

  @media (max-width: 600px) {
    .modal {
      width: 100vw;
      height: 100dvh;
      max-height: 100dvh;
      border-radius: 0;
    }
    .grid {
      flex: 1;
      grid-auto-rows: 1fr;
      gap: 3px;
      padding: 6px;
    }
    .cell { min-height: 0; padding: 5px 4px 4px; border-radius: 8px; }
    .day { font-size: 14px; }
    .wx { font-size: 12px; }
    .lunar { display: none; }
    .mul { font-size: 11px; }
    .low-time { font-size: 10px; letter-spacing: -0.3px; }
    .low-cm { font-size: 10px; }
    .summary { font-size: 11px; }
    .today-btn { right: 8px; }
    footer.legend { font-size: 10px; gap: 4px 8px; }
    footer .region-note { margin-left: 0; width: 100%; }
  }
</style>
