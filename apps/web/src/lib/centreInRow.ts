/** Bring a choice to the middle of its own sideways row. scrollIntoView would also move the whole page on a short screen. */
export function centreInRow(row: HTMLElement | null | undefined, item: HTMLElement | null | undefined) {
  if (!row || !item) return;
  const r = row.getBoundingClientRect();
  const i = item.getBoundingClientRect();
  row.scrollLeft += i.left + i.width / 2 - (r.left + r.width / 2);
}
