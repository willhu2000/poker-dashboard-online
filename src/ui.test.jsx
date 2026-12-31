// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, cleanup, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  Icon, PageHeader, Tabs, TabPanel, Segmented, Menu, Modal, ConfirmDialog, Term, Avatar, PlayerLabel,
} from './components/ui.jsx';
import { ICON_NAMES } from './icons.js';
import { GLOSSARY } from './glossary.js';
import { colorFor } from './colors.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Icon', () => {
  it('draws every icon in the set as a decorative svg', () => {
    expect(ICON_NAMES).toHaveLength(56);
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      const svg = container.querySelector('svg.ico');
      expect(svg, name).toBeTruthy();
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(svg.children.length).toBeGreaterThan(0);
      unmount();
    }
  });

  it('applies size and solid classes, and fills suits automatically', () => {
    const { container } = render(<><Icon name="upload" size="lg" /><Icon name="spade" /><Icon name="star" solid className="muted" /></>);
    const [upload, spade, star] = container.querySelectorAll('svg');
    expect(upload.getAttribute('class')).toBe('ico ico-lg');
    expect(spade.getAttribute('class')).toBe('ico ico-solid');
    expect(star.getAttribute('class')).toBe('ico ico-solid muted');
  });

  it('becomes an image with a name when given a label', () => {
    render(<Icon name="alert" label="Warning" />);
    const img = screen.getByRole('img', { name: 'Warning' });
    expect(img.hasAttribute('aria-hidden')).toBe(false);
  });

  it('renders nothing for an unknown name', () => {
    const { container } = render(<Icon name="no-such-icon" />);
    expect(container.innerHTML).toBe('');
  });
});

describe('PageHeader', () => {
  it('renders the title as the page heading with meta, actions and tabs', () => {
    const { container } = render(
      <PageHeader
        title="Fri, Jan 9, 2026"
        meta={<><span>90 hands</span><span>6 players</span></>}
        actions={<button className="btn">Export CSV</button>}
        tabs={<Tabs label="Sections" tabs={[{ id: 'a', label: 'Overview' }]} value="a" onChange={() => {}} />}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Fri, Jan 9, 2026' })).toBeTruthy();
    expect(container.querySelector('.page-header.has-tabs')).toBeTruthy();
    expect(container.querySelector('.page-meta').textContent).toBe('90 hands6 players');
    expect(within(container.querySelector('.page-actions')).getByRole('button', { name: 'Export CSV' })).toBeTruthy();
    expect(within(container.querySelector('.page-tabs')).getByRole('tablist')).toBeTruthy();
  });

  it('omits the optional parts', () => {
    const { container } = render(<PageHeader title="Trends" narrow />);
    expect(container.querySelector('.page-header').className).toBe('page-header page-narrow');
    expect(container.querySelector('.crumb, .page-meta, .page-actions, .page-tabs')).toBeNull();
  });

  it('renders a back crumb that calls its handler', async () => {
    const onClick = vi.fn();
    render(<PageHeader title="A session" back={{ label: 'Sessions', onClick }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sessions' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('renders the crumb as a link when given an href', () => {
    const onClick = vi.fn();
    render(<PageHeader title="A session" back={{ label: 'Sessions', href: '#/', onClick }} />);
    const link = screen.getByRole('link', { name: 'Sessions' });
    expect(link.getAttribute('href')).toBe('#/');
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.click(link, { ctrlKey: true }); // "open in new tab" is left to the browser
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'hands', label: 'Hands', count: 1450 },
  { id: 'range', label: 'Range' },
];

function TabsHarness({ onChange, ...props }) {
  const [value, setValue] = useState('overview');
  return (
    <Tabs
      label="Player sections"
      tabs={TABS}
      value={value}
      onChange={(id) => { setValue(id); onChange?.(id); }}
      {...props}
    />
  );
}

describe('Tabs', () => {
  it('is a labelled tablist with one selected tab and a single tab stop', () => {
    render(<TabsHarness />);
    expect(screen.getByRole('tablist', { name: 'Player sections' }).className).toBe('tabs');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map(t => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs.map(t => t.tabIndex)).toEqual([0, -1, -1]);
    expect(tabs[1].querySelector('.tab-count').textContent).toBe('1,450');
  });

  it('adds the secondary class for the secondary variant', () => {
    render(<TabsHarness variant="secondary" />);
    expect(screen.getByRole('tablist').className).toBe('tabs tabs-secondary');
  });

  it('selects on click', async () => {
    const onChange = vi.fn();
    render(<TabsHarness onChange={onChange} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Range' }));
    expect(onChange).toHaveBeenCalledWith('range');
    expect(screen.getByRole('tab', { name: 'Range' }).getAttribute('aria-selected')).toBe('true');
  });

  it('moves and selects with the arrow keys, wrapping at both ends', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TabsHarness onChange={onChange} />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Overview' }));

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Hands/ }));
    expect(onChange).toHaveBeenLastCalledWith('hands');
    expect(document.activeElement.tabIndex).toBe(0);

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Range' }));
    expect(onChange).toHaveBeenLastCalledWith('range');

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Overview' }));

    await user.keyboard('{End}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Range' }));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Overview' }));
  });

  it('leaves the tablist with one press of Tab', async () => {
    const user = userEvent.setup();
    render(<><TabsHarness /><button>after</button></>);
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'after' }));
  });

  it('with manual activation, arrows only move focus', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TabsHarness onChange={onChange} activation="manual" />);
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: /Hands/ }));
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('hands');
  });

  it('skips disabled tabs', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <Tabs
        label="Sections"
        tabs={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B', disabled: true }, { id: 'c', label: 'C' }]}
        value="a"
        onChange={onChange}
      />,
    );
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('links the selected tab to its panel when given an id', () => {
    render(
      <>
        <Tabs id="dash" label="Sections" tabs={TABS} value="hands" onChange={() => {}} />
        <TabPanel tabs="dash" value="hands">panel content</TabPanel>
      </>,
    );
    const tab = screen.getByRole('tab', { name: /Hands/ });
    const panel = screen.getByRole('tabpanel', { name: /Hands/ });
    expect(tab.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.textContent).toBe('panel content');
    expect(screen.getByRole('tab', { name: 'Overview' }).hasAttribute('aria-controls')).toBe(false);
  });
});

describe('Segmented', () => {
  const options = [{ value: 'stack', label: 'Stack' }, { value: 'net', label: 'Net profit' }];

  it('is a labelled group of toggle buttons', () => {
    render(<Segmented label="Chart shows" options={options} value="stack" onChange={() => {}} size="sm" />);
    const group = screen.getByRole('group', { name: 'Chart shows' });
    expect(group.className).toBe('seg seg-sm');
    expect(screen.getByRole('button', { name: 'Stack' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Net profit' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('reports a change, but not a press on the current option', async () => {
    const onChange = vi.fn();
    render(<Segmented label="Chart shows" options={options} value="stack" onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Stack' }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Net profit' }));
    expect(onChange).toHaveBeenCalledWith('net');
  });
});

function MenuHarness({ onOpen = () => {}, onDelete = () => {}, onToggle = () => {}, ...props }) {
  return (
    <>
      <button>before</button>
      <Menu label="Session actions" trigger={<Icon name="more" />} {...props}>
        <div className="menu-label">Fri, Jan 9</div>
        <button className="menu-item" role="menuitem" onClick={onOpen}>Open session</button>
        <button className="menu-item" role="menuitem" disabled>Rename</button>
        <label className="menu-item"><input type="checkbox" className="checkbox" onChange={onToggle} />Include in totals</label>
        <div className="menu-sep" role="separator" />
        <button className="menu-item menu-item-danger" role="menuitem" onClick={onDelete}>Delete session</button>
      </Menu>
      <button>after</button>
    </>
  );
}

describe('Menu', () => {
  const trigger = () => screen.getByRole('button', { name: 'Session actions' });

  it('renders only a trigger while closed', () => {
    render(<MenuHarness />);
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().className).toBe('btn btn-ghost btn-icon');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens on click and focuses the first item', async () => {
    render(<MenuHarness />);
    await userEvent.click(trigger());
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu', { name: 'Session actions' });
    expect(menu.className).toBe('popover menu');
    expect(trigger().getAttribute('aria-controls')).toBe(menu.id);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Open session' }));
  });

  it('opens from the keyboard: Enter and ArrowDown on the first item, ArrowUp on the last', async () => {
    const user = userEvent.setup();
    render(<MenuHarness />);
    trigger().focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Open session' }));
    await user.keyboard('{Escape}');
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Open session' }));
    await user.keyboard('{Escape}');
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Delete session' }));
  });

  it('walks the items with the arrow keys, Home and End, skipping disabled ones', async () => {
    const user = userEvent.setup();
    render(<MenuHarness />);
    await user.click(trigger());
    const open = screen.getByRole('menuitem', { name: 'Open session' });
    const check = screen.getByRole('checkbox', { name: 'Include in totals' });
    const del = screen.getByRole('menuitem', { name: 'Delete session' });

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(check); // "Rename" is disabled
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(del);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(open); // wraps
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(del);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(open);
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(del);
    await user.keyboard('o'); // type-ahead
    expect(document.activeElement).toBe(open);
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    render(<MenuHarness />);
    await user.click(trigger());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger());
  });

  it('closes on a press outside without stealing focus back', async () => {
    const user = userEvent.setup();
    render(<MenuHarness />);
    await user.click(trigger());
    await user.click(screen.getByRole('button', { name: 'after' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'after' }));
  });

  it('closes when the trigger is pressed again', async () => {
    const user = userEvent.setup();
    render(<MenuHarness />);
    await user.click(trigger());
    await user.click(trigger());
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('runs an item, then closes and returns focus', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    const onOpenChange = vi.fn();
    render(<MenuHarness onDelete={onDelete} onOpenChange={onOpenChange} />);
    await user.click(trigger());
    await user.click(screen.getByRole('menuitem', { name: 'Delete session' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it('activates the focused item with Enter', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<MenuHarness onOpen={onOpen} />);
    trigger().focus();
    await user.keyboard('{Enter}{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('stays open while a checkbox row is toggled', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(<MenuHarness onToggle={onToggle} />);
    await user.click(trigger());
    await user.click(screen.getByRole('checkbox', { name: 'Include in totals' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  // Tab is not swallowed: the menu hands focus to its trigger and the browser
  // tabs on from there (the onward step is covered by the browser script, as
  // jsdom's simulated Tab starts from the item that was just unmounted).
  it('closes on Tab, handing focus back to the trigger without cancelling the key', async () => {
    render(<MenuHarness />);
    await userEvent.click(trigger());
    const notCancelled = fireEvent.keyDown(document.activeElement, { key: 'Tab' });
    expect(notCancelled).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('lets its content close it: children as a function get close(), which returns focus to the trigger', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <Menu trigger="2 of 5 sessions" triggerClassName="chip" role="dialog" onOpenChange={onOpenChange}>
        {({ close }) => (
          <>
            <label className="menu-item"><input type="checkbox" className="checkbox" />Fri, Jan 9</label>
            <button className="btn btn-primary btn-sm" onClick={() => { onApply(); close(); }}>Apply</button>
            <button className="btn btn-sm">Select all</button>
          </>
        )}
      </Menu>,
    );
    const chip = screen.getByRole('button', { name: '2 of 5 sessions' });
    await user.click(chip);
    await user.click(screen.getByRole('checkbox', { name: 'Fri, Jan 9' }));
    await user.click(screen.getByRole('button', { name: 'Select all' })); // an ordinary button does not close it
    expect(screen.getByRole('dialog')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(chip);
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it('with role="dialog", Tab walks the controls and wraps instead of closing and losing the draft', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Menu trigger="5 of 5 sessions" triggerClassName="chip" role="dialog">
          {({ close }) => (
            <>
              <label className="menu-item"><input type="checkbox" className="checkbox" defaultChecked />Fri, Jan 9</label>
              <label className="menu-item"><input type="checkbox" className="checkbox" defaultChecked />Fri, Jan 16</label>
              <button className="btn btn-sm">All</button>
              <button className="btn btn-primary btn-sm" onClick={close}>Apply</button>
            </>
          )}
        </Menu>
        <button>Copy summary</button>
      </>,
    );
    const chip = screen.getByRole('button', { name: '5 of 5 sessions' });
    chip.focus();
    await user.keyboard('{Enter}');
    const [first, second] = screen.getAllByRole('checkbox');
    expect(document.activeElement).toBe(first);

    await user.keyboard(' '); // untick: a draft that must survive Tab
    expect(first.checked).toBe(false);
    await user.tab();
    expect(document.activeElement).toBe(second);
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Apply' }));
    await user.tab(); // wraps
    expect(document.activeElement).toBe(first);
    await user.tab({ shift: true }); // and back
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('dialog', { name: '5 of 5 sessions' })).toBeTruthy();
    expect(first.checked).toBe(false);

    await user.keyboard('{Escape}'); // Escape still closes and returns focus
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(chip);
  });

  it('takes a custom trigger class, extra trigger props and a dialog role', async () => {
    render(
      <Menu trigger="5 of 5 sessions" triggerClassName="chip" triggerProps={{ 'data-tip': 'Choose sessions' }} role="dialog" align="end">
        <label className="menu-item"><input type="checkbox" className="checkbox" />Fri, Jan 9</label>
      </Menu>,
    );
    const chip = screen.getByRole('button', { name: '5 of 5 sessions' });
    expect(chip.className).toBe('chip');
    expect(chip.getAttribute('aria-haspopup')).toBe('dialog');
    expect(chip.getAttribute('data-tip')).toBe('Choose sessions');
    await userEvent.click(chip);
    expect(screen.getByRole('dialog', { name: '5 of 5 sessions' })).toBeTruthy();
    expect(chip.hasAttribute('data-tip')).toBe(false); // no hover hint over an open menu
  });
});

function ModalHarness({ children, ...props }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>open dialog</button>
      <button>elsewhere</button>
      {open && (
        <Modal title="Which player are you?" onClose={() => setOpen(false)} {...props}>
          {children}
        </Modal>
      )}
    </>
  );
}

const picker = (
  <>
    <label>I am <select><option>Will</option><option>Theo</option></select></label>
    <button>Remember</button>
  </>
);
const footer = <><button className="btn btn-ghost">Skip</button><button className="btn btn-primary">Continue</button></>;

describe('Modal', () => {
  const opener = () => screen.getByRole('button', { name: 'open dialog' });

  it('is a modal dialog named by its title', async () => {
    render(<ModalHarness size="sm" footer={footer}>{picker}</ModalHarness>);
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(opener());
    const dialog = screen.getByRole('dialog', { name: 'Which player are you?' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.className).toBe('modal modal-sm');
    expect(dialog.parentElement.className).toBe('modal-backdrop');
    expect(dialog.parentElement.parentElement).toBe(document.body); // portalled out of the page
    expect(within(dialog).getByRole('heading', { level: 2, name: 'Which player are you?' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(dialog.querySelector('.modal-foot').textContent).toBe('SkipContinue');
  });

  it('uses no size class for the default width, and supports a subtitle', async () => {
    render(<ModalHarness subtitle="Fri, Jan 9, 2026">{picker}</ModalHarness>);
    await userEvent.click(opener());
    expect(screen.getByRole('dialog').className).toBe('modal');
    expect(screen.getByText('Fri, Jan 9, 2026').className).toBe('t-caption');
  });

  it('moves focus to the first control in the body, skipping the close button', async () => {
    render(<ModalHarness footer={footer}>{picker}</ModalHarness>);
    await userEvent.click(opener());
    expect(document.activeElement).toBe(screen.getByRole('combobox'));
  });

  it('prefers the element marked data-autofocus', async () => {
    render(<ModalHarness footer={<><button>Skip</button><button data-autofocus="">Continue</button></>}>{picker}</ModalHarness>);
    await userEvent.click(opener());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Continue' }));
  });

  it('focuses the body itself when there is nothing to operate', async () => {
    render(<ModalHarness><p>Just words.</p></ModalHarness>);
    await userEvent.click(opener());
    expect(document.activeElement).toBe(screen.getByRole('dialog').querySelector('.modal-body'));
  });

  it('returns focus to the trigger when it closes', async () => {
    const user = userEvent.setup();
    render(<ModalHarness footer={footer}>{picker}</ModalHarness>);
    await user.click(opener());
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it('keeps Tab and Shift+Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(<ModalHarness footer={footer}>{picker}</ModalHarness>);
    await user.click(opener());
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close' });
    const last = within(dialog).getByRole('button', { name: 'Continue' });

    // select → Remember → Skip → Continue → (wrap) Close
    await user.tab(); await user.tab(); await user.tab();
    expect(document.activeElement).toBe(last);
    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(last);
    for (let i = 0; i < 12; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it('pulls focus back if it lands outside the dialog', async () => {
    render(<ModalHarness footer={footer}>{picker}</ModalHarness>);
    await userEvent.click(opener());
    act(() => screen.getByRole('button', { name: 'elsewhere' }).focus());
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    render(<ModalHarness>{picker}</ModalHarness>);
    await user.click(opener());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it('leaves Escape to a control inside that handles it', async () => {
    const user = userEvent.setup();
    render(
      <ModalHarness>
        <input aria-label="Rename" onKeyDown={(e) => { if (e.key === 'Escape') e.preventDefault(); }} />
      </ModalHarness>,
    );
    await user.click(opener());
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Rename' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('closes on a backdrop press but not on a press inside', async () => {
    const user = userEvent.setup();
    render(<ModalHarness>{picker}</ModalHarness>);
    await user.click(opener());
    await user.click(screen.getByText('I am'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    await user.click(document.querySelector('.modal-backdrop'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ignores a drag that starts inside and ends on the backdrop', async () => {
    render(<ModalHarness>{picker}</ModalHarness>);
    await userEvent.click(opener());
    const backdrop = document.querySelector('.modal-backdrop');
    fireEvent.mouseDown(screen.getByText('I am'));
    fireEvent.click(backdrop);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('can be told not to close on the backdrop', async () => {
    const user = userEvent.setup();
    render(<ModalHarness closeOnBackdrop={false}>{picker}</ModalHarness>);
    await user.click(opener());
    await user.click(document.querySelector('.modal-backdrop'));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('locks page scroll while open and restores it after', async () => {
    const user = userEvent.setup();
    document.body.style.overflow = 'auto';
    render(<ModalHarness>{picker}</ModalHarness>);
    await user.click(opener());
    expect(document.body.style.overflow).toBe('hidden');
    await user.keyboard('{Escape}');
    expect(document.body.style.overflow).toBe('auto');
    document.body.style.overflow = '';
  });

  it('renders nothing when open is false and uses label without a title', () => {
    const { rerender } = render(<Modal open={false} title="Hidden" onClose={() => {}}>x</Modal>);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<Modal label="Hand replay" onClose={() => {}}>x</Modal>);
    expect(screen.getByRole('dialog', { name: 'Hand replay' })).toBeTruthy();
  });
});

function NestedHarness({ onDelete }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>manage</button>
      <Modal open={open} title="Players" onClose={() => setOpen(false)}>
        <button onClick={() => setAsking(true)}>Reset everything</button>
        <ConfirmDialog
          open={asking}
          title="Reset all sessions?"
          confirmLabel="Reset"
          danger
          onConfirm={() => { onDelete(); setAsking(false); }}
          onCancel={() => setAsking(false)}
        >
          This deletes every stored session.
        </ConfirmDialog>
      </Modal>
    </>
  );
}

describe('ConfirmDialog', () => {
  it('is an alert dialog described by its message, starting on the confirm button', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog title="Merge 2 players?" confirmLabel="Merge" onConfirm={onConfirm} onCancel={() => {}}>They become one person.</ConfirmDialog>);
    const dialog = screen.getByRole('alertdialog', { name: 'Merge 2 players?' });
    expect(dialog.className).toBe('modal modal-sm');
    expect(document.getElementById(dialog.getAttribute('aria-describedby')).textContent).toBe('They become one person.');
    const confirm = screen.getByRole('button', { name: 'Merge' });
    expect(confirm.className).toBe('btn btn-primary');
    expect(document.activeElement).toBe(confirm);
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('starts on Cancel and styles the confirm button when the action is destructive', async () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog title="Delete this session?" confirmLabel="Delete" danger onConfirm={() => {}} onCancel={onCancel}>Gone for good.</ConfirmDialog>);
    expect(screen.getByRole('button', { name: 'Delete' }).className).toBe('btn btn-danger');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('{Enter}');
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('opened from a modal: Escape closes only the confirm, and focus steps back out', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<NestedHarness onDelete={onDelete} />);
    await user.click(screen.getByRole('button', { name: 'manage' }));
    const reset = screen.getByRole('button', { name: 'Reset everything' });
    await user.click(reset);
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Players' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));

    // Tab stays in the top dialog even though the one beneath is still mounted.
    for (let i = 0; i < 6; i++) {
      await user.tab();
      expect(screen.getByRole('alertdialog').contains(document.activeElement)).toBe(true);
    }

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Players' })).toBeTruthy();
    expect(document.activeElement).toBe(reset);
    expect(document.body.style.overflow).toBe('hidden'); // the outer modal still holds the lock

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'manage' }));
    expect(document.body.style.overflow).toBe('');
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('a backdrop press on the confirm does not close the modal beneath it', async () => {
    const user = userEvent.setup();
    render(<NestedHarness onDelete={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'manage' }));
    await user.click(screen.getByRole('button', { name: 'Reset everything' }));
    const backdrops = document.querySelectorAll('.modal-backdrop');
    expect(backdrops).toHaveLength(2);
    await user.click(backdrops[1]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Players' })).toBeTruthy();
  });

  it('a menu inside a modal closes first on Escape and stays inside the dialog', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal title="Players" onClose={onClose}>
        <Menu label="More" trigger="More">
          <button className="menu-item" role="menuitem">Hide player</button>
        </Menu>
      </Modal>,
    );
    await user.click(screen.getByRole('button', { name: 'More' }));
    const menu = screen.getByRole('menu');
    expect(screen.getByRole('dialog').contains(menu)).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Hide player' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Term', () => {
  it('is a button that shows the glossary definition on focus', async () => {
    const user = userEvent.setup();
    render(<p>Will&apos;s <Term k="vpip">VPIP</Term> is 61.6%</p>);
    const term = screen.getByRole('button', { name: 'VPIP' });
    expect(term.className).toBe('term');
    expect(term.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('tooltip')).toBeNull();

    await user.tab();
    const tip = screen.getByRole('tooltip');
    expect(tip.className).toBe('popover term-pop');
    expect(tip.querySelector('.term-pop-name').textContent).toBe('VPIP');
    expect(tip.querySelector('.term-pop-full').textContent).toBe('Voluntarily Put $ In Pot');
    expect(tip.textContent).toContain('Blinds excluded');
    expect(term.getAttribute('aria-expanded')).toBe('true');
    expect(term.getAttribute('aria-describedby')).toBe(tip.id);
    expect(document.activeElement).toBe(term); // focus stays on the term
  });

  it('does not open when focus arrives by script rather than from the keyboard', async () => {
    const user = userEvent.setup();
    render(<><button>other</button><Term k="vpip" /></>);
    await user.click(screen.getByRole('button', { name: 'other' })); // last input: pointer
    act(() => screen.getByRole('button', { name: 'VPIP' }).focus());
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('closes on Escape without moving focus, and on blur', async () => {
    const user = userEvent.setup();
    render(<><Term k="pfr" /><button>next</button></>);
    const term = screen.getByRole('button', { name: 'PFR' }); // label defaults to the glossary term
    await user.tab();
    expect(screen.getByRole('tooltip')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(document.activeElement).toBe(term);

    await user.keyboard('{Enter}');
    expect(screen.getByRole('tooltip')).toBeTruthy();
    await user.tab(); // never traps focus
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'next' }));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens on hover after a short delay and closes after the pointer leaves', async () => {
    vi.useFakeTimers();
    render(<Term k="af">Aggression</Term>);
    const term = screen.getByRole('button', { name: 'Aggression' });
    fireEvent.pointerEnter(term, { pointerType: 'mouse' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    act(() => vi.advanceTimersByTime(150));
    expect(screen.getByRole('tooltip').textContent).toContain('Aggression Factor');

    fireEvent.pointerLeave(term, { pointerType: 'mouse' });
    fireEvent.pointerEnter(screen.getByRole('tooltip'), { pointerType: 'mouse' }); // travelling into the popover
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByRole('tooltip')).toBeTruthy();

    fireEvent.pointerLeave(screen.getByRole('tooltip'), { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('a tap pins it open; a second tap or a press elsewhere closes it', async () => {
    const user = userEvent.setup();
    render(<><Term k="wsd" /><p>somewhere else</p></>);
    const term = screen.getByRole('button', { name: 'W$SD' });
    await user.click(term);
    expect(screen.getByRole('tooltip').textContent).toContain('Won at showdown');
    await user.unhover(term);
    expect(screen.getByRole('tooltip')).toBeTruthy(); // pinned: leaving does not close it
    await user.click(term);
    expect(screen.queryByRole('tooltip')).toBeNull();

    await user.click(term);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    await user.click(screen.getByText('somewhere else'));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('ignores the hover events a touch tap produces', () => {
    vi.useFakeTimers();
    render(<Term k="vpip" />);
    const term = screen.getByRole('button', { name: 'VPIP' });
    fireEvent.pointerEnter(term, { pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('explains a term that is not in the glossary through help', async () => {
    render(<Term help="Chips won per hand dealt.">Chips / hand</Term>);
    await userEvent.click(screen.getByRole('button', { name: 'Chips / hand' }));
    const tip = screen.getByRole('tooltip');
    expect(tip.querySelector('.term-pop-name').textContent).toBe('Chips / hand');
    expect(tip.textContent).toContain('Chips won per hand dealt.');
    expect(tip.querySelector('.term-pop-full')).toBeNull();
  });

  it('shows the scale line, and the radar mapping only when asked', async () => {
    const user = userEvent.setup();
    render(<><Term k="tightness" /><Term k="vpip" radar>VPIP axis</Term></>);
    await user.click(screen.getByRole('button', { name: 'Tightness' }));
    expect(screen.getByRole('tooltip').querySelector('.term-pop-scale').textContent).toBe('100 − VPIP. A 20% VPIP player scores 80.');
    await user.click(screen.getByRole('button', { name: 'VPIP axis' }));
    expect(screen.getByRole('tooltip').querySelector('.term-pop-scale').textContent).toBe('On the radar: Direct %. 50% VPIP → 50 on chart.');
  });

  it('renders plain text for a key it does not know', () => {
    const { container } = render(<p><Term k="no-such-term">Mystery</Term></p>);
    expect(container.innerHTML).toBe('<p>Mystery</p>');
  });

  it('as a span inside another control: no nested button, opens on hover, leaves the click alone', () => {
    vi.useFakeTimers();
    const onSort = vi.fn();
    render(<button className="th-sort" onClick={onSort}><Term k="vpip" as="span">VPIP</Term></button>);
    const control = screen.getByRole('button', { name: 'VPIP' });
    const span = control.querySelector('span.term');
    expect(control.querySelector('button')).toBeNull();

    fireEvent.pointerEnter(span, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(150));
    const tip = screen.getByRole('tooltip');
    expect(control.getAttribute('aria-describedby')).toBe(tip.id);

    fireEvent.click(span);
    expect(onSort).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('tooltip')).toBeTruthy();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(control.hasAttribute('aria-describedby')).toBe(false);
  });

  it('as a span: a touch tap opens the definition and still reaches the control', () => {
    const onSort = vi.fn();
    render(<><button className="th-sort" onClick={onSort}><Term k="vpip" as="span">VPIP</Term></button><p>elsewhere</p></>);
    const span = screen.getByRole('button', { name: 'VPIP' }).querySelector('span.term');
    const tap = (el) => {
      fireEvent.pointerDown(el, { pointerType: 'touch' });
      fireEvent.pointerUp(el, { pointerType: 'touch' });
      fireEvent.click(el);
    };

    tap(span);
    expect(onSort).toHaveBeenCalledTimes(1); // the header still sorts
    expect(screen.getByRole('tooltip').textContent).toContain('Blinds excluded');

    tap(span); // tapping it again puts the definition away (and sorts again)
    expect(onSort).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('tooltip')).toBeNull();

    tap(span);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.pointerDown(screen.getByText('elsewhere'), { pointerType: 'touch' }); // so does a tap anywhere else
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('as a span: a mouse click on the control does not pin the definition open', () => {
    vi.useFakeTimers();
    const onSort = vi.fn();
    render(<button className="th-sort" onClick={onSort}><Term k="vpip" as="span">VPIP</Term></button>);
    const span = screen.getByRole('button', { name: 'VPIP' }).querySelector('span.term');
    fireEvent.pointerEnter(span, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(150));
    fireEvent.pointerDown(span, { pointerType: 'mouse' });
    fireEvent.click(span);
    expect(onSort).toHaveBeenCalledTimes(1);
    fireEvent.pointerLeave(span, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(300));
    expect(screen.queryByRole('tooltip')).toBeNull(); // only hovering: gone once the pointer leaves
  });

  it('as a span: follows the keyboard focus of the control it sits in', async () => {
    const user = userEvent.setup();
    render(<><button><Term k="pfr" as="span">PFR</Term></button><button>next</button></>);
    await user.tab();
    expect(screen.getByRole('tooltip').textContent).toContain('Preflop Raise %');
    await user.tab();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('inside a modal, Escape closes the definition before the dialog', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Modal title="Glossary" onClose={onClose}><Term k="vpip" /></Modal>);
    // A dialog never starts on a term (its definition would open over the content).
    expect(document.activeElement).toBe(screen.getByRole('dialog').querySelector('.modal-body'));
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.tab(); // from the body, the next stop is the term inside it
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'VPIP' }));
    expect(screen.getByRole('dialog').contains(screen.getByRole('tooltip'))).toBe(true);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('can explain every glossary entry by key, term and alias', () => {
    for (const entry of GLOSSARY) {
      for (const k of [entry.key, entry.term, ...(entry.aliases || [])]) {
        const { unmount } = render(<Term k={k} />);
        expect(screen.getByRole('button', { name: entry.term }), k).toBeTruthy();
        unmount();
      }
    }
  });
});

describe('Avatar and PlayerLabel', () => {
  it('shows initials on the player colour with a name for assistive tech', () => {
    render(<><Avatar name="Will" size="lg" /><Avatar name="mary jane" /><Avatar name="" /></>);
    const will = screen.getByRole('img', { name: 'Will' });
    expect(will.textContent).toBe('WI');
    expect(will.className).toBe('avatar avatar-lg');
    expect(will.style.getPropertyValue('--player')).toBe(colorFor('Will'));
    expect(['#f0ece4', '#10100e']).toContain(will.style.getPropertyValue('--avatar-ink'));
    expect(screen.getByRole('img', { name: 'mary jane' }).textContent).toBe('MJ');
    expect(document.querySelectorAll('.avatar')[2].textContent).toBe('?');
  });

  it('labels a player with a decorative avatar, the name and an optional You badge', () => {
    const { container } = render(<PlayerLabel name="Will" you />);
    const label = container.querySelector('.player');
    expect(label.querySelector('.avatar.avatar-sm').getAttribute('aria-hidden')).toBe('true');
    expect(label.querySelector('.player-name').textContent).toBe('Will');
    expect(label.querySelector('.badge.badge-accent').textContent).toBe('You');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('shows a single initial at the smallest size', () => {
    render(<><Avatar name="Will" size="xs" /><Avatar name="Mary Jane" size="xs" /><Avatar name="Will" size="sm" /></>);
    expect(screen.getAllByRole('img').map(a => a.textContent)).toEqual(['W', 'M', 'WI']);
  });

  it('gives the name a title so a truncated one can still be read', () => {
    const { container } = render(<PlayerLabel name="Bartholomew the Third" />);
    expect(container.querySelector('.player-name').getAttribute('title')).toBe('Bartholomew the Third');
  });

  it('can use a colour dot instead of the avatar', () => {
    const { container } = render(<PlayerLabel name="Dan" dot />);
    expect(container.querySelector('.avatar')).toBeNull();
    expect(container.querySelector('.player-dot').style.getPropertyValue('--player')).toBe(colorFor('Dan'));
    expect(container.querySelector('.badge')).toBeNull();
  });
});
