/**
 * `node dist/invite-owner.js <nursery code> <email> <name>` sends the owner of a new
 * nursery another invitation: the first one is over after 7 days, or went to a wrong
 * address. It works only until an owner of the nursery has signed in.
 *
 * With another address the old invitation stays until it ends. Its account is on the
 * page Staff, where the owner deactivates it.
 */
import { main, person } from './invite-first-account.ts';

await main('invite-owner', '<nursery code> <email> <name>', ([nursery, email, name]) => {
  const found = person(email, name);
  return nursery && found ? { nursery, account: { ...found, role: 'OWNER' } } : null;
});
