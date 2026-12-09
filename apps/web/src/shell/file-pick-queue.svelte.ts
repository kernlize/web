/* global $derived */
import { createAskQueue, type AskQueue } from '@kernlize/ui-model';
import type { Ask, FilePickAnswer } from '@kernlize/kernel';
import { observe } from './observe.svelte';

/** An applet's file pickers, put to the person one at a time in arrival order (D-090). */
export class FilePickQueue {
  readonly model: AskQueue<'fs.pick'> = createAskQueue();
  readonly #waiting = observe(this.model.waiting$, []);
  readonly current: Ask<'fs.pick'> | undefined = $derived(this.#waiting.value[0]);

  answer(answer: FilePickAnswer | undefined): void {
    this.model.answer(answer);
  }
}
