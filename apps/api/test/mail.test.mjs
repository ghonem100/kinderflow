/** KF-S1-AUTH-009 — email rendering, and what a failed email leaves in the DLQ. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MailWorker } from '../dist/shared-kernel/mail/mail-worker.js';
import { renderMail } from '../dist/shared-kernel/mail/mail-templates.js';
import { loadConfig } from '../dist/shared-kernel/config/config.schema.js';
import {
  deadLetterOnExhaustedStall,
  withDeadLetter,
} from '../dist/shared-kernel/queue/dead-letter.js';
import { OFFLINE_ENV } from './support/app-harness.mjs';

const LINK = 'https://app.example.test/reset-password#token=abc';
const PARAMS = {
  'password-reset': { name: 'Mona', nursery: { ar: 'حضانة النور', en: 'Al Nour' }, link: LINK },
  'password-changed': { name: 'Mona' },
  'second-factor-changed': { name: 'Mona', change: 'removed' },
  'account-locked': { name: 'Mona', minutes: 5 },
  'pickup-list-changed': {
    name: 'Mona',
    nursery: { ar: 'حضانة النور', en: 'Al Nour' },
    child: { ar: 'ليلى', en: 'Laila' },
    person: 'Ahmed',
    change: 'removed',
    waiting: false,
  },
  'pickup-refused': {
    name: 'Mona',
    nursery: { ar: 'حضانة النور', en: 'Al Nour' },
    child: { ar: 'ليلى', en: 'Laila' },
    person: null,
    at: '2026-09-01T11:00:00Z',
    timezone: 'Africa/Cairo',
    blocked: false,
    isStaff: true,
  },
  notification: {
    name: 'Mona',
    nursery: { ar: 'حضانة النور', en: 'Al Nour' },
    about: 'ANNOUNCEMENTS',
    link: LINK,
  },
  'serious-incident': {
    name: 'Mona',
    nursery: { ar: 'حضانة النور', en: 'Al Nour' },
    child: { ar: 'ليلى', en: 'Laila' },
    at: '2026-09-01T11:00:00Z',
    timezone: 'Africa/Cairo',
    isStaff: false,
  },
};

test('every template renders in both languages, and the link is in text and HTML', () => {
  for (const [template, params] of Object.entries(PARAMS))
    for (const locale of ['ar', 'en']) {
      const mail = renderMail(template, locale, params);
      assert.ok(mail.subject);
      assert.match(mail.html, locale === 'ar' ? /lang="ar" dir="rtl"/ : /lang="en" dir="ltr"/);
      for (const part of [mail.text, mail.html]) {
        assert.doesNotMatch(part, /undefined|\[object/);
        if (params.link) assert.ok(part.includes(LINK));
      }
    }
});

test('a name cannot inject HTML', () => {
  const { html } = renderMail('password-changed', 'en', { name: '<img src=x onerror="x">' });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
});

test('a dead-lettered email keeps no link', async () => {
  let redact;
  const registry = { registerWorker: (...args) => (redact = args[2].redact) };
  new MailWorker(
    loadConfig(OFFLINE_ENV),
    registry,
    {},
    { setContext() {} },
  ).onApplicationBootstrap();

  const added = [];
  const dlq = { add: async (...args) => void added.push(args[1]) };
  const job = {
    id: '1',
    name: 'password-reset',
    queueName: 'mail',
    attemptsMade: 0,
    opts: { attempts: 1 },
    data: { template: 'password-reset', to: 'a@b.co', params: PARAMS['password-reset'] },
  };
  const failing = withDeadLetter(dlq, () => Promise.reject(new Error('refused')), redact);
  await assert.rejects(failing(job), /refused/);
  deadLetterOnExhaustedStall(
    dlq,
    assert.ifError,
    redact,
  )(job, new Error('job stalled more than allowable limit'));
  assert.equal(added.length, 2);
  for (const entry of added) {
    assert.equal(entry.data.params.name, 'Mona');
    assert.doesNotMatch(JSON.stringify(entry), /token=abc/);
  }
});
