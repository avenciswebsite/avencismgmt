# Mahaind Infotech LLP (`MITECH`) — Employee & Manager Software Guide

**Live Portal URL:** [https://avencismgmt.avenciswebsite.workers.dev](https://avencismgmt.avenciswebsite.workers.dev)  
**Temporary First-Login Password (All Staff):** `Welcome@2026!`  
**First-Login Requirement:** Every user is prompted to set a **new personal password** immediately after their first sign-in.

---

## 1. Authorized User Accounts (`Mahaind Infotech LLP`)

| Employee Name | Employee ID | Work Email (Login ID) | Role & Access |
| :--- | :--- | :--- | :--- |
| **Ramkrushna Mastud** | `U001` | `ramkrushna@mitech.com` | **Location Manager** (Manager Console + Own Attendance ESS) |
| **Fazal Shaikh** | `U008` | `fazal@mitech.com` | **Location Manager** (Manager Console + Own Attendance ESS) |
| **Umraan Tamboli** | `U002` | `umraan@mitech.com` | **Employee** (Employee Self-Service Portal) |
| **Mahesh Gheware** | `U005` | `mahesh@mitech.com` | **Employee** (Employee Self-Service Portal) |
| **Rohit Gachande** | `U009` | `rohit@mitech.com` | **Employee** (Employee Self-Service Portal) |
| **Tauqir shaikh** | `MITECH-1372` | `tauqirshaikh77@gmail.com` | **Employee** (Employee Self-Service Portal) |

> [!IMPORTANT]
> All historical demo attendance, regularisation, leave, and payslip test records have been cleared. Everyone starts fresh with **2.0 Paid Leave (`PL`)** balance credited for 2027. Managers should first confirm or backfill current-month attendance directly on the Monthly Attendance Master Panel grid if needed.

---

## 2. Signing In & First-Time Password Change

1. Open [https://avencismgmt.avenciswebsite.workers.dev](https://avencismgmt.avenciswebsite.workers.dev) on your mobile browser or desktop browser.
2. Enter your **Work Email Address** and the temporary password **`Welcome@2026!`**, then click **Sign In**.

![Login Screen](./screenshots/guide_01_login.png)

3. On first login, the **Set Your Personal Password** window opens automatically. Enter a personal password (minimum 6 characters), confirm it, and submit. From your next login onward, use your personal password.

![Forced First Login Password Change](./screenshots/guide_02_force_password_change.png)

---

## 3. Guide for Employees (Daily Usage)

Once signed in, employees land in the **Employee Self-Service (ESS) Portal**. Managers can also open this portal anytime via **My Attendance & Punch** in the top bar or left sidebar to mark their own attendance.

### A. Daily Punch In & Punch Out (`Mobile Punch Card`)

1. Allow **Location / GPS Permission** when your browser asks so the terminal verifies your distance from **Talegaon Plant** (1000m radius).
2. Confirm the green **Inside Geofence Radius** badge is visible.
3. Tap **Punch In (Check-In)** when starting work. Your check-in time is recorded immediately.
4. At the end of your shift, return to the same screen and tap **Punch Out (Check-Out)**.

![Employee Mobile Punch Card](./screenshots/guide_03_employee_punch.png)

> [!NOTE]
> **Working Far From Office (Outside Geofence)?**  
> If you are far outside the Talegaon Plant geofence, direct Punch-In is blocked automatically. Instead of punching in, use the **Apply for Work From Home (WFH)** option shown on screen so your Client Head / Location Manager receives a WFH approval request.

---

### B. Leave Requests & Balances (`Leave Center`)

Mahaind Infotech LLP follows a **Paid / Privilege Leave (`PL`)** policy of **2.0 days per month** (no separate CL or SL; **Leave Without Pay (`LWP`)** is available if your PL balance is exhausted).

1. Open the **Leave Center** tab (or **Leave Requests & Balances** in the left menu).
2. Check your available **`PL BALANCE`** card at the top.
3. Select **Leave Type** (`PL` or `LWP`), pick **Start Date** and **End Date** (or tick **Apply as Half-Day** for single-day half-day leave), enter your **Reason for Absence**, and click **Submit Leave Application**.
4. Once your Manager approves the leave, your PL balance deducts automatically **and those approved dates are automatically marked as `PL` (Paid Leave) in the Attendance Grid**.

![Employee Leave Center](./screenshots/guide_04_employee_leave.png)

---

### C. What Is Regularisation For?

**Attendance Regularisation** is specifically meant for fixing **shift timings on days you actually worked**, when normal punching could not happen.

Use **Regularisations** when:
- You worked at the plant/office, but **forgot to Punch In or Punch Out**.
- A **mobile GPS, internet, or biometric glitch** prevented you from punching at the gate.
- You worked at a client/field site with prior permission and need **Check-In / Check-Out timings** entered on record (`09:00 AM – 06:00 PM`).

How to submit:
1. Open the **Regularisations** tab.
2. Pick the **Date of Missed Punch**, verify **Check-In** and **Check-Out** timings, write a clear **Supervisor Justification**, and click **Submit Correction Request**.

![Employee Regularisations Tab](./screenshots/guide_05_employee_regularisation.png)

#### Quick Comparison: Which Tab Should I Use?

| Situation | Which Feature to Use | Result After Manager Approval |
| :--- | :--- | :--- |
| Reached Talegaon Plant on time | **Mobile Punch Card → Punch In / Out** | Marks **Present (`P`)** with GPS timestamp |
| Working remotely / far from office | **Apply for Work From Home (WFH)** | Marks **Work From Home (`WFH`)** (Full Day) |
| Planning absence / sick / personal day off | **Leave Center (`PL` / `LWP`)** | Marks **Approved Paid Leave (`PL`)** on calendar |
| Physically worked, but forgot to punch / GPS glitch | **Regularisations** | Restores timings & marks **Present (`P`)** |
| **Clicked wrong punch by mistake, worked on Sunday, or Payroll Question** | **Requests / Queries** | Manager reads explanation, replies, & fixes attendance if needed |

---

### D. Reporting Mistakes or Questions (`Requests / Queries`)

If you clicked something by mistake while marking attendance, need an exception explained (such as working on a Sunday / Weekly Off or a WFH clarification), or have a salary/payroll question:

1. Open **Requests / Queries** in the top tab bar or left sidebar.
2. Choose a **Category** (`Attendance Correction`, `WFH Exception`, `Sunday / Off-Day Work`, `Payroll Question`, or `Other`).
3. Select the **Relevant Date**, enter a short **Subject** (for example: *"Clicked wrong punch-in"* or *"Worked on Sunday"*), and write a full **Explanation**.
4. Click **Send Request / Query**. Your Manager's written reply and status (**`PENDING` / `RESOLVED` / `REJECTED`**) appear directly in the table on the right.

![Employee Requests and Queries](./screenshots/guide_06_employee_requests.png)

---

## 4. Guide for Managers (`Ramkrushna Mastud` & `Fazal Shaikh`)

When Managers sign in, they open the **Client Workspace** (`Mahaind Infotech LLP`), while still keeping instant access to their own attendance via **My Attendance & Punch** (`ESS`) in the header and left sidebar.

### Step 1: Turn On Live Notification Ring, Vibrate & Browser Pop-Ups

Whenever an employee submits a **Leave Request**, **Work From Home (WFH)**, **Attendance Regularisation**, or **Request / Query**, an alert lands immediately inside your **Notification Bell** (`🔔`) at the top right.

1. Click the **Bell icon (`🔔`)** in the top-right bar.
2. Click **Allow & Test** next to the alert bar and click **Allow** when Chrome/Safari asks for Notification permission.
3. From then on, new employee requests trigger a **live alert chime/ring**, **mobile vibration** (on supported phones), and a **desktop/mobile notification**, and clicking any alert jumps straight to that approval queue.

![Manager Live Notification Bell](./screenshots/guide_07_manager_notifications.png)

---

### Step 2: Granting Leave Requests (Auto-Marks `PL` on Calendar)

1. Open **Leave Management** in the left sidebar (or click a `LEAVE` alert in the Bell).
2. Review the pending request dates, total days, and employee reason.
3. Click **Approve** (or **Reject**), optionally type a **Manager Note / Approval Reason**, and click **Confirm APPROVED**.
4. The system immediately updates the employee's PL balance and marks each requested working date as **`PL` (Purple badge)** inside the Monthly Attendance Master Panel.

![Manager Leave Approval](./screenshots/guide_08_manager_leave_approval.png)

---

### Step 3: Editing Attendance Directly on the Monthly Master Panel Grid

Managers can inspect and edit any employee's daily attendance cell directly from **Client Overview**:

1. Open **Client Overview** (your default landing page) and scroll to the **Monthly Attendance Master Panel**.
2. Notice the **Interactive Attendance Editing Enabled** badge and month switcher (`< Month Year >`).
3. **Click any employee-date cell** (such as an unmarked `.` cell, `A` Absent, `MP` Missing Punch, etc.).
4. Choose **Set Effective Attendance Status** (`Present (P)`, `Work From Home (WFH)`, `Half Day (HD)`, `Absent (A)`, `Approved Paid Leave (PL)`, `Unpaid Leave (LWP)`, `On Duty (OD)`, etc.).
5. Enter a mandatory **Reason for Correction** and click **Save Audited Correction**.
6. Every edit is saved permanently with an audit trail (`MASTER_PANEL_OVERRIDE`) and updates month-end attendance totals immediately without fabricating fake GPS punch timestamps.

![Manager Grid Cell Edit Modal](./screenshots/guide_09_manager_grid_edit.png)

---

### Step 4: Answering Employee Mistakes & Queries (`Requests / Queries`)

1. Open **Requests / Queries** in the left sidebar (or click a `QUERY` notification in the Bell).
2. Every open query appears under **Pending requests** with its Category badge, date, subject, and employee message.
3. Type your optional answer in the reply box (e.g., *"Updated your attendance to Present on the grid"*) and click **Resolve** (or **Reject**).
4. Remember: resolving a query records your official reply for the employee to see; if an attendance date also needs changing, update that date in the **Monthly Attendance Master Panel** grid (Step 3) or **Regularisation Queue**.
5. Resolved queries move neatly into **Past requests** with timestamps and reviewer attribution (`by Ramkrushna Mastud` / `by Fazal Shaikh`).

![Manager Requests and Queries Console](./screenshots/guide_10_manager_requests_queries.png)

---

### Step 5: Reviewing Regularisations & WFH (`Regularisation Queue`)

- Open **Regularisation Queue** in the left sidebar to filter between **All**, **WFH**, and **Punch** regularisation requests and click **Approve** or **Reject**.
- Approving a **WFH** request automatically marks that date as **`WFH`** (full paid working day) in the Attendance Master Panel.
