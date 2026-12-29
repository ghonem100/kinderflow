# Accessibility audit (KF-S7-QA-003)

Date: 2026-12-29. Target: WCAG 2.1 AA (Design System §13).
Automated part: `apps/web/e2e/accessibility.spec.ts`, in the CI job `web-e2e`.

## Result

| Check                                                                                   | How                                                                                 | Result                                                |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------- |
| axe, every page in the navigation of all seven roles, light and dark                    | `accessibility.spec.ts`                                                             | No violations                                         |
| axe, pages with data, their dialogs and states                                          | the spec of each screen, in light; the whole suite once with `KF_COLOR_SCHEME=dark` | No violations                                         |
| Contrast of the token pairs                                                             | `packages/tokens/test/tokens.test.mjs`, and axe on the pages                        | Passes                                                |
| Four critical flows with a keyboard only: check-in, quick log, report approval, payment | `accessibility.spec.ts`                                                             | All four can be finished; one finding, fixed          |
| Order of the tab key in Arabic                                                          | `accessibility.spec.ts`                                                             | Header from right to left, sidebar from top to bottom |
| Reduced motion, with the AI shimmer                                                     | `accessibility.spec.ts`                                                             | No animation runs, transitions keep opacity only      |
| Screen reader in Arabic (VoiceOver, TalkBack)                                           | a person with a device                                                              | **Not done yet**, script below                        |

These runs use stand-ins for the API. The two reference images of `i18n.spec.ts` are light, so those two tests fail in the dark run and nowhere else.

## Findings

| #   | Finding                                                                                                       | Severity | State                                |
| --- | ------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------ |
| 1   | In a date field the frame lost its focus ring when Tab moved to the calendar button inside it.                | Moderate | Fixed in `packages/ui/src/field.tsx` |
| 2   | Design §13 asks for a command palette (⌘K). The search button is there and off, because no search exists yet. | Minor    | Open, needs an endpoint              |

## Screen reader pass, to be done by a person

Needs an iPhone (VoiceOver) and an Android phone (TalkBack) with the voice set to Arabic (Egypt), and a nursery with test data. Note for each step whether it could be done without looking at the screen, and what was read wrongly.

1. **Check-in** (reception, `/gate`): search for a child with an allergy, hear the alert, tick that it was read, check in, and hear the confirmation. Then try a person who may not collect the child: the refusal has to be read at once.
2. **Quick log** (teacher, `/teacher/log`): choose a meal, a child and an amount, save, and hear that it was saved. Then undo one.
3. **Report approval** (teacher, `/teacher/reports`): open a draft, read it to the end, hear why approving is off before that, look at the preview, approve.
4. **Recording a payment** (accountant, `/console/record-payment`): find a guardian, enter an amount, hear how it is split, read the receipt, record it.

Listen for: Arabic names beside Latin digits, amounts and times read in the right order, and the language of English text inside Arabic pages.

| Flow            | VoiceOver ar-EG | TalkBack ar-EG | Tester and date |
| --------------- | --------------- | -------------- | --------------- |
| Check-in        |                 |                |                 |
| Quick log       |                 |                |                 |
| Report approval |                 |                |                 |
| Payment         |                 |                |                 |
