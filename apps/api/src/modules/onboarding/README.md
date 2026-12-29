# onboarding

Brings the families of a new nursery in from an Excel workbook (`KF-S8-PLAT-001`, DISC-052).

| Route                                      | Who              | What                                                                                            |
| ------------------------------------------ | ---------------- | ----------------------------------------------------------------------------------------------- |
| `POST /children/import`                    | OWNER            | Without `confirm`: what the file would change, and every mistake with its cell. With it: writes |
| `POST /platform/tenants/{id}/import-check` | platform's staff | The mistakes that can be seen without looking at a family (BR-17)                               |

## How it works

1. `shared-kernel/files` unpacks the file and reads its cells. Both are written here, because the file comes from outside: what it unpacks to is limited, and a DOCTYPE is refused.
2. `domain/read.ts` turns rows into families and plans. `domain/cells.ts` knows how people write dates, phones and amounts.
3. `domain/check.ts` compares them with the branches, classrooms and plans of the nursery.
4. `application/import.service.ts` writes through the services that the forms use, so the same rules, events and audit entries apply.

## What to know before changing it

- The file is never stored and never logged, and neither is a value from it. A problem names the row, the column and a code.
- One error keeps the whole file out. A warning does not.
- Each family is one transaction. A call writes for at most 8 seconds or 200 families; the client sends the file again while `remaining` is above 0.
- The ids of children and guardians come from the file (`requestUuid`), which is why sending it again adds nobody. Changing how `childKey` or `wordKey` compare changes those ids, and an import that is under way would add children twice.
- The columns are in `domain/columns.ts`. After a change run `pnpm build && node tooling/import-template/make.mjs` and commit the two templates. A new or renamed column also needs its name in the texts of the web app.
- A workbook with real families never goes into this repository. It is public.

## Tests

`test/import-file.test.mjs` needs nothing. `test/import.integration.mjs` needs PostgreSQL and Redis. The two files in `test/fixtures/workbooks` were written by openpyxl and LibreOffice, with invented people.
