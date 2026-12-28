/**
 * Every body the shared zod schema accepts is accepted by the API's DTO, and the
 * API refuses what the schema refuses (validation.pipe.ts, "parity").
 */
import 'reflect-metadata';

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  loginRequestSchema,
  passwordForgotRequestSchema,
  passwordResetRequestSchema,
} from '@kf/contracts';

import {
  LoginDto,
  PasswordForgotDto,
  PasswordResetDto,
} from '../dist/modules/iam/presentation/auth.dto.js';
import { createValidationPipe } from '../dist/shared-kernel/http/validation.pipe.js';

const EMAILS = {
  valid: ['a@b.co', 'First.Last+tag@sub.example.com', 'x_y-z@example.org'],
  invalid: ['', 'plain', 'a@b', 'a b@example.com', `${'a'.repeat(320)}@example.com`, 5, null],
};
const text = (min, max) => ({
  valid: ['x'.repeat(Math.max(min, 1)), 'ك'.repeat(max), 'x'.repeat(max)],
  invalid: ['x'.repeat(max + 1), 7, null, ...(min > 0 ? ['x'.repeat(min - 1)] : [])],
});

/** One valid body per DTO; each field is then replaced by each of its values. */
const CASES = [
  {
    dto: LoginDto,
    schema: loginRequestSchema,
    body: { email: 'a@b.co', password: 'secret' },
    fields: { email: EMAILS, password: text(1, 256), tenant: text(1, 63) },
    optional: ['tenant'],
  },
  {
    dto: PasswordForgotDto,
    schema: passwordForgotRequestSchema,
    body: { email: 'a@b.co' },
    fields: { email: EMAILS },
    optional: [],
  },
  {
    dto: PasswordResetDto,
    schema: passwordResetRequestSchema,
    body: { token: 't', password: 'long enough' },
    fields: { token: { valid: ['x'], invalid: ['', 1, null] }, password: text(10, 256) },
    optional: [],
  },
];

const pipe = createValidationPipe();
const accepts = (metatype, body) =>
  pipe.transform(body, { type: 'body', metatype }).then(
    () => true,
    () => false,
  );

for (const { dto, schema, body, fields, optional } of CASES)
  describe(dto.name, () => {
    test('has the schema’s fields', () => {
      assert.deepEqual(Object.keys(schema.shape).sort(), Object.keys(fields).sort());
    });
    test('accepts and refuses what the schema does', async () => {
      const bodies = [body];
      for (const [field, { valid, invalid }] of Object.entries(fields)) {
        for (const value of valid) {
          assert.ok(schema.safeParse({ ...body, [field]: value }).success, `${field}: ${value}`);
          bodies.push({ ...body, [field]: value });
        }
        // class-validator's IsOptional also lets null through; the schema does not.
        for (const value of invalid.filter((v) => v !== null || !optional.includes(field)))
          bodies.push({ ...body, [field]: value });
        const without = { ...body };
        delete without[field];
        bodies.push(without);
      }
      for (const candidate of bodies)
        assert.equal(
          await accepts(dto, candidate),
          schema.safeParse(candidate).success,
          JSON.stringify(candidate).slice(0, 120),
        );
    });
  });
