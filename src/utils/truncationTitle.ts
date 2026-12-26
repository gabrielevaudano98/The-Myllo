/**
 * Texts cut with «…» (src/styles/one-line.css) show their full version in the browser tooltip.
 * One listener for the whole app: the title is set only while the text is really cut.
 */
export function installTruncationTitles(root: Document = document): void {
  root.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return;
    // Cells and rows cover their text with the click target: look at the text inside too.
    for (let node = event.target instanceof HTMLElement ? event.target : null, depth = 0; node && depth < 4; node = node.parentElement, depth++) {
      if (getComputedStyle(node).textOverflow !== 'ellipsis') continue;
      const cut = node.scrollWidth > node.clientWidth;
      if (cut && !node.title) {
        node.title = node.textContent?.trim() ?? '';
        node.dataset.cutTitle = '';
      } else if (node.dataset.cutTitle !== undefined) {
        if (cut) node.title = node.textContent?.trim() ?? '';
        else { node.removeAttribute('title'); delete node.dataset.cutTitle; }
      }
      return;
    }
  }, { passive: true });
}
