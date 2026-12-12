<script lang="ts">
  import { onMount, onDestroy, createEventDispatcher, tick } from 'svelte';
  import type { Station, TideResponse, Conditions } from '$lib/api';
  import { regionColor } from '$lib/api';
  import StationPopup from './StationPopup.svelte';
  import BottomSheet from './BottomSheet.svelte';
  import WindLayer from './WindLayer.svelte';
  import PointPopup from './PointPopup.svelte';
  import type { WindGrid, Region } from '$lib/api';
  import FishAreaLayer from './FishAreaLayer.svelte';
  import { GRADE_COLOR, GRADE_LABEL, type Assessment } from '$lib/fishing';
  import type { SeaGrid } from '$lib/seamap';
  import { lang, regionName, stationName, t } from '$lib/i18n';

  export let stations: Station[] = [];
  export let selected: Station | null = null;
  export let tide: TideResponse | null = null;
  export let conditions: Conditions | null = null;
  export let selectedDate: string;
  export let loading = false;
  export let error: string | null = null;
  // 외부에서 카메라 이동 트리거. ts 값이 바뀔 때마다 fly.
  export let flyTarget: { lat: number; lon: number; zoom: number; ts: number } | null = null;
  /** 공유 링크로 들어온 지도 지점 열기 */
  export let openPointAt: { lat: number; lon: number; ts: number } | null = null;
  /** 바람 흐름 애니메이션 켜기 */
  export let showWind = false;
  /** 어종을 고르면: 바다 칸 영역 색, 관측소별 출조 지수, 그 어종의 주 해역 */
  export let fishGrid: SeaGrid | null = null;
  export let fishCells: (Assessment | null)[] | null = null;
  export let stationGrades: Record<string, Assessment> | null = null;
  export let speciesRegions: Region[] | null = null;
  /** 지금 기상특보가 걸린 관측소 (빨간 테두리) */
  export let warnedCodes: Set<string> = new Set();
  /** 이 범위가 다 보이게 지도 맞추기 */
  export let fitTarget: { bounds: [[number, number], [number, number]]; ts: number } | null = null;
  let mapReady = false;

  const dispatch = createEventDispatcher<{
    select: Station;
    dateChange: string;
    openMonth: undefined;
    windLoaded: WindGrid;
    windFailed: string;
  }>();

  let mapEl: HTMLDivElement;
  let map: any;
  let L: any;
  let markersByCode: Record<string, any> = {};
  // 눈에 안 보이는 큰 누름 영역 (점이 작아도 손가락으로 누르기 쉽게)
  let hitByCode: Record<string, any> = {};
  let selectedCode: string | null = null;

  // 점 크기: 휴대폰은 작게, 지도를 넓게 볼수록 조금 더 작게, 확대하면 조금 크게
  function markerRadius(zoom: number, isSelected: boolean): number {
    const base = isMobile ? 5 : 8;
    const byZoom = zoom <= 6 ? -1 : zoom >= 10 ? 1 : 0;
    // 선택은 크기보다 테두리 색(남색)으로 강조한다
    return Math.max(3.5, base + byZoom) + (isSelected ? (isMobile ? 1.5 : 2) : 0);
  }
  function markerWeight(isSelected: boolean): number {
    if (isSelected) return isMobile ? 2 : 2.5;
    return isMobile ? 1.5 : 2;
  }
  const SELECTED_RING = '#003D5C';
  // 어종을 고르면 점 색 = 그 관측소의 오늘 출조 지수, 주 해역이 아니면 흐리게
  function markerFill(s: Station): { fillColor: string; fillOpacity: number } {
    const a = stationGrades?.[s.code];
    const color = stationGrades ? (a ? GRADE_COLOR[a.grade] : '#B0BEC5') : regionColor(s.region);
    const off = speciesRegions != null && !speciesRegions.includes(s.region);
    return { fillColor: color, fillOpacity: off ? 0.35 : 0.95 };
  }
  function restyleMarkers() {
    if (!map) return;
    const z = map.getZoom();
    for (const s of stations) {
      const m = markersByCode[s.code];
      if (!m) continue;
      const sel = s.code === selectedCode;
      m.setRadius(markerRadius(z, sel));
      m.setStyle({ ...markerRing(s.code, sel), ...markerFill(s) });
      if (sel) m.bringToFront();
    }
  }
  $: if (map) stationGrades, speciesRegions, warnedCodes, restyleMarkers();
  // 좋은 곳 목록·특보 표시가 생기면 위쪽 줄이 길어지므로 열린 팝업 위치를 다시 맞춘다
  $: if (map) stationGrades, warnedCodes, $lang, relayoutPopup();
  const WARN_RING = '#C62828';
  function markerRing(code: string, sel: boolean): { color: string; weight: number } {
    if (sel) return { color: SELECTED_RING, weight: markerWeight(true) };
    if (warnedCodes.has(code)) return { color: WARN_RING, weight: markerWeight(false) + 1 };
    return { color: '#fff', weight: markerWeight(false) };
  }
  // 지도 종류 선택 상자: 언어가 바뀌면 이름을 바꿔 다시 만든다
  let layerKeys: string[] = [];
  let allLayers: { base: Record<string, any>; seamark: any } | null = null;
  let layerControl: any = null;
  function buildLayerControl() {
    if (!map || !L || !allLayers) return;
    layerControl?.remove();
    const base: Record<string, any> = {};
    for (const [k, v] of Object.entries(allLayers.base)) base[$t(k)] = v;
    layerControl = L.control
      .layers(base, { [$t('해도 (등대·표지)')]: allLayers.seamark }, { position: 'topright', collapsed: true })
      .addTo(map);
  }
  $: $lang, buildLayerControl();

  let popupEl: HTMLDivElement;        // Svelte 컴포넌트가 마운트되는 컨테이너
  function topOverlayBottom(): number {
    const el = document.querySelector('.overlay.top-left');
    const mapTop = mapEl?.getBoundingClientRect().top ?? 0;
    return el ? Math.round(el.getBoundingClientRect().bottom - mapTop + 12) : 170;
  }

  function popupMaxHeight(): number {
    return Math.max(320, (map?.getSize().y ?? 800) - topOverlayBottom() - 80);
  }

  // 관측소 팝업(StationPopup) 또는 지점 팝업(PointPopup)
  let popupComponent: any = null;
  let popupMode: 'station' | 'point' | null = null;
  // 지도 아무 곳을 눌렀을 때의 핀
  let pointMarker: any = null;
  // 첫 번째 누르기는 열린 팝업·시트를 닫는 데만 쓴다
  let hadOpenOnPress = false;
  let lastPopupClose = 0;
  let leafletPopup: any = null;

  // 휴대폰(좁은 화면)에서는 지도 위 팝업 대신 하단 시트로 연다
  const MOBILE_QUERY = '(max-width: 640px)';
  const SHEET_RATIO = 0.58; // BottomSheet의 기본 높이와 같게
  let isMobile = false;
  let sheetOpen = false;
  let sheetBody: HTMLDivElement;

  function closeSheet() {
    sheetOpen = false;
    popupComponent?.$destroy();
    popupComponent = null;
    if (popupMode === 'point') clearPoint();
    popupMode = null;
  }

  function clearPoint() {
    pointMarker?.remove();
    pointMarker = null;
  }

  async function openPoint(lat: number, lon: number) {
    clearPoint();
    popupComponent?.$destroy();
    popupComponent = null;
    selectedCode = null;
    restyleMarkers();
    pointMarker = L.circleMarker([lat, lon], {
      radius: isMobile ? 6 : 7,
      color: '#fff',
      weight: 2.5,
      fillColor: '#003D5C',
      fillOpacity: 1,
      interactive: false
    }).addTo(map);

    if (isMobile) {
      map.closePopup();
      sheetOpen = true;
      await tick();
      // 시트가 화면 아래를 덮으므로 핀을 시트 위 지도의 가운데로
      const px = map.latLngToContainerPoint([lat, lon]);
      const targetY = (mapEl.clientHeight * (1 - SHEET_RATIO)) / 2;
      map.panBy([0, px.y - targetY], { animate: true, duration: 0.4 });
    }
    popupEl = document.createElement('div');
    popupComponent = new PointPopup({
      target: isMobile ? sheetBody : popupEl,
      props: { lat, lon, stations, fluid: isMobile }
    });
    popupMode = 'point';
    popupComponent.$on('pickStation', (e: CustomEvent<Station>) => {
      clearPoint();
      // 클릭 처리가 끝난 뒤에 연다. 같은 클릭 안에서 열면 지도가 그 클릭을
      // '팝업 바깥 누름'으로 받아 새 관측소 팝업을 바로 닫는다.
      const station = e.detail;
      setTimeout(() => dispatch('select', station), 0);
    });
    popupComponent.$on('loaded', () => {
      // 날씨가 들어와 팝업이 커지면 다시 배치하고 화면 안으로 옮긴다
      if (!isMobile && leafletPopup && map.hasLayer(leafletPopup)) leafletPopup.update();
    });
    if (isMobile) return;
    leafletPopup = L.popup({
      closeButton: true,
      autoClose: false,
      closeOnClick: true,
      maxWidth: 340,
      // 위 오버레이(170px)·아래 여백(60px)을 빼고 화면에 다 들어오게, 넘치면 팝업 안에서 스크롤
      maxHeight: popupMaxHeight(),
      minWidth: 300,
      className: 'station-popup',
      offset: [0, -6],
      // 위쪽 버튼 줄(언어·어종에 따라 높이가 바뀜) 아래로 팝업이 오게 실제 높이를 잰다
      autoPanPaddingTopLeft: [16, topOverlayBottom()],
      autoPanPaddingBottomRight: [16, 60]
    })
      .setLatLng([lat, lon])
      .setContent(popupEl)
      .openOn(map);
  }

  onMount(async () => {
    const mq = window.matchMedia(MOBILE_QUERY);
    isMobile = mq.matches;
    mq.addEventListener('change', (e) => {
      isMobile = e.matches;
      restyleMarkers();
    });

    L = (await import('leaflet')).default;
    await import('leaflet/dist/leaflet.css');

    map = L.map(mapEl, {
      center: [36.0, 127.8],
      zoom: 7,
      zoomControl: false,
      attributionControl: true
    });

    const VWORLD_KEY = import.meta.env.VITE_VWORLD_KEY;
    const baseLayers: Record<string, any> = {};

    if (VWORLD_KEY) {
      const vworldBase = L.tileLayer(
        `https://api.vworld.kr/req/wmts/1.0.0/${VWORLD_KEY}/Base/{z}/{y}/{x}.png`,
        { attribution: '© VWorld', maxZoom: 19, className: 'vworld-base base-tiles' }
      );
      const vworldWhite = L.tileLayer(
        `https://api.vworld.kr/req/wmts/1.0.0/${VWORLD_KEY}/white/{z}/{y}/{x}.png`,
        { attribution: '© VWorld', maxZoom: 19, className: 'vworld-white base-tiles' }
      );
      const vworldMidnight = L.tileLayer(
        `https://api.vworld.kr/req/wmts/1.0.0/${VWORLD_KEY}/midnight/{z}/{y}/{x}.png`,
        { attribution: '© VWorld', maxZoom: 19 }
      );
      const vworldSatellite = L.tileLayer(
        `https://api.vworld.kr/req/wmts/1.0.0/${VWORLD_KEY}/Satellite/{z}/{y}/{x}.jpeg`,
        { attribution: '© VWorld', maxZoom: 19 }
      );
      baseLayers['VWorld 일반'] = vworldBase;
      baseLayers['VWorld 백지도'] = vworldWhite;
      baseLayers['VWorld 다크'] = vworldMidnight;
      baseLayers['VWorld 위성'] = vworldSatellite;
      layerKeys = ['VWorld 일반', 'VWorld 백지도', 'VWorld 다크', 'VWorld 위성'];
      vworldBase.addTo(map);
    }

    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      subdomains: 'abc',
      maxZoom: 19,
      className: 'base-tiles'
    });
    baseLayers['OpenStreetMap'] = osm;
    if (!VWORLD_KEY) osm.addTo(map);

    const seamark = L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', {
      attribution: '© OpenSeaMap',
      maxZoom: 18,
      opacity: 0.9,
      className: 'seamark-layer'
    }).addTo(map);

    allLayers = { base: baseLayers, seamark };
    buildLayerControl();

    // 팝업 컨테이너 (Svelte 컴포넌트 마운트용)
    popupEl = document.createElement('div');

    // 팝업 닫힐 때 정리
    map.on('popupclose', () => {
      // selected 해제는 부모가 안 함 — 다시 열 수 있게 유지
      lastPopupClose = Date.now();
      if (popupMode === 'point') clearPoint();
    });

    // 지도 아무 곳 누르기 → 그 지점 날씨. 팝업·시트가 열려 있었으면 닫기만 한다.
    map.on('preclick', () => {
      hadOpenOnPress = sheetOpen || (leafletPopup != null && map.hasLayer(leafletPopup));
    });
    map.on('click', (e: any) => {
      if (hadOpenOnPress || Date.now() - lastPopupClose < 300) {
        if (sheetOpen) closeSheet();
        return;
      }
      openPoint(e.latlng.lat, e.latlng.lng);
    });

    renderMarkers();
    map.on('zoomend', restyleMarkers);
    mapReady = true;
  });

  onDestroy(() => {
    popupComponent?.$destroy();
    if (map) map.remove();
  });

  function renderMarkers() {
    if (!map || !L) return;
    Object.values(markersByCode).forEach((m: any) => m.remove());
    Object.values(hitByCode).forEach((m: any) => m.remove());
    markersByCode = {};
    hitByCode = {};
    const z = map.getZoom();

    for (const s of stations) {
      const sel = s.code === selectedCode;
      const marker = L.circleMarker([s.lat, s.lon], {
        radius: markerRadius(z, sel),
        ...markerFill(s),
        ...markerRing(s.code, sel),
        interactive: false
      }).addTo(map);

      // 보이지 않는 누름 영역: 툴팁과 클릭은 여기서 받는다
      const hit = L.circleMarker([s.lat, s.lon], {
        radius: 14,
        stroke: false,
        fillColor: '#000',
        fillOpacity: 0,
        // 관측소를 누른 것이 지도 누르기(지점 날씨)로 이어지지 않게
        bubblingMouseEvents: false
      }).addTo(map);
      // 휴대폰은 누르면 시트에 이름이 나오므로 말풍선을 띄우지 않는다 (남아서 시트와 겹침)
      if (!isMobile) {
        hit.bindTooltip(() => {
          const a = stationGrades?.[s.code];
          const nm = `${stationName($lang, s.code, s.name)} (${regionName($lang, s.region)})`;
          return a ? `${nm} · ${$t('출조 지수 {g}', { g: $t(GRADE_LABEL[a.grade]) })}` : nm;
        }, {
          direction: 'top',
          offset: [0, -8]
        });
      }
      hit.on('click', () => dispatch('select', s));

      markersByCode[s.code] = marker;
      hitByCode[s.code] = hit;
    }
  }

  // 마커 데이터 변경 시 재렌더
  $: if (map && stations.length) renderMarkers();

  let lastPointTs = 0;
  $: if (mapReady && openPointAt && openPointAt.ts !== lastPointTs) {
    lastPointTs = openPointAt.ts;
    const { lat, lon } = openPointAt;
    map.setView([lat, lon], Math.max(map.getZoom(), 9));
    openPoint(lat, lon);
  }

  let lastFitTs = 0;
  $: if (map && fitTarget && fitTarget.ts !== lastFitTs) {
    lastFitTs = fitTarget.ts;
    // 위쪽 버튼 줄과 아래 범례에 가리지 않게 여백
    map.flyToBounds(fitTarget.bounds, {
      paddingTopLeft: [16, isMobile ? 150 : 190],
      paddingBottomRight: [16, isMobile ? 90 : 60],
      duration: 0.8
    });
  }

  // flyTarget 변경 시 카메라 이동
  let lastFlyTs = 0;
  $: if (map && flyTarget && flyTarget.ts !== lastFlyTs) {
    lastFlyTs = flyTarget.ts;
    map.flyTo([flyTarget.lat, flyTarget.lon], flyTarget.zoom, { duration: 0.8 });
  }

  // 선택된 관측소가 바뀌면 팝업 열기
  $: if (map && L && selected) {
    handleSelectionChange(selected);
  }

  // tide/conditions/selectedDate/loading 변경 시 팝업 컴포넌트 props 업데이트
  $: if (popupComponent && selected && popupMode === 'station') {
    popupComponent.$set({
      station: selected,
      tide,
      conditions,
      selectedDate,
      loading,
      error
    });
    relayoutPopup();
  }

  // 내용이 바뀐 뒤 Leaflet 팝업의 높이 제한(넘치면 안에서 스크롤)과 위치를 다시 맞춘다
  async function relayoutPopup() {
    await tick();
    if (!leafletPopup || !map?.hasLayer(leafletPopup)) return;
    // 위쪽 버튼 줄 높이는 언어·어종·좋은 곳 목록에 따라 바뀌므로 매번 다시 잰다
    leafletPopup.options.autoPanPaddingTopLeft = [16, topOverlayBottom()];
    leafletPopup.options.maxHeight = popupMaxHeight();
    leafletPopup.update();
  }

  async function handleSelectionChange(station: Station) {
    const targetZoom = Math.max(map.getZoom(), 10);
    const markerPx = map.project([station.lat, station.lon], targetZoom);
    // 팝업(PC)은 마커 위쪽으로 열리므로 마커를 아래로 보내 공간을 만들고,
    // 시트(휴대폰)는 화면 아래를 덮으므로 마커를 시트 위 지도의 가운데로 올린다.
    // PC 팝업은 마커 위로 최대 popupMaxHeight만큼 펼쳐지므로, 팝업 위끝이 위쪽 버튼 줄 아래에 오게 마커를 내린다
    const h = mapEl.clientHeight;
    const markerY = Math.min(h - 40, topOverlayBottom() + popupMaxHeight() + 30);
    const shift = isMobile ? -(h * SHEET_RATIO) / 2 : Math.max(0, markerY - h / 2);
    const offsetCenter = map.unproject(markerPx.subtract([0, shift]), targetZoom);
    map.flyTo(offsetCenter, targetZoom, { duration: 0.6 });

    // 마커 강조 (확대가 끝나면 zoomend에서 크기를 다시 맞춘다)
    selectedCode = station.code;
    restyleMarkers();

    // 기존 팝업 컴포넌트 destroy (지점 핀도 지운다)
    popupComponent?.$destroy();
    clearPoint();

    if (isMobile) {
      map.closePopup();
      sheetOpen = true;
      await tick();
    }

    // 새 컨테이너(PC) 또는 시트 본문(휴대폰)에 Svelte 컴포넌트 마운트
    popupEl = document.createElement('div');
    popupComponent = new StationPopup({
      target: isMobile ? sheetBody : popupEl,
      props: {
        station,
        tide,
        conditions,
        selectedDate,
        loading,
        error,
        fluid: isMobile
      }
    });

    // 팝업 내에서 dateChange 이벤트 → 부모로 전파
    popupComponent.$on('dateChange', (e: CustomEvent<string>) => {
      dispatch('dateChange', e.detail);
    });
    popupComponent.$on('openMonth', () => {
      dispatch('openMonth');
    });
    popupMode = 'station';

    if (isMobile) return;

    // Leaflet 팝업 열기
    // autoPanPaddingTopLeft: 좌상단 오버레이(브랜드+지역버튼, ≈150px)와 겹치지 않게 마진
    leafletPopup = L.popup({
      closeButton: true,
      autoClose: false,
      closeOnClick: true,
      maxWidth: 360,
      // 위 오버레이(170px)·아래 여백(60px)을 빼고 화면에 다 들어오게, 넘치면 팝업 안에서 스크롤
      maxHeight: popupMaxHeight(),
      minWidth: 320,
      className: 'station-popup',
      // 팝업 꼬리가 점을 덮지 않게 점 위쪽에서 열기
      offset: [0, -6],
      // 위쪽 버튼 줄(언어·어종에 따라 높이가 바뀜) 아래로 팝업이 오게 실제 높이를 잰다
      autoPanPaddingTopLeft: [16, topOverlayBottom()],
      autoPanPaddingBottomRight: [16, 60]
    })
      .setLatLng([station.lat, station.lon])
      .setContent(popupEl)
      .openOn(map);
  }
</script>

<div class="map" bind:this={mapEl}></div>

{#if mapReady && fishGrid && fishCells}
  <FishAreaLayer {map} {L} grid={fishGrid} cells={fishCells} />
{/if}

{#if mapReady && showWind}
  <WindLayer
    {map}
    {L}
    on:loaded={(e) => dispatch('windLoaded', e.detail)}
    on:failed={(e) => dispatch('windFailed', e.detail)}
  />
{/if}

<BottomSheet open={sheetOpen} label={selected ? $t('{name} 물때', { name: stationName($lang, selected.code, selected.name) }) : $t('관측소 물때')} on:close={closeSheet}>
  <div bind:this={sheetBody}></div>
</BottomSheet>

<style>
  .map {
    width: 100%;
    height: 100%;
    background: #cfe5f3;
  }
  /* 클릭(터치)할 때 생기는 초점 테두리가 누름 영역(사각형)을 둘러싸 점이 커 보이지 않게 */
  :global(path.leaflet-interactive:focus) {
    outline: none;
  }
  :global(.vworld-base) {
    filter: saturate(0.5) brightness(1.04) hue-rotate(-3deg);
  }
  :global(.seamark-layer) {
    filter: none !important;
  }

  /* Leaflet 팝업 커스텀 */
  :global(.station-popup .leaflet-popup-content-wrapper) {
    border-radius: 14px;
    padding: 0;
    box-shadow: 0 6px 24px rgba(0, 61, 92, 0.2);
  }
  :global(.station-popup .leaflet-popup-content) {
    margin: 14px 16px;
    line-height: 1.4;
  }
  :global(.station-popup .leaflet-popup-tip) {
    box-shadow: 0 6px 24px rgba(0, 61, 92, 0.2);
  }

  /* X 닫기 버튼 — 잘 보이게 */
  :global(.station-popup .leaflet-popup-close-button) {
    width: 30px !important;
    height: 30px !important;
    top: 8px !important;
    right: 8px !important;
    background: rgba(0, 61, 92, 0.92) !important;
    color: #fff !important;
    border-radius: 50% !important;
    font-size: 18px !important;
    font-weight: 700 !important;
    line-height: 28px !important;
    text-align: center !important;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);
    transition: background 0.15s, transform 0.15s;
    padding: 0 !important;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  :global(.station-popup .leaflet-popup-close-button:hover) {
    background: #d32f2f !important;
    color: #fff !important;
    transform: scale(1.08);
  }
  :global(.station-popup .leaflet-popup-close-button:focus-visible) {
    outline: 2px solid #FFB800;
    outline-offset: 2px;
  }
</style>
