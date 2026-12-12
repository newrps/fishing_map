<script lang="ts">
  // 공유 버튼: 휴대폰은 공유 창, PC는 링크 복사. 복사도 안 되면 주소를 보여 준다
  import { shareOrCopy } from '$lib/share';
  import { t } from '$lib/i18n';

  export let title: string;
  /** 누르는 순간의 링크 (지금 고른 날짜·어종을 반영) */
  export let link: () => string;

  let status: 'idle' | 'copied' | 'failed' = 'idle';
  let fallbackUrl = '';
  let timer: ReturnType<typeof setTimeout>;

  async function onClick() {
    const url = link();
    const r = await shareOrCopy(title, url);
    clearTimeout(timer);
    if (r === 'copied') {
      status = 'copied';
      timer = setTimeout(() => (status = 'idle'), 2500);
    } else if (r === 'failed') {
      status = 'failed';
      fallbackUrl = url;
    }
  }
</script>

<span class="share">
  <button type="button" on:click={onClick} aria-label={$t('{title} 공유', { title })}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>
    {$t('공유')}
  </button>
  {#if status === 'copied'}
    <span class="msg" role="status">{$t('링크를 복사했어요')}</span>
  {:else if status === 'failed' && fallbackUrl}
    <input class="url" readonly value={fallbackUrl} on:focus={(e) => e.currentTarget.select()} aria-label={$t('공유 링크')} />
  {/if}
</span>

<style>
  .share { display: inline-flex; flex-direction: column; align-items: flex-end; gap: 4px; }
  button {
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    color: var(--c-text);
    background: var(--c-surface);
    border: 1px solid var(--c-border);
    border-radius: 14px;
    padding: 4px 10px;
    min-height: 32px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
  }
  button:hover { background: rgba(0, 61, 92, 0.06); }
  button:focus-visible { outline: 2px solid #ffb800; outline-offset: 2px; }
  svg { width: 14px; height: 14px; }
  .msg { font-size: 11px; color: var(--c-good-fg); }
  .url { font-size: 11px; width: 200px; padding: 3px 6px; border: 1px solid #b0bec5; border-radius: 6px; }
</style>
