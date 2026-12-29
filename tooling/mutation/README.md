# Mutation tests of the money code

`KF-S6-QA-001` AC2, DR-05. [Stryker](https://stryker-mutator.io) changes one small thing in the
code, runs the tests, and looks whether one fails. A change that no test notices is a survivor.

```bash
pnpm build && pnpm test:mutation            # both targets, about a minute
pnpm build && pnpm test:mutation billing    # one of them
```

| Target    | Code                                                               | Threshold |
| --------- | ------------------------------------------------------------------ | --------- |
| `money`   | `packages/shared`: `Money`, allocation, settling, parsing          | 90%       |
| `billing` | Discounts, invoice lines and totals, settling, siblings, reminders | 90%       |

It works on the files in `dist/`, so the line numbers in the report are those of the built
file. The whole report is in `reports/`. A new pure billing module belongs in `run.mjs`.

## Survivors that were looked at (2026-12-29)

None of them changes an amount.

| Where                                   | The change                               | Why no test can or need notice                                  |
| --------------------------------------- | ---------------------------------------- | --------------------------------------------------------------- |
| `Money.allocate`, order of equal losses | three changes to the comparison of a tie | the sort is stable, so equals stay in the order of the list     |
| `Money.allocate`, sign                  | `<= 0` for `< 0`                         | the parts of zero are zero, whatever the sign                   |
| `Money.atMost`, `atLeast`               | `>=` for `>`                             | both amounts are the same                                       |
| `inOrder`, `firstCame`                  | `<=` for `<` between ids                 | two rows never have the same id                                 |
| `tierOf`                                | `>=` for `>`                             | a rule never has two tiers for the same child                   |
| `reminderFor`                           | the check for an empty list is gone      | the largest of nothing is minus infinity, which is too long ago |
| `release`                               | the early exit is gone                   | what is taken is nothing then, and is left out                  |
| Texts of errors for programmers         | an empty text                            | a person never sees them                                        |

Look at every new survivor. Write the test that notices it, or add it here and say why not.
