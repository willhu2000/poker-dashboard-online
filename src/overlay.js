// Plumbing shared by the floating primitives in components/ui.jsx (Modal, Menu,
// Term). Kept in a plain module so its state survives hot reloads of ui.jsx and
// so that file can stay components-only.
//
// ── Layer stack ───────────────────────────────────────────────────────────────
// Every open modal, menu and term popover registers a layer. One document-level
// listener sends Escape to the topmost layer only, so a ConfirmDialog opened
// from a Modal closes alone, and a term popover inside a dialog closes before
// the dialog does.
//
// The listener runs in the bubble phase and skips events that are already
// `defaultPrevented`. So a control inside a layer that uses Escape itself (an
// inline rename field, say) keeps it by calling e.preventDefault() — or
// e.stopPropagation() — in its own onKeyDown.

const layers = [];
let listening = false;

function onDocumentKeyDown(e) {
  if (e.key !== 'Escape' || e.defaultPrevented || layers.length === 0) return;
  const top = layers[layers.length - 1];
  if (!top.onEscape) return;
  e.preventDefault(); // marks it handled for any other listener that checks
  top.onEscape(e);
}

// layer: { type: 'modal' | 'popover', onEscape(event) }. Returns a remover.
export function pushLayer(layer) {
  if (typeof document === 'undefined') return () => {};
  layers.push(layer);
  if (!listening) {
    document.addEventListener('keydown', onDocumentKeyDown);
    listening = true;
  }
  return () => {
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
  };
}

// The modal layer nearest the top, or null. Only that modal traps focus.
export function topModalLayer() {
  for (let i = layers.length - 1; i >= 0; i--) {
    if (layers[i].type === 'modal') return layers[i];
  }
  return null;
}

// ── Page scroll lock ──────────────────────────────────────────────────────────
// Counted, so nested modals lock once and unlock when the last one closes. The
// body is padded by the scrollbar's width while locked so the page behind does
// not shift sideways.

let locks = 0;
let savedBodyStyle = null;

export function lockScroll() {
  if (typeof document === 'undefined') return () => {};
  const { body, documentElement } = document;
  if (locks === 0) {
    const scrollbar = window.innerWidth - documentElement.clientWidth;
    savedBodyStyle = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
    if (scrollbar > 0) {
      const current = parseFloat(getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${current + scrollbar}px`;
    }
    body.style.overflow = 'hidden';
  }
  locks++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks--;
    if (locks === 0 && savedBodyStyle) {
      body.style.overflow = savedBodyStyle.overflow;
      body.style.paddingRight = savedBodyStyle.paddingRight;
      savedBodyStyle = null;
    }
  };
}

// ── Input modality ────────────────────────────────────────────────────────────
// Whether the latest interaction came from the keyboard. Lets a hint open for
// keyboard focus without also sticking open after a mouse click (the script
// equivalent of :focus-visible, which cannot be asked about another element's
// focus event reliably).

let keyboardLast = false;

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    if (!e.metaKey && !e.ctrlKey && !e.altKey) keyboardLast = true;
  }, true);
  document.addEventListener('pointerdown', () => { keyboardLast = false; }, true);
}

export function usingKeyboard() {
  return keyboardLast;
}

// ── CSS hints ([data-tip]) ────────────────────────────────────────────────────
// The hints are drawn by the stylesheet on hover and keyboard focus. Content
// that appears that way has to be dismissible without moving the pointer or
// the focus (WCAG 1.4.13), which CSS alone cannot do: Escape marks the element
// whose hint is showing, the stylesheet hides hints on marked elements, and the
// mark comes off as soon as the pointer or the focus leaves it — so the hint is
// back the next time it is asked for.

if (typeof document !== 'undefined') {
  const SHOWING = '[data-tip]:hover, [data-tip]:focus-visible';
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    let showing = [];
    try { showing = [...document.querySelectorAll(SHOWING)]; } catch { /* selector not supported: nothing to dismiss */ }
    for (const el of showing) {
      if (el.hasAttribute('data-tip-hidden')) continue;
      el.setAttribute('data-tip-hidden', '');
      // Checked a tick later, once :hover / :focus-visible reflect the event.
      const restore = () => setTimeout(() => {
        if (el.isConnected && el.matches(SHOWING)) return; // still pointed at or focused
        el.removeAttribute('data-tip-hidden');
        el.removeEventListener('pointerleave', restore);
        el.removeEventListener('blur', restore);
      }, 0);
      el.addEventListener('pointerleave', restore);
      el.addEventListener('blur', restore);
    }
  }, true);
}

// ── Focus helpers ─────────────────────────────────────────────────────────────

const FOCUSABLE = [
  'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea',
  'summary', '[contenteditable="true"]', '[tabindex]',
].join(',');

// Rendered and not disabled. Uses computed style rather than offsetParent or
// client rects so it gives the same answer in jsdom, which does no layout.
function isUsable(el, root) {
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
  if (el.closest('[hidden], [inert]')) return false;
  if (getComputedStyle(el).visibility === 'hidden') return false;
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    if (getComputedStyle(node).display === 'none') return false;
    if (node === root) break;
  }
  return true;
}

// Everything inside `root` that can take focus, in DOM order — including
// tabindex="-1" elements, which arrow-key navigation may still land on.
export function focusableIn(root) {
  if (!root) return [];
  return [...root.querySelectorAll(FOCUSABLE)].filter(el => isUsable(el, root));
}

// The subset reachable with the Tab key.
export function tabbableIn(root) {
  return focusableIn(root).filter(el => el.tabIndex >= 0);
}

// The first Tab stop inside `root` (that also passes `accept`, if given), or
// null — stops looking as soon as it finds one.
export function firstTabbableIn(root, accept = null) {
  if (!root) return null;
  for (const el of root.querySelectorAll(FOCUSABLE)) {
    if (el.tabIndex >= 0 && (!accept || accept(el)) && isUsable(el, root)) return el;
  }
  return null;
}

// Where a floating layer anchored to `anchor` should be portalled: into the
// modal dialog it lives in (so it stays inside that dialog's focus trap and
// aria-modal subtree), otherwise the document body.
export function portalHostFor(anchor) {
  if (typeof document === 'undefined') return null;
  return anchor?.closest?.('[aria-modal="true"]') || document.body;
}
