<script lang="ts">
  import type { Ask, AppletSummary, ShellKernl, StorageLike } from './contract';
  import AppletReview from './AppletReview.svelte';
  import Overlay from './Overlay.svelte';
  import { alreadyGranted } from './applet-link';
  import type { AppletLinkQueue } from './applet-link-queue.svelte';
  import { explainOpenFailure } from './launcher-reasons';
  import type { WindowStore } from './window-store.svelte';

  interface Props {
    kernl: ShellKernl;
    request: Ask<'link.open-applet'>;
    storage: StorageLike;
    windows: WindowStore;
    queue: AppletLinkQueue;
  }
  const { kernl, request, storage, windows, queue }: Props = $props();
  const { source, pointer } = request.facts;
  const lookup = new AbortController();
  let target = $state.raw<AppletSummary | null>(null);
  let failure = $state<string | null>(null);
  const busy = $derived(queue.isBusy(request));

  function cancel(): void {
    lookup.abort();
    queue.cancel();
  }

  function assertActive(): void {
    if (queue.model.current() !== request || request.signal?.aborted || !request.windowId || windows.get(request.windowId)?.status !== 'running') throw new Error('denied:link-withdrawn');
  }

  // The firewall let this exact link through; the target is fetched and verified here, before anything is shown about it.
  $effect(() => {
    const withdraw = (): void => lookup.abort();
    request.signal?.addEventListener('abort', withdraw);
    void kernl.resolve(pointer).then(
      (summary) => {
        if (!lookup.signal.aborted) target = summary;
      },
      (reason: unknown) => {
        if (!lookup.signal.aborted) failure = explainOpenFailure(reason);
      },
    );
    return () => {
      request.signal?.removeEventListener('abort', withdraw);
      lookup.abort();
    };
  });

  async function start(summary: AppletSummary, apply: () => void): Promise<void> {
    queue.setBusy(request, true);
    try {
      assertActive();
      await kernl.withGrantReview(summary, async (review) => {
        apply();
        const existing = windows.windows.find((win) => review.canReuse(win.plan));
        if (existing) {
          windows.focus(existing.id);
          return;
        }
        const plan = await review.plan({ install: false });
        assertActive();
        if (plan.missingRequired.length) throw new Error('denied:required-permissions');
        await windows.openAndMount(plan);
        kernl.install(summary);
      });
      queue.answer(request, true);
    } finally {
      queue.setBusy(request, false);
    }
  }
</script>

{#if target}
  {@const summary = target}
  <Overlay title={request.defaultText.title} onclose={cancel} closeDisabled={busy}>
    <AppletReview {kernl} summary={summary} {storage} action={alreadyGranted(kernl, summary) ? 'Open' : 'Install and open'} onback={cancel} requested={{ heading: `${source} wants to ${alreadyGranted(kernl, summary) ? 'open' : 'install and open'} ${summary.title}`, start: (apply) => start(summary, apply) }} />
  </Overlay>
{:else}
  <Overlay title={request.defaultText.title} onclose={cancel}>
    {#if failure}
      <p class="shell-error" role="alert">{failure}</p>
    {:else}
      <p class="shell-muted">Looking up the applet…</p>
    {/if}
    <div class="shell-actions">
      <button type="button" class="shell-button quiet" onclick={cancel}>{failure ? 'Close' : 'Cancel'}</button>
    </div>
  </Overlay>
{/if}
