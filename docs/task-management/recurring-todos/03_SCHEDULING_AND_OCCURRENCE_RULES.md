# 03 — Scheduling and Occurrence Rules

## 1. Daily Recurrence
- **Every Day / Every N Days**: Triggers using calendar day offsets from `start_date`.
- **Working Days Only**: Queries `client_policies.weekly_off_days` (does not hardcode Sat/Sun; respects company 6-day / Sunday-off or custom off-days) and `statutory_holidays` (`client_id IS NULL OR client_id = rule.client_id`).
- **Selected Weekdays**: Supports custom multi-day weekly subsets (e.g., Mon–Sat).

## 2. Weekly Recurrence
- **Fixed Weekday Mode**: Supports single or multiple selected weekdays (`weekdays INT[]`). Late completion (e.g., Monday occurrence completed on Wednesday) marks that occurrence completed and schedules the next occurrence strictly on the **following Monday** (anchored to `period_end`, never shifted unless `schedule_mode = 'from_completion'`).
- **Flexible Weekly Mode (`schedule_mode = 'flexible_period'`)**: Uses `week_start_day` (default `1` = Monday) to assign `occurrence_key = 'W:' || week_start`, `period_start = week_start`, `period_end = week_start + 6`. Completing on any weekday marks that week done and prevents any duplicate occurrence from appearing within the same week.

## 3. Monthly Recurrence
Supports:
- `specific_date` (`1..31`)
- `first_day` / `last_day`
- `first_working_day` / `last_working_day` (company policy + holiday aware)
- `nth_weekday` (1st..4th or Last weekday)
- `flexible_month` (`M:YYYY-MM`, one occurrence per calendar month)

### Month-End Policy (Days 29, 30, 31)
- Default (`clamp_to_last_day`): If the target day does not exist in a month (e.g., `31st` in February or 30-day months), the engine resolves to the last valid calendar day of that month (Feb 28 in non-leap years, Feb 29 in leap years).
- Optional (`skip_month`): Omits months lacking that calendar day.

## 4. Missed Occurrence Policies
- **`record_as_missed` (Recommended Default)**: Once `period_end < today`, incomplete occurrences transition to `missed`, associated open task rows transition out of active queues (`cancelled` on `tasks`, preserved as `missed` on `task_occurrences`), and the current day/period occurrence still generates normally.
- **`carry_forward`**: Past incomplete occurrences transition to `overdue` and remain visible in Today/Overdue while subsequent occurrences generate normally.
- **`require_completion`**: Blocks generating subsequent occurrences while an unfinished/overdue occurrence remains open.

## 5. Pause & Resume
- Supports **Indefinite Pause**, **Pause Until Date**, and **Pause For N Periods**.
- Manual resume or automatic `paused_until` resume sets next generation starting **from `v_today` forward**, deliberately avoiding creation of a backfill of missed occurrences during an authorized pause.
