import { BehaviorSubject, combineLatest, map, type Observable } from 'rxjs';
import type { NoticeKind, NotificationSource } from '@kernlize/kernel';
import { SHELL_SOURCE_KEY } from './policy.js';
import type { NotificationPreferences } from './preferences.js';

/**
 * The kind an applet's notification has when it names no channel.
 *
 * @example
 * ```ts
 * DEFAULT_KIND.label; // 'Other'
 * ```
 */
export const DEFAULT_KIND: NoticeKind = Object.freeze({ id: 'default', label: 'Other' });

/** A source the person can set choices for, with its kinds. */
export interface KnownSource {
  readonly key: string;
  readonly label: string;
  readonly origin: 'applet' | 'shell';
  readonly kinds: readonly NoticeKind[];
}

/** The sources and kinds the module has heard of this visit. */
export interface SourceRegistry {
  /** The sources: those heard of, then those only the person's choices name; kernl's own last. */
  readonly sources$: Observable<readonly KnownSource[]>;
  /** Note a source and one of its kinds; a kind already noted keeps its first label unless this one is registered. */
  note(source: NotificationSource, kind: NoticeKind, registered: boolean): void;
  kind(sourceKey: string, kindId: string): NoticeKind | undefined;
  label(sourceKey: string): string | undefined;
}

const keyOf = (source: NotificationSource): string => (source.origin === 'applet' ? source.applet.key : SHELL_SOURCE_KEY);
const labelOf = (source: NotificationSource): string => (source.origin === 'applet' ? source.applet.title : 'kernl');

function remembered(preferences: NotificationPreferences, heard: ReadonlyMap<string, KnownSource>): KnownSource[] {
  return Object.entries(preferences.sources)
    .filter(([key, source]) => !heard.has(key) && source.label !== undefined)
    .map(([key, source]) => ({
      key,
      label: source.label as string,
      origin: key === SHELL_SOURCE_KEY ? ('shell' as const) : ('applet' as const),
      kinds: Object.keys(source.kinds).map((id) => ({ id, label: source.kindLabels?.[id] ?? id })),
    }));
}

/**
 * The sources and kinds the person can set choices for: every applet and shell kind heard of this
 * visit, and every source their saved choices name.
 *
 * @param preferences$ - The person's preferences.
 * @returns An empty registry.
 * @example
 * ```ts
 * const registry = createSourceRegistry(store.preferences$);
 * registry.note(source, DEFAULT_KIND, false);
 * ```
 */
export function createSourceRegistry(preferences$: Observable<NotificationPreferences>): SourceRegistry {
  const heard = new BehaviorSubject<ReadonlyMap<string, KnownSource>>(new Map());
  return {
    sources$: combineLatest([heard, preferences$]).pipe(
      map(([sources, preferences]) => {
        const all = [...sources.values(), ...remembered(preferences, sources)];
        return [...all.filter((source) => source.origin === 'applet'), ...all.filter((source) => source.origin === 'shell')];
      }),
    ),
    note(source, kind, registered) {
      const key = keyOf(source);
      const noted = heard.value.get(key)?.kinds ?? [];
      const known = noted.some((entry) => entry.id === kind.id);
      if (known && !registered) return;
      const kinds = known ? noted.map((entry) => (entry.id === kind.id ? kind : entry)) : [...noted, kind];
      heard.next(new Map(heard.value).set(key, { key, label: labelOf(source), origin: source.origin, kinds }));
    },
    kind: (sourceKey, kindId) => heard.value.get(sourceKey)?.kinds.find((kind) => kind.id === kindId),
    label: (sourceKey) => heard.value.get(sourceKey)?.label,
  };
}
