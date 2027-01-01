# Onboarding and support guide

For customer success. It needs no knowledge of the code.

## What you may do, and what not

| You may | You may not |
| --- | --- |
| Create a nursery and choose its plan | Sign in with the account of anybody at a nursery, or ask for a password or a code |
| See its setup steps, and how many use it | See its children, families, invoices or messages. That needs [break-glass](../09_Deployment/runbooks/break-glass.md): a reason, a second person who agrees, and the owner is told |
| Check its Excel file before the owner uploads it | Import it for the owner, or change any data for them |
| Send the owner's invitation again, and correct its address, until an owner has signed in | Take the authenticator app off an owner's account because of an email or a chat message. Call first |
| Suspend and reactivate a nursery, when the founder has decided it | Request a deletion, or make a full copy of the data, without a written request of the owner |
| Explain how something is done | Advise on allergies, medicines or whether a child may be handed over. The branch manager decides |

Excel files with children's data: only by the way that was agreed with the nursery, never in a group chat. Delete your copy on the same day.

## Set up a nursery

About a week, most of it for collecting the data. The page of the nursery in the platform console shows eight steps and which of them are done.

### Before

- [ ] The contract and the data processing agreement are signed
- [ ] You know: name in Arabic and English, a short code (`al-nour`; it can never be changed), the owner's own email, plan, branches, classrooms with ages and places, fees
- [ ] Each branch has a tablet or a phone for the gate, and internet

### Day 1: the owner (30 minutes, together)

1. Page **Nurseries**, "New nursery". Read the email address aloud before you save it.
2. The owner opens the email and chooses a password. The link works for 7 days. Then they link an authenticator app on their phone, such as Google Authenticator, and keep the ten recovery codes somewhere else than on that phone. Every sign-in asks for a code.
3. The owner adds the branches, with the closing time and the phone number. The gate calls this number when it refuses a pickup, so it must be right.
4. The owner opens each branch and adds its classrooms.
5. The owner downloads the import template from **Children**, "Import from Excel", and gives it to whoever fills it in.

### Days 2 to 4: the data

6. The nursery fills in the template: a child on each row, with one or two guardians and the fee plan. Names of branches and classrooms are written as in KinderFlow.
7. Check the file on the page of the nursery, "Check a file". You see what is wrong, not what it would match with. Go through the list with them.
8. The owner uploads it, reads the numbers, and imports. If the page closes, the same file again goes on where it stopped. Nothing is added twice.

### Day 5: the people

9. The owner invites managers, teachers, reception and the accountant on the page **Staff**. Everybody has an account of their own.
10. Reception signs in on the tablet once **with internet**, starts the gate mode and chooses a PIN. Try it: one child in, and out again.
11. Print the [paper sheets](gate-paper-sheet.html) and leave them at the gate. Once the people are approved (step 12), the manager prints the pickup list beside them, on the page **Attendance**, tab "On paper", and again each Sunday. Explain them to the reception and the manager.
12. The branch manager checks for each child who may collect it, and approves.
13. Ask each family for the answers on photos and data. A question without an answer counts as no.

### Week 2: the families and the money

14. Start with one classroom. Guardians are invited from the child's page. They need an email address.
15. The accountant prepares the drafts of the month, compares them with the nursery's own list, and only then issues them. An issued invoice cannot be changed. For the first month use `docs/09_Execution/17_Billing_Parallel_Run.md`.
16. All eight steps are done. Call after a week, and again after a month.

## The five questions you will hear most

### 1. "The email did not come"

- Look in the spam folder, and compare the address letter by letter.
- **Staff or guardian**: the owner or manager sends it again, on the page of that person. The old link stops working.
- **The owner of a new nursery**, late or with a wrong address: on the page of the nursery, under "Owners", "Invite again". Correct the address there if it was wrong. The old link stops working. Once an owner has chosen a password, they invite the others themselves, on the page **Staff**.
- **Password**: "Forgot your password?" on the sign-in page. The link works for 15 minutes, and the next one can be asked for after a short wait.
- Several people at the same time: look at the page **Health**, queue `mail`. If much waits or failed, escalate.

### 2. "I cannot sign in"

- After five wrong passwords, sign-in is closed for 5 minutes, then longer, up to an hour. A new password by email opens it at once.
- "Nursery code" is only needed when the same address is used at two nurseries. The code is on the page of the nursery.
- "This account has no active role yet": the owner gives them a role on the page **Staff**.
- **The owner has no code**: one of the recovery codes works once in its place ("I don't have the app with me"). The clock of the phone has to be set automatically.
- **The owner lost the phone and the codes**: call them on the number in the contract, never on a number that the message gives. When you are sure that it is they, "Remove authenticator app" on the page of the nursery, and write in the reason how you checked. Every session of theirs ends, they get an email, and the next sign-in links a new app.
- Nobody of the nursery can sign in: is it suspended?

### 3. "The gate does not let somebody collect the child"

**It is meant to do that. Never help to get around it.** The nursery decides, not you.

- The person waits for approval: the branch manager approves on the page **Approvals**. It works at once.
- The person was changed: every change needs a new approval.
- The permission has ended: the guardian or the reception sets a new last day.
- Nobody can decide now: the child stays, and the manager calls the parents.

### 4. "The tablet says offline" or "changes are waiting"

- That is safe. It goes on and sends everything later. **Do not sign out, do not delete the browser's data, do not reinstall.** That loses what waits.
- Bring it back to the internet and leave the page open.
- "Waiting for more than 24 hours": the manager looks at the children it names, on the page **Attendance**, tab "To review".
- No device works: [Gate without a device](../09_Deployment/runbooks/gate-offline.md).

### 5. "The invoice is wrong"

- **Draft**: the accountant corrects it, or corrects the fee plan and recalculates the drafts.
- **Issued**: it cannot be changed. The accountant asks for a credit note, and the owner approves it.
- **No invoice for a child**: it has no fee plan, or the plan starts later.
- **A discount waits**: a manual discount needs the owner's approval before the invoice is issued.
- The sum itself looks wrong, and the plan is right: escalate as urgent. Tell the accountant to issue no more until it is clear.

## Escalate

| How urgent | What | How fast |
| --- | --- | --- |
| **Now, by phone** | A child may have been handed to the wrong person. A family or a nursery sees data of another one. A safety alert did not come. Nobody can sign in. The gate works at no device | The person on call answers in 15 minutes. If a child is in danger, the nursery calls the parents and the police first |
| **Today** | A sum is wrong. Emails do not arrive for several people. An import fails without saying why | The same working day |
| **This week** | Everything that has a way around it, and wishes | In the weekly list |

Send with it: the code of the nursery, the branch, the time, the device and browser, what they did, and what they saw. The error page shows a reference number: send that too. **No names of children, no photos, no screenshots that show them.**

The phone numbers of the people on call are in the [runbooks](../09_Deployment/runbooks/README.md#on-call).

A request to see, correct or delete personal data goes from the family to the **nursery**. If a family calls you, say so, and tell the nursery on the same day. There is a legal deadline.
