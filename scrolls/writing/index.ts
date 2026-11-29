// Writing: only applets tagged "writing".
import { addTag, display, drop, req_add_kind, req_close_on_eose, req_new, req_set_limit, subscribe } from '../lib/nostr';
import { Params } from '../lib/params';
export { alloc } from '../lib/memory';

const NAPPLET_NAMED: u32 = 35129;
const NAPPLET_ROOT: u32 = 15129;
const DELETION: u32 = 5;

export function run(params: usize): void {
  const limit = new Params(params).number(500);
  const applets = req_new();
  req_add_kind(applets, NAPPLET_NAMED);
  req_add_kind(applets, NAPPLET_ROOT);
  addTag(applets, 't', 'writing');
  req_set_limit(applets, <u32>limit);
  req_close_on_eose(applets);
  subscribe(applets);
  const deletions = req_new();
  req_add_kind(deletions, DELETION);
  addTag(deletions, 'k', NAPPLET_NAMED.toString());
  addTag(deletions, 'k', NAPPLET_ROOT.toString());
  req_set_limit(deletions, <u32>limit);
  req_close_on_eose(deletions);
  subscribe(deletions);
}

export function on_event(sub: i32, event: i32, eosed: i32): void {
  display(event);
  drop(event);
}

export function on_eose(sub: i32): void {}
