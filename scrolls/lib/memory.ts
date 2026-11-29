// The spec's bump allocator: the host asks for room with alloc() and nothing is ever freed.

export function alloc(size: i32): usize {
  return heap.alloc(<usize>size);
}
