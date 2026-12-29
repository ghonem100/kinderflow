# Launch gates

What has to be true before the first real nursery uses KinderFlow (Blueprint §11), and how far each gate is. This page is updated when a gate changes. **A gate is green only with evidence that somebody else can open.**

**Status on 2026-12-29: not ready.** What can be built without a server, accounts or people outside is built. 2 of 12 gates are green, 5 are partly done, 5 wait for a decision or a person.

| | Gate | Status | Evidence | What is missing | Who |
| --- | --- | --- | --- | --- | --- |
| G1 | Data protection review closed (F2, PDPL) | 🔴 Not begun | Technical side: [security self-assessment](../09_Execution/20_Security_Self_Assessment.md), [steps for a breach](../09_Deployment/runbooks/security-incident.md) | A lawyer. Licence or permit, data protection officer, hosting abroad, written consent of guardians. See below | Founder |
| G2 | Agreement with the AI provider that nothing is kept | 🔴 Not begun | AI is off (`KF_AI_PROVIDER=none`), and the start is refused without a confirmation | The agreement. **The pilot can start without it**: the plain template writes the reports | Founder |
| G3 | Isolation of nurseries green | 🟢 | CI jobs `isolation`, `isolation-leak-verification` and `auth`, with every change | | |
| G4 | Restore rehearsed | 🟡 On containers | [Restore runbook](../09_Deployment/Restore_Runbook.md), section 6 | The same with real sizes on staging, and on production | Needs the server |
| G5 | Load target met | 🟡 On one machine | [Load report](../09_Execution/19_Load_and_Query_Report.md): p95 within the target, p99 in one of two runs | The same on staging, from another machine | Needs the server |
| G6 | Arabic texts reviewed | 🟡 Prepared | A workbook with every text, email and the 50 report days, for the reviewer to sign | A native reviewer | Founder names one |
| G7 | No critical accessibility defect | 🟡 Automatic part green | [Audit](../09_Execution/18_Accessibility_Audit.md); axe on every page in CI | A person with a screen reader, in Arabic, on real phones | Founder names one |
| G8 | On-call rota and runbooks | 🟡 Written | [Runbooks](../09_Deployment/runbooks/README.md), [alerts](../09_Deployment/Alerts.md) | Names, and somebody who walks through each one | Founder |
| G9 | Production and monitoring run | 🔴 No server | [First deployment](../09_Deployment/First_Deployment.md) | Hosting region (F4), server, storage, domain, email provider | Founder |
| G10 | Second person reviewed attendance and billing | 🔴 Not begun | CODEOWNERS; mutation tests of the billing rules in CI | An engineer who did not write it | Founder names one |
| G11 | All journeys pass, in Arabic and English | 🟢 On the test build | CI jobs `web-e2e` and `auth`, [regression run](../09_Execution/21_Regression_Run.md) | Once more on staging | |
| G12 | Pilot nurseries and what they pay | 🔴 | [Guide for onboarding](../10_Support/cs-guide.md), import from Excel | 2 or 3 nurseries, an accountant for the parallel month, prices (F1) | Founder |

## What comes first

G1. The regulation took effect on 1 November 2025, and the year that it gave ended on 31 October 2026. A licence can take up to 90 working days, and the answer about data abroad decides which server may be bought (F4), so G9 and everything on staging wait for it. This is what law firms write ([sources](../09_Deployment/runbooks/security-incident.md)); a lawyer has to confirm it.

G6, G7 and G10 need only a person and no server, so they can go on beside it.

## Post-beta backlog

Every accepted debt has an owner and a sign that says when to look again. "Engineering" is a role until there are names.

### Before the first paying nursery

| | What | From | Owner | Look again when |
| --- | --- | --- | --- | --- |
| B-01 | A tool that writes medical notes and identity numbers again with a new key | Runbook of secrets | Engineering | Before the first rotation, or a leak |
| B-02 | Print the pickup list of a branch, for the paper sheet | Runbook of the gate | Engineering | First week of the pilot |
| B-03 | Send the owner's invitation again, and correct the address, from the platform console. Today: `invite-owner` on the server | Support guide | Engineering | More than two requests a month |
| B-04 | A line in the log for failed sign-ins, to alert on | Alerts | Engineering | With the monitoring |
| B-05 | A second factor for owners | DISC-051 | Founder decides | Before paying nurseries |
| B-06 | Delete the data of a nursery when the time after its request is over. Today only the date is kept | `modules/platform` | Engineering, with the lawyer | First request, or G1 |
| B-07 | End-to-end tests against the real API in CI | TD-14 | QA | When staging exists |

### After the beta

| | What | From | Owner | Look again when |
| --- | --- | --- | --- | --- |
| TD-01 | Online payment | SAD §14 | Founder chooses the gateway (F3) | A third of the parents ask, or 10 nurseries |
| TD-02 | Push on iPhones is weak in a web app | SAD §14 | Engineering | Fewer than half of the safety alerts are opened on iPhones |
| TD-03 | One server | SAD §14 | Engineering | 100 nurseries, or an outage longer than 4 hours |
| TD-04 | Dashboards read from the main database | SAD §14 | Engineering | p95 of the dashboard over its target for a week |
| TD-05 | Pages ask again and again instead of being told | SAD §14 | Engineering | Phase 2, or polling is over 30% of the requests |
| TD-06 | Large tables are not divided, except the audit log | SAD §14 | Engineering | 50 million rows in one table |
| TD-07 | Nurseries cannot sign up by themselves | SAD §14 | Founder (D4) | When sales no longer sets up each one |
| TD-08 | No waiting list for admissions | SAD §14 | Founder | Three nurseries ask |
| TD-09, TD-13 | One AI provider; the template is the reserve | SAD §14, Blueprint §13 | Engineering | Before the Gulf launch, or a day without AI |
| TD-10 | No database of its own for each pull request | Blueprint §13 | Engineering | More than five developers |
| TD-11 | Requests cannot be followed across processes in a tool | Blueprint §13 | Engineering | With the second server |
| TD-12 | The API is described twice, by hand and in code. CI compares them | Blueprint §13 | Engineering | The comparison costs more than an hour a week |

### Open questions for the founder

| Question | Until then | Where |
| --- | --- | --- |
| May branch managers change the notification settings, and answer parents where there is no reception? | No | DISC-047 |
| Are the working choices in billing right (who approves discounts, when an invoice is due, who sees it)? | As described there | DISC-048 |
| May managers and accountants export data? | Only the owner | DISC-049 |
| When do owners need a second factor? | Only platform staff have one | DISC-051 |
| May customer success import the data for the owner? | Only check the file | DISC-052 |
