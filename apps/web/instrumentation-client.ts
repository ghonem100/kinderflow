/** Runs in the browser before anything of the app. */
import { configureSchemas } from '@kf/contracts';

// The validators would compile themselves with `new Function`, which the content security policy
// refuses (lib/security-headers.ts). They work without it, and then do not try.
configureSchemas({ jitless: true });
