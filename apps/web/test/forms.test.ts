import { childCreateRequestSchema } from '@kf/contracts';
import { expect, test } from 'vitest';
import { ApiError } from '@/lib/api/error';
import { bodyOf, changesIn, normalizePhone, problemsFrom, problemsIn } from '@/lib/forms';

const formOf = (html: string): HTMLFormElement => {
  document.body.innerHTML = `<form>${html}</form>`;
  return document.querySelector('form')!;
};

test('phone numbers are accepted the way people write them', () => {
  for (const [written, sent] of [
    ['01012345678', '+201012345678'],
    ['010 1234-5678', '+201012345678'],
    ['٠١٠١٢٣٤٥٦٧٨', '+201012345678'],
    ['۰۱۰۱۲۳۴۵۶۷۸', '+201012345678'],
    ['201012345678', '+201012345678'],
    ['00966 50 123 4567', '+966501234567'],
    ['\u200e+971 50 123 4567', '+971501234567'],
    ['12345', '12345'],
  ] as const) {
    expect(normalizePhone(written), written).toBe(sent);
  }
});

test('the names of the controls give the body its shape', () => {
  const body = bodyOf(
    formOf(`
      <input name="/name/ar" value=" ليلى " />
      <input name="/guardians/0/profile/phone" type="tel" value="01012345678" />
      <input name="/guardians/0/profile/national_id" value="٢٩٠ ٠١" />
      <input name="/guardians/0/is_primary" type="checkbox" checked />
      <input name="/guardians/1/profile/full_name" value="" />
      <input name="/notes" value="" data-nullable />
      <input name="/answer" type="radio" value="true" />
      <input name="/answer" type="radio" value="false" checked />
      <input name="search" value="not part of the body" />
    `),
  );
  expect(body).toEqual({
    name: { ar: 'ليلى' },
    guardians: [
      { profile: { phone: '+201012345678', national_id: '29001' }, is_primary: true },
      { profile: {} },
    ],
    notes: null,
    answer: false,
  });
});

test('a mistake is reported at the name of its control', () => {
  const problems = problemsIn(childCreateRequestSchema, {
    name: { ar: 'ليلى' },
    guardians: [{ profile: { full_name: 'منى', phone: '5' }, is_primary: true }],
  });
  expect(problems).toEqual({
    '/name/en': 'fields.invalid.nameEn',
    '/date_of_birth': 'fields.invalid.dateOfBirth',
    '/branch_id': 'fields.invalid.branch',
    '/guardians/0/relationship': 'fields.invalid.relationship',
    '/guardians/0/profile/phone': 'fields.invalid.phone',
  });
});

test('a full classroom is a problem of the classroom field', () => {
  const error = new ApiError({
    status: 422,
    requestId: 'r',
    problem: {
      type: 'about:blank',
      title: 'Full',
      status: 422,
      code: 'CLASSROOM_CAPACITY_EXCEEDED',
      trace_id: 't',
    } as never,
  });
  expect(problemsFrom(error)).toEqual({ '/classroom_id': 'errors.classroom_capacity_exceeded' });
});

test('an edit sends only what changed', () => {
  const before = { name: { ar: 'أ', en: 'A' }, notes: 'x' };
  expect(changesIn(before, { name: { ar: 'أ', en: 'B' }, notes: 'x' })).toEqual({
    name: { ar: 'أ', en: 'B' },
  });
});

test('an amount becomes minor units, and one with two readings stays a mistake', () => {
  const body = bodyOf(
    formOf(`
      <input name="/amount_minor" data-currency="EGP" value="١٬٢٥٠٫٥" />
      <input name="/allocations/0/amount_minor" data-currency="EGP" value="12,5" />
      <input name="/rate_bp" data-percent value="12.5" />
      <input name="/due_days" data-integer value="٧" />
      <input name="/grace_days" data-integer value="1.5" />
    `),
  );
  expect(body).toEqual({
    amount_minor: 125050,
    allocations: [{ amount_minor: '12,5' }],
    rate_bp: 1250,
    due_days: 7,
    grace_days: '1.5',
  });
});
