import type { Observable } from 'rxjs';
import type { Ask, AskAnswer, StorageLike } from '@kernlize/kernel';
import type { Grouper, NotificationGroup } from './grouping.js';
import type { StoredNotification } from './history.js';
import type { PolicyStage, SystemPermission } from './policy.js';
import type { PopupLifetimes, Schedule } from './popups.js';
import type { NotificationLimits } from './rate-limit.js';
import type { GeneralPreferences, KindDelivery, NotificationPreferences } from './preferences.js';
import type { KnownSource } from './sources.js';
import type { SystemNotifier } from './web-notifier.js';

/** A place of the host's own that shows notifications, such as a sound or a push relay, following one delivery flag. */
export interface NotificationSurface {
  /** Which of the person's places turns it on. */
  readonly follows: keyof KindDelivery;
  /** Show it; `open` is the person opening it, or choosing one of its actions. */
  show(item: StoredNotification, open: (actionId?: string) => void): void;
  /** It was withdrawn, or the person dealt with it elsewhere. */
  withdraw(id: string): void;
}

/** How an implementer composes the notifications module; every option has kernl's default. */
export interface NotificationsOptions {
  /** Where preferences are kept; the host's storage by default. */
  readonly storage?: StorageLike;
  /** Starting preferences; only the person changes them after that. */
  readonly defaults?: Partial<NotificationPreferences>;
  /** Stages run after kernl's own; each may only narrow (D-080). */
  readonly stages?: readonly PolicyStage[];
  /** Groupers offered beside kernl's four. */
  readonly groupers?: readonly Grouper[];
  /** Places of the host's own, beside the list, the pop-ups and outside kernl. */
  readonly surfaces?: readonly NotificationSurface[];
  /** Notifications outside kernl; none means outside kernl is unsupported. */
  readonly system?: SystemNotifier;
  readonly limits?: NotificationLimits;
  readonly popupLifetimes?: PopupLifetimes;
  /** How many the list keeps; 200 by default. */
  readonly historyMax?: number;
  readonly now?: () => number;
  readonly schedule?: Schedule;
  /** Whether the shell's page is on screen; outside kernl is used only while it is not. */
  readonly isPageVisible?: () => boolean;
}

/** What the notifications need of the kernel. */
export interface NotificationsContext {
  readonly storage: StorageLike;
  isFocused(windowId: string): boolean;
  /** Bring a window to the front, when the person opens a notification about it. */
  focus(windowId: string): void;
  ask(ask: Ask<'notify.permission'>): Promise<AskAnswer<'notify.permission'>>;
  canAsk(): boolean;
  /** Told when stored preferences could not be read. */
  onDamaged(): void;
}

/** A change to one source's row. */
export interface SourceChange {
  /** Switching a source on also takes back a Never. */
  readonly enabled: boolean;
}

/** `kernl.notifications`: the list, the pop-ups, the badges and the person's choices (D-080). */
export interface NotificationsApi {
  /** The list, newest first. */
  readonly items$: Observable<readonly StoredNotification[]>;
  readonly unread$: Observable<number>;
  /** The pop-ups to draw now, newest first. */
  readonly popups$: Observable<readonly StoredNotification[]>;
  /** Each window's badge count, from `notify.badge`. */
  readonly badges$: Observable<ReadonlyMap<string, number>>;
  readonly preferences$: Observable<NotificationPreferences>;
  /** Every source the person can set choices for, with its kinds. */
  readonly sources$: Observable<readonly KnownSource[]>;
  /** What the browser says about notifications outside kernl. */
  readonly system$: Observable<SystemPermission>;
  /** The groupers the person can pick. */
  readonly groupers: readonly Pick<Grouper, 'id' | 'label'>[];
  items(): readonly StoredNotification[];
  preferences(): NotificationPreferences;
  /** The list grouped as the person chose, or by `grouperId`. Nothing is dropped. */
  group(items: readonly StoredNotification[], grouperId?: string): readonly NotificationGroup[];
  /** Mark these read, or all. The applet is not told. */
  markRead(ids?: readonly string[]): void;
  /** The person opened it, or chose one of its actions: its applet is told and its window brought forward. */
  activate(id: string, actionId?: string): void;
  /** Take it out of the list; its applet hears `dismissed`. */
  remove(id: string): void;
  clear(): void;
  /** A pop-up's time ran out; it stays in the list and nobody is told. */
  expire(id: string): void;
  configure(change: Partial<GeneralPreferences>): void;
  setSource(key: string, change: SourceChange): void;
  /** Tick or untick where one kind shows. */
  setKind(key: string, kindId: string, change: Partial<KindDelivery>): void;
  /** Where a kind shows now: the person's ticks, or its defaults. */
  deliveryOf(key: string, kindId: string): KindDelivery;
  reset(): void;
  /** Ask the browser; call it from the person's click. Granting it also turns outside kernl on. */
  requestSystemPermission(): Promise<SystemPermission>;
}
