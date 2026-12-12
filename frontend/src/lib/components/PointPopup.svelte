<script lang="ts">
  // 지도 아무 곳을 눌렀을 때의 날씨·바다 정보. 물때는 관측소에만 있으므로
  // 가장 가까운 관측소와 거리를 보여 주고 [물때 보기]로 이어 준다.
  import { createEventDispatcher, onMount, tick } from 'svelte';
  import type { Conditions, Station } from '$lib/api';
  import { fetchConditionsAt, regionColor } from '$lib/api';
  import WeatherBlock from './WeatherBlock.svelte';
  import FishIndex from './FishIndex.svelte';
  import AlertBanner from './AlertBanner.svelte';
  import ShareButton from './ShareButton.svelte';
  import { pointLink } from '$lib/share';
  import { speciesId } from '$lib/fishing';
  import { alertZones, pointAlerts } from '$lib/warnings';
  import { getLunarInfo } from '$lib/lunar';
  import { lang, placeName, stationName, t, zoneName } from '$lib/i18n';

  export let lat: number;
  export let lon: number;
  export let stations: Station[] = [];
  /** 하단 시트 안에서는 폭을 화면에 맞춘다. */
  export let fluid = false;

  const dispatch = createEventDispatcher<{ pickStation: Station; loaded: undefined }>();

  let conditions: Conditions | null = null;
  let place: string | null = null;
  let landByAddress = false;
  let loading = true;
  let error: string | null = null;

  // 두 지점 사이 거리 (km, 하버사인)
  function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
    const R = 6371;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(bLat - aLat);
    const dLon = toRad(bLon - aLon);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  $: nearest = stations.length
    ? stations
        .map((s) => ({ s, km: distanceKm(lat, lon, s.lat, s.lon) }))
        .reduce((a, b) => (b.km < a.km ? b : a))
    : null;
  // 주소가 있으면 육지. 주소를 못 찾았어도 바다 값이 없으면 육지로 본다
  $: onLand =
    landByAddress ||
    (conditions != null && conditions.sea_temperature == null && conditions.wave_height == null);

  const today = new Date();
  $: alerts = onLand ? [] : pointAlerts($alertZones, stations, lat, lon);
  $: lunarTier = nearest ? getLunarInfo(today, nearest.s.region).tier : null;

  const fmt = (v: number, pos: string, neg: string) => `${v >= 0 ? pos : neg}${Math.abs(v).toFixed(2)}°`;

  onMount(async () => {
    try {
      const r = await fetchConditionsAt(lat, lon);
      conditions = r.conditions;
      place = r.place;
      landByAddress = r.on_land;
    } catch (e: any) {
      error = '날씨 정보를 불러오지 못했습니다.'; // 화면에서 번역
    } finally {
      loading = false;
      // 내용이 커졌으니 팝업 위치를 다시 맞추게 알린다 (화면 밖·버튼 줄 아래로 가려지지 않게)
      await tick();
      dispatch('loaded');
    }
  });
</script>

<div class="popup" class:fluid>
  <header>
    <div class="title-row">
      <h3>{place ? placeName($lang, place) : $t('선택한 지점')}</h3>
      <ShareButton title={$t('{place} 바다 날씨', { place: place ? placeName($lang, place) : $t('선택한 지점') })} link={() => pointLink(lat, lon, $speciesId)} />
    </div>
    <span class="coord">{fmt(lat, $t('북위 '), $t('남위 '))} · {fmt(lon, $t('동경 '), $t('서경 '))}</span>
  </header>

  <AlertBanner {alerts} />

  {#if loading}
    <div class="state" role="status">{$t('날씨 불러오는 중…')}</div>
  {:else if error}
    <div class="state error" role="alert">{$t(error)}</div>
  {:else if conditions}
    <div class="now-tag">{$t('지금 기준')}</div>
    <WeatherBlock {conditions} showSea={!onLand} />
    {#if onLand}
      <p class="note">{$t('육지라 수온·파고는 보여 주지 않습니다.')}</p>
    {:else}
      <FishIndex
        month={today.getMonth() + 1}
        date={today}
        region={nearest?.s.region ?? null}
        tier={lunarTier}
        {conditions}
        alerts={alerts.map((z) => `${$t(z.kind)} · ${zoneName($lang, z.name)}`)}
        basis="지금 날씨 · 물때는 가장 가까운 관측소 해역 기준"
      />
    {/if}
  {/if}

  {#if nearest}
    <div class="nearest">
      <div>
        <div class="near-label">{$t('가장 가까운 관측소')}</div>
        <div class="near-name">
          <span class="dot" style="background: {regionColor(nearest.s.region)}"></span>
          {stationName($lang, nearest.s.code, nearest.s.name)}
          <span class="km">{nearest.km < 10 ? nearest.km.toFixed(1) : Math.round(nearest.km)}km</span>
        </div>
      </div>
      <button class="tide-btn" on:click={() => dispatch('pickStation', nearest.s)}>{$t('물때 보기')}</button>
    </div>
  {/if}

  <p class="source">{$t('Open-Meteo 격자 예보값(약 10km 단위)이라 해안 가까이는 실제와 다를 수 있습니다. 만조·간조는 관측소에서만 볼 수 있습니다.')}</p>
</div>

<style>
  .popup {
    width: 300px;
    max-width: 100%;
    padding: 4px;
    font-family: inherit;
  }
  .popup.fluid { width: auto; }
  .popup.fluid header { padding-right: 44px; }
  header {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 4px 10px;
    border-bottom: 1px solid var(--c-line);
    margin-bottom: 10px;
  }
  h3 { margin: 0; font-size: 17px; color: var(--c-text); }
  .title-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
  .coord { font-size: 11px; color: var(--c-muted); font-variant-numeric: tabular-nums; }
  .now-tag {
    font-size: 10px;
    font-weight: 600;
    color: var(--c-good-fg);
    margin: 0 0 4px 2px;
  }
  .state { padding: 18px 0; text-align: center; color: var(--c-muted); font-size: 13px; }
  .state.error { color: #d32f2f; }
  .note {
    margin: 0 0 8px;
    font-size: 11px;
    color: var(--c-fair-fg);
    background: var(--c-fair-bg);
    border-radius: 6px;
    padding: 5px 8px;
  }
  .nearest {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    background: var(--c-surface-2);
    border-radius: 10px;
    padding: 8px 10px;
    margin-bottom: 8px;
  }
  .near-label { font-size: 10px; color: var(--c-muted); }
  .near-name {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    font-weight: 700;
    color: var(--c-text);
  }
  .dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
  .km { font-size: 11px; font-weight: 500; color: var(--c-muted); }
  .tide-btn {
    flex: none;
    min-height: 36px;
    padding: 0 14px;
    border: none;
    border-radius: 18px;
    background: linear-gradient(90deg, #003D5C 0%, #0077BE 100%);
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    font-family: inherit;
  }
  .tide-btn:focus-visible { outline: 2px solid #FFB800; outline-offset: 2px; }
  .source { margin: 0; font-size: 10px; color: var(--c-muted); line-height: 1.4; }
</style>
