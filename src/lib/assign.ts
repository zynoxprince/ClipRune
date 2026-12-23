/**
 * Gives every row a column of its own, so that their costs add up to as little
 * as possible (Kuhn and Munkres). There have to be enough columns.
 */
export function assign(costs: readonly (readonly number[])[]): number[] {
  const columns = costs[0]?.length ?? 0;
  const ofRow = costs.map(() => 0);
  const ofColumn = Array<number>(columns + 1).fill(0);
  /** The row that has a column. The last column is where each row begins. */
  const taken = Array<number>(columns + 1).fill(-1);
  costs.forEach((_, row) => {
    const least = Array<number>(columns).fill(Infinity);
    const from = Array<number>(columns).fill(columns);
    const visited = new Set<number>();
    let column = columns;
    taken[column] = row;
    while (taken[column] >= 0) {
      visited.add(column);
      const here = taken[column];
      let step = Infinity;
      let next = column;
      for (let to = 0; to < columns; to++) {
        if (visited.has(to)) continue;
        const cost = costs[here][to] - ofRow[here] - ofColumn[to];
        if (cost < least[to]) {
          least[to] = cost;
          from[to] = column;
        }
        if (least[to] < step) {
          step = least[to];
          next = to;
        }
      }
      for (const seen of visited) {
        ofRow[taken[seen]] += step;
        ofColumn[seen] -= step;
      }
      for (let to = 0; to < columns; to++)
        if (!visited.has(to)) least[to] -= step;
      column = next;
    }
    while (column !== columns) {
      taken[column] = taken[from[column]];
      column = from[column];
    }
  });
  const found = costs.map(() => 0);
  for (let column = 0; column < columns; column++)
    if (taken[column] >= 0) found[taken[column]] = column;
  return found;
}
