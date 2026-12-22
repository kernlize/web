/* global $derived */
import { createAskQueue, type AskQueue } from '@kernlize/ui-model';
import type { Ask, AskAnswer, ConsentSummary } from './contract';
import { observe } from './observe.svelte';

/** The four kinds the consent dialog draws. */
export type ConsentKind = 'sign.replace' | 'upload.file' | 'download.add' | 'connection.direct';

/** What the dialog shows for the question in front: what the person is told, and the timed answers it offers. */
export interface ConsentQuestion {
  readonly kind: ConsentKind;
  readonly summary: ConsentSummary;
  /** Each length a timed answer may last, when the kernel offers them; absent for a write it never covers (D-092). */
  readonly leaseChoicesMs?: readonly number[];
}

function questionOf(ask: Ask<ConsentKind> | undefined): ConsentQuestion | undefined {
  if (!ask) return undefined;
  const leaseChoicesMs = (ask.facts as { leaseChoicesMs?: readonly number[] } | undefined)?.leaseChoicesMs;
  return { kind: ask.kind, summary: ask.defaultText as ConsentSummary, ...(leaseChoicesMs === undefined ? {} : { leaseChoicesMs }) };
}

/** The consent dialog's binding to its ask queue: one question at a time across the four kinds, in arrival order (#74). */
export class ConsentQueue {
  readonly model: AskQueue<ConsentKind> = createAskQueue();
  readonly #waiting = observe(this.model.waiting$, []);
  readonly current = $derived(questionOf(this.#waiting.value[0]));

  answer(answer: AskAnswer<ConsentKind>): void {
    this.model.answer(answer);
  }
}
