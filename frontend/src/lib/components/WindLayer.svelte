<script lang="ts">
  // 바다 전체 바람 흐름 애니메이션. 백엔드 /api/wind-grid의 격자 바람(u, v)을 이중선형
  // 보간해, 입자 수백~천여 개가 바람을 따라 흐르며 꼬리를 남기게 그린다.
  // 캔버스는 지도 타일과 관측소 표시 사이의 전용 pane에 넣어 표시를 가리지 않는다.
  // 지도를 움직이거나 확대하는 동안은 멈췄다가 끝나면 다시 시작한다.
  // "움직임 줄이기" 설정에서는 애니메이션 대신 멈춘 바람 선만 그린다.
  import { createEventDispatcher, onDestroy, onMount } from 'svelte';
  import { fetchWindGrid, type WindGrid } from '$lib/api';

  export let map: any;
  export let L: any;

  const dispatch = createEventDispatcher<{ loaded: WindGrid; failed: string }>();

  const REFRESH_MS = 30 * 60 * 1000;
  /** 1m/s 바람이 한 프레임에 움직이는 픽셀 */
  const PX_PER_MS = 0.12;
  const FADE = 0.93;

  let grid: WindGrid | null = null;
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D;
  let pane: HTMLElement;
  let raf = 0;
  let running = false;
  let reduceMotion = false;
  let dpr = 1;
  let w = 0;
  let h = 0;
  let refreshTimer: ReturnType<typeof setInterval>;

  type P = { x: number; y: number; age: number; max: number };
  let particles: P[] = [];

  // 격자 안 (lat, lon)의 바람 [u, v, speed] — 격자 밖이면 null
  function windAt(lat: number, lon: number): [number, number, number] | null {
    if (!grid) return null;
    const fy = (lat - grid.lat0) / grid.step;
    const fx = (lon - grid.lon0) / grid.step;
    if (fy < 0 || fx < 0 || fy > grid.nlat - 1 || fx > grid.nlon - 1) return null;
    const i = Math.min(Math.floor(fy), grid.nlat - 2);
    const j = Math.min(Math.floor(fx), grid.nlon - 2);
    const ty = fy - i;
    const tx = fx - j;
    const at = (arr: number[], ii: number, jj: number) => arr[ii * grid!.nlon + jj];
    const lerp2 = (arr: number[]) =>
      (at(arr, i, j) * (1 - tx) + at(arr, i, j + 1) * tx) * (1 - ty) +
      (at(arr, i + 1, j) * (1 - tx) + at(arr, i + 1, j + 1) * tx) * ty;
    return [lerp2(grid.u), lerp2(grid.v), lerp2(grid.speed)];
  }

  function color(speed: number): string {
    if (speed < 4) return 'rgba(0, 121, 107, 0.85)';
    if (speed < 8) return 'rgba(214, 160, 0, 0.9)';
    if (speed < 14) return 'rgba(239, 108, 0, 0.92)';
    return 'rgba(211, 47, 47, 0.95)';
  }

  function spawn(p?: P): P {
    const q = p ?? { x: 0, y: 0, age: 0, max: 0 };
    q.x = Math.random() * w;
    q.y = Math.random() * h;
    q.age = 0;
    q.max = 40 + Math.floor(Math.random() * 80);
    return q;
  }

  function resize() {
    const size = map.getSize();
    w = size.x;
    h = size.y;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    // 캔버스 왼쪽 위를 지도 화면 왼쪽 위에 맞춘다 (pane은 지도와 함께 이동)
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const count = Math.round(Math.min(1400, (w * h) / (w < 700 ? 900 : 650)));
    particles = Array.from({ length: count }, () => spawn());
  }

  // 한 단계: 화면 좌표 (x, y)에서 바람만큼 움직인 위치와 풍속
  function step(x: number, y: number): [number, number, number] | null {
    const ll = map.containerPointToLatLng([x, y]);
    const wv = windAt(ll.lat, ll.lng);
    if (!wv) return null;
    return [x + wv[0] * PX_PER_MS, y - wv[1] * PX_PER_MS, wv[2]];
  }

  function frame() {
    if (!running) return;
    // 이전 꼬리를 조금씩 지운다
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = `rgba(0, 0, 0, ${FADE})`;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    for (const p of particles) {
      const next = p.age < p.max ? step(p.x, p.y) : null;
      if (!next || next[0] < 0 || next[1] < 0 || next[0] > w || next[1] > h) {
        spawn(p);
        continue;
      }
      ctx.strokeStyle = color(next[2]);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(next[0], next[1]);
      ctx.stroke();
      p.x = next[0];
      p.y = next[1];
      p.age++;
    }
    raf = requestAnimationFrame(frame);
  }

  // 움직임 줄이기: 격자 위 고정 지점에서 짧은 바람 선을 한 번만 그린다
  function drawStatic() {
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 1.5;
    const gap = 36;
    for (let y = gap / 2; y < h; y += gap) {
      for (let x = gap / 2; x < w; x += gap) {
        let px = x;
        let py = y;
        for (let k = 0; k < 14; k++) {
          const n = step(px, py);
          if (!n) break;
          ctx.strokeStyle = color(n[2]);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(n[0], n[1]);
          ctx.stroke();
          px = n[0];
          py = n[1];
        }
      }
    }
  }

  function start() {
    if (!grid || !ctx) return;
    resize();
    if (reduceMotion) {
      drawStatic();
      return;
    }
    if (running) return;
    running = true;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    ctx?.clearRect(0, 0, w, h);
  }

  function onVisibility() {
    if (document.hidden) stop();
    else start();
  }

  async function load() {
    try {
      grid = await fetchWindGrid();
      dispatch('loaded', grid);
      start();
    } catch (e: any) {
      dispatch('failed', e?.message ?? String(e));
    }
  }

  onMount(() => {
    reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    pane = map.getPane('windPane') ?? map.createPane('windPane');
    // 타일(200) 위, 관측소 표시(overlay 400) 아래
    pane.style.zIndex = '350';
    pane.style.pointerEvents = 'none';
    canvas = L.DomUtil.create('canvas', 'wind-canvas', pane);
    ctx = canvas.getContext('2d')!;
    map.on('movestart zoomstart', stop);
    map.on('moveend zoomend resize', start);
    document.addEventListener('visibilitychange', onVisibility);
    load();
    refreshTimer = setInterval(load, REFRESH_MS);
  });

  onDestroy(() => {
    stop();
    clearInterval(refreshTimer);
    if (map) {
      map.off('movestart zoomstart', stop);
      map.off('moveend zoomend resize', start);
    }
    document.removeEventListener('visibilitychange', onVisibility);
    canvas?.remove();
  });
</script>
