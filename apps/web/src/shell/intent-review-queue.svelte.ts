/* global $derived, $state */
import type { AppletSummary } from './contract';

interface IntentReview {
  readonly target: AppletSummary;
  readonly sourceWindowId: string | undefined;
  readonly start: (apply: () => void, active: () => boolean) => Promise<string>;
}

type WaitingReview = IntentReview & { readonly answer: (windowId?: string) => void };

/** Serialize first-run intent reviews and withdraw them when their source closes. */
export class IntentReviewQueue {
  #waiting = $state.raw<readonly WaitingReview[]>([]);
  #busy = $state.raw<WaitingReview | undefined>();
  readonly current = $derived(this.#waiting[0]);
  readonly busy = $derived(this.current !== undefined && this.current === this.#busy);

  ask(review: IntentReview): Promise<string | undefined> {
    if (this.#waiting.length >= 16 || this.#waiting.some((entry) => entry.sourceWindowId === review.sourceWindowId && entry.target.manifest.catalogId === review.target.manifest.catalogId)) {
      return Promise.resolve(undefined);
    }
    return new Promise((answer) => {
      this.#waiting = [...this.#waiting, { ...review, answer }];
    });
  }

  async confirm(review: WaitingReview, apply: () => void): Promise<void> {
    const active = (): boolean => this.current === review;
    if (!active() || this.busy) return;
    this.#busy = review;
    try {
      const windowId = await review.start(apply, active);
      if (active()) this.#answer(review, windowId);
    } finally {
      if (this.#busy === review) this.#busy = undefined;
    }
  }

  cancel(): void {
    if (this.current && !this.busy) this.#answer(this.current);
  }

  retain(sourceIsOpen: (id: string) => boolean): void {
    for (const review of this.#waiting) {
      if (review.sourceWindowId !== undefined && !sourceIsOpen(review.sourceWindowId)) this.#answer(review);
    }
  }

  clear(): void {
    for (const review of this.#waiting) this.#answer(review);
  }

  #answer(review: WaitingReview, windowId?: string): void {
    this.#waiting = this.#waiting.filter((waiting) => waiting !== review);
    review.answer(windowId);
  }
}
