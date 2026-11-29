// Reads the buffer the host passes to run(): one presence byte per parameter, then its value (NIP-5C "Parameter Passing").

export class Params {
  constructor(private at: usize) {}

  /** Read the presence byte; true when the parameter was given. */
  private present(): bool {
    const given = load<u8>(this.at) == 1;
    this.at += 1;
    return given;
  }

  /** A `public_key`: a pointer to its 32 bytes, or 0 when omitted. */
  publicKey(): usize {
    if (!this.present()) return 0;
    const at = this.at;
    this.at += 32;
    return at;
  }

  /** A `number`, or `fallback` when omitted. */
  number(fallback: i32): i32 {
    if (!this.present()) return fallback;
    const value = load<i32>(this.at);
    this.at += 4;
    return value;
  }

  /** A `string` or `relay`: a pointer to its UTF-8 bytes and their length, or a zero length when omitted. */
  bytes(): StringSlice {
    if (!this.present()) return new StringSlice(0, 0);
    const len = load<u32>(this.at);
    const slice = new StringSlice(this.at + 4, len);
    this.at += 4 + len;
    return slice;
  }
}

export class StringSlice {
  constructor(public ptr: usize, public len: u32) {}
}
