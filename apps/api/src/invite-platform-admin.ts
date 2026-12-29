/**
 * `node dist/invite-platform-admin.js <email> <name>` emails someone an invitation to
 * be a SUPER_ADMIN.
 *
 * The first one can only come from here: no endpoint makes platform staff. Running it
 * again before the invitation is accepted sends a new link.
 */
import { main, person } from './invite-first-account.ts';

await main('invite-platform-admin', '<email> <name>', ([email, name]) => {
  const found = person(email, name);
  return found && { nursery: null, account: { ...found, role: 'SUPER_ADMIN' } };
});
