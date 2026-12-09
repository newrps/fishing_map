<script lang="ts">
  // 하루 물높이 곡선. API는 만조·간조 시각과 수위만 주므로, 이웃한 극값 사이를
  // 반 주기 코사인으로 이어 그린 근사 곡선이다. 하루 양 끝은 첫/마지막 극값에서
  // 반 일주기(약 6시간 12분) 떨어진 반대 극값을 가정해 이어 그린다.
  import { onMount } from 'svelte';
  import type { TideEvent } from '$lib/api';

  export let events: TideEvent[] = [];
  export let isToday = false;

  const W = 320;
  const H = 140;
  // 아래 여백: 간조 시각 라벨(곡선 아래)과 시간 눈금이 겹치지 않게
  const PAD = { top: 22, right: 10, bottom: 32, left: 10 };
  const HALF_CYCLE = 372; // 분 (반일주조 반 주기 ≈ 6시간 12분)
  const DAY = 1440;

  type Ext = { t: number; level: number; kind: string };

  function toMin(hhmm: string): number {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }

  // 시간순 극값 + 하루 양 끝을 덮는 가상 극값
  $: exts = (() => {
    const xs: Ext[] = events
      .filter((e) => e.kind === 'high' || e.kind === 'low')
      .map((e) => ({ t: toMin(e.time), level: e.level_cm, kind: e.kind }))
      .sort((a, b) => a.t - b.t);
    if (xs.length < 2) return xs;
    const first = xs[0];
    const last = xs[xs.length - 1];
    const before: Ext = { t: first.t - HALF_CYCLE, level: xs[1].level, kind: xs[1].kind };
    const after: Ext = { t: last.t + HALF_CYCLE, level: xs[xs.length - 2].level, kind: xs[xs.length - 2].kind };
    return [before, ...xs, after];
  })();

  // 실제 극값만 (점·라벨용)
  $: real = exts.slice(1, -1);

  function levelAt(t: number): number {
    for (let i = 0; i < exts.length - 1; i++) {
      const a = exts[i];
      const b = exts[i + 1];
      if (t >= a.t && t <= b.t) {
        const r = (1 - Math.cos((Math.PI * (t - a.t)) / (b.t - a.t))) / 2;
        return a.level + (b.level - a.level) * r;
      }
    }
    return exts.length ? exts[exts.length - 1].level : 0;
  }

  $: levels = real.map((e) => e.level);
  $: lo = Math.min(...levels);
  $: hi = Math.max(...levels);
  $: span = Math.max(hi - lo, 1);
  const x = (t: number) => PAD.left + (t / DAY) * (W - PAD.left - PAD.right);
  $: y = (lv: number) => PAD.top + (1 - (lv - lo) / span) * (H - PAD.top - PAD.bottom);

  $: line = exts.length >= 2
    ? Array.from({ length: DAY / 10 + 1 }, (_, i) => i * 10)
        .map((t, i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(levelAt(t)).toFixed(1)}`)
        .join(' ')
    : '';
  $: area = line ? `${line} L${x(DAY)},${H - PAD.bottom} L${x(0)},${H - PAD.bottom} Z` : '';

  // 오늘이면 지금 시각, 수위, 들물/날물, 다음 극값까지 남은 시간
  let nowMin = 0;
  function tickNow() {
    const d = new Date();
    nowMin = d.getHours() * 60 + d.getMinutes();
  }
  tickNow();
  onMount(() => {
    const id = setInterval(tickNow, 60_000);
    return () => clearInterval(id);
  });
  $: nowLevel = levelAt(nowMin);
  $: rising = levelAt(nowMin + 5) > nowLevel;
  $: next = real.find((e) => e.t > nowMin) ?? null;
  $: untilNext = next ? next.t - nowMin : 0;

  function fmtDur(min: number): string {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return h ? `${h}시간 ${m}분` : `${m}분`;
  }
  const color = (kind: string) => (kind === 'high' ? '#1E88E5' : '#EF6C00');
</script>

{#if exts.length >= 3}
  <figure class="curve">
    {#if isToday}
      <figcaption>
        지금 약 <strong>{Math.round(nowLevel)}cm</strong>
        <span class="trend" class:rising>{rising ? '↑ 들물' : '↓ 날물'}</span>
        {#if next}
          · 다음 {next.kind === 'high' ? '만조' : '간조'}까지 {fmtDur(untilNext)}
        {/if}
      </figcaption>
    {/if}
    <svg viewBox="0 0 {W} {H}" role="img" aria-label="하루 물높이 곡선 (만조·간조 시각으로 그린 근사)">
      <defs>
        <linearGradient id="tide-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0077BE" stop-opacity="0.35" />
          <stop offset="100%" stop-color="#0077BE" stop-opacity="0.04" />
        </linearGradient>
      </defs>

      {#each [0, 6, 12, 18, 24] as h}
        <line x1={x(h * 60)} x2={x(h * 60)} y1={PAD.top - 8} y2={H - PAD.bottom} class="grid" />
        <text x={x(h * 60)} y={H - 3} class="tick" text-anchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}>{h}시</text>
      {/each}

      <path d={area} fill="url(#tide-fill)" />
      <path d={line} fill="none" stroke="#0077BE" stroke-width="2" stroke-linejoin="round" />

      {#each real as e}
        <circle cx={x(e.t)} cy={y(e.level)} r="3.5" fill={color(e.kind)} stroke="#fff" stroke-width="1.5" />
        <text
          x={Math.min(Math.max(x(e.t), 22), W - 22)}
          y={e.kind === 'high' ? y(e.level) - 7 : y(e.level) + 13}
          class="pt"
          fill={color(e.kind)}
          text-anchor="middle">{String(Math.floor(e.t / 60)).padStart(2, '0')}:{String(e.t % 60).padStart(2, '0')}</text>
      {/each}

      {#if isToday}
        <line x1={x(nowMin)} x2={x(nowMin)} y1={PAD.top - 8} y2={H - PAD.bottom} class="now" />
        <circle cx={x(nowMin)} cy={y(nowLevel)} r="4.5" fill="#FFB800" stroke="#fff" stroke-width="2" />
      {/if}
    </svg>
    <p class="note">만조·간조 시각으로 그린 근사 곡선입니다.</p>
  </figure>
{/if}

<style>
  .curve {
    margin: 0 0 10px 0;
    background: #f4f7fa;
    border-radius: 10px;
    padding: 8px 8px 4px;
  }
  figcaption {
    font-size: 12px;
    color: #003D5C;
    padding: 0 2px 4px;
    font-variant-numeric: tabular-nums;
  }
  .trend {
    display: inline-block;
    margin-left: 4px;
    padding: 1px 6px;
    border-radius: 8px;
    font-size: 11px;
    font-weight: 600;
    background: #FFF3E0;
    color: #EF6C00;
  }
  .trend.rising {
    background: #E3F2FD;
    color: #1565C0;
  }
  svg {
    width: 100%;
    height: auto;
    display: block;
  }
  .grid { stroke: #dbe5ee; stroke-width: 1; }
  .tick { font-size: 9px; fill: #8a97a3; }
  .pt { font-size: 9.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .now { stroke: #FFB800; stroke-width: 1.5; stroke-dasharray: 3 3; }
  .note { margin: 2px 2px 0; font-size: 9.5px; color: #8a97a3; }
</style>
