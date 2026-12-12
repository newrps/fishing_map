<script lang="ts">
  import { onMount } from 'svelte';
  import Map from '$lib/components/Map.svelte';
  import MonthCalendar from '$lib/components/MonthCalendar.svelte';
  import { fetchStations, fetchTide, fetchConditions, fetchWindGrid } from '$lib/api';
  import type { Station, TideResponse, Conditions, WindGrid } from '$lib/api';
  import { ALL_ID, GRADE_COLOR, closedOn, findSpecies, speciesByMonth, speciesId } from '$lib/fishing';
  import { availableDays, fetchSeaGrid, gradeCells, gradeStations, warnCells, type SeaGrid } from '$lib/seamap';
  import { readShare } from '$lib/share';
  import { LANGS, lang, stationName, t, weekdayShort, zoneName } from '$lib/i18n';
  import { alertZones, fetchWarnings, fmtKmaTime, marineZones, stationAlerts, type WarningsResponse } from '$lib/warnings';

  let stations: Station[] = [];
  let selected: Station | null = null;
  let tide: TideResponse | null = null;
  let conditions: Conditions | null = null;
  let loadingTide = false;
  let tideError: string | null = null;
  let loadStationsError: string | null = null;

  // 관측소 + 날짜별 물때 캐시 — key: `${code}:${ymd}`
  let tideCache: Record<string, TideResponse> = {};
  // 진행 중인 페치 (중복 요청 방지)
  let tideInflight: Record<string, Promise<TideResponse>> = {};

  // 날짜별 날씨/수온 캐시 — key: `${code}:${ymd}`
  let conditionsCache: Record<string, Conditions> = {};
  let conditionsInflight: Record<string, Promise<Conditions>> = {};

  // 처음 선택 시 — 양쪽으로 적당히
  const WINDOW_NEUTRAL = [-3, -2, -1, 1, 2, 3, 4, 5, 6, 7];
  // ›로 미래 이동 중 — 앞으로 길게
  const WINDOW_FORWARD = [-1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  // ‹로 과거 이동 중 — 뒤로 길게
  const WINDOW_BACKWARD = [-11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 1];

  function todayYMD(): string {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }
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
  let selectedDate: string = todayYMD();

  // 캐시 히트면 즉시 resolve, 진행 중이면 그 promise, 없으면 새로 페치
  function ensureTide(code: string, ymd: string): Promise<TideResponse> {
    const key = `${code}:${ymd}`;
    if (tideCache[key]) return Promise.resolve(tideCache[key]);
    if (tideInflight[key]) return tideInflight[key];
    const p = fetchTide(code, ymd)
      .then((t) => {
        if (selected?.code === code) {
          tideCache = { ...tideCache, [key]: t };
        }
        return t;
      })
      .finally(() => {
        delete tideInflight[key];
      });
    tideInflight[key] = p;
    return p;
  }

  function ensureConditions(code: string, ymd: string): Promise<Conditions> {
    const key = `${code}:${ymd}`;
    if (conditionsCache[key]) return Promise.resolve(conditionsCache[key]);
    if (conditionsInflight[key]) return conditionsInflight[key];
    const p = fetchConditions(code, ymd)
      .then((c) => {
        if (selected?.code === code) {
          conditionsCache = { ...conditionsCache, [key]: c };
        }
        return c;
      })
      .finally(() => {
        delete conditionsInflight[key];
      });
    conditionsInflight[key] = p;
    return p;
  }

  // direction: -1=과거, +1=미래, 0=양방향
  function prefetchAround(code: string, centerYmd: string, direction = 0) {
    const offsets =
      direction > 0 ? WINDOW_FORWARD :
      direction < 0 ? WINDOW_BACKWARD :
      WINDOW_NEUTRAL;
    const center = ymdToDate(centerYmd);
    for (const offset of offsets) {
      const d = new Date(center);
      d.setDate(d.getDate() + offset);
      const ymd = dateToYmd(d);
      ensureTide(code, ymd).catch(() => {/* silent */});
      ensureConditions(code, ymd).catch(() => {/* silent */});
    }
  }

  // ── 어종 (한 번에 하나만) ─────────────────────────────────────
  // 버튼은 이번 달 제철 어종을 먼저, 나머지는 뒤에 옅게
  const todayDate = new Date();
  const thisMonth = todayDate.getMonth() + 1;
  const byMonth = speciesByMonth(todayDate);
  // ── 날짜 고르기 (오늘 / 내일 / 이번 주말). 0=오늘, 최대 6일 뒤까지 ────────────
  let pickedDay = 0;
  function dayDate(i: number): Date {
    return new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() + i);
  }
  $: dayOptions = (() => {
    const n = availableDays(seaGrid);
    const opts: { i: number; label: string; long: string }[] = [];
    for (let i = 0; i < Math.min(n, 7); i++) {
      const d = dayDate(i);
      const wk = d.getDay() === 0 || d.getDay() === 6;
      const dw = weekdayShort($lang, d.getDay());
      if (i === 0) opts.push({ i, label: $t('오늘'), long: $t('오늘') });
      else if (i === 1) opts.push({ i, label: wk ? $t('내일({dw})', { dw }) : $t('내일'), long: $t('내일') });
      else if (wk) opts.push({ i, label: $t('{dw} {d}일', { dw, d: d.getDate() }), long: $t('{d}일({dw})', { dw, d: d.getDate() }) });
    }
    return opts;
  })();
  $: if (pickedDay >= availableDays(seaGrid)) pickedDay = 0;
  $: pickedLabel = dayOptions.find((o) => o.i === pickedDay)?.long ?? $t('오늘');
  function pickDay(i: number) {
    pickedDay = i;
    // 관측소 팝업도 그 날짜로 맞춘다
    const ymd = dateToYmd(dayDate(i));
    if (selected) handleDateChange(new CustomEvent('dateChange', { detail: ymd }));
    else selectedDate = ymd;
  }
  $: closedToday = species ? closedOn(species.id, dayDate(pickedDay)) : null;
  $: species = findSpecies($speciesId);

  let fitTarget: { bounds: [[number, number], [number, number]]; ts: number } | null = null;
  function pickSpecies(id: string) {
    speciesId.set(id);
    const sp = findSpecies(id);
    if (!sp) return;
    // 그 어종의 주 해역 관측소가 다 보이게 지도를 맞춘다
    const pts = stations.filter((s) => sp.regions.includes(s.region));
    if (!pts.length) return;
    const lats = pts.map((s) => s.lat);
    const lons = pts.map((s) => s.lon);
    fitTarget = {
      bounds: [
        [Math.min(...lats), Math.min(...lons)],
        [Math.max(...lats), Math.max(...lons)]
      ],
      ts: Date.now()
    };
  }

  // ── 기상특보 (서버 10분 캐시). 바다 특보만 쓴다 ─────────────────
  let warn: WarningsResponse | null = null;
  async function loadWarnings() {
    try {
      warn = await fetchWarnings();
    } catch {
      // 특보를 못 받으면 표시만 하지 않는다 (출조 지수는 바람·파고 기준으로 계속 계산)
    }
  }
  onMount(() => {
    loadWarnings();
    const id = setInterval(loadWarnings, 10 * 60 * 1000);
    return () => clearInterval(id);
  });
  $: zones = marineZones(warn);
  $: alertZones.set(zones);
  $: warnedCodes = new Set(stations.filter((s) => stationAlerts(zones, s.code).length).map((s) => s.code));
  $: alertGroups = Object.entries(
    zones.reduce<Record<string, string[]>>((acc, z) => {
      (acc[z.kind] ??= []).includes(z.name) || acc[z.kind].push(z.name);
      return acc;
    }, {})
  );
  $: alertSummary = alertGroups.map(([k, names]) => $t('{kind} {n}곳', { kind: $t(k), n: names.length })).join(' · ');

  // 바다 칸 수온·파고(서버 3시간 캐시)와 바람 격자(1시간 캐시). 어종을 골랐거나 특보가 있을 때만 받는다
  let seaGrid: SeaGrid | null = null;
  let windGrid: WindGrid | null = null;
  let gridLoading = false;
  let gridError = false;
  let gridLoadedAt = 0;
  const GRID_REFRESH_MS = 30 * 60 * 1000;
  async function loadGrids() {
    gridLoading = true;
    gridError = false;
    try {
      const [sea, wind] = await Promise.allSettled([fetchSeaGrid(), fetchWindGrid()]);
      if (sea.status === 'fulfilled') seaGrid = sea.value;
      else gridError = true;
      if (wind.status === 'fulfilled') windGrid = wind.value; // 바람이 없어도 수온·파고로 계산
      gridLoadedAt = Date.now();
    } finally {
      gridLoading = false;
    }
  }
  $: if ((species || zones.length) && !gridLoading && (!seaGrid || Date.now() - gridLoadedAt > GRID_REFRESH_MS) && !gridError) loadGrids();
  onMount(() => {
    const id = setInterval(() => {
      if ((species || zones.length) && Date.now() - gridLoadedAt > GRID_REFRESH_MS) loadGrids();
    }, 60_000);
    return () => clearInterval(id);
  });

  // 어종을 고르면 출조 지수 영역(특보 포함), "전체"면 특보 구역만 칠한다
  $: fishCells = !seaGrid
    ? null
    : species
      ? gradeCells(seaGrid, windGrid, species.id, zones, stations, pickedDay)
      : zones.length
        ? warnCells(seaGrid, zones, stations)
        : null;
  $: stationGrades = species && seaGrid ? gradeStations(seaGrid, windGrid, stations, species.id, zones, pickedDay) : null;
  $: goodSpots = stationGrades
    ? stations
        .filter((s) => stationGrades![s.code]?.grade === 'good')
        .sort((a, b) => stationGrades![b.code].score - stationGrades![a.code].score)
        .slice(0, 5)
    : [];
  $: fairCount = stationGrades ? Object.values(stationGrades).filter((a) => a.grade === 'fair').length : 0;
  function pickSpot(s: Station) {
    handleSelect(new CustomEvent('select', { detail: s }));
  }

  // 공유 링크로 들어온 지도 지점
  let openPointAt: { lat: number; lon: number; ts: number } | null = null;

  onMount(async () => {
    try {
      stations = await fetchStations();
    } catch (e: any) {
      loadStationsError = e.message ?? String(e);
      return;
    }
    // 공유 링크 (?st=관측소&d=날짜&f=어종 또는 ?lat=&lon=&f=)
    const share = readShare(window.location.search, new Set(stations.map((s) => s.code)));
    if (share.species) speciesId.set(share.species);
    if (share.station) {
      const st = stations.find((s) => s.code === share.station)!;
      if (share.date) selectedDate = share.date;
      handleSelect(new CustomEvent('select', { detail: st }));
    } else if (share.point) {
      openPointAt = { ...share.point, ts: Date.now() };
    }
  });

  async function handleSelect(e: CustomEvent<Station>) {
    selected = e.detail;
    tide = null;
    conditions = null;
    tideError = null;
    loadingTide = true;
    tideCache = {};
    conditionsCache = {};

    const code = selected.code;
    try {
      const [t, c] = await Promise.allSettled([
        ensureTide(code, selectedDate),
        ensureConditions(code, selectedDate)
      ]);
      if (selected?.code !== code) return;
      if (t.status === 'fulfilled') tide = t.value;
      else tideError = t.reason?.message ?? String(t.reason);
      if (c.status === 'fulfilled') conditions = c.value;
    } finally {
      loadingTide = false;
    }

    prefetchAround(code, selectedDate);
  }

  async function handleDateChange(e: CustomEvent<string>) {
    if (!selected) {
      selectedDate = e.detail;
      return;
    }
    const code = selected.code;
    const oldDate = selectedDate;
    selectedDate = e.detail;
    const direction = selectedDate > oldDate ? 1 : selectedDate < oldDate ? -1 : 0;
    const key = `${code}:${selectedDate}`;

    // 양쪽 캐시 히트면 즉시 표시
    if (tideCache[key] && conditionsCache[key]) {
      tide = tideCache[key];
      conditions = conditionsCache[key];
      tideError = null;
      prefetchAround(code, selectedDate, direction);
      return;
    }

    // 일부 또는 전부 캐시 미스 — 인플라이트 promise 기다리거나 새로 페치
    tide = tideCache[key] ?? null;
    conditions = conditionsCache[key] ?? null;
    tideError = null;
    loadingTide = !tide; // tide가 이미 있으면 로딩 표시 생략
    try {
      const [t, c] = await Promise.allSettled([
        ensureTide(code, selectedDate),
        ensureConditions(code, selectedDate)
      ]);
      if (selected?.code !== code || selectedDate !== e.detail) return;
      if (t.status === 'fulfilled') tide = t.value;
      else tideError = t.reason?.message ?? String(t.reason);
      if (c.status === 'fulfilled') conditions = c.value;
    } finally {
      loadingTide = false;
    }
    prefetchAround(code, selectedDate, direction);
  }

  // 범례: PC는 펼쳐서, 휴대폰은 접어서 시작
  let legendOpen = true;
  // 처음 방문 안내: 한 번 보여 주고 10초 뒤(또는 관측소를 누르면) 사라진다
  const HINT_KEY = 'fishing-map:hint-seen';
  let showHint = false;
  function hideHint() {
    showHint = false;
  }
  onMount(() => {
    legendOpen = window.innerWidth > 480;
    try {
      // 처음 방문에만: 보여 주는 순간 본 것으로 기록 (10초 안에 떠나도 다시 안 나옴)
      showHint = localStorage.getItem(HINT_KEY) !== '1';
      if (showHint) localStorage.setItem(HINT_KEY, '1');
    } catch {
      showHint = true;
    }
    const t = setTimeout(hideHint, 10_000);
    return () => clearTimeout(t);
  });
  $: if (selected) hideHint();

  // 바람 흐름: 기본으로 켠다. 사용자가 끄면 이 브라우저에서는 꺼진 상태를 기억한다.
  const WIND_KEY = 'fishing-map:wind';
  let showWind = true;
  let windTime = '';
  let windError: string | null = null;
  onMount(() => {
    try {
      if (localStorage.getItem(WIND_KEY) === 'off') showWind = false;
    } catch {
      // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)는 기본값(켜짐) 그대로
    }
  });
  function toggleWind() {
    showWind = !showWind;
    windError = null;
    try {
      localStorage.setItem(WIND_KEY, showWind ? 'on' : 'off');
    } catch {
      // 기억만 못 할 뿐 켜고 끄기는 된다
    }
  }

  // 월간 캘린더 모달
  let monthOpen = false;
  function openMonth() { if (selected) monthOpen = true; }
  function closeMonth() { monthOpen = false; }

  async function pickMonthDate(e: CustomEvent<string>) {
    const ymd = e.detail;
    if (!selected) return;
    monthOpen = false;
    // handleDateChange와 동일 흐름 재사용
    await handleDateChange(new CustomEvent('dateChange', { detail: ymd }));
  }
</script>

<!-- 풀스크린 맵 -->
<main class="full-map">
  <Map
    {stations}
    {selected}
    {tide}
    {conditions}
    {selectedDate}
    {fitTarget}
    {openPointAt}
    {fishCells}
    {stationGrades}
    fishGrid={fishCells ? seaGrid : null}
    {warnedCodes}
    speciesRegions={species?.regions ?? null}
    loading={loadingTide}
    error={tideError}
    on:select={handleSelect}
    on:dateChange={handleDateChange}
    on:openMonth={openMonth}
    {showWind}
    on:windLoaded={(e) => (windTime = e.detail.time.slice(11, 16))}
    on:windFailed={(e) => (windError = e.detail)}
  />

  {#if monthOpen && selected}
    <MonthCalendar
      station={selected}
      {selectedDate}
      {ensureTide}
      {ensureConditions}
      on:close={closeMonth}
      on:pick={pickMonthDate}
    />
  {/if}

  <!-- 좌상단 브랜드 + 필터 오버레이 -->
  <div class="overlay top-left">
    <div class="brand">
      <svg viewBox="0 0 40 40" class="logo-icon" aria-hidden="true">
        <defs>
          <linearGradient id="seaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#4FC3F7" />
            <stop offset="100%" stop-color="#0277BD" />
          </linearGradient>
        </defs>
        <circle cx="20" cy="20" r="19" fill="url(#seaGrad)" />
        <path d="M4 24 Q10 20 16 24 T28 24 T40 24 V40 H4 Z" fill="#fff" opacity="0.25" />
        <path d="M4 28 Q10 24 16 28 T28 28 T40 28 V40 H4 Z" fill="#fff" opacity="0.4" />
        <circle cx="29" cy="13" r="3.5" fill="#FFE082" />
      </svg>
      <h1>{$t('Ps물때지도')}</h1>
    </div>
    <div class="species-bar">
      <!-- 휴대폰에서는 로고 줄을 없애고 이 아이콘만 보인다 -->
      <svg viewBox="0 0 40 40" class="bar-logo" aria-hidden="true">
        <defs>
          <linearGradient id="seaGrad2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#4FC3F7" />
            <stop offset="100%" stop-color="#0277BD" />
          </linearGradient>
        </defs>
        <circle cx="20" cy="20" r="19" fill="url(#seaGrad2)" />
        <path d="M4 24 Q10 20 16 24 T28 24 T40 24 V40 H4 Z" fill="#fff" opacity="0.25" />
        <path d="M4 28 Q10 24 16 28 T28 28 T40 28 V40 H4 Z" fill="#fff" opacity="0.4" />
        <circle cx="29" cy="13" r="3.5" fill="#FFE082" />
      </svg>
      <div class="chips" role="radiogroup" aria-label={$t('어종 (하나만 고를 수 있음)')}>
        <button
          class="chip"
          class:on={$speciesId === ALL_ID}
          role="radio"
          aria-checked={$speciesId === ALL_ID}
          on:click={() => pickSpecies(ALL_ID)}>{$t('전체')}</button>
        <span class="group-label" aria-hidden="true">{$t('{m}월 제철', { m: thisMonth })}</span>
        {#each byMonth.inSeason as s}
          <button
            class="chip"
            class:on={$speciesId === s.id}
            role="radio"
            aria-checked={$speciesId === s.id}
            on:click={() => pickSpecies(s.id)}>{$t(s.name)}</button>
        {/each}
        <span class="sep" aria-hidden="true"></span>
        {#each byMonth.others as s}
          {@const shut = closedOn(s.id, todayDate)}
          <button
            class="chip off-season"
            class:shut
            class:on={$speciesId === s.id}
            role="radio"
            aria-checked={$speciesId === s.id}
            title={shut ? $t('금어기 {period}', { period: $t(shut.text) }) : $t('{m}월은 제철이 아님', { m: thisMonth })}
            on:click={() => pickSpecies(s.id)}>{#if shut}🚫 {/if}{$t(s.name)}</button>
        {/each}
      </div>
      <button
        class="jump-btn wind-btn"
        class:on={showWind}
        aria-pressed={showWind}
        on:click={toggleWind}
        title={$t('바다 바람 흐름 보기')}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" class="wind-icon">
          <path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
        {$t('바람')}
      </button>
    </div>
    {#if species || alertGroups.length}
    <div class="info-row">
    {#if alertGroups.length}
      <details class="alert-pill">
        <summary>⚠ {alertSummary}</summary>
        <div class="alert-pop" role="note">
          {#each alertGroups as [kind, names]}
            <p><b>{$t(kind)}</b> {names.map((n) => zoneName($lang, n)).join(', ')}</p>
          {/each}
          {#if warn?.note}<p class="note">{#if $lang !== 'ko'}<small>({$t('한국어 원문')})</small> {/if}{warn.note.replace(/^o\s*/, '')}</p>{/if}
          <small>
            {$t('기상청 {time} 발표 · 지도의 빨간 구역은 해역 이름으로 대략 맞춘 것입니다.', { time: fmtKmaTime(warn?.issued ?? '', $lang) })}
            <a href="https://www.weather.go.kr/" target="_blank" rel="noopener noreferrer">{$t('기상청 날씨누리')}</a>
          </small>
        </div>
      </details>
    {/if}
    {#if species}
      <div class="good-spots" aria-live="polite">
        {#if dayOptions.length > 1}
          <span class="days" role="radiogroup" aria-label={$t('날짜')}>
            {#each dayOptions as o}
              <button class="day" class:on={pickedDay === o.i} role="radio" aria-checked={pickedDay === o.i} on:click={() => pickDay(o.i)}>{o.label}</button>
            {/each}
          </span>
        {/if}
        {#if closedToday}
          <b class="shut-text">🚫 {$t('{name} 금어기 {period} · 포획 금지', { name: $t(species.name), period: $t(closedToday.text) })}</b>
        {:else}
        <b>{$t('{day} {name} 좋은 곳', { day: pickedLabel, name: $t(species.name) })}</b>
        {/if}
        {#if closedToday}
          <!-- 금어기에는 좋은 곳을 보여 주지 않는다 -->
        {:else if gridLoading && !seaGrid}
          <span class="muted">{$t('계산 중…')}</span>
        {:else if gridError && !seaGrid}
          <span class="muted">{$t('바다 정보를 불러오지 못했습니다')}</span>
        {:else if goodSpots.length}
          {#each goodSpots as s}
            <button class="spot" on:click={() => pickSpot(s)}>{stationName($lang, s.code, s.name)}</button>
          {/each}
        {:else}
          <span class="muted">{$t('없습니다')}{fairCount ? ' · ' + $t('보통 {n}곳', { n: fairCount }) : ''}</span>
        {/if}
      </div>
    {/if}
    </div>
    {/if}
  </div>

  <!-- 범례: 하나의 카드로 합치고 접을 수 있게 (휴대폰은 처음에 접힘) -->
  {#if (species && seaGrid) || (fishCells && alertGroups.length) || showWind}
  <details class="overlay bottom-left legend-card" bind:open={legendOpen}>
    <summary>{$t('범례')}</summary>
  {#if !species && fishCells && alertGroups.length}
    <div class="fish-legend" role="note">
      <div class="wind-scale">
        <span><i style="background:{GRADE_COLOR.danger}"></i>{$t('기상특보 구역 (대략)')}</span>
      </div>
    </div>
  {/if}
  {#if species && seaGrid}
    <div class="fish-legend" role="note">
      <div class="wind-scale">
        <b>{$t('{name} 출조 지수', { name: $t(species.name) })}</b>
        <span><i style="background:{GRADE_COLOR.good}"></i>{$t('좋음')}</span>
        <span><i style="background:{GRADE_COLOR.fair}"></i>{$t('보통')}</span>
        <span><i style="background:{GRADE_COLOR.danger}"></i>{$t('주의')}</span>
      </div>
      <small>{$t('칠하지 않은 바다는 별로 · 지도 색·좋은 곳은 약 50km 칸 대략값이라 관측소 팝업(그 지점 예보)과 다를 수 있음')} · {pickedDay === 0 ? $t('{time} 기준', { time: seaGrid.time.slice(11, 16) }) : $t('{day} 낮(05~19시) 최대 바람·파고 예보', { day: pickedLabel })}</small>
    </div>
  {/if}
  {#if showWind}
    <div class="wind-legend" role="note">
      {#if windError}
        <span class="wind-err">{$t('바람 정보를 불러오지 못했습니다')}</span>
      {:else}
        <div class="wind-scale">
          <span><i style="background:#00796B"></i>~4</span>
          <span><i style="background:#D6A000"></i>4~8</span>
          <span><i style="background:#EF6C00"></i>8~14</span>
          <span><i style="background:#D32F2F"></i>14~ m/s</span>
        </div>
        <small>{windTime ? $t('{time} 기준', { time: windTime }) + ' · ' : ''}{$t('지상 10m 바람')} · Open-Meteo</small>
      {/if}
    </div>
  {/if}
  </details>
  {/if}

  {#if loadStationsError}
    <div class="overlay bottom-center error-banner">
      ⚠️ {$t('관측소 목록 로드 실패')}: {loadStationsError}
    </div>
  {/if}

  <!-- 언어 고르기 (오른쪽 위 지도 종류 버튼 아래) -->
  <details class="overlay lang-pick">
    <summary aria-label="Language / 언어">
      <!-- 이모지(🌐)는 기기마다 높이가 달라 어긋나 보여서 선 아이콘을 쓴다 -->
      <svg class="globe" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8" />
        <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9M12 3c-2.5 2.6-3.8 5.6-3.8 9s1.3 6.4 3.8 9" fill="none" stroke="currentColor" stroke-width="1.8" />
      </svg>
      <span>{LANGS.find((l) => l.id === $lang)?.label}</span>
    </summary>
    <div class="lang-list" role="radiogroup" aria-label="Language">
      {#each LANGS as l}
        <button
          role="radio"
          aria-checked={$lang === l.id}
          class:on={$lang === l.id}
          lang={l.html}
          on:click={(e) => {
            lang.set(l.id);
            e.currentTarget.closest('details')?.removeAttribute('open');
          }}>{l.label}</button>
      {/each}
    </div>
  </details>

  <!-- 처음 방문할 때만 잠깐 보이는 안내 -->
  {#if showHint}
    <div class="overlay bottom-right hint-card" role="status">
      <small>{$t('점이나 바다를 누르면 물때·날씨가 나와요')}</small>
    </div>
  {/if}
</main>

<style>
  .full-map {
    position: fixed;
    inset: 0;
    overflow: hidden;
  }
  /* Map의 .map div가 부모 100%를 채우도록 */
  :global(.full-map > .map) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .overlay {
    position: absolute;
    z-index: 500;
    pointer-events: none;
  }
  .overlay > * { pointer-events: auto; }

  .top-left {
    top: 16px;
    left: 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: flex-start;
  }

  .brand {
    background: var(--c-panel);
    backdrop-filter: blur(10px);
    border-radius: 12px;
    padding: 8px 14px;
    display: flex;
    align-items: center;
    gap: 10px;
    box-shadow: 0 2px 12px var(--c-shadow);
  }
  .logo-icon {
    width: 32px;
    height: 32px;
  }
  .bar-logo { display: none; width: 30px; height: 30px; flex: none; align-self: center; }
  .brand h1 {
    margin: 0;
    font-size: 18px;
    color: var(--c-text);
    font-weight: 700;
    letter-spacing: -0.5px;
  }

  .species-bar {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    background: var(--c-panel);
    backdrop-filter: blur(10px);
    border-radius: 20px;
    padding: 6px;
    box-shadow: 0 2px 12px var(--c-shadow);
    max-width: 600px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    min-width: 0;
    flex: 1;
  }
  .chip {
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    color: var(--c-text);
    background: transparent;
    border: 1.5px solid var(--c-border);
    border-radius: 14px;
    padding: 4px 11px;
    min-height: 32px;
    cursor: pointer;
    white-space: nowrap;
    flex: none;
  }
  .chip:hover { background: rgba(0, 61, 92, 0.06); }
  .chip.off-season { color: var(--c-muted); border-color: var(--c-border); font-weight: 500; }
  .chip.on { background: var(--c-accent); border-color: #003d5c; color: var(--c-on-accent); }
  .chip.shut { color: var(--c-bad-fg); border-color: rgba(198, 40, 40, 0.3); }
  .chip.shut.on { background: #b71c1c; border-color: #b71c1c; color: #fff; }
  .shut-text { color: var(--c-bad-fg); white-space: normal; }
  .chip:focus-visible { outline: 2px solid #ffb800; outline-offset: 2px; }
  .group-label { font-size: 10px; font-weight: 700; color: var(--c-good-fg); padding: 0 2px 0 4px; flex: none; }
  .sep { width: 1px; height: 18px; background: rgba(0, 61, 92, 0.15); margin: 0 3px; flex: none; }
  .good-spots {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    max-width: 600px;
    background: var(--c-panel);
    backdrop-filter: blur(10px);
    border-radius: 16px;
    padding: 6px 10px;
    box-shadow: 0 2px 12px var(--c-shadow);
    font-size: 12px;
    color: var(--c-good-fg);
  }
  .good-spots .muted { color: var(--c-muted); }
  .spot {
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    color: var(--c-good-fg);
    background: var(--c-good-bg);
    border: 1px solid #a5d6a7;
    border-radius: 12px;
    padding: 3px 10px;
    min-height: 28px;
    cursor: pointer;
  }
  .spot:focus-visible { outline: 2px solid #ffb800; outline-offset: 2px; }
  .days {
    display: inline-flex;
    flex: none;
    border: 1px solid var(--c-border);
    border-radius: 12px;
    overflow: hidden;
  }
  .day {
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    color: var(--c-text);
    background: var(--c-surface);
    border: none;
    border-left: 1px solid var(--c-border);
    padding: 3px 9px;
    min-height: 28px;
    cursor: pointer;
    white-space: nowrap;
  }
  .day:first-child { border-left: none; }
  .day.on { background: var(--c-accent); color: var(--c-on-accent); }
  .day:focus-visible { outline: 2px solid #ffb800; outline-offset: -2px; }
  .info-row {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    max-width: 600px;
  }
  .info-row .good-spots { flex: 1; min-width: 0; }
  .alert-pill { position: relative; flex: none; }
  .alert-pill summary {
    list-style: none;
    cursor: pointer;
    background: #c62828;
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    border-radius: 16px;
    padding: 7px 12px;
    min-height: 32px;
    box-sizing: border-box;
    box-shadow: 0 2px 12px rgba(198, 40, 40, 0.3);
    white-space: nowrap;
  }
  .alert-pill summary::-webkit-details-marker { display: none; }
  .alert-pill summary:focus-visible { outline: 2px solid #ffb800; outline-offset: 2px; }
  .alert-pop {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    width: min(340px, calc(100vw - 32px));
    background: var(--c-surface);
    border: 1px solid #ef9a9a;
    border-left: 4px solid #c62828;
    border-radius: 10px;
    padding: 8px 10px;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
    font-size: 12px;
    color: var(--c-bad-fg);
    z-index: 2;
  }
  .alert-pop p { margin: 0 0 4px; line-height: 1.45; }
  .alert-pop .note { color: var(--c-text-2); }
  .alert-pop small { color: var(--c-muted); font-size: 10px; line-height: 1.4; display: block; }
  .alert-pop a { color: var(--c-link); }
  .lang-pick {
    top: 64px;
    right: 10px;
    pointer-events: auto;
  }
  .lang-pick summary {
    list-style: none;
    cursor: pointer;
    background: var(--c-panel);
    color: var(--c-text);
    border: 1px solid var(--c-border);
    border-radius: 14px;
    padding: 5px 10px;
    min-height: 32px;
    font-size: 12px;
    font-weight: 600;
    box-shadow: 0 2px 12px var(--c-shadow);
    white-space: nowrap;
    /* 글자를 버튼 가운데로 */
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    line-height: 1;
  }
  .lang-pick summary::-webkit-details-marker { display: none; }
  .lang-pick .globe { width: 15px; height: 15px; flex: none; display: block; }
  .lang-pick summary:focus-visible { outline: 2px solid #ffb800; outline-offset: 2px; }
  .lang-list {
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    display: flex;
    flex-direction: column;
    background: var(--c-surface);
    border: 1px solid var(--c-line);
    border-radius: 10px;
    overflow: hidden;
    box-shadow: 0 6px 24px var(--c-shadow);
    min-width: 110px;
  }
  .lang-list button {
    font: inherit;
    font-size: 13px;
    text-align: left;
    color: var(--c-text-2);
    background: transparent;
    border: none;
    padding: 9px 12px;
    min-height: 40px;
    cursor: pointer;
  }
  .lang-list button:hover { background: var(--c-surface-2); }
  .lang-list button.on { color: var(--c-text); font-weight: 700; background: var(--c-surface-2); }
  .lang-list button:focus-visible { outline: 2px solid #ffb800; outline-offset: -2px; }
  .legend-card {
    background: var(--c-panel);
    backdrop-filter: blur(10px);
    border-radius: 12px;
    padding: 6px 12px;
    box-shadow: 0 2px 12px var(--c-shadow);
    pointer-events: auto;
    max-width: min(460px, calc(100vw - 32px));
  }
  .legend-card summary {
    font-size: 11px;
    font-weight: 700;
    color: var(--c-text);
    cursor: pointer;
    min-height: 24px;
    display: flex;
    align-items: center;
    list-style-position: inside;
  }
  .legend-card summary:focus-visible { outline: 2px solid #ffb800; outline-offset: 2px; }
  .legend-card[open] summary { margin-bottom: 4px; }
  .legend-card .fish-legend + .wind-legend { border-top: 1px solid var(--c-line); padding-top: 6px; margin-top: 6px; }
  .fish-legend {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 11px;
    color: var(--c-text-2);
  }
  .fish-legend i { height: 10px !important; width: 10px !important; border-radius: 3px !important; opacity: 0.75; }
  .fish-legend small { color: var(--c-muted); font-size: 10px; }
  .jump-btn {
    background: transparent;
    border: 1.5px solid transparent;
    border-radius: 14px;
    padding: 5px 12px;
    font-size: 13px;
    color: var(--c-text);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transition: all 0.15s;
    font-family: inherit;
    font-weight: 500;
  }
  .jump-btn:hover {
    background: rgba(0, 61, 92, 0.08);
    border-color: var(--c);
  }
  .jump-btn:active {
    transform: scale(0.96);
  }

  .bottom-right {
    bottom: 16px;
    right: 16px;
  }
  .bottom-left {
    bottom: 24px;
    left: 16px;
  }

  .wind-btn { border-color: var(--c-border); flex: none; min-height: 32px; }
  .wind-btn.on {
    background: var(--c-accent);
    color: var(--c-on-accent);
    border-color: #003D5C;
  }
  .wind-icon { width: 16px; height: 16px; }
  .jump-btn:focus-visible { outline: 2px solid #FFB800; outline-offset: 2px; }

  .wind-legend {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 11px;
    color: var(--c-text-2);
  }
  .wind-scale { display: flex; gap: 10px; font-variant-numeric: tabular-nums; }
  .wind-scale span { display: inline-flex; align-items: center; gap: 4px; }
  .wind-scale i { width: 14px; height: 3px; border-radius: 2px; display: inline-block; }
  .wind-legend small { color: var(--c-muted); font-size: 10px; }
  .wind-err { color: #c62828; }
  .hint-card {
    background: rgba(0, 61, 92, 0.85);
    color: #fff;
    padding: 6px 12px;
    border-radius: 14px;
    font-size: 11px;
  }

  .bottom-center {
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
  }
  .error-banner {
    background: var(--c-bad-bg);
    color: var(--c-bad-fg);
    border-left: 3px solid #d32f2f;
    padding: 10px 16px;
    border-radius: 8px;
    font-size: 13px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.1);
  }

  @media (max-width: 480px) {
    .bottom-left { left: 8px; bottom: 34px; }
    .wind-scale { gap: 6px; }
    .top-left {
      top: 8px;
      left: 8px;
      right: 8px;
      align-items: stretch;
    }
    /* 휴대폰: 로고 줄을 없애고 어종 줄 왼쪽에 아이콘만 (제목은 화면 낭독기·검색용으로 남김) */
    .brand {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      padding: 0;
    }
    .bar-logo { display: block; }
    /* 휴대폰: 어종 버튼은 한 줄로 두고 옆으로 밀어 넘긴다 */
    /* 오른쪽 위 지도 종류 버튼(약 44px)과 겹치지 않게 */
    .species-bar { max-width: none; align-items: center; margin-right: 52px; }
    /* 휴대폰: 언어 버튼은 오른쪽 아래, 목록은 위로 펼친다 (위쪽 줄과 겹치지 않게) */
    .lang-pick { top: auto; bottom: 34px; right: 8px; }
    .lang-pick .lang-list { top: auto; bottom: calc(100% + 6px); }
    .chips {
      flex-wrap: nowrap;
      overflow-x: auto;
      scrollbar-width: none;
      -webkit-overflow-scrolling: touch;
    }
    .chips::-webkit-scrollbar { display: none; }
    .good-spots { max-width: none; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
    .info-row { max-width: none; }
    .good-spots b, .spot { flex: none; white-space: nowrap; }
    .fish-legend small { display: none; }
  }
</style>
