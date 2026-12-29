# Billing Parallel Run

**Work item** `KF-S6-QA-004` · **Risks** DR-05, IR-04 · **Used by** `KF-S8-PILOT-001` and the "Billing parallel run" gate in `12_Sprint_8.md`

For one full cycle, each pilot nursery calculates its invoices the way it always did (paper or Excel), and KinderFlow calculates the same cycle. Every line is compared. The nursery's own calculation is the one that families are billed by until the run is signed off.

The point is to find a wrong amount before a family does. A difference is not a failure of the run. A difference that nobody can explain is.

## 1. Who does what

| Role | Who | Does |
|---|---|---|
| Accountant of the nursery | The nursery | Makes the manual calculation, without looking at KinderFlow, and compares |
| Owner of the nursery | The nursery | Decides what the right amount is where the two differ, and signs |
| Run lead | KinderFlow | Sets up the plans with the accountant, triages differences, keeps the sheet |
| Engineer | KinderFlow | Finds the cause of each difference of class A, and adds a test for it |

## 2. Before the cycle

1. Pick a cycle that has an ordinary month in it: not the first of a school year, and not one in which the prices change.
2. Enter the fee plans, the discount rules and the plan of every child. The accountant checks each plan against the price list on paper.
3. Check the settings: cycle day, days until an invoice is due, reminder days, late fee (off, unless the nursery charges one).
4. Write down how the nursery handles these today. KinderFlow's rule is in the second column. If the nursery's rule differs, agree now which one counts, and note it as an expected difference.

| Case | What KinderFlow does |
|---|---|
| A child joins or leaves within the cycle | A monthly fee is billed for the days in care out of the days of the cycle, first and last day included. Yearly and one-time fees are whole |
| A plan changes within the cycle | Each plan is billed for its own days |
| Several discounts | One after the other, by the position of the rule, each of what the ones before it left |
| Siblings | Children who share a primary guardian, counted from the first who enrolled |
| Rounding | To the piastre, half up, once for each line |
| A paused child | Is billed |
| Too much was paid | The rest is credit, and a person decides when it is used |

5. The accountant makes the manual calculation for the whole cycle and hands it to the run lead **before** the invoices are generated. A calculation made afterwards proves nothing.

## 3. During the cycle

1. Generate the invoices. **Do not issue them yet**: issuing tells the families, and an issued invoice can never be changed.
2. Fill in the sheet, one row for each line of each invoice and one `TOTAL` row for each invoice. Template: [`templates/billing_parallel_run.csv`](templates/billing_parallel_run.csv) (opens in Excel; delete the example rows). Amounts are in pounds, and what is taken off is negative. The column `difference` is KinderFlow less the nursery.
3. Also check both ways that nobody is missing: every child in the manual calculation has an invoice, and the other way round. A missing invoice is a row with an amount on one side only.
4. Triage every difference (section 4). After a plan or a rule was corrected, refresh the drafts: adjustments made by hand are kept.
5. When every draft agrees with the decided amount, the accountant issues the invoices, unless the owner wants to send the manual ones this time.
6. Record every payment of the cycle in both places. At the end of the cycle compare for each family: billed, paid, credit and balance. Compare the total of the open balances with the aging page.

The filled sheet holds names of children and amounts. It stays with the nursery and in the project's restricted storage. It is never committed to this repository, which is public.

## 4. Triage

Each row with a difference that is not zero gets one class. One piastre is a difference.

| Class | Meaning | What happens |
|---|---|---|
| **A** Defect | KinderFlow is wrong | Stop issuing for this nursery. Engineer finds the root cause, writes a test that fails, fixes it. The whole cycle is generated and compared again |
| **B** Setup | A plan, a rule, a date or a guardian was entered wrong | Correct it and generate the draft again. Three of the same kind mean that the screen misleads: open a work item |
| **C** Manual error | The nursery's calculation is wrong | The owner confirms it in writing in the sheet |
| **D** Agreed rule | The two have different rules, and it was agreed in section 2 | Refer to the note. If it was not agreed there, it is open until the owner decides |

- The run lead looks at every difference within one working day.
- A class needs a cause that explains the exact amount. "Rounding" is a cause only with the calculation beside it.
- If in doubt between A and another class, it is A.

## 5. Sign-off

The run passes when all of these hold:

- [ ] Every child of the cycle is in the sheet, on both sides.
- [ ] Every row has a difference of zero, or a class and a cause that explains it to the piastre.
- [ ] No row of class A is open, and each has a test in the repository.
- [ ] After a fix of class A the whole cycle was compared again, not only the row.
- [ ] The billed, paid, credit and balance amounts of every family agree at the end of the cycle.
- [ ] The owner and the accountant of the nursery signed, with the date.

If a defect of class A changed an amount that was already issued, or if more than one in twenty invoices had one, the nursery does a second cycle in parallel.

| Nursery | Cycle | Invoices | Rows | A | B | C | D | Signed by (nursery) | Signed by (KinderFlow) | Date |
|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | |

The signed line is the evidence for the launch gate. Use initials for the nursery here, not its name.
