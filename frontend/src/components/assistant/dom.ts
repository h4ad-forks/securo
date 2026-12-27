/** Grow a composer textarea to its content, between a min and max height. */
export function autoGrowTextarea(el: HTMLTextAreaElement, min = 54, max = 160): void {
  el.style.height = 'auto'
  const borders = el.offsetHeight - el.clientHeight
  el.style.height = `${Math.min(Math.max(el.scrollHeight + borders, min), max)}px`
}
