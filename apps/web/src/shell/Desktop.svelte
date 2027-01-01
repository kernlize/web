<script lang="ts">
  import { untrack } from 'svelte';
  import { NEVER } from 'rxjs';
  import { openReviewedMember, type StackGrantMember } from './stack-grants';
  import type { GrantChoices } from '@kernlize/ui-model';
  import type { AppletSummary, Booted, MountPlan, Session, StorageLike } from './contract';
  import FirewallPanel from './FirewallPanel.svelte';
  import AppletInfo from './AppletInfo.svelte';
  import GrantsPanel from './GrantsPanel.svelte';
  import { createReloader } from './reload';
  import InspectorPanel from './InspectorPanel.svelte';
  import type { TrafficLog } from './traffic-log.svelte';
  import type { GuardLog } from './guard-log.svelte';
  import type { AppletOpener } from './host';
  import type { ShellNotifications } from './notifications.svelte';
  import type { IntentReviewQueue } from './intent-review-queue';
  import GuardPanel from './GuardPanel.svelte';
  import IframeLayer from './IframeLayer.svelte';
  import DownloadsPanel from './DownloadsPanel.svelte';
  import Launcher from './Launcher.svelte';
  import MediaBar from './MediaBar.svelte';
  import { mediaTitle, sessionOfPanel, videoPanel } from './media-words';
  import VideoView from './VideoView.svelte';
  import { explainOpenFailure } from './launcher-reasons';
  import { openMessages } from './messages-applet';
  import { observe } from './observe.svelte';
  import { readSettingsSection, rememberSettingsSection, type SettingsSectionId } from './settings/sections';
  import SettingsWindow from './settings/SettingsWindow.svelte';
  import StatusBar from './StatusBar.svelte';
  import { UnreadMessages } from './unread-messages.svelte';
  import WindowLayer from './WindowLayer.svelte';
  import { panelWindowId, type WindowStack, type WindowStore } from './window-store.svelte';
  import { readWindowSession, rememberedWindows, reopeningWords, restoreWindows, writeWindowSession } from './window-restore';
  import { panelToClose } from './windows';

  interface Props {
    booted: Booted;
    session: Session;
    storage: StorageLike;
    windows: WindowStore;
    guardLog: GuardLog;
    traffic: TrafficLog;
    opener: AppletOpener;
    intentReviews: IntentReviewQueue;
    /** Tell the user something went wrong, in the shell's notices. */
    onproblem: (title: string, body: string) => void;
    onsignout: () => void;
    /** The bell and its list, when a module draws notifications (D-081). */
    notifications?: ShellNotifications | undefined;
  }

  const { booted, session, storage, windows, guardLog, traffic, opener, intentReviews, onproblem, onsignout, notifications }: Props = $props();
  const kernl = $derived(booted.kernl);

  type Overlay = { kind: 'grants'; windowId: string } | { kind: 'inspect'; windowId: string } | { kind: 'info'; windowId: string } | { kind: 'guard' } | { kind: 'firewall' } | { kind: 'downloads' };

  let overlay = $state.raw<Overlay | null>(null);
  /** The store is a window like any other (D-048); it is opened at an address when one was shared. */
  const LAUNCHER = 'launcher';
  let launcherAddress = $state('');
  let launcherOpened = $state(0);
  /** Settings is a window too, with one section showing; the shell remembers which (D-049). */
  const SETTINGS = 'settings';
  let settingsSection = $state<SettingsSectionId>(readSettingsSection(storage));
  let settingsOpened = $state(0);
  const unread = new UnreadMessages();
  // Messages are read only once the user has asked for them: watching from sign-in would have a signer asked to open mail nobody looked for.
  let asked = $state(false);
  let desk = $state<HTMLElement | null>(null);
  // A host may build the shell with no guard; it then shows no guard button or panel (D-086).
  const guard = kernl.guard;
  const profile = observe(guard?.profile$ ?? NEVER, guard?.setting ?? null);
  $effect(() => profile.stop);
  const media = observe(kernl.media.sessions$, []);
  $effect(() => media.stop);
  const mediaSettings = observe(kernl.media.settings$, kernl.media.settings());
  $effect(() => mediaSettings.stop);
  // Remembered past the window: what the shell plays on after an applet closes still says whose it was (D-063).
  const appletNames = new Map<string, string>();
  function appletOf(windowId: string): string {
    const title = windows.get(windowId)?.plan.summary.title;
    if (title) appletNames.set(windowId, title);
    return appletNames.get(windowId) ?? 'An applet';
  }

  // A video the shell plays has a window of its own when the person chose that (D-063). Closing the window ends it.
  const windowedVideos = $derived(mediaSettings.value.video === 'window' ? media.value.filter((item) => item.video) : []);
  const videoWindows = new Set<string>();
  $effect(() => {
    const wanted = new Set(windowedVideos.map((item) => item.sessionId));
    untrack(() => {
      for (const item of windowedVideos) {
        if (videoWindows.has(item.sessionId)) continue;
        videoWindows.add(item.sessionId);
        windows.openPanel(videoPanel(item.sessionId), mediaTitle(item));
      }
      for (const id of [...videoWindows]) {
        if (wanted.has(id)) continue;
        videoWindows.delete(id);
        windows.close(panelWindowId(videoPanel(id)));
      }
    });
  });
  $effect(() => {
    const shown = new Set(windows.panels.map((win) => sessionOfPanel(win.panel)));
    untrack(() => {
      for (const id of [...videoWindows]) {
        if (shown.has(id)) continue;
        videoWindows.delete(id);
        kernl.media.end(id);
      }
    });
  });

  const reload = $derived(createReloader({ kernl, windows, onproblem }));
  const grantsWindow = $derived(overlay?.kind === 'grants' ? windows.get(overlay.windowId) : undefined);
  const inspectedWindow = $derived(overlay?.kind === 'inspect' ? windows.get(overlay.windowId) : undefined);
  const infoWindow = $derived(overlay?.kind === 'info' ? windows.get(overlay.windowId) : undefined);
  /** Hand the person to whichever applet opens profiles: their default, their choice, or one from the store. */
  function showPerson(pubkey: string): void {
    overlay = null;
    void kernl.intents.open('napplet:profile/open', { payload: { pubkey } }).then((result) => {
      if (!result.ok && result.error !== 'user cancelled') onproblem('The profile could not be opened', 'No applet took it.');
    });
  }
  // A closed window's messages go with it.
  $effect(() => traffic.retain(new Set(windows.windows.map((win) => win.id))));

  export function openLauncher(address?: string): void {
    overlay = null;
    launcherAddress = address ?? '';
    launcherOpened += 1;
    windows.openPanel(LAUNCHER, 'Applets');
  }

  function chooseSettingsSection(section: SettingsSectionId): void {
    settingsSection = rememberSettingsSection(storage, section);
  }

  /** Open Settings, or bring it forward: at `section` when given, at the one the person was last in otherwise. */
  export function openSettings(section?: SettingsSectionId): void {
    overlay = null;
    if (section) chooseSettingsSection(section);
    settingsOpened += 1;
    windows.openPanel(SETTINGS, 'Settings');
  }

  /** Close the sheet that is open, or else the store or Settings window Escape is meant for; false when there was nothing to close. */
  export function closeTopOverlay(): boolean {
    if (overlay) {
      overlay = null;
      return true;
    }
    // A video's window is left to its own Close: closing it ends the video, which a stray Escape should not.
    const target = panelToClose(windows.panels.filter((win) => sessionOfPanel(win.panel) === undefined));
    if (!target) return false;
    windows.close(target.id);
    return true;
  }

  function openOverlay(next: Overlay): void {
    windows.blur();
    overlay = next;
  }

  function openPlan(plan: MountPlan, stack?: WindowStack): void {
    overlay = null;
    windows.close(panelWindowId(LAUNCHER));
    windows.open(plan, { stack });
  }

  async function openStackMember(member: StackGrantMember, choices: GrantChoices, remember: boolean, stack: WindowStack): Promise<void> {
    const { summary } = member;
    // A narrowing grant can stop these windows synchronously, before planning their replacement.
    const existing = windows.windows.filter((win) => (win.status === 'running' || win.status === 'mounting') && win.plan.summary.manifest.catalogId === summary.manifest.catalogId && win.plan.summary.identity.hash === summary.identity.hash);
    await openReviewedMember(kernl, member, choices, remember, async (start) => {
      const reusable = existing.find((win) => start.canReuse(win.plan));
      if (reusable) {
        windows.joinStack(reusable.id, stack);
        windows.focus(reusable.id);
        return;
      }
      const plan = await start.plan();
      await windows.openAndMount(plan, existing[0]?.id, { stack });
      windows.focus(plan.windowId);
    });
  }

  function finishStack(problem: string | null): void {
    overlay = null;
    windows.close(panelWindowId(LAUNCHER));
    if (problem) onproblem('Some applets could not be opened', problem);
  }

  /** A window that is showing messages: the applet takes the role, whoever made it. */
  const showsMessages = (win: (typeof windows.windows)[number]): boolean => win.status !== 'revoked' && win.plan.summary.archetypes.includes('dm');
  const reading = $derived(windows.windows.some((win) => win.focused && showsMessages(win)));

  function panel(kind: 'guard' | 'firewall' | 'messages' | 'settings' | 'downloads'): void {
    if (kind === 'settings') return openSettings();
    if (kind !== 'messages') return openOverlay({ kind });
    overlay = null;
    asked = true;
    void openMessages({
      kernl,
      running: (address) => windows.windows.find((win) => win.plan.summary.address === address && showsMessages(win))?.id,
      focus: (windowId) => windows.focus(windowId),
      open: (plan) => windows.open(plan),
    }).catch((reason: unknown) => onproblem('Messages could not be opened', explainOpenFailure(reason)));
  }

  const inSettings = $derived(windows.panels.some((win) => win.panel === SETTINGS && win.focused));

  // Counted again whenever a sheet closes or Settings is left: Settings may have switched a provider on or off.
  $effect(() => {
    void inSettings;
    if (overlay !== null || !asked) return;
    return unread.watch(kernl.messaging.composite(), () => reading);
  });

  $effect(() => {
    if (reading) unread.clear();
  });

  function sourceIsOpen(id: string): boolean {
    return windows.get(id)?.status === 'running';
  }

  $effect(() => intentReviews.retain(sourceIsOpen));

  type OpenOptions = Parameters<NonNullable<AppletOpener['open']>>[1];

  async function startIntentHandler(target: AppletSummary, options: OpenOptions, active: () => boolean, apply?: () => void): Promise<string> {
    let windowId = '';
    await kernl.withGrantReview(target, async (review) => {
      if (!active()) throw new Error('denied:request-withdrawn');
      apply?.();
      const plan = await review.plan();
      if (!active()) throw new Error('denied:request-withdrawn');
      if (plan.missingRequired.length || !plan.environment.capabilities.domains.includes('intent')) throw new Error('denied:required-permissions');
      await windows.openAndMount(plan, undefined, options);
      if (options?.focus !== false) overlay = null;
      windowId = plan.windowId;
    });
    return windowId;
  }

  async function openHandler(address: string, options: OpenOptions): Promise<string | undefined> {
    const target = await kernl.resolve(kernl.decodePointer(address));
    const intent = options?.intent;
    const source = intent?.sourceWindowId;
    if (source !== undefined && !sourceIsOpen(source)) return undefined;
    if (intent && (target.manifest.catalogId !== intent.handler || !target.manifest.archetypes.some((entry) => entry.convention === intent.convention))) {
      throw new Error('unavailable:convention');
    }
    const record = kernl.grants.get(target.identity);
    if (record?.blocked) return undefined;
    if (intent) {
      const sourceActive = () => source === undefined || sourceIsOpen(source);
      if (record?.capabilities.includes('intent:read')) return startIntentHandler(target, options, sourceActive);
      return intentReviews.ask({ target, sourceWindowId: source, start: (apply, active) => startIntentHandler(target, options, () => active() && sourceActive(), apply) });
    }
    const plan = await kernl.plan(target);
    if (options?.focus !== false) overlay = null;
    windows.open(plan, options);
    return plan.windowId;
  }

  $effect(() => {
    opener.open = async (address, options) => {
      try {
        return await openHandler(address, options);
      } catch (reason) {
        if (reason instanceof Error && reason.message === 'unavailable:convention') throw reason;
        return undefined;
      }
    };
    return () => { opener.open = undefined; };
  });

  $effect(() => {
    const element = desk;
    if (!element) return;
    // Untracked: the manager publishes a new state from setArea, and this effect must not depend on it.
    const measure = (): void => {
      const box = element.getBoundingClientRect();
      untrack(() => windows.setArea({ x: 0, y: 0, w: Math.floor(box.width), h: Math.floor(box.height) }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  });

  $effect(() => {
    const params = new URLSearchParams(location.search);
    const address = params.get('open');
    if (!address) return;
    params.delete('open');
    const query = params.toString();
    history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}`);
    openLauncher(address);
  });

  /** Whether the page's link asked for one applet, read before the effect above takes it back out of the URL. */
  const askedForApplet = new URLSearchParams(location.search).has('open');

  /** A linked start is not a restored one: it opens the applet its link named, and what is open from there is what is remembered. */
  let restored = $state(askedForApplet);
  let restoring = false;
  /** The titles still to be opened again, so the desktop says what it is reopening instead of offering an empty one. */
  let reopening = $state.raw<readonly string[]>([]);

  $effect(() => {
    const open = windows.windows;
    if (!restored) return;
    writeWindowSession(storage, rememberedWindows(open));
  });

  $effect(() => {
    // A shared link asks for the applet it names, not for the windows the last page had.
    if (askedForApplet || restoring) return;
    restoring = true;
    untrack(() => {
      void restoreWindows(readWindowSession(storage), { kernl, windows, storage, onproblem, attended: () => windows.focusedId !== null, onprogress: (pending) => (reopening = pending) }).finally(() => (restored = true));
    });
  });
</script>

<div class="desktop">
  <StatusBar {windows} {session} mode={booted.mode} profile={profile.value} guardEvents={guardLog.total} unread={unread.count} onlauncher={() => openLauncher()} onpanel={panel} {onsignout} {notifications} onnotificationsettings={() => openSettings('notifications')} />

  <div class="desk" bind:this={desk} role="presentation">
    <div class="wallpaper" onpointerdown={() => windows.blur()}></div>
    <WindowLayer {windows} {traffic} ongrants={(windowId) => openOverlay({ kind: 'grants', windowId })} oninspect={(windowId) => openOverlay({ kind: 'inspect', windowId })} oninfo={(windowId) => openOverlay({ kind: 'info', windowId })} onreload={(windowId) => void reload(windowId)}>
      {#snippet panel(win)}
        {@const video = sessionOfPanel(win.panel)}
        {#if video !== undefined}
          {@const shown = media.value.find((item) => item.sessionId === video)}
          <VideoView {kernl} session={shown} applet={shown ? appletOf(shown.windowId) : ''} />
        {:else if win.panel === SETTINGS}
          <SettingsWindow {kernl} mode={booted.mode} downloads={booted.downloads} section={settingsSection} opened={settingsOpened} onsection={chooseSettingsSection} />
        {:else}
          {#key launcherOpened}
            <Launcher {kernl} mode={booted.mode} {storage} initialAddress={launcherAddress} onopen={openPlan} onopenmember={openStackMember} onopenall={finishStack} onrelays={() => openSettings('servers')} onperson={showPerson} />
          {/key}
        {/if}
      {/snippet}
    </WindowLayer>
    <IframeLayer {kernl} {windows} />

    {#if reopening.length > 0}
      <p class="reopening shell-muted" role="status">{reopeningWords(reopening)}</p>
    {/if}

    {#if windows.listed.length === 0 && reopening.length === 0}
      <div class="empty">
        <p class="shell-muted">No applets open. Press <kbd>Alt</kbd> + <kbd>/</kbd> or use the button above.</p>
        <button type="button" class="shell-button primary" onclick={() => openLauncher()}>Open an applet</button>
      </div>
    {/if}

    {#if overlay?.kind === 'grants' && grantsWindow}
      <GrantsPanel {kernl} win={grantsWindow} {guardLog} onclose={() => (overlay = null)} />
    {:else if overlay?.kind === 'inspect' && inspectedWindow}
      <InspectorPanel win={inspectedWindow} {traffic} onclose={() => (overlay = null)} />
    {:else if overlay?.kind === 'info' && infoWindow}
      <AppletInfo {kernl} summary={infoWindow.plan.summary} onperson={showPerson} onopen={openLauncher} onclose={() => (overlay = null)} />
    {:else if overlay?.kind === 'guard' && guard}
      <GuardPanel {guard} {guardLog} {windows} onclose={() => (overlay = null)} />
    {:else if overlay?.kind === 'firewall'}
      <FirewallPanel {kernl} {windows} {onproblem} onclose={() => (overlay = null)} />
    {:else if overlay?.kind === 'downloads'}
      <DownloadsPanel {kernl} downloads={booted.downloads} onclose={() => (overlay = null)} onsettings={() => openSettings('downloads')} />
    {/if}
  </div>
  <MediaBar {kernl} sessions={media.value} settings={mediaSettings.value} {appletOf} onshow={(id) => windows.focus(panelWindowId(videoPanel(id)))} />
</div>

<style>
  .desktop {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-columns: minmax(0, 1fr);
  }

  .desk {
    position: relative;
    overflow: hidden;
  }

  .wallpaper {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(60rem 30rem at 85% -10%, var(--accent-soft), transparent 60%),
      repeating-linear-gradient(0deg, transparent 0 39px, color-mix(in srgb, var(--line) 50%, transparent) 39px 40px),
      repeating-linear-gradient(90deg, transparent 0 39px, color-mix(in srgb, var(--line) 50%, transparent) 39px 40px),
      var(--bg);
  }

  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
    font-size: 0.95rem;
    padding: 0 1rem;
    text-align: center;
  }

  .empty button {
    display: none;
  }

  .reopening {
    position: absolute;
    bottom: 1rem;
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    padding: 0.45rem 0.9rem;
    max-width: calc(100% - 2rem);
    border: 1px solid var(--line);
    border-radius: 999px;
    background: color-mix(in srgb, var(--bg) 92%, transparent);
    font-size: 0.85rem;
    text-align: center;
    pointer-events: none;
    z-index: 180;
  }

  /* A phone's empty workspace keeps one big launcher in the middle, and the bar leaves the
     wordmark room until a window is open and its tabs need the row (D-084). */
  @media (max-width: 720px) {
    .empty p {
      display: none;
    }

    .empty button {
      display: inline-flex;
      min-height: 44px;
      pointer-events: auto;
    }
  }

  kbd {
    font-family: var(--font-mono);
    font-size: 0.8em;
    border: 1px solid var(--line-strong);
    border-radius: 5px;
    padding: 0.05rem 0.35rem;
  }

</style>
