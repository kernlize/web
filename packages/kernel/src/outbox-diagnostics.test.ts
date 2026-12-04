import { expect, it, vi } from 'vitest';
import type { ApprovalFailure, ServiceRuntimeContext } from '@kehto/runtime';
import type { OutboxRouter } from '@kehto/services';
import { trafficDetail } from './applets/traffic-details.js';
import { createInspectedOutboxService } from './outbox-diagnostics.js';

const service = () => createInspectedOutboxService({ router: {
  planRead: async () => ({ relays: ['wss://relay.example'], source: 'policy' }),
  queryWithPlan: async () => ({ events: [] }),
  query: async () => ({ events: [] }),
} as unknown as OutboxRouter });

const query = { type: 'outbox.query' as const, id: 'q', filters: [{ kinds: [0] }] };

it('keeps overlapping queries separate even when their request IDs match', async () => {
  const outbox = service();
  const outcomes = { first: Promise.withResolvers<{ status: ApprovalFailure }>(), second: Promise.withResolvers<{ status: ApprovalFailure }>() };
  outbox.onRegistered?.({ authorizeOperation: (windowId) => outcomes[windowId as keyof typeof outcomes].promise } as ServiceRuntimeContext);
  const first = vi.fn(), second = vi.fn();
  outbox.handleMessage('first', query, first);
  outbox.handleMessage('second', query, second);
  outcomes.second.resolve({ status: 'cancelled' });
  await vi.waitFor(() => expect(second).toHaveBeenCalledOnce());
  expect(first).not.toHaveBeenCalled();
  outcomes.first.resolve({ status: 'denied' });
  await vi.waitFor(() => expect(first).toHaveBeenCalledOnce());
  expect(trafficDetail(first.mock.calls[0]?.[0])).toBe('The firewall denied the Outbox query’s relay plan.');
  expect(trafficDetail(second.mock.calls[0]?.[0])).toBe('Authorization for the Outbox query’s relay plan was cancelled.');
  expect(first.mock.calls[0]).toEqual(second.mock.calls[0]);
});

it('does not attach a diagnostic to a query without authorization or an object reply', async () => {
  const outbox = service();
  outbox.onUnregistered?.();
  const send = vi.fn();
  outbox.handleMessage('w', query, send);
  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(trafficDetail(send.mock.calls[0]?.[0])).toBeUndefined();
  expect(trafficDetail(undefined)).toBeUndefined();
  expect(trafficDetail(null)).toBeUndefined();
});
