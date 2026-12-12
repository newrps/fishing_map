<script lang="ts">
  // 팝업 위쪽의 기상특보 안내 (지금 발효 중인 바다 특보가 이 곳에 걸릴 때만)
  import type { ZoneInfo } from '$lib/warnings';
  import { lang, t, zoneName } from '$lib/i18n';

  export let alerts: ZoneInfo[] = [];

  // 같은 종류끼리 묶어 "풍랑주의보: 구역, 구역"
  $: groups = Object.entries(
    alerts.reduce<Record<string, string[]>>((acc, z) => {
      (acc[z.kind] ??= []).includes(z.name) || acc[z.kind].push(z.name);
      return acc;
    }, {})
  );
</script>

{#if alerts.length}
  <div class="alert" role="alert">
    <b>⚠ {$t('기상특보 발효 중 · 출조 주의')}</b>
    {#each groups as [kind, names]}
      <div class="row"><span class="kind">{$t(kind)}</span> {names.map((n) => zoneName($lang, n)).join(', ')}</div>
    {/each}
    <small>{$t('기상청 특보 기준. 이 지점에 해당하는 구역은 해역 이름으로 대략 맞춘 것입니다.')}</small>
  </div>
{/if}

<style>
  .alert {
    background: var(--c-bad-bg);
    border: 1px solid #ef9a9a;
    border-left: 4px solid #c62828;
    border-radius: 10px;
    padding: 7px 10px;
    margin: 0 0 10px;
    color: var(--c-bad-fg);
    font-size: 12px;
    line-height: 1.45;
  }
  .alert b { display: block; font-size: 13px; margin-bottom: 2px; }
  .kind { font-weight: 700; }
  .row { color: var(--c-bad-fg); }
  small { display: block; margin-top: 3px; color: var(--c-muted); font-size: 10px; }
</style>
