# Delivery milestones

| Phase | Exit criteria |
| --- | --- |
| 0 · Planning | Review product, data model, risks and test plan. Obtain explicit approval before initialization. |
| 1 · Foundation | Verify prerequisites and official package compatibility, lock dependencies, configure workspaces, strict React shell, Tauri permissions, SQLite migration and CI. Demonstrate persistent offline write and restart. |
| 2 · Offline MVP | Deliver setup → customer and catalog → quote → invoice → payment and reversal → PDF and print in tested increments. Pass F1–F7. |
| 3 · Business tools | Reconcile dashboard and reports. Validate templates, exports, scheduled backup and safe restore. |
| 4 · Cloud | Deliver optional ASP.NET Core accounts, EF Core and PostgreSQL, role enforcement and device sync. Pass isolation and interruption tests. |
| 5 · Commercial | Verify signed entitlements, offline grace, device management and packaged Windows builds. |
| 6 · Readiness | Pass security, recovery, accessibility, installer, support and release review. Obtain approval to publish. |
| 7 · Future | Reassess extraction, insights, reminders and integrations only after core stability and demonstrated demand. |

Primary risks are irreversible data loss, inconsistent totals, number collisions and printer differences. Prioritize migration rollback and calculation fixtures before feature expansion. Validate print fidelity on physical hardware before selling.
