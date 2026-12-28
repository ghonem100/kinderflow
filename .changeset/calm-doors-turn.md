---
'@kf/contracts': minor
'@kf/i18n': minor
---

`POST /auth/refresh` as it is implemented (KF-S1-AUTH-005).

- New error code `AUTH_TOKEN_REUSED` (401), closing DISC-020, with its messages in both languages.
- The operation takes the `X-CSRF-Token` header and documents its 403 and its 409. On a 409, try again: another tab refreshed the session at the same moment.
