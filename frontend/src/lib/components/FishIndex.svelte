<script lang="ts">
  // 출조 지수 카드: 어종 선택 + 좋음/보통/별로/출조 주의 + 이유.
  // 경험 기준의 참고값이라는 안내를 함께 보여 준다.
  import type { Conditions, Region } from '$lib/api';
  import type { Tier } from '$lib/lunar';
  import { GRADE_LABEL, LAW_SOURCE, LAW_URL, RULES, assess, findSpecies, speciesId } from '$lib/fishing';
  import { t } from '$lib/i18n';

  export let month: number;
  export let region: Region | null = null;
  export let tier: Tier | null = null;
  export let conditions: Conditions | null = null;
  /** 날씨 기준 시각 안내 ("지금 기준", "12시 예보 기준") */
  export let basis = '';
  /** 지금 발효 중인 기상특보 문구 (오늘일 때만 넘긴다) */
  export let alerts: string[] = [];
  /** 그날 날짜 (금어기 확인) */
  export let date: Date = new Date();

  $: result = assess({ speciesId: $speciesId, month, region, tier, conditions, alerts, date, tr: $t });
  $: sp = findSpecies($speciesId);
  $: rule = sp ? RULES[sp.id] : undefined;
</script>

<section class="fish {result.grade}" aria-label={$t('출조 지수')}>
  <div class="head">
    <span class="title">🎣 {$t('출조 지수')}</span>
    <span class="hint">{$t('어종은 위 버튼에서 고릅니다')}</span>
  </div>
  <div class="grade-row">
    <span class="grade">{$t(result.closed ? '금어기' : GRADE_LABEL[result.grade])}</span>
    {#if sp}<span class="for">{$t('{name} 기준', { name: $t(sp.name) })}</span>{:else}<span class="for">{$t('공통 기준 (바람·파고·물때)')}</span>{/if}
  </div>
  {#if result.reasons.length}
    <ul class="reasons">
      {#each result.reasons as r}
        <li class={r.tone}>{r.tone === 'good' ? '＋' : r.tone === 'bad' ? '－' : '·'} {r.text}</li>
      {/each}
    </ul>
  {/if}
  {#if sp}
    <p class="law">
      {#if rule?.closed}<span class:shut={result.closed}>{result.closed ? '🚫 ' + $t('지금 금어기') : '📅 ' + $t('금어기')} {$t(rule.closed.text)}</span>{:else}<span>{$t('금어기 없음')}</span>{/if}
      · {#if rule?.size}<span>📏 {$t('{size} 방류', { size: $t(rule.size) })}</span>{:else}<span>{$t('금지체장 없음')}</span>{/if}
      <br /><a href={LAW_URL} target="_blank" rel="noopener noreferrer">{$t(LAW_SOURCE)}</a> {$t('기준 · 지역 고시가 따로 있을 수 있음')}
    </p>
  {/if}
  <p class="foot">
    {#if basis}{$t(basis)} · {/if}{$t('낚시인 경험 기준의 참고값입니다. 포인트·채비에 따라 다릅니다.')}
  </p>
</section>

<style>
  .fish {
    --g: var(--c-muted);
    --gbg: var(--c-poor-bg);
    border-radius: 12px;
    background: var(--gbg);
    padding: 8px 10px 6px;
    margin-bottom: 10px;
    border-left: 4px solid var(--g);
  }
  .fish.good { --g: var(--c-good-fg); --gbg: var(--c-good-bg); }
  .fish.fair { --g: var(--c-fair-fg); --gbg: var(--c-fair-bg); }
  .fish.poor { --g: var(--c-muted); --gbg: var(--c-poor-bg); }
  .fish.danger { --g: var(--c-bad-fg); --gbg: var(--c-bad-bg); }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .title { font-size: 11px; font-weight: 700; color: var(--c-text-2); }
  .hint { font-size: 10px; color: var(--c-muted); }
  .grade-row { display: flex; align-items: baseline; gap: 8px; margin: 4px 0 2px; }
  .grade { font-size: 18px; font-weight: 800; color: var(--g); }
  .for { font-size: 11px; color: var(--c-muted); }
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
    background: var(--c-surface);
    color: var(--c-text-2);
  }
  .reasons li.good { color: var(--c-good-fg); }
  .reasons li.bad { color: var(--c-bad-fg); }
  .law { margin: 2px 0 4px; font-size: 11px; color: var(--c-text-2); line-height: 1.5; }
  .law a { color: var(--c-link); font-size: 10px; }
  .law .shut { color: var(--c-bad-fg); font-weight: 700; }
  .foot { margin: 2px 0 0; font-size: 9.5px; color: var(--c-muted); line-height: 1.4; }
</style>
