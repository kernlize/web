<script lang="ts">
  import AppletReview from './AppletReview.svelte';
  import type { ShellKernl, StorageLike } from './contract';
  import type { IntentReviewQueue } from './intent-review-queue';
  import Overlay from './Overlay.svelte';

  const { kernl, queue, storage, source, active }: { kernl: ShellKernl; queue: IntentReviewQueue; storage: StorageLike; source: string; active: boolean } = $props();
</script>

{#if queue.current}
  {@const review = queue.current}
  {#key review}
    <Overlay {active} coverBar title="Review handler grants" onclose={() => queue.cancel()} closeDisabled={queue.busy}>
      <AppletReview {kernl} summary={review.target} {storage} action="Open and deliver request" onback={() => queue.cancel()}
        requested={{ heading: `${source} wants to use ${review.target.title}`, start: (apply) => queue.confirm(review, apply) }} />
    </Overlay>
  {/key}
{/if}
