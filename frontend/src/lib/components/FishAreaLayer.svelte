<script lang="ts">
  // 어종별 출조 지수 영역. 바다 칸(0.5°)의 등급 색을 약 5km(0.05°) 픽셀 그림으로 옮겨
  // 지도 위에 깐다. 육지 픽셀은 육지 지도(landmask.ts)로 비워서 바다에만 칠하고,
  // 칸 사이는 가까운 칸 색을 거리 가중으로 섞어 경계를 부드럽게 한다. "별로"는 칠하지 않는다.
  // 바람 흐름(350) 아래, 지도 타일 위 층에 옅게 깔고 누르기는 막지 않는다.
  import { onDestroy } from 'svelte';
  import type { Assessment, Grade } from '$lib/fishing';
  import type { SeaGrid } from '$lib/seamap';
  import { LAND, isLandPx } from '$lib/landmask';

  export let map: any;
  export let L: any;
  export let grid: SeaGrid;
  export let cells: (Assessment | null)[];

  // 색과 진하기 (별로는 투명)
  const RGBA: Record<Grade, [number, number, number, number]> = {
    good: [46, 160, 67, 1],
    fair: [249, 168, 37, 1],
    poor: [0, 0, 0, 0],
    danger: [198, 40, 40, 1]
  };
  /** 섞을 때 거리 가중 폭 (도) */
  const SIGMA = 0.28;
  /** 그림 가장자리에서 이만큼(픽셀, 0.05°씩)은 서서히 흐리게 해 네모 테두리가 안 보이게 */
  const EDGE_PX = 12;
  const smooth = (t: number) => {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
  };

  let overlay: any = null;

  function imageUrl(): string {
    const c = document.createElement('canvas');
    c.width = LAND.nlon;
    c.height = LAND.nlat;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(LAND.nlon, LAND.nlat);
    for (let r = 0; r < LAND.nlat; r++) {
      const lat = LAND.lat0 + (LAND.nlat - 1 - r) * LAND.step;
      const ci = Math.round((lat - grid.lat0) / grid.step);
      for (let col = 0; col < LAND.nlon; col++) {
        if (isLandPx(r, col)) continue;
        const lon = LAND.lon0 + col * LAND.step;
        const cj = Math.round((lon - grid.lon0) / grid.step);
        // 주변 바다 칸 색을 거리 가중으로 섞는다 (미리 곱한 알파)
        let wr = 0, wg = 0, wb = 0, wa = 0, wsum = 0, nearest = Infinity;
        for (let di = -1; di <= 1; di++) {
          for (let dj = -1; dj <= 1; dj++) {
            const i = ci + di;
            const j = cj + dj;
            if (i < 0 || j < 0 || i >= grid.nlat || j >= grid.nlon) continue;
            const a = cells[i * grid.nlon + j];
            if (!a) continue;
            const d2 = (grid.lat0 + i * grid.step - lat) ** 2 + (grid.lon0 + j * grid.step - lon) ** 2;
            nearest = Math.min(nearest, d2);
            const w = Math.exp(-d2 / (2 * SIGMA * SIGMA));
            const [R, G, B, A] = RGBA[a.grade];
            wr += R * A * w;
            wg += G * A * w;
            wb += B * A * w;
            wa += A * w;
            wsum += w;
          }
        }
        if (!wsum || !wa) continue;
        // 격자 바깥쪽(가장 가까운 칸이 멀리 떨어짐)과 그림 가장자리는 서서히 흐리게
        const edge = Math.min(r, col, LAND.nlat - 1 - r, LAND.nlon - 1 - col);
        const fade = smooth((0.75 - Math.sqrt(nearest)) / 0.35) * smooth(edge / EDGE_PX);
        const p = (r * LAND.nlon + col) * 4;
        img.data[p] = wr / wa;
        img.data[p + 1] = wg / wa;
        img.data[p + 2] = wb / wa;
        img.data[p + 3] = Math.round(255 * (wa / wsum) * fade);
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  // 전용 층(pane)을 만든다. 반응형 그리기가 onMount보다 먼저 돌 수 있어 그리기 직전에 확인
  function ensurePane() {
    if (map.getPane('fishPane')) return;
    const pane = map.createPane('fishPane');
    pane.style.zIndex = '340';
    pane.style.pointerEvents = 'none';
  }

  function draw() {
    ensurePane();
    overlay?.remove();
    const h = LAND.step / 2;
    const bounds = [
      [LAND.lat0 - h, LAND.lon0 - h],
      [LAND.lat0 + (LAND.nlat - 1) * LAND.step + h, LAND.lon0 + (LAND.nlon - 1) * LAND.step + h]
    ];
    overlay = L.imageOverlay(imageUrl(), bounds, {
      pane: 'fishPane',
      opacity: 0.42,
      interactive: false,
      className: 'fish-area'
    }).addTo(map);
  }

  $: if (map && grid && cells) draw();

  onDestroy(() => overlay?.remove());
</script>
