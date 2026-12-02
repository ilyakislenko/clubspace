/**
 * `ids` with the ones at `a` and `b` swapped; a copy. ↑/↓ swap an item with
 * its neighbour — in a plan of situations, its neighbour in the same
 * situation, wherever the two sit in play order.
 */
export const swapIds = (ids: readonly string[], a: number, b: number): string[] => {
  const next = [...ids]
  if (a < 0 || b < 0 || a >= ids.length || b >= ids.length) return next
  ;[next[a], next[b]] = [next[b], next[a]]
  return next
}
