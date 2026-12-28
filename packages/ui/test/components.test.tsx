import { ENUMS } from '@kf/contracts';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { CircleCheck } from 'lucide-react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  Badge,
  Button,
  Input,
  STATUS,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  Toaster,
  cn,
  toast,
  type StatusEnum,
} from '../src/index.js';

/** Color contrast needs real rendering; the browser suite in apps/web covers it. */
async function expectNoViolations(ui: ReactElement) {
  const { container } = render(<main>{ui}</main>);
  const { violations } = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(violations.map(({ id }) => id)).toEqual([]);
}

describe('Button', () => {
  it('has a role, a name and does not submit by default', () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('type')).toBe('button');
  });

  it('keeps its label and focus while loading, and ignores clicks', async () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    button.focus();
    rerender(
      <Button onClick={onClick} loading>
        Save
      </Button>,
    );
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'Save' })).toBe(button);
    expect(document.activeElement).toBe(button);
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('does not submit its form while loading', async () => {
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent)}>
        <input aria-label="name" />
        <Button type="submit" loading>
          Save
        </Button>
      </form>,
    );
    await userEvent.type(screen.getByRole('textbox'), 'x{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('is not operable when disabled', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    );
    await userEvent.click(screen.getByRole('button')).catch(() => undefined);
    expect(onClick).not.toHaveBeenCalled();
  });

  it.each(['primary', 'secondary', 'ghost', 'destructive', 'kiosk', 'ai'] as const)(
    '%s passes axe',
    (variant) =>
      expectNoViolations(
        <>
          <Button variant={variant} icon={<CircleCheck />}>
            Save
          </Button>
          <Button variant={variant} loading>
            Save
          </Button>
        </>,
      ),
  );
});

describe('Select and Textarea', () => {
  const both = (
    <>
      <Select label="Branch" error="Choose one" requiredText="required">
        <option value="">-</option>
        <option value="a">Nasr City</option>
      </Select>
      <Textarea label="Notes" helper="Optional" error="Too long" />
    </>
  );

  it('are tied to their label and error like an input', () => {
    render(both);
    const select = screen.getByRole('combobox', { name: 'Branch (required)' });
    const notes = screen.getByRole('textbox', { name: 'Notes' });
    for (const [field, text] of [
      [select, 'Choose one'],
      [notes, 'Too long'],
    ] as const) {
      expect(field.getAttribute('aria-invalid')).toBe('true');
      const [first = ''] = field.getAttribute('aria-describedby')?.split(' ') ?? [];
      expect(document.getElementById(first)?.textContent).toBe(text);
    }
  });

  it('pass axe', () => expectNoViolations(both));
});

describe('Input', () => {
  it('ties the label, helper, error and affixes to the field', () => {
    render(
      <Input label="Fee" helper="Monthly" error="Too low" suffix="EGP" requiredText="required" />,
    );
    const field = screen.getByRole('textbox', { name: 'Fee (required)' }) as HTMLInputElement;
    expect(field.required).toBe(true);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const described = field.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual([
      'EGP',
      'Too low',
      'Monthly',
    ]);
  });

  it('carries no invalid state or empty description by default', () => {
    render(<Input label="Name" />);
    const field = screen.getByRole('textbox', { name: 'Name' });
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    expect(field.hasAttribute('aria-describedby')).toBe(false);
  });

  it('passes axe in every state', () =>
    expectNoViolations(
      <>
        <Input label="A" />
        <Input label="B" prefix="+20" helper="Mobile" />
        <Input label="C" error="Required" />
        <Input label="D" disabled />
      </>,
    ));
});

describe('StatusBadge', () => {
  const pairs = Object.entries(ENUMS).flatMap(([name, values]) =>
    values.map((value) => [name as StatusEnum, value] as const),
  );

  it.each(pairs)('%s.%s has an icon and a label in both languages', (name, value) => {
    const entry = (STATUS[name] as Record<string, unknown>)[value];
    expect(entry, `${name}.${value} is not mapped`).toBeDefined();
    for (const locale of ['ar', 'en'] as const) {
      const { container, unmount } = render(
        <StatusBadge of={name} value={value as never} locale={locale} />,
      );
      expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(container.textContent).not.toBe('');
      expect(container.textContent).not.toBe(value);
      unmount();
    }
  });

  it('maps nothing that the contract does not define', () => {
    for (const [name, table] of Object.entries(STATUS)) {
      expect(Object.keys(table).sort()).toEqual([...ENUMS[name as StatusEnum]].sort());
    }
  });

  it('falls back for a value this client does not know', () => {
    render(<StatusBadge of="InvoiceStatus" value={'WRITTEN_OFF' as never} locale="en" />);
    expect(screen.getByText('WRITTEN_OFF')).toBeDefined();
  });

  it('passes axe', () => expectNoViolations(<Badge icon={CircleCheck}>Ready</Badge>));
});

describe('Skeleton', () => {
  it('is hidden from assistive technology', () => {
    const { container } = render(<Skeleton className="h-8" />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Toast', () => {
  it('announces politely, below the safety takeover, with its action', async () => {
    const onClick = vi.fn();
    render(<Toaster label="Notifications" closeLabel="Close" dir="rtl" />);
    toast.queued('Saved on this device', { action: { label: 'View', onClick } });
    const title = await screen.findByText('Saved on this device');
    const region = title.closest('section');
    expect(region?.getAttribute('aria-live')).toBe('polite');
    expect(region?.getAttribute('aria-label')).toContain('Notifications');
    const list = title.closest('ol');
    expect(list?.getAttribute('dir')).toBe('rtl');
    expect(list?.style.zIndex).toBe('var(--kf-z-toast)');
    await userEvent.click(screen.getByRole('button', { name: 'View' }));
    await waitFor(() => expect(onClick).toHaveBeenCalledOnce());
  });
});

describe('cn', () => {
  it('keeps a token font size next to a token color', () => {
    expect(cn('text-body', 'text-secondary')).toBe('text-body text-secondary');
    expect(cn('min-h-touch', 'min-h-touch-lg')).toBe('min-h-touch-lg');
    expect(cn('text-body', 'text-h3')).toBe('text-h3');
  });
});
