---
'@kf/contracts': minor
---

`POST /auth/login` and `GET /auth/me` as they are implemented (KF-S1-AUTH-003, KF-S1-IAM-004).

- `LoginRequest` takes an optional `tenant`, the nursery's slug, for an address with accounts at several nurseries.
- `CurrentUserResponse` carries the `tenant` with its slug and both names. `display_name` and the scope ids of each role are always present.
