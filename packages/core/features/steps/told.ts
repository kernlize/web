import type { CoreWorld } from './world.js';
import { k } from './kernl.js';

/**
 * What the person was told: the host's notices, and the notification list when a notifications
 * module draws them instead (D-080), each as the host would have been told it.
 */
export function told(world: CoreWorld): unknown[] {
  const { kernl, record } = k(world);
  const notifications = (kernl as { notifications?: { items(): readonly { title: string; body?: string; source: { origin: string } }[] } }).notifications;
  const listed = (notifications?.items() ?? []).map((item) => ({ title: item.title, ...(item.body === undefined ? {} : { body: item.body }), tone: item.source.origin === 'shell' ? 'warning' : 'info' }));
  return [...record.notices, ...listed];
}
