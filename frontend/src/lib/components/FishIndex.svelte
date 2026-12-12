<script lang="ts">
  // 출조 지수 카드: 어종 선택 + 좋음/보통/별로/출조 주의 + 이유.
  // 경험 기준의 참고값이라는 안내를 함께 보여 준다.
  import type { Conditions, Region } from '$lib/api';
  import type { Tier } from '$lib/lunar';
  import { GRADE_LABEL, assess, findSpecies, speciesId } from '$lib/fishing';

  export let month: number;
  export let region: Region | null = null;
  export let tier: Tier | null = null;
  export let conditions: Conditions | null = null;
  /** 날씨 기준 시각 안내 ("지금 기준", "12시 예보 기준") */
  export let basis = '';
  /** 지금 발효 중인 기상특보 문구 (오늘일 때만 넘긴다) */
  export let alerts: string[] = [];

  $: result = assess({ speciesId: $speciesId, month, region, tier, conditions, alerts });
  $: sp = findSpecies($speciesId);
</script>

<section class="fish {result.grade}" aria-label="출조 지수">
  <div class="head">
    <span class="title">🎣 출조 지수</span>
    <span class="hint">어종은 위 버튼에서 고릅니다</span>
  </div>
  <div class="grade-row">
    <span class="grade">{GRADE_LABEL[result.grade]}</span>
    {#if sp}<span class="for">{sp.name} 기준</span>{:else}<span class="for">공통 기준 (바람·파고·물때)</span>{/if}
  </div>
  {#if result.reasons.length}
    <ul class="reasons">
      {#each result.reasons as r}
        <li class={r.tone}>{r.tone === 'good' ? '＋' : r.tone === 'bad' ? '－' : '·'} {r.text}</li>
      {/each}
    </ul>
  {/if}
  <p class="foot">
    {#if basis}{basis} · {/if}낚시인 경험 기준의 참고값입니다. 포인트·채비에 따라 다릅니다.
  </p>
</section>

<style>
  .fish {
    --g: #607d8b;
    --gbg: #eceff1;
    border-radius: 12px;
    background: var(--gbg);
    padding: 8px 10px 6px;
    margin-bottom: 10px;
    border-left: 4px solid var(--g);
  }
  .fish.good { --g: #2e7d32; --gbg: #e8f5e9; }
  .fish.fair { --g: #8d6e00; --gbg: #fff8e1; }
  .fish.poor { --g: #546e7a; --gbg: #eceff1; }
  .fish.danger { --g: #c62828; --gbg: #ffebee; }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .title { font-size: 11px; font-weight: 700; color: #37474f; }
  .hint { font-size: 10px; color: #78909c; }
  .grade-row { display: flex; align-items: baseline; gap: 8px; margin: 4px 0 2px; }
  .grade { font-size: 18px; font-weight: 800; color: var(--g); }
  .for { font-size: 11px; color: #607d8b; }
  .reasons {
    list-style: none;
    margin: 2px 0 4px;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .reasons li {
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 10px;
    background: #fff;
    color: #455a64;
  }
  .reasons li.good { color: #1b5e20; }
  .reasons li.bad { color: #b71c1c; }
  .foot { margin: 2px 0 0; font-size: 9.5px; color: #78909c; line-height: 1.4; }
</style>
