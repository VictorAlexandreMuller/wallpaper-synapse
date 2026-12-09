/** Min-heap of timed callbacks on the unwrapped simulation clock. */
export class Scheduler {
  private heap: { t: number; seq: number; fn: () => void }[] = [];
  private seq = 0;

  at(t: number, fn: () => void): void {
    const node = { t, seq: this.seq++, fn };
    const h = this.heap;
    h.push(node);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.less(h[p]!, h[i]!)) break;
      [h[p], h[i]] = [h[i]!, h[p]!];
      i = p;
    }
  }

  get size(): number {
    return this.heap.length;
  }

  /** Runs every callback due at or before `now` (bounded per frame for safety). */
  run(now: number, maxPerFrame = 2000): void {
    let n = 0;
    while (this.heap.length && this.heap[0]!.t <= now && n++ < maxPerFrame) {
      const top = this.pop();
      top.fn();
    }
  }

  clear(): void {
    this.heap = [];
  }

  private less(a: { t: number; seq: number }, b: { t: number; seq: number }) {
    return a.t < b.t || (a.t === b.t && a.seq < b.seq);
  }

  private pop() {
    const h = this.heap;
    const top = h[0]!;
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && this.less(h[l]!, h[m]!)) m = l;
        if (r < h.length && this.less(h[r]!, h[m]!)) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i]!, h[m]!];
        i = m;
      }
    }
    return top;
  }
}
