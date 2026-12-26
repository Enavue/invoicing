# Commercial release gates

| Plan | Proposed rights |
| --- | --- |
| Starter | Offline invoicing, customers, products, standard PDF and basic reports |
| Professional | Starter plus advanced templates, reporting, bulk exchange and automatic backup |
| Business | Professional plus users, roles, sync, centralized backup and audit history |

See [the licensing implementation](LICENSING.md) and the manual Windows candidate workflow. Phase 5 artifacts are unsigned internal candidates. No production publication is configured.

Keep internal audit capture active across plans. Verify signed entitlements locally using a public verification key. Confirm the development limits with the business owner before commercial rollout. Preserve access and export of existing records after expiry. No payment provider selected.

## Candidate checklist

1. Confirm supported Windows versions, offline WebView2 installation strategy and minimum hardware. Build versioned installer artifacts from locked dependencies in GitHub Actions. Generate checksums and release notes.
2. Review third-party licenses, privacy disclosures, support procedures, data retention, tax assumptions and market-specific terms. Retain proprietary ownership. Agree pricing, grace period and recovery commitments.
3. Protect signing keys in a restricted signing service. Separate installer signing from update signature verification. Validate publisher, signatures and rejection of altered downloads. Test rollback against a pre-upgrade backup.
4. Complete the [test gates](TESTING.md), record known issues and obtain owner sign-off. No certificate purchases, paid deployment or public release without explicit approval.

## Optional cloud phase

Develop with Docker Compose for API and PostgreSQL. Plan isolated Azure staging and production environments with a containerized API, managed PostgreSQL, private database connectivity, managed identity and a secret vault. Apply reviewed migrations as a separate job after backup. Verify health, tenant isolation, restore and rollback in staging. Set cost limits and agree recovery targets before provisioning.
