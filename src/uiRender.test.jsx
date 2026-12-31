import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Icon, PageHeader, Tabs, TabPanel, Segmented, Menu, Modal, ConfirmDialog, Term, Avatar, PlayerLabel,
} from './components/ui.jsx';
import { notify, getNotices, clearNotices } from './notices.js';
import { getPref, setPref } from './uiPrefs.js';

// Server-rendered smoke test, in the plain Node environment (no document). The
// surface components are rendered this way by other tests, so nothing in the
// primitives may reach for the DOM during render — closed or open.

function Surface() {
  return (
    <div>
      <PageHeader
        title="Fri, Jan 9, 2026"
        back={{ label: 'Sessions', onClick: () => {} }}
        meta={<span>90 hands</span>}
        actions={(
          <Menu label="Session actions" trigger={<Icon name="more" />} align="end">
            <button className="menu-item" role="menuitem">Delete session</button>
          </Menu>
        )}
        tabs={<Tabs id="dash" label="Sections" tabs={[{ id: 'overview', label: 'Overview' }, { id: 'players', label: 'Players', count: 9 }]} value="overview" onChange={() => {}} />}
      />
      <TabPanel tabs="dash" value="overview">
        <Segmented label="Chart shows" options={[{ value: 'a', label: 'Stack' }, { value: 'b', label: 'Net' }]} value="a" onChange={() => {}} />
        <p><Term k="vpip">VPIP</Term> and <Term help="Chips per hand.">Chips / hand</Term></p>
        <PlayerLabel name="Will" you />
        <Avatar name="Theo" size="xs" />
        <Modal open={false} title="Closed" onClose={() => {}}>never rendered</Modal>
        <ConfirmDialog open={false} title="Closed" onConfirm={() => {}} onCancel={() => {}}>never rendered</ConfirmDialog>
      </TabPanel>
    </div>
  );
}

describe('ui primitives, server render', () => {
  const html = renderToStaticMarkup(<Surface />);

  it('renders a surface that contains a closed Menu, Modal and Term', () => {
    expect(html).toContain('<h1 class="page-title">Fri, Jan 9, 2026</h1>');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('class="term"');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('class="avatar avatar-xs"');
  });

  it('renders no floating layer for anything that is closed', () => {
    expect(html).not.toContain('never rendered');
    expect(html).not.toContain('popover');
    expect(html).not.toContain('modal');
    expect(html).not.toContain('Delete session');
  });

  it('renders an open Modal inline when there is no document to portal into', () => {
    const open = renderToStaticMarkup(
      <Modal title="Glossary" size="lg" onClose={() => {}} footer={<button className="btn">Done</button>}>
        <Term k="pfr" />
      </Modal>,
    );
    expect(open).toMatch(/^<div class="modal-backdrop"><div class="modal modal-lg" role="dialog" aria-modal="true"/);
    expect(open).toContain('Glossary</h2>');
    expect(open).toContain('<div class="modal-foot">');
  });

  it('renders an open ConfirmDialog too', () => {
    const open = renderToStaticMarkup(
      <ConfirmDialog title="Delete this session?" danger confirmLabel="Delete" onConfirm={() => {}} onCancel={() => {}}>Gone.</ConfirmDialog>,
    );
    expect(open).toContain('role="alertdialog"');
    expect(open).toContain('class="btn btn-danger"');
  });
});

describe('stores without a browser', () => {
  it('notify is harmless with no shell mounted and nothing subscribed', () => {
    clearNotices();
    const id = notify({ tone: 'good', text: 'Saved' });
    expect(getNotices().map(n => n.id)).toEqual([id]);
    clearNotices();
    expect(getNotices()).toEqual([]);
  });

  it('prefs fall back to memory when there is no localStorage', () => {
    expect(getPref('replay.speed', 1)).toBe(1);
    setPref('replay.speed', 2);
    expect(getPref('replay.speed', 1)).toBe(2);
    setPref('replay.speed', undefined);
    expect(getPref('replay.speed', 1)).toBe(1);
  });
});
