// The host imports NIP-5C defines, in the `nostr` namespace. Every pointer is into this module's memory.

@external("nostr", "req_new") export declare function req_new(): i32;
@external("nostr", "req_add_author") export declare function req_add_author(req: i32, pubkey: usize): void;
@external("nostr", "req_add_author_hex") export declare function req_add_author_hex(req: i32, hex: usize): void;
@external("nostr", "req_add_id") export declare function req_add_id(req: i32, id: usize): void;
@external("nostr", "req_add_id_hex") export declare function req_add_id_hex(req: i32, hex: usize): void;
@external("nostr", "req_add_kind") export declare function req_add_kind(req: i32, kind: u32): void;
@external("nostr", "req_add_tag") export declare function req_add_tag(req: i32, tag: i32, value: usize, len: i32): void;
@external("nostr", "req_add_tag_bin32") export declare function req_add_tag_bin32(req: i32, tag: i32, value: usize): void;
@external("nostr", "req_set_limit") export declare function req_set_limit(req: i32, limit: u32): void;
@external("nostr", "req_set_since") export declare function req_set_since(req: i32, timestamp: u32): void;
@external("nostr", "req_set_until") export declare function req_set_until(req: i32, timestamp: u32): void;
@external("nostr", "req_set_search") export declare function req_set_search(req: i32, value: usize, len: i32): void;
@external("nostr", "req_add_relay") export declare function req_add_relay(req: i32, url: usize, len: i32): void;
@external("nostr", "req_close_on_eose") export declare function req_close_on_eose(req: i32): void;
@external("nostr", "subscribe") export declare function subscribe(req: i32): i32;
@external("nostr", "event_get_id") export declare function event_get_id(event: i32): usize;
@external("nostr", "event_get_pubkey") export declare function event_get_pubkey(event: i32): usize;
@external("nostr", "event_get_kind") export declare function event_get_kind(event: i32): u32;
@external("nostr", "event_get_created_at") export declare function event_get_created_at(event: i32): u32;
@external("nostr", "event_get_tag_count") export declare function event_get_tag_count(event: i32): u32;
@external("nostr", "event_get_tag_item") export declare function event_get_tag_item(event: i32, tag: u32, item: u32): usize;
@external("nostr", "event_get_tag_item_bin32") export declare function event_get_tag_item_bin32(event: i32, tag: u32, item: u32): usize;
@external("nostr", "display") export declare function display(event: i32): void;
@external("nostr", "log") export declare function log(message: usize, len: i32): void;
@external("nostr", "drop") export declare function drop(handle: i32): void;

/** Add a UTF-8 string value to a tag filter, `tag` being the letter, such as "k". */
export function addTag(req: i32, tag: string, value: string): void {
  const bytes = String.UTF8.encode(value);
  req_add_tag(req, tag.charCodeAt(0), changetype<usize>(bytes), bytes.byteLength);
}

/** True when a host string buffer (u32 LE length, then bytes) equals `value`. */
export function bufferEquals(buffer: usize, value: string): bool {
  if (buffer == 0) return false;
  const bytes = String.UTF8.encode(value);
  const len = load<u32>(buffer);
  if (len != <u32>bytes.byteLength) return false;
  return memory.compare(buffer + 4, changetype<usize>(bytes), len) == 0;
}

/** Reached when the host passes nothing for a required parameter: the spec says the scroll panics. */
export function abort(message: usize, file: usize, line: u32, column: u32): void {
  unreachable();
}
