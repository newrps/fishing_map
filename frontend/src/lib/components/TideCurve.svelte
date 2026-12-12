<script lang="ts">
  // 하루 물높이 곡선. API는 만조·간조 시각과 수위만 주므로, 이웃한 극값 사이를
  // 반 주기 코사인으로 이어 그린 근사 곡선이다. 하루 양 끝은 첫/마지막 극값에서
  // 반 일주기(약 6시간 12분) 떨어진 반대 극값을 가정해 이어 그린다.
  import { onMount } from 'svelte';
  import type { TideEvent } from '$lib/api';
  import { tideExtremes, type BiteWindows } from '$lib/fishing';
  import { fmtMin } from '$lib/sun';
  import { t } from '$lib/i18n';

  export let events: TideEvent[] = [];
  export let isToday = false;
  /** 입질 시간대 (초록 띠) */
  export let bite: BiteWindows | null = null;
  /** 일출·일몰 (분) */
  export let sun: { rise: number; set: number } | null = null;

  const W = 320;
  const H = 140;
  // 아래 여백: 간조 시각 라벨(곡선 아래)과 시간 눈금이 겹치지 않게
  const PAD = { top: 22, right: 10, bottom: 32, left: 10 };
  const DAY = 1440;

  // 시간순 극값 + 하루 양 끝을 덮는 가상 극값
  $: exts = tideExtremes(events);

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
    return h ? $t('{h}시간 {m}분', { h, m }) : $t('{m}분', { m });
  }
  const color = (kind: string) => (kind === 'high' ? '#1E88E5' : '#EF6C00');
</script>

{#if exts.length >= 3}
  <figure class="curve">
    {#if isToday}
      <figcaption>
        {$t('지금 약')} <strong>{Math.round(nowLevel)}cm</strong>
        <span class="trend" class:rising>{rising ? '↑ ' + $t('들물') : '↓ ' + $t('날물')}</span>
        {#if next}
          · {$t(next.kind === 'high' ? '다음 만조까지 {d}' : '다음 간조까지 {d}', { d: fmtDur(untilNext) })}
        {/if}
      </figcaption>
    {/if}
    <svg viewBox="0 0 {W} {H}" role="img" aria-label={$t('하루 물높이 곡선 (만조·간조 시각으로 그린 근사)')}>
      <defs>
        <linearGradient id="tide-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0077BE" stop-opacity="0.35" />
          <stop offset="100%" stop-color="#0077BE" stop-opacity="0.04" />
        </linearGradient>
      </defs>

      {#each [0, 6, 12, 18, 24] as h}
        <line x1={x(h * 60)} x2={x(h * 60)} y1={PAD.top - 8} y2={H - PAD.bottom} class="grid" />
        <text x={x(h * 60)} y={H - 3} class="tick" text-anchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}>{$t('{h}시', { h })}</text>
      {/each}

      {#if sun}
        <!-- 해 뜨기 전·해 진 뒤는 옅은 회색 (밤) -->
        <rect x={x(0)} y={PAD.top - 8} width={x(sun.rise) - x(0)} height={H - PAD.bottom - PAD.top + 8} class="night" />
        <rect x={x(sun.set)} y={PAD.top - 8} width={x(DAY) - x(sun.set)} height={H - PAD.bottom - PAD.top + 8} class="night" />
      {/if}
      {#if bite}
        {#each bite.spans as [s, e]}
          <rect x={x(s)} y={PAD.top - 8} width={x(e) - x(s)} height={H - PAD.bottom - PAD.top + 8} class="bite" />
        {/each}
      {/if}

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
    {#if bite}
      <p class="bite-line">
        <i aria-hidden="true"></i>
        <b>{$t('입질 시간대')}</b>
        {#if bite.spans.length}
          {bite.spans.map(([s, e]) => `${fmtMin(s)}~${fmtMin(e)}`).join(', ')}
        {:else}
          {$t('이날은 겹치는 시간이 없습니다')}
        {/if}
        <small>({bite.basis})</small>
      </p>
    {/if}
    <p class="note">
      {$t('만조·간조 시각으로 그린 근사 곡선입니다.')}
      {#if sun}{$t('회색은 밤 (일출 {rise} · 일몰 {set})', { rise: fmtMin(sun.rise), set: fmtMin(sun.set) })}{/if}
    </p>
  </figure>
{/if}

<style>
  .curve {
    margin: 0 0 10px 0;
    background: var(--c-surface-2);
    border-radius: 10px;
    padding: 8px 8px 4px;
  }
  figcaption {
    font-size: 12px;
    color: var(--c-text);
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
  .grid { stroke: var(--c-line); stroke-width: 1; }
  .tick { font-size: 9px; fill: var(--c-muted); }
  .pt { font-size: 9.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .now { stroke: #FFB800; stroke-width: 1.5; stroke-dasharray: 3 3; }
  .note { margin: 2px 2px 0; font-size: 9.5px; color: var(--c-muted); }
  .bite { fill: #43a047; opacity: 0.16; }
  .night { fill: #34495e; opacity: 0.07; }
  .bite-line {
    margin: 4px 2px 0;
    font-size: 11px;
    color: var(--c-good-fg);
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
  }
  .bite-line i {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    background: rgba(67, 160, 71, 0.35);
    vertical-align: -1px;
    margin-right: 2px;
  }
  .bite-line small { color: var(--c-muted); font-size: 10px; }
</style>
