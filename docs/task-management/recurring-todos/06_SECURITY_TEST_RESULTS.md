# 06 — Security and Tenant Isolation Test Results

Executed live on PostgreSQL (`mlopgvkvzhwhkbewhefb`) switching `request.jwt.claims` and `SET LOCAL ROLE authenticated` across real user identities (`user_profiles`):
- Super Admin (`admin@avencis.com`)
- Client A (`MITECH`) Manager (`ramkrushna@mitech.com`)
- Client A (`MITECH`) Employee (`umraan@mitech.com`)
- Client B (`SUMANG`) and Avencis Internal (`AVENCIS`) tenants

## Verified Enforcement Matrix

| Check | Actor Tested | Expected Database Behavior | Observed Result |
| :--- | :--- | :--- | :--- |
| Complete assigned recurring occurrence | Client A Employee (`umraan@mitech.com`) | Allowed via `complete_task_occurrence_atomic`; marks completed & advances `next_occurrence_date` | **PASS** |
| Discontinue managerial recurring schedule | Client A Employee (`umraan@mitech.com`) | Rejected with SQLSTATE `42501` by `manage_recurrence_schedule_atomic` | **PASS (Blocked)** |
| Tamper with completed occurrence timestamp | Client A Employee (`umraan@mitech.com`) | Direct `UPDATE task_occurrences SET completed_at = ...` rejected by RLS / `guard_task_occurrence_history` | **PASS (Blocked)** |
| Cross-tenant schedule visibility (Client B & Avencis Internal) | Client A Manager (`ramkrushna@mitech.com`) | `SELECT count(*) FROM task_recurrence_rules` for Client B & Avencis IDs returns `0` rows | **PASS (0 leaked)** |
| Cross-tenant occurrence history visibility | Client A Manager (`ramkrushna@mitech.com`) | `SELECT count(*) FROM task_occurrences` for Client B & Avencis returns `0` rows | **PASS (0 leaked)** |
| Client-side RBAC gating | `canUserManageRecurringSchedule` | Denies Client B admin & Client A employee on Client A managerial schedule | **PASS** |

*Note: All live SQL security test mutations ran inside an isolated transaction ending in `ROLLBACK` (`SQLSTATE P9999`), verified afterwards with `rules=0, occs=0, tasks=0` in live tables.*
