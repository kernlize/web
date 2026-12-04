// A detail belongs to the exact reply, not to an applet-supplied correlation id.
const details = new WeakMap<object, string>();

export function setTrafficDetail(reply: object, detail: string): void {
  details.set(reply, detail);
}

export function trafficDetail(reply: unknown): string | undefined {
  return typeof reply === 'object' && reply !== null ? details.get(reply) : undefined;
}
