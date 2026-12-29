# Provider loss

The hosting provider cannot be used: a long outage of the region, a closed account, a dispute. Target: running again within 24 hours (SAD §6.4).

It works only if these were done **before**, so check them each quarter:

- [ ] An account at a second provider, paid, with the identity check done
- [ ] Backups at a provider that is neither the host nor its reseller
- [ ] The key of the backups, the application's keys and the Coolify export in the password safe, not on the server
- [ ] The domain at a registrar that is not the host
- [ ] The images in a registry that is not the host
- [ ] The second provider's region agreed with the lawyer. Children's data moves to another country only with a licence (PDPL), so "any region that works" is not an option

## Steps

1. Decide within 2 hours. Wait only if the provider gives a time that is earlier than a move would be.
2. Follow [Host loss](host-loss.md), "Build a new one", at the second provider.
3. **Photos and documents**: if the storage was at the lost provider, `KF_S3_*` and `KF_MEDIA_ORIGIN` point to the copy. If there is no copy, start with an empty bucket: everything works except old photos and documents. Tell the nurseries.
4. **Anchors of the audit log** are at a provider of their own and stay as they are. The nightly check tells whether the restored log fits them.
5. Lower the DNS TTL if it is above 300 and move the records.
6. Email: check that SPF, DKIM and the provider's list of allowed addresses do not depend on the old server.
7. Tell the nurseries and the lawyer that the data is somewhere else now.
8. Ask the old provider in writing to delete the disks, and keep the answer.
