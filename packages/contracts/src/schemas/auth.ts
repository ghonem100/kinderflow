/**
 * §2.1 Authentication request schemas.
 *
 * Bounds only — the password POLICY (composition, breach checks, lockout) is
 * SAD §5.1 and is enforced by the API, not by a schema a client also runs. A
 * client-side validator that claimed to know the policy would either leak it
 * or disagree with it.
 */
import { z } from 'zod';

/** Length cap is the RFC 5321 practical maximum for an address. */
const emailSchema = z.email().max(320);

/** A password being set. RBAC §1.1 sets the policy; the contract states length bounds only. */
const passwordSchema = z.string().min(10).max(256);

export const loginRequestSchema = z.object({
  email: emailSchema,
  /** Not the policy: a policy change must not lock an existing user out. */
  password: z.string().min(1).max(256),
  /** The nursery's slug, for an address with accounts at several nurseries. */
  tenant: z.string().min(1).max(63).optional(),
});
export type LoginRequestInput = z.infer<typeof loginRequestSchema>;

export const passwordForgotRequestSchema = z.object({
  email: emailSchema,
});
export type PasswordForgotRequestInput = z.infer<typeof passwordForgotRequestSchema>;

export const passwordResetRequestSchema = z.object({
  token: z.string().min(1),
  password: passwordSchema,
});
export type PasswordResetRequestInput = z.infer<typeof passwordResetRequestSchema>;

export const invitationAcceptRequestSchema = z.object({
  token: z.string().min(1),
  password: passwordSchema,
  display_name: z.string().min(1).max(120).optional(),
});
export type InvitationAcceptRequestInput = z.infer<typeof invitationAcceptRequestSchema>;

/** What the password was answered with. It opens nothing but `/auth/mfa`. */
const mfaTokenSchema = z.string().min(1);

export const mfaEnrollRequestSchema = z.object({ mfa_token: mfaTokenSchema });
export type MfaEnrollRequestInput = z.infer<typeof mfaEnrollRequestSchema>;

/** The six digits of an authenticator app, or a recovery code as a person types it. */
export const mfaVerifyRequestSchema = z.object({
  mfa_token: mfaTokenSchema,
  code: z.string().min(6).max(32),
});
export type MfaVerifyRequestInput = z.infer<typeof mfaVerifyRequestSchema>;
