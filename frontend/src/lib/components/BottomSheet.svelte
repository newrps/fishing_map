<script lang="ts">
  import { t } from '$lib/i18n';
  // 휴대폰용 하단 시트. 손잡이를 끌어 높이를 바꾸고, 놓으면 가까운 높이(작게/중간/크게)에 붙는다.
  // 아래로 많이 끌면 닫힌다. 지도는 시트 위쪽에 계속 보인다.
  import { createEventDispatcher, onMount } from 'svelte';
  import { fly } from 'svelte/transition';

  export let open = false;
  export let label = '관측소 정보';

  const dispatch = createEventDispatcher<{ close: undefined; resize: number }>();

  // 화면 높이에 대한 비율
  const SNAPS = [0.32, 0.58, 0.88];
  let ratio = SNAPS[1];
  let dragging = false;
  let startY = 0;
  let startRatio = ratio;
  let reduceMotion = false;

  onMount(() => {
    reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  $: if (open) dispatch('resize', ratio);

  function onDown(e: PointerEvent) {
    dragging = true;
    startY = e.clientY;
    startRatio = ratio;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onMove(e: PointerEvent) {
    if (!dragging) return;
    const dy = e.clientY - startY;
    ratio = Math.min(0.92, Math.max(0.12, startRatio - dy / window.innerHeight));
  }

  function onUp() {
    if (!dragging) return;
    dragging = false;
    if (ratio < 0.2) {
      dispatch('close');
      ratio = SNAPS[1];
      return;
    }
    ratio = SNAPS.reduce((best, s) => (Math.abs(s - ratio) < Math.abs(best - ratio) ? s : best), SNAPS[0]);
  }

  // 키보드로도 높이를 바꿀 수 있게 (손잡이 버튼)
  function onKey(e: KeyboardEvent) {
    const i = SNAPS.indexOf(ratio);
    if (e.key === 'ArrowUp' && i < SNAPS.length - 1) ratio = SNAPS[i + 1];
    else if (e.key === 'ArrowDown' && i > 0) ratio = SNAPS[i - 1];
    else if (e.key === 'Escape') dispatch('close');
    else return;
    e.preventDefault();
  }
</script>

{#if open}
  <section
    class="sheet"
    class:dragging
    style="height: {ratio * 100}dvh"
    role="dialog"
    aria-label={label}
    transition:fly={{ y: 400, duration: reduceMotion ? 0 : 260 }}
  >
    <button
      class="handle"
      aria-label={$t('시트 높이 조절 (위아래 화살표)')}
      on:pointerdown={onDown}
      on:pointermove={onMove}
      on:pointerup={onUp}
      on:pointercancel={onUp}
      on:keydown={onKey}
    >
      <span></span>
    </button>
    <button class="close" aria-label={$t('닫기')} on:click={() => dispatch('close')}>×</button>
    <div class="body">
      <slot />
    </div>
  </section>
{/if}

<style>
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 1000;
    background: var(--c-surface);
    border-radius: 18px 18px 0 0;
    box-shadow: 0 -6px 24px var(--c-shadow);
    display: flex;
    flex-direction: column;
    transition: height 0.22s ease;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  .sheet.dragging {
    transition: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .sheet { transition: none; }
  }
  .handle {
    flex: none;
    height: 28px;
    width: 100%;
    border: none;
    background: transparent;
    cursor: grab;
    touch-action: none;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .handle span {
    width: 44px;
    height: 5px;
    border-radius: 3px;
    background: #c8d3dc;
  }
  .handle:focus-visible span {
    background: #0077BE;
  }
  .close {
    position: absolute;
    top: 10px;
    right: 12px;
    width: 32px;
    height: 32px;
    border: none;
    border-radius: 50%;
    background: rgba(0, 61, 92, 0.92);
    color: #fff;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
  }
  .close:focus-visible {
    outline: 2px solid #FFB800;
    outline-offset: 2px;
  }
  .body {
    flex: 1;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 16px 16px;
  }
</style>
