# Objectives & KPI Architecture

**Document:** `docs/task-management/09_OBJECTIVES_AND_KPI_ARCHITECTURE.md`  

## 1. Clear Separation of Execution vs Business Outcomes
Module 02 explicitly separates:
- **Task Completion**: Operational execution (`tasks.status_key = 'completed'`)
- **Project Progress**: Milestone & deliverable completion (`task_projects.progress_percent`)
- **KPI Achievement**: Measurable baseline-to-target business outcomes (`company_kpis` + `company_kpi_measurements`)
- **Objective Progress**: Aggregated from linked KPI achievement formulas (`company_objectives.progress_percent`), **never** derived merely from raw task counts.

## 2. Transparent KPI Evaluation Formulas (`evaluateKpiAchievement`)
- **Increasing KPI** (e.g., Revenue ₹30L → ₹50L, On-time dispatch 95%): `(current - baseline) / (target - baseline) × 100`
- **Decreasing KPI** (e.g., Rejection rate 8% → 4%, Absenteeism < 3%): `(baseline - current) / (baseline - target) × 100`
- **Threshold KPI**: `current ∈ [threshold_min, threshold_max]`
- **Milestone KPI**: `current / target × 100`

## 3. Historical Measurement & Review Integrity
- Every measurement inserts an immutable row in `company_kpi_measurements` with `submitted_by_user_id`, `measurement_date`, `notes`, and optional `evidence_url`.
- `record_kpi_measurement_atomic()` updates `company_kpis.current_value`, recomputes `review_status` (`achieved`, `on_target`, `at_risk`, `below_target`), and recalculates parent `company_objectives.progress_percent` inside one transaction.
- Periodic review records (`weekly`, `monthly`, `quarterly`, `annually`) are logged in `company_objective_reviews`.
