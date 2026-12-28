// A number box that holds something the browser cannot read as a number.
//
// An <input type="number"> with "15%", "$1500" or "25/hr" typed into it (Firefox
// and Safari let the letters in; Chrome lets "1-2" and "1e" in) answers '' for
// its value, exactly as an emptied box does. The page's num('') is 0, so a save
// wrote a real 0 over the markup, the deposit or a pay rate and said Saved. The
// browser does say which it is: validity.badInput is true only for the text it
// could not read. A box emptied on purpose has no badInput and is left alone.
//
// Pure, no DOM of its own: the page hands in the elements.

/** The first box of `els` that is in use (there, not locked) and holds text the
    browser could not read as a number; null when every one can be read. */
export function unreadableNumberBox(els) {
  for (const el of els || []) {
    if (!el || el.disabled) continue;
    if (el.validity && el.validity.badInput === true) return el;
  }
  return null;
}

/** What the box is called on screen: its own label, else the label beside it. */
export function numberBoxLabel(el) {
  const own = el?.labels?.[0]?.textContent;
  const beside = own || el?.closest?.('div')?.querySelector?.('label')?.textContent;
  return String(beside || '').replace(/\s+/g, ' ').trim();
}
