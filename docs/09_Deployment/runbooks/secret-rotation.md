# Rotation of secrets

Secrets are in the Coolify secret store and in the password safe, nowhere else. Staging and production share none of them.

**When**: once a year, when somebody who had access leaves, and at once when one was seen by anybody else. In the last case open [Security incident](security-incident.md) too.

After each change, restart the processes that use the secret and look at `/api/v1/health/ready`.

| Secret | How | What people notice |
| --- | --- | --- |
| `KF_JWT_PRIVATE_KEY` | See below | Nothing. After a leak: everybody signs in again |
| `KF_FIELD_KEYS` | See below | Nothing |
| Passwords of the four database roles | Below | A few seconds without new requests |
| Superuser of PostgreSQL | `ALTER ROLE postgres PASSWORD …`. The application does not use it | Nothing |
| `KF_S3_*` | A second key at the provider, change the variables, restart, delete the old key | Links to photos that are open stop working. A reload helps |
| `KF_ANCHOR_S3_*` | The same, at the other provider. The key may only read and add, not delete | Nothing |
| `KF_SMTP_*` | At the provider, then the variables | Emails wait for the restart |
| `KF_VAPID_*` | `pnpm --filter @kf/api exec web-push generate-vapid-keys`. **Only after a leak** | Push stops on every device until its owner allows it again |
| `KF_AI_API_KEY` | A new key in the provider's console, then the variable | Reports use the plain template for a moment |
| The key of the backups | A new key for new backups. Keep the old one for 12 months, as long as the oldest backup | Nothing |

## The key that signs sessions

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out new.pem
base64 -w0 new.pem                                   # KF_JWT_PRIVATE_KEY
base64 -d <<<"$OLD" | openssl pkey -pubout | base64 -w0   # KF_JWT_RETIRED_PUBLIC_KEYS
```

1. Set both variables together and restart the API.
2. After 30 days, empty `KF_JWT_RETIRED_PUBLIC_KEYS`.
3. **After a leak, leave `KF_JWT_RETIRED_PUBLIC_KEYS` empty.** Then no old session is accepted any more, which is the point.
4. Delete `new.pem`.

## The keys of medical notes and identity numbers

1. `echo "k2:$(openssl rand -base64 32)"`, with an id that was never used.
2. Put it **in front**, and keep the old ones after it: `KF_FIELD_KEYS=k2:…,k1:…`. Put the whole line in the password safe **before** the restart.
3. Restart **both** the API and the worker. New values use the first key. Old ones are still read with theirs.
4. Write the old values again with the new key, in the container of the API, with its environment:

```bash
node dist/rewrite-field-keys.js --check   # how many are under an older key
node dist/rewrite-field-keys.js           # writes them again; safe while everybody works
node dist/rewrite-field-keys.js --check   # has to say: Everything is under the first key
```

It can be stopped and started again. A value that it names as `cannot be read` is damaged, or its key is missing: find the key before you go on.

5. Only now take the old key out of `KF_FIELD_KEYS`, and restart both. **Keep it in the password safe for 12 months**, as long as the oldest backup: what comes back from a backup is under the old key.

**Never take a key out before step 4 says so.** What was written with it can then not be read. After a leak the values are safe from the old key only when step 4 is done, and the backups never are, so treat it as a data breach all the same.

## The roles of the database

Run `infrastructure/postgres/bootstrap.sh` as the superuser with the four new passwords in the environment. It changes nothing else. Then change `KF_DATABASE_URL` and `KF_DATABASE_MIGRATION_URL`, and restart the API and the worker. Open connections go on with the old password until then.
