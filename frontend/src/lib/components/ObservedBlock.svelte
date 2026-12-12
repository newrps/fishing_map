<script lang="ts">
  // 관측소에서 실제로 잰 값 (오늘만). 예보값(Open-Meteo)과 구분해서 보여 준다
  import type { Observed } from '$lib/api';

  export let obs: Observed;

  const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
  const dir = (deg: number) => DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  const f1 = (v: number) => v.toFixed(1);
  $: items = [
    obs.water_temp != null && { label: '수온', value: `${f1(obs.water_temp)}°` },
    obs.air_temp != null && { label: '기온', value: `${f1(obs.air_temp)}°` },
    obs.wind_speed != null && {
      label: obs.wind_dir != null ? `${dir(obs.wind_dir)}풍` : '바람',
      value: `${f1(obs.wind_speed)}m/s`
    },
    obs.tide_level != null && { label: '조위', value: `${Math.round(obs.tide_level)}cm` },
    obs.salinity != null && { label: '염분', value: f1(obs.salinity) },
    obs.pressure != null && { label: '기압', value: `${Math.round(obs.pressure)}hPa` }
  ].filter(Boolean) as { label: string; value: string }[];
</script>

{#if obs.time && items.length}
  <section class="obs" aria-label="관측소 실측값">
    <div class="head">
      <b>📡 관측소 실측</b>
      <span>{obs.time.slice(11, 16)} 관측</span>
    </div>
    <ul>
      {#each items as it}
        <li><span class="v">{it.value}</span><span class="l">{it.label}</span></li>
      {/each}
    </ul>
    <small>국립해양조사원 조위관측소에서 잰 값 (위 날씨 칸은 예보 모델값)</small>
  </section>
{/if}

<style>
  .obs {
    background: var(--c-good-bg);
    border: 1px solid var(--c-line);
    border-radius: 10px;
    padding: 7px 10px 6px;
    margin-bottom: 10px;
  }
  .head { display: flex; justify-content: space-between; align-items: baseline; font-size: 12px; color: var(--c-good-fg); }
  .head span { font-size: 11px; color: var(--c-muted); font-variant-numeric: tabular-nums; }
  ul {
    list-style: none;
    margin: 4px 0 2px;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
  }
  li { display: flex; flex-direction: column; align-items: center; background: var(--c-surface); border-radius: 8px; padding: 3px 0; }
  .v { font-size: 14px; font-weight: 700; color: var(--c-text); font-variant-numeric: tabular-nums; }
  .l { font-size: 10px; color: var(--c-muted); }
  small { font-size: 9.5px; color: var(--c-muted); }
</style>
