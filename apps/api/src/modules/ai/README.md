# `modules/ai` — AIServices

**Domain Model:** Part 2 §2.11 AI (Drafting)
**SAD:** §3.1 Module Map, row **AIServices** — Report drafting, prompt registry, provider abstraction, token accounting, quotas. §7.2 is what the rules below come from.

Other modules use `DayWriter` and nothing else: "here is a day, write about it". It is off
unless `KF_AI_PROVIDER` is set **and** the owner of the nursery turned it on.

| `KF_AI_PROVIDER` |                                                                                                                                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `none` (default) | The standard template writes every draft. Nothing is sent anywhere.                                                                                      |
| `fake`           | Answers like a model, without a network. Development and tests. Production refuses it.                                                                   |
| `anthropic`      | Claude. Does not start without `KF_AI_API_KEY` and `KF_AI_ZERO_RETENTION_CONFIRMED=true`. Set the second only when the signed agreement covers this use. |

## Rules

- **Nothing about a person leaves.** `userPrompt` sends the kinds of events, the amounts and the
  times of naps. No name, no pseudonym, no date, and nothing that a person typed. The model writes
  `{name}` and `DayWriter` puts the name there. `test/ai-evals.test.mjs` holds this for 200 days
  that are full of secrets.
- **Every answer is checked** (`domain/check-draft.ts`): each sentence names its events, each word
  for a meal, mood, area or amount needs an event that bears it out, each event is told, and
  numbers and times have to be right. Medicine, injuries, praise and blame are refused. Two
  attempts, then the template, marked `is_fallback`.
- **A changed prompt is a new version.** `PROMPT_VERSION` in `domain/prompt.ts`, its hash in
  `test/ai-evals.test.mjs`. A process whose prompt differs from the registered one does not start.
  Run `pnpm --filter @kf/api evals:live` before you use a new version or model.
- **No request inside a transaction.** `current` and `reserve` are inside a unit of work, `write` is
  outside of any and throws otherwise.
- **Quota** (`ai_usage_daily`): tokens are held before a request and booked after it. A person who
  asks above the quota gets `AI_QUOTA_EXCEEDED`; the schedule takes the template.
- Users never see a model, a prompt or what a draft cost (FL-10). The owner sees usage.
- The nightly `ai-cost-report` job logs the cost of each nursery, as an error above
  `KF_AI_COST_ALERT_USD`.
