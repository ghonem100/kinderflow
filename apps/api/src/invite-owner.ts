/**
 * `node dist/invite-owner.js <nursery code> <email> <name>` sends the owner of a new
 * nursery another invitation: the first one is over after 7 days, or went to a wrong
 * address. It works only until an owner of the nursery has signed in, and the link of the
 * earlier invitation stops. The platform console does the same on the page of the nursery.
 */
import { main, person } from './invite-first-account.ts';

await main('invite-owner', '<nursery code> <email> <name>', ([nursery, email, name]) => {
  const found = person(email, name);
  return nursery && found ? { nursery, account: { ...found, role: 'OWNER' } } : null;
});
