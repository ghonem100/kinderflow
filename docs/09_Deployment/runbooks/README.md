# Runbooks

What to do when something goes wrong (`KF-S8-OPS-004`). Each one starts with how to know, then the first ten minutes, then the repair.

| Runbook | Use it when |
| --- | --- |
| [Host loss](host-loss.md) | The server does not answer, or its disk is gone |
| [Provider loss](provider-loss.md) | The hosting provider or the whole region is gone, or has closed the account |
| [Restore of the database](../Restore_Runbook.md) | Data is lost or wrong |
| [Queues](queues.md) | Emails, notifications, reports or invoices are late, or a job has failed for good |
| [Rotation of secrets](secret-rotation.md) | A key is old, or somebody saw it who should not have |
| [Security incident](security-incident.md) | Somebody may have seen or changed data they should not. Has the steps for a personal data breach in Egypt |
| [Break-glass](break-glass.md) | Platform staff need to see the data of a nursery |
| [Gate without a device](gate-offline.md) | A nursery cannot record who comes and goes |

What raises an alarm is in [Alerts](../Alerts.md). What has to be in place before the first nursery is in [First deployment](../First_Deployment.md).

## In every incident

1. **One person leads**, the one on call. They may ask anybody for help. If they do not answer in 15 minutes, the next name in the table takes over.
2. **Write down** what you see and do, with the time (Cairo). Start before you repair anything.
3. **Children first.** If a nursery cannot see who may collect a child, call it and have it use the paper sheet. That comes before any repair.
4. Tell the nurseries that are affected within 30 minutes, also when you do not know the cause yet. Say when they will hear from you next.
5. If personal data may have been seen, changed or lost, open [Security incident](security-incident.md) at once. A legal deadline runs from the moment you know.
6. Within three working days, write what happened, why, and what will prevent it. It blames nobody.

## On call

**Not filled in yet.** A launch gate asks for names here.

| Order | Name | Phone | Reaches |
| --- | --- | --- | --- |
| 1 | | | `KF_ONCALL_EMAIL` and the alert channel |
| 2 | | | |
| Data protection officer | | | |
| Lawyer | | | |

Critical alarms are answered day and night within 15 minutes. Everything else waits for the morning.

## Walked through by

A runbook counts as finished when somebody who did not write it has gone through it on staging. Nobody has yet.

| Runbook | Who | Date | What they changed |
| --- | --- | --- | --- |
| Host loss | | | |
| Provider loss | | | |
| Restore of the database | | | |
| Queues | | | |
| Rotation of secrets | | | |
| Security incident | | | |
| Break-glass | | | |
| Gate without a device | | | |
