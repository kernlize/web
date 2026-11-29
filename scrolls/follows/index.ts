// Follows only: applets published by the people you follow. Two steps: your follow list, then their applets.
import { addTag, bufferEquals, display, drop, event_get_kind, event_get_tag_count, event_get_tag_item, event_get_tag_item_bin32, req_add_author, req_add_kind, req_close_on_eose, req_new, req_set_limit, subscribe } from '../lib/nostr';
import { Params } from '../lib/params';
export { alloc } from '../lib/memory';

const FOLLOWS: u32 = 3;
const NAPPLET_NAMED: u32 = 35129;
const NAPPLET_ROOT: u32 = 15129;
const DELETION: u32 = 5;

let limit: i32 = 500;
let followsSub: i32 = 0;
let applets: i32 = 0;
let deletions: i32 = 0;
let found: i32 = 0;

export function run(params: usize): void {
  const read = new Params(params);
  const me = read.publicKey();
  if (me == 0) unreachable();
  limit = read.number(500);
  const req = req_new();
  req_add_kind(req, FOLLOWS);
  req_add_author(req, me);
  req_set_limit(req, 1);
  req_close_on_eose(req);
  followsSub = subscribe(req);
}

function follow(event: i32): void {
  if (applets == 0) {
    applets = req_new();
    deletions = req_new();
  }
  const count = event_get_tag_count(event);
  for (let i: u32 = 0; i < count; i++) {
    if (!bufferEquals(event_get_tag_item(event, i, 0), 'p')) continue;
    const key = event_get_tag_item_bin32(event, i, 1);
    if (key == 0) continue;
    req_add_author(applets, key);
    req_add_author(deletions, key);
    found++;
  }
}

export function on_event(sub: i32, event: i32, eosed: i32): void {
  if (sub == followsSub) {
    if (event_get_kind(event) == FOLLOWS) follow(event);
  } else {
    display(event);
  }
  drop(event);
}

export function on_eose(sub: i32): void {
  if (sub != followsSub) return;
  if (found == 0) {
    if (applets != 0) {
      drop(applets);
      drop(deletions);
    }
    return;
  }
  req_add_kind(applets, NAPPLET_NAMED);
  req_add_kind(applets, NAPPLET_ROOT);
  req_set_limit(applets, <u32>limit);
  req_close_on_eose(applets);
  subscribe(applets);
  req_add_kind(deletions, DELETION);
  addTag(deletions, 'k', NAPPLET_NAMED.toString());
  addTag(deletions, 'k', NAPPLET_ROOT.toString());
  req_set_limit(deletions, <u32>limit);
  req_close_on_eose(deletions);
  subscribe(deletions);
}
