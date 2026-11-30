/* global $derived */
import { createAskQueue, type AskQueue } from '@kernlize/ui-model';
import type { Ask, NotifyPermissionAnswer } from '@kernlize/kernel';
import { observe } from './observe.svelte';

/** The question an applet asking to notify puts to the person, one at a time in arrival order (D-080). */
export class NotifyPermissionQueue {
  readonly model: AskQueue<'notify.permission'> = createAskQueue();
  readonly #waiting = observe(this.model.waiting$, []);
  readonly current: Ask<'notify.permission'> | undefined = $derived(this.#waiting.value[0]);

  answer(answer: NotifyPermissionAnswer | undefined): void {
    this.model.answer(answer);
  }
}
