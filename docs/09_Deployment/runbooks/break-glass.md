# Break-glass

Platform staff cannot see the data of a nursery. Break-glass opens one nursery to one person for a set time, to **read only** (BR-17). Its owners are told at once, in the app and by email, and every request is in their audit log.

## When it is right

Yes: a safety incident, a defect that cannot be found without the data, a request of the owner in writing.

No: because it is quicker than asking, to look something up for a parent, to prepare a sales talk, to correct data. Nothing can be changed under it.

## Steps

1. Ask the owner first, by phone or email, and note who agreed and when. In a danger to a child, go ahead and tell them afterwards.
2. A second person of the team agrees. The console does not ask for this, so write the name in the reason.
3. Page **Break-glass** of the platform console, "Ask for access". Choose the nursery and the **shortest** time that is enough: 15 minutes to 4 hours.
4. The reason has at least 10 characters. The owner reads it. Write the ticket and what you will look at, and no name of a child.
5. Look only at what the reason says. Conversations and full identity numbers stay closed also now.
6. "Close access" as soon as you are done. Do not wait for the end.
7. Tell the owner what you looked at and what you found.

No copies: no screenshots, no export, no notes with names. A full copy of a nursery's data is another process, which has its own page there, and only for a nursery that asks for its data.

## If you cannot sign in

Platform staff need their authenticator app at every sign-in. Without the phone, one of the recovery codes works once. When those are gone too, somebody with access to the server runs `node dist/reset-second-factor.js <email>` in the API container, after checking by a call on a known number who is asking. At the next sign-in the person sets up a new app.

## Each month

Somebody who has not used it looks at the list on the page Break-glass, and asks about every access that has no ticket.
