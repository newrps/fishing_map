<script lang="ts">
  import { onMount, onDestroy, createEventDispatcher, tick } from 'svelte';
  import type { Station, TideResponse, Conditions } from '$lib/api';
  import { regionColor } from '$lib/api';
  import StationPopup from './StationPopup.svelte';
  import BottomSheet from './BottomSheet.svelte';
  import WindLayer from './WindLayer.svelte';
  import type { WindGrid } from '$lib/api';

  export let stations: Station[] = [];
  export let selected: Station | null = null;
  export let tide: TideResponse | null = null;
  export let conditions: Conditions | null = null;
  export let selectedDate: string;
  export let loading = false;
  export let error: string | null = null;
  // 외부에서 카메라 이동 트리거. ts 값이 바뀔 때마다 fly.
  export let flyTarget: { lat: number; lon: number; zoom: number; ts: number } | null = null;
  /** 바람 흐름 애니메이션 켜기 */
  export let showWind = false;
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
  function restyleMarkers() {
    if (!map) return;
    const z = map.getZoom();
    for (const [code, m] of Object.entries(markersByCode)) {
      const sel = code === selectedCode;
      m.setRadius(markerRadius(z, sel));
      m.setStyle({ weight: markerWeight(sel), color: sel ? SELECTED_RING : '#fff' });
      if (sel) m.bringToFront();
    }
  }
  let popupEl: HTMLDivElement;        // Svelte 컴포넌트가 마운트되는 컨테이너
  let popupComponent: StationPopup | null = null;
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
        { attribution: '© VWorld', maxZoom: 19, className: 'vworld-base' }
      );
      const vworldWhite = L.tileLayer(
        `https://api.vworld.kr/req/wmts/1.0.0/${VWORLD_KEY}/white/{z}/{y}/{x}.png`,
        { attribution: '© VWorld', maxZoom: 19, className: 'vworld-white' }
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
      vworldBase.addTo(map);
    }

    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      subdomains: 'abc',
      maxZoom: 19
    });
    baseLayers['OpenStreetMap'] = osm;
    if (!VWORLD_KEY) osm.addTo(map);

    const seamark = L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', {
      attribution: '© OpenSeaMap',
      maxZoom: 18,
      opacity: 0.9,
      className: 'seamark-layer'
    }).addTo(map);

    L.control
      .layers(baseLayers, { '해도 (등대·표지)': seamark }, {
        position: 'topright',
        collapsed: true
      })
      .addTo(map);

    // 팝업 컨테이너 (Svelte 컴포넌트 마운트용)
    popupEl = document.createElement('div');

    // 팝업 닫힐 때 정리
    map.on('popupclose', () => {
      // selected 해제는 부모가 안 함 — 다시 열 수 있게 유지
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
        fillColor: regionColor(s.region),
        color: sel ? SELECTED_RING : '#fff',
        weight: markerWeight(sel),
        fillOpacity: 0.95,
        interactive: false
      }).addTo(map);

      // 보이지 않는 누름 영역: 툴팁과 클릭은 여기서 받는다
      const hit = L.circleMarker([s.lat, s.lon], {
        radius: 14,
        stroke: false,
        fillColor: '#000',
        fillOpacity: 0
      }).addTo(map);
      // 휴대폰은 누르면 시트에 이름이 나오므로 말풍선을 띄우지 않는다 (남아서 시트와 겹침)
      if (!isMobile) {
        hit.bindTooltip(`${s.name} (${s.region})`, {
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
  $: if (popupComponent && selected) {
    popupComponent.$set({
      station: selected,
      tide,
      conditions,
      selectedDate,
      loading,
      error
    });
  }

  async function handleSelectionChange(station: Station) {
    const targetZoom = Math.max(map.getZoom(), 10);
    const markerPx = map.project([station.lat, station.lon], targetZoom);
    // 팝업(PC)은 마커 위쪽으로 열리므로 마커를 아래로 보내 공간을 만들고,
    // 시트(휴대폰)는 화면 아래를 덮으므로 마커를 시트 위 지도의 가운데로 올린다.
    // PC 팝업은 물때 곡선이 들어가 약 600px 높이라, 마커를 충분히 아래로 내린다
    const shift = isMobile ? -(mapEl.clientHeight * SHEET_RATIO) / 2 : Math.min(260, mapEl.clientHeight * 0.3);
    const offsetCenter = map.unproject(markerPx.subtract([0, shift]), targetZoom);
    map.flyTo(offsetCenter, targetZoom, { duration: 0.6 });

    // 마커 강조 (확대가 끝나면 zoomend에서 크기를 다시 맞춘다)
    selectedCode = station.code;
    restyleMarkers();

    // 기존 팝업 컴포넌트 destroy
    popupComponent?.$destroy();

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

    if (isMobile) return;

    // Leaflet 팝업 열기
    // autoPanPaddingTopLeft: 좌상단 오버레이(브랜드+지역버튼, ≈150px)와 겹치지 않게 마진
    leafletPopup = L.popup({
      closeButton: true,
      autoClose: false,
      closeOnClick: true,
      maxWidth: 360,
      minWidth: 320,
      className: 'station-popup',
      // 팝업 꼬리가 점을 덮지 않게 점 위쪽에서 열기
      offset: [0, -6],
      autoPanPaddingTopLeft: [16, 170],
      autoPanPaddingBottomRight: [16, 60]
    })
      .setLatLng([station.lat, station.lon])
      .setContent(popupEl)
      .openOn(map);
  }
</script>

<div class="map" bind:this={mapEl}></div>

{#if mapReady && showWind}
  <WindLayer
    {map}
    {L}
    on:loaded={(e) => dispatch('windLoaded', e.detail)}
    on:failed={(e) => dispatch('windFailed', e.detail)}
  />
{/if}

<BottomSheet open={sheetOpen} label={selected ? `${selected.name} 물때` : '관측소 물때'} on:close={closeSheet}>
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
