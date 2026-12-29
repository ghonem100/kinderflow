# Security incident

Somebody may have seen, changed, taken or lost data they should not. Open this runbook for a suspicion too.

> The legal part follows Law 151 of 2020 and its executive regulation (Ministerial Decision 816 of 2025), as law firms summarise them: [Andersen Egypt](https://eg.andersen.com/data-breach-egypt/), [Clyde & Co](https://www.clydeco.com/en/insights/2026/01/egypt-regulatory-update-on-data-privacy), [CMS](https://cms.law/en/are/legal-updates/egypt-s-pdpl-executive-regulations-issued-one-year-compliance-countdown-begins). **The lawyer has to confirm it before the first nursery (founder decision F2).**

## What starts it

| Sign | Meaning | First step |
| --- | --- | --- |
| `SEC-PERM-003` in the log | A request reached for a row of another nursery and was stopped. It should never happen | Find the request by its `trace_id`. Is it a defect, or somebody trying? |
| `SEC-PLAT-003`, by email too | The audit log was changed, or does not fit its anchors | Change nothing in the database. Take a snapshot of the disk. After a restore, see the [Restore runbook](../Restore_Runbook.md), section 5, first |
| `SEC-TOKEN-002` | An old session token was used again. The session is over already | One: ask the person whether they know the device. Several nurseries at once: treat it as an attack |
| Many `SEC-SAFE-001` | Refused pickups in many nurseries at the same time | More likely a defect in the pickup lists than many strangers. Call two nurseries |
| A secret was seen | In a chat, a ticket, a repository, on a lost laptop | [Rotation](secret-rotation.md), now |
| A nursery or a parent says so | Believe it until you know better | Note the exact words and the time |

## First hour

1. **Write down the time at which you knew.** The 72 hours below start here, not when you have understood it.
2. Stop it, with the smallest step that does:
   - one account: its sessions end on the staff page of the nursery, or by deactivating it
   - one nursery: "Suspend nursery" in the platform console ends every session at once
   - one function: its switch on the page Flags, within 30 seconds
   - everybody: a new `KF_JWT_PRIVATE_KEY` with an empty `KF_JWT_RETIRED_PUBLIC_KEYS`, or take the site off the network
3. Keep the evidence: a snapshot of the disk, the logs of the last days copied elsewhere, and the full audit log. Do not restart or clean anything before.
4. Call the data protection officer and the lawyer.

## What was reached

Answer these in writing, as well as you can today:

- Which nurseries, and about how many children, parents and staff?
- What: names and phones, photos, medical notes, identity numbers, invoices, messages?
- Was it seen, copied, changed or lost? From when to when?
- Was it readable? Identity numbers and medical notes are encrypted in the database. Everything else is not.

The audit log answers who changed what, and what was exported or read under break-glass. It does **not** record ordinary reading.

## Personal data breach: deadlines

| By when | What | Who |
| --- | --- | --- |
| **72 hours** after knowing. At once if national security is touched | Report to the Personal Data Protection Centre, by its portal or hotline. No breach is too small | Data protection officer, with the lawyer |
| At once | Tell each nursery that is affected. It decides about its families' data (controller), and we work for it (processor) | Founder |
| **3 working days** after the report to the Centre | Tell the people concerned, by SMS, email or phone | The nurseries, with a text from us |
| Same day | An entry in the breach register | Data protection officer |

If not everything is known after 72 hours, report what is known and say that more follows.

**The report holds**: when you knew and when you report, what happened and when, about how many records and people, what may follow from it, what was done and what will be, and how to reach the data protection officer.

**The register** is a file in the safe folder of the data protection officer, not in this repository, with the same points for every breach, also a small one.

### Text for the families

> **بخصوص بيانات طفلكم في {اسم الحضانة}**
>
> عرفنا يوم {التاريخ} أن {ما حدث، في جملة واحدة}. البيانات التي قد تكون تأثرت هي: {القائمة}. {لم تتأثر: القائمة}.
>
> أوقفنا ذلك يوم {التاريخ}، وأبلغنا مركز حماية البيانات الشخصية.
>
> ننصحكم بـ: {خطوة واحدة واضحة}. لأي سؤال، اتصلوا بنا على {الرقم}.

> **About your child's data at {nursery}**
>
> On {date} we learned that {what happened, in one sentence}. The data that may be affected: {list}. {Not affected: list}.
>
> We stopped it on {date} and reported it to the Personal Data Protection Centre.
>
> What you can do: {one clear step}. If you have a question, call us on {number}.

Say what is known and nothing more. Do not write "your data is safe" unless it is proved.

## Afterwards

- Rotate every secret that the attacker could have read.
- Close the hole, with a test that fails without the repair.
- Write what happened within three working days, and enter what is owed in the backlog.
