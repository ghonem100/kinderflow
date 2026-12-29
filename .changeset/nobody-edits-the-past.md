---
'@kf/api': minor
---

Every night the worker checks the audit log of every nursery and keeps the head of each chain in a
storage of its own. New settings: `KF_ANCHOR_S3_*` and `KF_ONCALL_EMAIL`, both required in staging
and production.
