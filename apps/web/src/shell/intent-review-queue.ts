import { fromStore, writable } from 'svelte/store';
import type { AppletSummary } from './contract';

interface IntentReview {
  readonly target: AppletSummary;
  readonly sourceWindowId: string | undefined;
  readonly start: (apply: () => void, active: () => boolean) => Promise<string>;
}

type WaitingReview = IntentReview & { readonly answer: (windowId?: string) => void };

/** Serialize first-run intent reviews and withdraw them when their source closes. */
export class IntentReviewQueue {
  #waiting = fromStore(writable<readonly WaitingReview[]>([]));
  #busy = fromStore(writable<WaitingReview | undefined>(undefined));

  get current(): WaitingReview | undefined {
    return this.#waiting.current[0];
  }

  get busy(): boolean {
    return this.current !== undefined && this.current === this.#busy.current;
  }

  ask(review: IntentReview): Promise<string | undefined> {
    if (this.#waiting.current.length >= 16 || this.#waiting.current.some((entry) => entry.sourceWindowId === review.sourceWindowId && entry.target.manifest.catalogId === review.target.manifest.catalogId)) {
      return Promise.resolve(undefined);
    }
    return new Promise((answer) => {
      this.#waiting.current = [...this.#waiting.current, { ...review, answer }];
    });
  }

  async confirm(review: WaitingReview, apply: () => void): Promise<void> {
    const active = (): boolean => this.current === review;
    if (!active() || this.busy) return;
    this.#busy.current = review;
    try {
      const windowId = await review.start(apply, active);
      if (active()) this.#answer(review, windowId);
    } finally {
      if (this.#busy.current === review) this.#busy.current = undefined;
    }
  }

  cancel(): void {
    if (this.current && !this.busy) this.#answer(this.current);
  }

  retain(sourceIsOpen: (id: string) => boolean): void {
    for (const review of this.#waiting.current) {
      if (review.sourceWindowId !== undefined && !sourceIsOpen(review.sourceWindowId)) this.#answer(review);
    }
  }

  clear(): void {
    for (const review of this.#waiting.current) this.#answer(review);
  }

  #answer(review: WaitingReview, windowId?: string): void {
    this.#waiting.current = this.#waiting.current.filter((waiting) => waiting !== review);
    review.answer(windowId);
  }
}
