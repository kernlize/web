import type { ApprovalFailure, ApprovalOutcome, ApprovalSignal, PermissionRequirement, ServiceHandler, ServiceRuntimeContext } from '@kehto/runtime';
import { createOutboxService, type OutboxServiceOptions } from '@kehto/services';
import { setTrafficDetail } from './applets/traffic-details.js';

const detailFor: Readonly<Record<ApprovalFailure, string>> = {
  denied: 'The firewall denied the Outbox query’s relay plan.',
  cancelled: 'Authorization for the Outbox query’s relay plan was cancelled.',
  unavailable: 'The shell could not authorize the Outbox query’s relay plan.',
  busy: 'Authorization for the Outbox query’s relay plan was busy or rate limited.',
  capacity: 'The shell reached its limit for approval decisions.',
};

function observeApproval(context: ServiceRuntimeContext, report: (status: ApprovalFailure) => void): ServiceRuntimeContext {
  return {
    ...context,
    async authorizeOperation<T>(windowId: string, operation: string, requirements: readonly PermissionRequirement[], execute: (signal: ApprovalSignal) => T | Promise<T>, signal?: ApprovalSignal): Promise<ApprovalOutcome<T>> {
      const outcome = await context.authorizeOperation!(windowId, operation, requirements, execute, signal);
      if (outcome.status !== 'executed') report(outcome.status);
      return outcome;
    },
  };
}

export function createInspectedOutboxService(options: OutboxServiceOptions): ServiceHandler {
  const service = createOutboxService(options);
  let context: ServiceRuntimeContext | undefined;
  return {
    ...service,
    onRegistered(runtime) {
      context = runtime;
      service.onRegistered?.(runtime);
    },
    onUnregistered() {
      context = undefined;
      service.onUnregistered?.();
    },
    handleMessage(windowId, message, send) {
      if (message.type !== 'outbox.query' || !context?.authorizeOperation) {
        service.handleMessage(windowId, message, send);
        return;
      }
      // Kehto authorizes after async planning and does not pass the envelope to authorizeOperation.
      // Give each one-shot query its own handler to tie the outcome to its reply without copying policy.
      const query = createOutboxService(options);
      let detail: string | undefined;
      query.onRegistered?.(observeApproval(context, (status) => { detail = detailFor[status]; }));
      query.handleMessage(windowId, message, (reply) => {
        if (detail) setTrafficDetail(reply, detail);
        send(reply);
      });
    },
  };
}
