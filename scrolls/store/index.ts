// kernl store: every listed applet, the query the store made before it ran on a scroll.
import { addTag, display, drop, req_add_author_hex, req_add_kind, req_close_on_eose, req_new, req_set_limit, subscribe } from '../lib/nostr';
import { Params, StringSlice } from '../lib/params';
export { alloc } from '../lib/memory';

const NAPPLET_NAMED: u32 = 35129;
const NAPPLET_ROOT: u32 = 15129;
const DELETION: u32 = 5;
const HEX_KEY = 64;

function addPublishers(req: i32, publishers: StringSlice): void {
  // Comma-separated hex keys: the spec has no list type, so the host joins them.
  let at = publishers.ptr;
  const end = publishers.ptr + publishers.len;
  while (at + HEX_KEY <= end) {
    req_add_author_hex(req, at);
    at += HEX_KEY + 1;
  }
}

function request(kinds: u32[], limit: i32, publishers: StringSlice, deletions: bool): void {
  const req = req_new();
  for (let i = 0; i < kinds.length; i++) req_add_kind(req, kinds[i]);
  if (deletions) {
    addTag(req, 'k', NAPPLET_NAMED.toString());
    addTag(req, 'k', NAPPLET_ROOT.toString());
  }
  req_set_limit(req, <u32>limit);
  addPublishers(req, publishers);
  req_close_on_eose(req);
  subscribe(req);
}

export function run(params: usize): void {
  const read = new Params(params);
  const limit = read.number(500);
  const publishers = read.bytes();
  request([NAPPLET_NAMED, NAPPLET_ROOT], limit, publishers, false);
  request([DELETION], limit, publishers, true);
}

export function on_event(sub: i32, event: i32, eosed: i32): void {
  display(event);
  drop(event);
}

export function on_eose(sub: i32): void {}
