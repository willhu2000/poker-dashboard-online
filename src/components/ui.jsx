/* ════════════════════════════════════════════════════════════════════════════
   Shared UI primitives — the React half of the design system.
   The CSS half is the foundation block of index.css; everything not listed here
   (.btn, .chip, .panel, .stat, .data-table, .badge, .banner, .empty-state,
   .input-wrap, .checkbox …) is a class you apply directly.

   import { Icon, PageHeader, Tabs, TabPanel, Segmented, Menu, Modal,
            ConfirmDialog, Term, Avatar, PlayerLabel } from './ui.jsx';

   This file exports components only (react-refresh). Icon paths are in
   ../icons.js, term definitions in ../glossary.js, notices in ../notices.js.

   ── Icon ────────────────────────────────────────────────────────────────────
   <Icon name="upload" />
     name       one of ICON_NAMES in ../icons.js (unknown names render nothing)
     size       'sm' 14px | 'md' 16px | 'lg' 20px | 'xl' 32px. Omit to follow the
                text size (buttons, badges and chips size their icons themselves)
     solid      filled instead of stroked. Suits are solid automatically
     label      accessible name. Omit for decoration beside a text label (the
                icon is then aria-hidden). An icon-only button puts aria-label
                on the BUTTON, not here
     className  extra classes, e.g. "ico-chev" for a chevron that flips with
                its parent's aria-expanded

   ── PageHeader ──────────────────────────────────────────────────────────────
   Every view's first child. Renders the page's <h1>.
   <PageHeader title="Fri, Jan 9, 2026" back={{ label: 'Sessions', onClick }}
               meta={<><span>90 hands</span><span>6 players</span></>}
               actions={<button className="btn">…</button>} tabs={<Tabs … />} />
     title      string or node
     meta       node: 2–4 facts, each its own <span> (the row spaces them)
     back       { label, onClick, href? } → the crumb above the title. With
                href it is a link (onClick still runs for a plain left click)
     actions    node: default-style buttons, right-aligned; wrap under the title on phones
     tabs       node: a <Tabs> for the view's primary sections
     narrow     true → caps the header at the narrow page width (880px)

   ── Tabs / TabPanel ─────────────────────────────────────────────────────────
   <Tabs label="Session sections" tabs={[{ id: 'overview', label: 'Overview' },
         { id: 'players', label: 'Players', count: 9 }]} value={tab} onChange={setTab} />
     tabs        [{ id, label, count?, icon?, disabled? }]
     value       selected id        onChange(id)
     label       accessible name of the tab list (required)
     variant     'primary' (default) | 'secondary' → adds .tabs-secondary
     id          optional base id. Give one and wrap the active section in
                 <TabPanel tabs={sameId} value={tab}> to link tab and panel
     activation  'auto' (default: arrow keys select as they move) | 'manual'
                 (arrows move focus, Enter/Space selects — for slow panels)
     className   extra classes on the tab list
   Keyboard: one tab stop (roving tabindex); ←/→ move with wrap-around, Home/End
   jump to the ends. Render only the active panel — unmount the others.
   <TabPanel tabs={id} value={tab} className?>…</TabPanel> → div[role=tabpanel].

   ── Segmented ───────────────────────────────────────────────────────────────
   A 2–4 way switch of HOW one thing is shown. Not navigation (use Tabs) and not
   a multi-select filter (use .chip buttons).
   <Segmented label="Chart shows" options={[{ value: 'stack', label: 'Stack' },
              { value: 'net', label: 'Net profit' }]} value={mode} onChange={setMode} />
     options    [{ value, label, disabled? }]     value / onChange(value)
     label      accessible name of the group (required)
     size       'sm' for the compact version
   Renders role="group" of buttons with aria-pressed, so each option is found by
   getByRole('button', { name }).

   ── Menu ────────────────────────────────────────────────────────────────────
   A button that opens a popover of actions.
   <Menu label="Session actions" trigger={<Icon name="more" />} align="end">
     <button className="menu-item" role="menuitem" onClick={open}><Icon name="arrow-right" />Open session</button>
     <div className="menu-sep" role="separator" />
     <button className="menu-item menu-item-danger" role="menuitem" onClick={ask}><Icon name="trash" />Delete session</button>
   </Menu>
     trigger           node: the CONTENT of the trigger button (Menu renders the <button>)
     label             aria-label for the trigger — required when the trigger has no text
     triggerClassName  default "btn btn-ghost btn-icon". A scope picker uses "chip"
     triggerProps      extra props for the trigger button (data-tip, disabled, …)
     align             'start' (default) | 'end': which edge of the trigger the popover lines up with
     role              'menu' (default) | 'dialog'. Use 'dialog' when the content is
                       form controls rather than actions (a list of .checkbox rows
                       with an Apply button). A dialog-role popover keeps Tab inside
                       itself, so a half-made choice is never thrown away by Tab
     onOpenChange(open)
     children          .menu-item elements, .menu-label, .menu-sep — or a function
                       ({ close }) => nodes, when something inside has to close the
                       menu itself (see below)
   Closes when a role="menuitem" (or any button/link .menu-item) is activated,
   on Escape, on an outside press and — for role="menu" — on Tab, and puts
   focus back on the trigger. It stays open for checkbox/radio rows (<label className="menu-item">
   wrapping an input, role="menuitemcheckbox", role="menuitemradio") and for
   anything marked data-keep-open.
   Closing from inside: pass children as a function and call close() — it shuts
   the menu and returns focus to the trigger, exactly as Escape does.
     <Menu trigger="2 of 5 sessions" triggerClassName="chip" role="dialog">
       {({ close }) => (<>
         <label className="menu-item"><input type="checkbox" className="checkbox" … />Fri, Jan 9</label>
         <button className="btn btn-primary btn-sm" onClick={() => { apply(); close(); }}>Apply</button>
       </>)}
     </Menu>
   Keyboard: Enter/Space/↓ open on the first item, ↑ on the last; ↑/↓ move with
   wrap-around, Home/End jump, typing a letter jumps to the next match. With
   role="dialog", Tab and Shift+Tab also walk the controls and wrap at the ends.
   The popover is portalled and positioned against the viewport, so it is never
   clipped by a scrolling table or a panel with overflow hidden.

   ── Modal ───────────────────────────────────────────────────────────────────
   <Modal title="Which player are you?" size="sm" onClose={close}
          footer={<><button className="btn btn-ghost" onClick={close}>Skip</button>
                    <button className="btn btn-primary" onClick={save}>Continue</button></>}>…</Modal>
     title            string or node; names the dialog. Without one, pass `label`
     subtitle         optional one-line node under the title (a hand's session date)
     size             'sm' 400 | 'md' 480 (default) | 'lg' 720 | 'xl' 960. Bottom sheet on phones
     onClose          called for Escape, the ✕ button and a press on the backdrop
     footer           node: the action row. Confirm is the last button and may be .btn-primary
     open             default true. `{open && <Modal>}` and `<Modal open={open}>` are equivalent
     closeOnBackdrop  default true
     label            aria-label when there is no title
     className        extra classes on .modal
   Behaviour: rendered in a portal on <body>. Focus moves in on open — to the
   element marked data-autofocus, else the first control in the body, else the
   body itself (a <Term> is never the starting point) — is kept inside while
   open, and returns to whatever had it before. Page scroll is locked. A body
   that scrolls and holds no controls becomes a Tab stop (a region named by the
   title) so it can be scrolled from the keyboard. Modals stack: only the top one reacts to Escape and traps
   focus. The modal does not close itself: flip your state in onClose.
   A control inside that uses Escape itself (an inline rename field) should call
   e.preventDefault() in its onKeyDown so the dialog stays open.

   ── ConfirmDialog ───────────────────────────────────────────────────────────
   Replaces window.confirm.
   <ConfirmDialog title="Delete this session?" confirmLabel="Delete" danger
                  onConfirm={() => { remove(); setAsking(false); }} onCancel={() => setAsking(false)}>
     Fri, Jan 9, 2026 and its 90 hands will be removed from this browser.
   </ConfirmDialog>
     title, children (the message), confirmLabel = 'Confirm', cancelLabel = 'Cancel'
     danger     destructive styling; focus then starts on Cancel instead of Confirm
     onConfirm, onCancel (also Escape, ✕, backdrop)        open  default true
   Like Modal it does not close itself.

   ── Term ────────────────────────────────────────────────────────────────────
   Jargon explained where it is read: a dotted underline that opens a definition.
   <Term k="vpip">VPIP</Term>          <Term k="wsd" />          <Term help="Chips won per hand dealt.">Chips / hand</Term>
     k          glossary key, term or alias (../glossary.js; lookup ignores case and punctuation)
     help       definition text for a term that is not in the glossary (wins over k's)
     children   the visible label. Defaults to the glossary term
     label      popover heading, if it should differ from the visible label
     radar      also show how the stat maps onto the style radar's axis
     as         'button' (default) | 'span'. Use 'span' INSIDE another control (a
                sort header button, a tab, a chip): it opens on hover, when that
                control has keyboard focus, and on a touch tap. The click always
                still reaches the control (a tapped header sorts AND explains
                itself; tap it again, or anywhere else, to put the definition away)
   Opens on hover, on keyboard focus and on tap/click (a click pins it open;
   another click, Escape or a press elsewhere closes it). It never takes or
   traps focus. An unknown k with no help renders the children as plain text.

   ── Avatar / PlayerLabel ────────────────────────────────────────────────────
   <Avatar name="Will" size="sm" />     initials on the player's colorFor() colour, readable ink chosen for you
     name, size ('xs' 18 | 'sm' 24 | default 32 | 'lg' 48), className
                 ('xs' shows one initial: two do not fit at the 11px type floor)
     decorative  true when the name is printed right beside it (hides it from screen readers)
   <PlayerLabel name="Will" you />      avatar + name (+ "You" badge): the standard way to print a player.
                                         The name carries title={name}, so a truncated one can still be read
     name, size (avatar size, default 'sm'), you
     dot         true → a small colour dot instead of the avatar (chart legends, dense rows)
     className
   ════════════════════════════════════════════════════════════════════════════ */
import { createElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ICONS, SOLID_ICONS } from '../icons.js';
import { lookupTerm } from '../glossary.js';
import { colorFor } from '../colors.js';
import { fmtChips, inkOn } from '../format.js';
import { pushLayer, topModalLayer, lockScroll, focusableIn, tabbableIn, firstTabbableIn, portalHostFor, usingKeyboard } from '../overlay.js';

const cx = (...parts) => parts.filter(Boolean).join(' ');
const canPortal = typeof document !== 'undefined';

// ── Icon ──────────────────────────────────────────────────────────────────────

export function Icon({ name, size, solid, label, className }) {
  const shapes = ICONS[name];
  if (!shapes) return null;
  const isSolid = solid ?? SOLID_ICONS.has(name);
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <svg
      className={cx('ico', size && `ico-${size}`, isSolid && 'ico-solid', className)}
      viewBox="0 0 24 24"
      focusable="false"
      {...a11y}
    >
      {shapes.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}

// ── PageHeader ────────────────────────────────────────────────────────────────

// True for a click that should navigate in place (not open a new tab/window).
const isPlainClick = (e) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function PageHeader({ title, meta, back, actions, tabs, narrow = false }) {
  let crumb = null;
  if (back) {
    const content = <><Icon name="arrow-left" size="sm" />{back.label}</>;
    crumb = back.href
      ? (
        <a
          className="crumb"
          href={back.href}
          onClick={(e) => { if (back.onClick && isPlainClick(e)) { e.preventDefault(); back.onClick(e); } }}
        >
          {content}
        </a>
      )
      : <button type="button" className="crumb" onClick={back.onClick}>{content}</button>;
  }
  return (
    <header className={cx('page-header', tabs && 'has-tabs', narrow && 'page-narrow')}>
      <div className="page-header-main">
        {crumb}
        <h1 className="page-title">{title}</h1>
        {meta && <div className="page-meta">{meta}</div>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
      {tabs && <div className="page-tabs">{tabs}</div>}
    </header>
  );
}

// ── Tabs ──────────────────────────────────────────────────────────────────────

export function Tabs({ tabs, value, onChange, label, variant = 'primary', id, activation = 'auto', className }) {
  const autoId = useId();
  const base = id || autoId;
  const listRef = useRef(null);
  const usable = tabs.filter(t => !t.disabled);
  // The tab stop: the selected tab, or the first usable one if `value` matches nothing.
  const current = usable.some(t => t.id === value) ? value : usable[0]?.id;

  // Keep the selected tab in view when the list scrolls sideways (phones).
  // Only ever scrolls the list itself, never the page.
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector('[role="tab"][aria-selected="true"]');
    if (!list || !el || list.scrollWidth <= list.clientWidth) return;
    const box = list.getBoundingClientRect();
    const tab = el.getBoundingClientRect();
    if (tab.left < box.left) list.scrollLeft -= box.left - tab.left;
    else if (tab.right > box.right) list.scrollLeft += tab.right - box.right;
  }, [value]);

  function onKeyDown(e) {
    const focusedId = e.target.closest('[role="tab"]')?.dataset.tab;
    const from = usable.findIndex(t => String(t.id) === focusedId);
    if (from < 0) return;
    let to;
    if (e.key === 'ArrowRight') to = (from + 1) % usable.length;
    else if (e.key === 'ArrowLeft') to = (from - 1 + usable.length) % usable.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = usable.length - 1;
    else return;
    e.preventDefault();
    const next = usable[to];
    [...listRef.current.querySelectorAll('[role="tab"]')].find(el => el.dataset.tab === String(next.id))?.focus();
    if (activation === 'auto' && next.id !== value) onChange?.(next.id);
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      className={cx('tabs', variant === 'secondary' && 'tabs-secondary', className)}
      onKeyDown={onKeyDown}
    >
      {tabs.map(t => {
        const selected = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`${base}-tab-${t.id}`}
            data-tab={t.id}
            className="tab"
            aria-selected={selected}
            aria-controls={id && selected ? `${id}-panel-${t.id}` : undefined}
            tabIndex={t.id === current ? 0 : -1}
            disabled={t.disabled}
            onClick={() => { if (!selected) onChange?.(t.id); }}
          >
            {t.icon && <Icon name={t.icon} />}
            {t.label}
            {t.count != null && <span className="tab-count">{typeof t.count === 'number' ? fmtChips(t.count) : t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

// The section a <Tabs id="…"> controls. `tabs` is that Tabs' id, `value` the active tab.
export function TabPanel({ tabs, value, className, children }) {
  return (
    <div role="tabpanel" id={`${tabs}-panel-${value}`} aria-labelledby={`${tabs}-tab-${value}`} className={className}>
      {children}
    </div>
  );
}

// ── Segmented ─────────────────────────────────────────────────────────────────

export function Segmented({ options, value, onChange, label, size }) {
  return (
    <div className={cx('seg', size === 'sm' && 'seg-sm')} role="group" aria-label={label}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          className="seg-btn"
          aria-pressed={o.value === value}
          disabled={o.disabled}
          onClick={() => { if (o.value !== value) onChange?.(o.value); }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ── Floating position ─────────────────────────────────────────────────────────
// Popovers are position:fixed and placed from the anchor's viewport rectangle:
// below it by default, above when there is more room there, kept on screen
// sideways, and scrollable if taller than the space available.

const GAP = 6;   // between anchor and popover
const EDGE = 8;  // minimum distance from the viewport edge
const AT_ORIGIN = { position: 'fixed', top: 0, left: 0 };

function useFloating(open, anchorRef, floatRef, align) {
  const [place, setPlace] = useState(null);

  useLayoutEffect(() => {
    if (!open) return undefined;
    function update() {
      const anchor = anchorRef.current;
      const float = floatRef.current;
      if (!anchor || !float) return;
      const r = anchor.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      const width = float.offsetWidth;
      const natural = float.scrollHeight + (float.offsetHeight - float.clientHeight);
      const below = vh - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const up = natural > below && above > below;
      const room = Math.max(up ? above : below, 96);
      const height = Math.min(natural, room);
      const top = Math.round(up ? r.top - GAP - height : r.bottom + GAP);
      const wanted = align === 'end' ? r.right - width : r.left;
      const left = Math.round(Math.min(Math.max(wanted, EDGE), Math.max(EDGE, vw - width - EDGE)));
      const maxHeight = natural > room ? room : null;
      setPlace(prev => (prev && prev.top === top && prev.left === left && prev.maxHeight === maxHeight
        ? prev
        : { top, left, maxHeight }));
    }
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true); // capture: any scroller, not just the page
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, align, anchorRef, floatRef]);

  if (!place) return AT_ORIGIN;
  return place.maxHeight
    ? { position: 'fixed', top: place.top, left: place.left, maxHeight: place.maxHeight, overflowY: 'auto' }
    : { position: 'fixed', top: place.top, left: place.left };
}

// ── Menu ──────────────────────────────────────────────────────────────────────

// Activating one of these closes the menu…
const CLOSING_ITEM = '[role="menuitem"], button.menu-item, a.menu-item';
// …unless it is, or sits inside, one of these.
const KEEP_OPEN = '[data-keep-open], [role="menuitemcheckbox"], [role="menuitemradio"]';

export function Menu({
  trigger, label, children,
  align = 'start', role = 'menu',
  triggerClassName = 'btn btn-ghost btn-icon', triggerProps,
  onOpenChange,
}) {
  const [open, setOpen] = useState(false);
  const [host, setHost] = useState(null);
  const triggerRef = useRef(null);
  const popRef = useRef(null);
  const focusFirst = useRef(true); // which end to focus when the menu opens
  const triggerId = useId();
  const popId = useId();
  const style = useFloating(open, triggerRef, popRef, align);

  const onOpenChangeRef = useRef(onOpenChange);
  useEffect(() => { onOpenChangeRef.current = onOpenChange; });

  const show = useCallback((first = true) => {
    focusFirst.current = first;
    setHost(portalHostFor(triggerRef.current));
    setOpen(true);
    onOpenChangeRef.current?.(true);
  }, []);

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    onOpenChangeRef.current?.(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  // Move focus into the menu before the first paint.
  useLayoutEffect(() => {
    if (!open) return;
    const pop = popRef.current;
    const items = focusableIn(pop);
    const target = items.length ? items[focusFirst.current ? 0 : items.length - 1] : pop;
    target?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const removeLayer = pushLayer({ type: 'popover', onEscape: () => close(true) });
    function onPointerDown(e) {
      if (popRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return;
      close(false); // the press itself decides where focus goes
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      removeLayer();
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open, close]);

  function onTriggerKeyDown(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (!open) show(e.key === 'ArrowDown');
  }

  function onMenuKeyDown(e) {
    if (e.key === 'Tab' && role === 'dialog') {
      // A dialog holds a draft (ticked boxes waiting for Apply): Tab walks its
      // controls and wraps, instead of closing it and losing the draft. The
      // popover is portalled, so the wrap at either end is done by hand.
      const stops = tabbableIn(popRef.current);
      if (!stops.length) { e.preventDefault(); return; }
      const first = stops[0];
      const last = stops[stops.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === popRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.key === 'Tab') {
      // A menu of actions: hand focus back to the trigger and let the browser tab on from there.
      close(true);
      return;
    }
    // A text field or select inside the popover keeps its own keys.
    if (e.target.matches?.('input:not([type="checkbox"]):not([type="radio"]), textarea, select')) return;
    const items = focusableIn(popRef.current);
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    let to = -1;
    if (e.key === 'ArrowDown') to = (at + 1) % items.length;
    else if (e.key === 'ArrowUp') to = at <= 0 ? items.length - 1 : at - 1;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = items.length - 1;
    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Type-ahead: the next item whose text starts with the typed character.
      const ch = e.key.toLowerCase();
      for (let step = 1; step <= items.length; step++) {
        const i = (Math.max(at, 0) + step) % items.length;
        if ((items[i].textContent || '').trim().toLowerCase().startsWith(ch)) { to = i; break; }
      }
      if (to < 0) return;
    } else return;
    e.preventDefault();
    items[to].focus();
  }

  function onMenuClick(e) {
    const item = e.target.closest?.(CLOSING_ITEM);
    if (!item || !popRef.current?.contains(item)) return;
    if (item.closest(KEEP_OPEN)) return;
    if (item.disabled || item.getAttribute('aria-disabled') === 'true') return;
    close(true);
  }

  const popover = open && (
    <div
      ref={popRef}
      id={popId}
      className="popover menu"
      role={role}
      aria-labelledby={triggerId}
      tabIndex={-1}
      style={style}
      onKeyDown={onMenuKeyDown}
      onClick={onMenuClick}
    >
      {typeof children === 'function' ? children({ close: () => close(true) }) : children}
    </div>
  );

  // A hover hint left showing under an open menu would sit on top of it.
  const tip = open ? undefined : triggerProps?.['data-tip'];

  return (
    <>
      <button
        type="button"
        {...triggerProps}
        data-tip={tip}
        ref={triggerRef}
        id={triggerId}
        className={triggerClassName}
        aria-label={label}
        aria-haspopup={role}
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        onClick={() => (open ? close(true) : show(true))}
        onKeyDown={onTriggerKeyDown}
      >
        {trigger}
      </button>
      {popover && (host ? createPortal(popover, host) : popover)}
    </>
  );
}

// ── Modal ─────────────────────────────────────────────────────────────────────

export function Modal({ open = true, ...props }) {
  if (!open) return null;
  return <ModalFrame {...props} />;
}

function ModalFrame({
  title, subtitle, size = 'md', onClose, footer, children,
  closeOnBackdrop = true, label, className,
  role = 'dialog', describedBy, // internal: ConfirmDialog renders an alertdialog
}) {
  const dialogRef = useRef(null);
  const bodyRef = useRef(null);
  const footRef = useRef(null);
  const pressedBackdrop = useRef(false);
  const titleId = useId();
  // A body that scrolls but holds nothing focusable (the glossary) must be a
  // Tab stop itself, or keyboard users could not get back to it to scroll.
  const [bodyIsTabStop, setBodyIsTabStop] = useState(false);

  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  // One effect owns the whole open → close lifecycle, because the order on the
  // way out matters: the focus guard has to be gone before focus is handed back,
  // or it would drag focus straight back into the dialog that is closing.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement;

    // Escape reaches the top layer only.
    const layer = { type: 'modal', onEscape: () => onCloseRef.current?.() };
    const removeLayer = pushLayer(layer);
    const unlock = lockScroll();

    // Focus moves in… to something the dialog is for. A <Term> is help, not a
    // control: starting on one would pop its definition open over the content.
    if (!dialog.contains(previous)) { // (an autoFocus child may already have taken it)
      const isControl = (el) => !el.classList.contains('term');
      const target = dialog.querySelector('[data-autofocus]')
        || firstTabbableIn(bodyRef.current, isControl)
        || firstTabbableIn(footRef.current, isControl)
        || bodyRef.current;
      target?.focus({ preventScroll: true });
    }

    // …and stays in while this is the top modal.
    function onFocusIn(e) {
      if (topModalLayer() !== layer || dialog.contains(e.target)) return;
      (firstTabbableIn(dialog) || dialog).focus({ preventScroll: true });
    }
    document.addEventListener('focusin', onFocusIn);

    return () => {
      document.removeEventListener('focusin', onFocusIn);
      removeLayer();
      unlock();
      // Back to whatever opened it, if that is still on the page.
      if (previous && previous !== document.body && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  // Re-checked whenever the content or the window changes while open.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const check = () => setBodyIsTabStop(body.scrollHeight > body.clientHeight + 1 && !firstTabbableIn(body));
    check();
    const observer = new MutationObserver(check);
    observer.observe(body, { childList: true, subtree: true });
    window.addEventListener('resize', check);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', check);
    };
  }, []);

  // Tab wraps around inside the dialog. Events also reach here from layers that
  // are React children but live elsewhere in the DOM (a nested dialog) — those
  // look after themselves.
  function onKeyDown(e) {
    const dialog = dialogRef.current;
    if (e.key !== 'Tab' || !dialog.contains(e.target)) return;
    const items = tabbableIn(dialog);
    if (!items.length) { e.preventDefault(); dialog.focus(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialog)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  // Close on a press that both starts and ends on the backdrop, so dragging a
  // text selection out of the dialog does not dismiss it.
  function onBackdropMouseDown(e) {
    pressedBackdrop.current = e.target === e.currentTarget;
  }
  function onBackdropClick(e) {
    const hit = pressedBackdrop.current && e.target === e.currentTarget;
    pressedBackdrop.current = false;
    if (hit && closeOnBackdrop) onClose?.();
  }

  const heading = title != null && <h2 className="modal-title" id={titleId}>{title}</h2>;

  const node = (
    <div className="modal-backdrop" onMouseDown={onBackdropMouseDown} onClick={onBackdropClick}>
      <div
        ref={dialogRef}
        className={cx('modal', size && size !== 'md' && `modal-${size}`, className)}
        role={role}
        aria-modal="true"
        aria-labelledby={heading ? titleId : undefined}
        aria-label={heading ? undefined : label}
        aria-describedby={describedBy}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="modal-head">
          {subtitle ? <div>{heading}<div className="t-caption">{subtitle}</div></div> : (heading || <span />)}
          <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Close" onClick={() => onClose?.()}>
            <Icon name="x" />
          </button>
        </div>
        {/* A Tab stop needs a role and a name: as a scroll region it borrows the dialog's. */}
        <div
          className="modal-body"
          ref={bodyRef}
          tabIndex={bodyIsTabStop ? 0 : -1}
          role={bodyIsTabStop ? 'region' : undefined}
          aria-labelledby={bodyIsTabStop && heading ? titleId : undefined}
          aria-label={bodyIsTabStop && !heading ? label : undefined}
        >
          {children}
        </div>
        {footer && <div className="modal-foot" ref={footRef}>{footer}</div>}
      </div>
    </div>
  );

  return canPortal ? createPortal(node, document.body) : node;
}

// ── ConfirmDialog ─────────────────────────────────────────────────────────────

export function ConfirmDialog({
  open = true, title, children,
  confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false,
  onConfirm, onCancel,
}) {
  const messageId = useId();
  if (!open) return null;
  // Start on the safe choice when the action destroys something.
  const startOn = (isConfirm) => (isConfirm !== danger ? '' : undefined);
  return (
    <ModalFrame
      title={title}
      size="sm"
      role="alertdialog"
      describedBy={messageId}
      onClose={onCancel}
      footer={(
        <>
          <button type="button" className="btn btn-ghost" data-autofocus={startOn(false)} onClick={() => onCancel?.()}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={danger ? 'btn btn-danger' : 'btn btn-primary'}
            data-autofocus={startOn(true)}
            onClick={() => onConfirm?.()}
          >
            {confirmLabel}
          </button>
        </>
      )}
    >
      <div id={messageId} className="prose">{children}</div>
    </ModalFrame>
  );
}

// ── Term ──────────────────────────────────────────────────────────────────────

const HOVER_IN_MS = 120;  // long enough that sweeping the pointer across a table opens nothing
const HOVER_OUT_MS = 160; // long enough to travel from the term into its popover

export function Term({ k, help, children, label, radar = false, as = 'button', className }) {
  const entry = k != null ? lookupTerm(k) : null;
  const body = help ?? entry?.desc ?? null;
  const visible = children ?? entry?.term ?? null;
  const name = label ?? (help == null ? entry?.term : null) ?? (typeof visible === 'string' ? visible : entry?.term) ?? null;

  const [open, setOpen] = useState(false);
  const [host, setHost] = useState(null);
  const anchorRef = useRef(null);
  const popRef = useRef(null);
  const timer = useRef(null);
  const pinned = useRef(false);  // opened by a click/tap: stays until dismissed
  const focused = useRef(false);
  const lastPointer = useRef(null); // pointer type of the latest press on the term
  const popId = useId();
  const style = useFloating(open, anchorRef, popRef, 'start');

  const show = useCallback(() => {
    clearTimeout(timer.current);
    setHost(portalHostFor(anchorRef.current));
    setOpen(true);
  }, []);

  const hide = useCallback(() => {
    clearTimeout(timer.current);
    pinned.current = false;
    setOpen(false);
  }, []);

  const showSoon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(show, HOVER_IN_MS);
  }, [show]);

  const hideSoon = useCallback(() => {
    clearTimeout(timer.current);
    if (pinned.current || focused.current) return;
    timer.current = setTimeout(hide, HOVER_OUT_MS);
  }, [hide]);

  useEffect(() => () => clearTimeout(timer.current), []);

  // While open: Escape closes it (without moving focus), and so does a press
  // anywhere else — which is what dismisses a tapped-open term on touch.
  useEffect(() => {
    if (!open) return undefined;
    const removeLayer = pushLayer({ type: 'popover', onEscape: hide });
    function onPointerDown(e) {
      if (anchorRef.current?.contains(e.target) || popRef.current?.contains(e.target)) return;
      hide();
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      removeLayer();
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open, hide]);

  // as="span": the term sits inside another control. Follow that control's
  // keyboard focus, and describe it with the definition while it is showing.
  useEffect(() => {
    if (as !== 'span' || body == null) return undefined;
    const control = anchorRef.current?.parentElement?.closest('a[href], button, [tabindex]');
    if (!control) return undefined;
    function onFocus() {
      // Keyboard focus only: a mouse click on the control already hovers the
      // term, and must not leave the definition stuck open afterwards.
      if (!usingKeyboard()) return;
      focused.current = true;
      show();
    }
    function onBlur() {
      focused.current = false;
      hide();
    }
    control.addEventListener('focus', onFocus);
    control.addEventListener('blur', onBlur);
    return () => {
      control.removeEventListener('focus', onFocus);
      control.removeEventListener('blur', onBlur);
    };
  }, [as, body, show, hide]);

  useEffect(() => {
    if (as !== 'span' || !open) return undefined;
    const control = anchorRef.current?.parentElement?.closest('a[href], button, [tabindex]');
    if (!control || control.hasAttribute('aria-describedby')) return undefined;
    control.setAttribute('aria-describedby', popId);
    return () => control.removeAttribute('aria-describedby');
  }, [as, open, popId]);

  // Nothing to explain (unknown key, no help): plain text rather than a dead control.
  if (body == null) return visible;

  // Touch has no hover: pointerenter/leave fire around a tap and would open and
  // close the popover in one gesture, so only mouse and pen hover it.
  const hover = {
    onPointerEnter: (e) => { if (e.pointerType !== 'touch') showSoon(); },
    onPointerLeave: (e) => { if (e.pointerType !== 'touch') hideSoon(); },
  };

  const popover = open && (
    <div
      ref={popRef}
      id={popId}
      role="tooltip"
      className="popover term-pop"
      style={style}
      onPointerEnter={() => clearTimeout(timer.current)}
      onPointerLeave={(e) => { if (e.pointerType !== 'touch') hideSoon(); }}
      // Pressing on the definition must not blur the term (which would close it).
      onMouseDown={(e) => e.preventDefault()}
    >
      {name && <div className="term-pop-name">{name}</div>}
      {help == null && entry?.full && <div className="term-pop-full">{entry.full}</div>}
      <div>{body}</div>
      {help == null && entry?.scale && <div className="term-pop-scale num">{entry.scale}</div>}
      {help == null && radar && entry?.radar && <div className="term-pop-scale num">On the radar: {entry.radar}</div>}
    </div>
  );
  const floating = popover && (host ? createPortal(popover, host) : popover);

  if (as === 'span') {
    // Touch has no hover and the surrounding control owns the click, so a tap
    // would never reach the definition. Let a touch tap pin it open as well —
    // without stopping the click, so the control still does its job.
    return (
      <>
        <span
          ref={anchorRef}
          className={cx('term', className)}
          {...hover}
          onPointerDown={(e) => { lastPointer.current = e.pointerType; }}
          onClick={() => {
            if (lastPointer.current !== 'touch') return;
            if (pinned.current) hide();
            else { pinned.current = true; show(); }
          }}
        >
          {visible}
        </span>
        {floating}
      </>
    );
  }

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={cx('term', className)}
        aria-expanded={open}
        aria-describedby={open ? popId : undefined}
        {...hover}
        // Opens for keyboard focus only (as :focus-visible would): focus that
        // arrives by script, or with a click, must not pop the definition open.
        onFocus={() => {
          if (!usingKeyboard()) return;
          focused.current = true;
          show();
        }}
        onBlur={() => { focused.current = false; hide(); }}
        onClick={() => {
          if (pinned.current) hide();
          else { pinned.current = true; show(); }
        }}
      >
        {visible}
      </button>
      {floating}
    </>
  );
}

// ── Avatar / PlayerLabel ──────────────────────────────────────────────────────

// "Will" → "WI", "Mary Jane" → "MJ"; just "W" / "M" when there is room for one.
// Array.from keeps multi-byte characters whole.
function initialsOf(name, count = 2) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const letters = words.length >= 2
    ? [Array.from(words[0])[0], Array.from(words[1])[0]]
    : Array.from(words[0]).slice(0, 2);
  return letters.slice(0, count).join('').toUpperCase();
}

export function Avatar({ name, size, decorative = false, className }) {
  const color = colorFor(String(name || ''));
  const a11y = decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name, title: name };
  return (
    <span
      className={cx('avatar', size && `avatar-${size}`, className)}
      style={{ '--player': color, '--avatar-ink': inkOn(color) }}
      {...a11y}
    >
      {initialsOf(name, size === 'xs' ? 1 : 2)}
    </span>
  );
}

export function PlayerLabel({ name, size = 'sm', you = false, dot = false, className }) {
  return (
    <span className={cx('player', className)}>
      {dot
        ? <span className="player-dot" style={{ '--player': colorFor(String(name || '')) }} aria-hidden="true" />
        : <Avatar name={name} size={size} decorative />}
      <span className="player-name" title={name}>{name}</span>
      {you && <span className="badge badge-accent">You</span>}
    </span>
  );
}
