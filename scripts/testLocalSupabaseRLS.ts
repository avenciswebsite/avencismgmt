/**
 * Avencis Workforce Management (WFM)
 * Live Local Docker Supabase PostgreSQL + GoTrue JWT + RLS Verification Suite
 *
 * Tests against http://127.0.0.1:54321 using real authenticated JWTs across:
 *  - Anon (unauthenticated) perimeter check
 *  - Avencis Platform Super Admin (global)
 *  - Avencis Internal Employee (must NOT inherit global access!)
 *  - Client A Admin & Manager & Employee
 *  - Client B Admin
 */

import { createClient } from '@supabase/supabase-js';

const LOCAL_URL = process.env.LOCAL_SUPABASE_URL || 'http://127.0.0.1:54321';
const LOCAL_ANON_KEY =
  process.env.LOCAL_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const LOCAL_SERVICE_KEY =
  process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

interface Res {
  name: string;
  passed: boolean;
  detail: string;
}
const results: Res[] = [];
function assert(name: string, cond: boolean, detail: string) {
  results.push({ name, passed: cond, detail });
  if (cond) console.log(`  ✓ ${name}`);
  else console.error(`  ❌ ${name}: ${detail}`);
}

async function signInAs(email: string, password: string) {
  const client = createClient(LOCAL_URL, LOCAL_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`Login failed for ${email}: ${error?.message}`);
  return { client, userId: data.user.id };
}

async function main() {
  console.log('========================================================================');
  console.log('LOCAL DOCKER SUPABASE — LIVE POSTGRES RLS, TENANCY & RPC TEST SUITE');
  console.log('========================================================================\n');

  const admin = createClient(LOCAL_URL, LOCAL_SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Verify Avencis internal org + seeded demo clients exist
  const { data: clients, error: clErr } = await admin.from('clients').select('*').order('code');
  if (clErr) throw clErr;

  const avencis = clients.find((c: any) => c.code === 'AVENCIS');
  const clientA = clients.find((c: any) => c.code === 'DEMO-SUMAN');
  const clientB = clients.find((c: any) => c.code === 'DEMO-MAHA');
  assert('Avencis internal client exists (is_internal=true)', Boolean(avencis && avencis.is_internal === true), JSON.stringify(avencis));
  assert('Client A and Client B exist', Boolean(clientA && clientB), `Count=${clients.length}`);

  // Fetch legal entities, work locations, departments for Avencis, Client A, Client B
  const { data: avLe } = await admin.from('client_legal_entities').select('id').eq('client_id', avencis.id).limit(1).single();
  const { data: avLoc } = await admin.from('work_locations').select('id').eq('client_id', avencis.id).limit(1).single();
  const { data: avDept } = await admin.from('departments').select('id').eq('client_id', avencis.id).limit(1).single();

  const { data: aLe } = await admin.from('client_legal_entities').select('id').eq('client_id', clientA.id).limit(1).single();
  const { data: aLoc } = await admin.from('work_locations').select('id').eq('client_id', clientA.id).limit(1).single();
  const { data: aDept } = await admin.from('departments').select('id').eq('client_id', clientA.id).limit(1).single();

  const { data: bLe } = await admin.from('client_legal_entities').select('id').eq('client_id', clientB.id).limit(1).single();
  const { data: bLoc } = await admin.from('work_locations').select('id').eq('client_id', clientB.id).limit(1).single();

  // Create test employees (idempotent upsert via employee_code)
  async function ensureEmployee(payload: any) {
    const { data: existing } = await admin
      .from('employees')
      .select('id')
      .eq('client_id', payload.client_id)
      .eq('employee_code', payload.employee_code)
      .maybeSingle();
    if (existing) return existing.id;
    const { data, error } = await admin.from('employees').insert(payload).select('id').single();
    if (error) throw error;
    return data.id;
  }

  const empAvId = await ensureEmployee({
    client_id: avencis.id,
    legal_entity_id: avLe!.id,
    work_location_id: avLoc!.id,
    department_id: avDept!.id,
    employee_code: 'AVC-TEST-01',
    first_name: 'Aarav',
    last_name: 'Avencis',
    email: 'av.emp@avencis.local',
    mobile: '9000010001',
    designation: 'Consultant',
    joining_date: '2026-01-01',
    pan_number: 'AAACA1111A',
    aadhaar_number: '111122223333',
  });

  const empAMgrId = await ensureEmployee({
    client_id: clientA.id,
    legal_entity_id: aLe!.id,
    work_location_id: aLoc!.id,
    department_id: aDept!.id,
    employee_code: 'SUM-MGR-01',
    first_name: 'Meera',
    last_name: 'SumanMgr',
    email: 'a.mgr@avencis.local',
    mobile: '9000010002',
    designation: 'Ops Manager',
    joining_date: '2026-01-01',
    pan_number: 'AAACA1112A',
    aadhaar_number: '111122223334',
  });

  const empAEmpId = await ensureEmployee({
    client_id: clientA.id,
    legal_entity_id: aLe!.id,
    work_location_id: aLoc!.id,
    department_id: aDept!.id,
    employee_code: 'SUM-EMP-01',
    first_name: 'Rohan',
    last_name: 'SumanEmp',
    email: 'a.emp@avencis.local',
    mobile: '9000010003',
    designation: 'Executive',
    joining_date: '2026-01-01',
    pan_number: 'AAACA1113A',
    aadhaar_number: '111122223335',
  });

  const empBEmpId = await ensureEmployee({
    client_id: clientB.id,
    legal_entity_id: bLe!.id,
    work_location_id: bLoc!.id,
    employee_code: 'MAH-EMP-01',
    first_name: 'Kiran',
    last_name: 'MahaEmp',
    email: 'b.emp@avencis.local',
    mobile: '9000010004',
    designation: 'Fleet Lead',
    joining_date: '2026-01-01',
    pan_number: 'AAACA1114A',
    aadhaar_number: '111122223336',
  });

  const pw = 'AvencisTest#2026';
  const personas = [
    { email: 'super.rls@avencis.local', name: 'Super Admin', role: 'super_admin', clientId: avencis.id, empId: null },
    { email: 'av.emp@avencis.local', name: 'Avencis Employee', role: 'employee', clientId: avencis.id, empId: empAvId },
    { email: 'a.admin@avencis.local', name: 'Client A Admin', role: 'client_admin', clientId: clientA.id, empId: null },
    { email: 'a.mgr@avencis.local', name: 'Client A Manager', role: 'client_manager', clientId: clientA.id, empId: empAMgrId },
    { email: 'a.emp@avencis.local', name: 'Client A Employee', role: 'employee', clientId: clientA.id, empId: empAEmpId },
    { email: 'b.admin@avencis.local', name: 'Client B Admin', role: 'client_admin', clientId: clientB.id, empId: null },
  ];

  for (const p of personas) {
    const { error } = await admin.rpc('provision_user_account', {
      p_email: p.email,
      p_password: pw,
      p_full_name: p.name,
      p_role: p.role,
      p_client_id: p.clientId,
      p_employee_id: p.empId,
      p_must_change_password: false,
    });
    if (error) throw new Error(`Failed provisioning ${p.email}: ${error.message}`);
  }

  // Sign in all test personas with real JWTs
  const anonClient = createClient(LOCAL_URL, LOCAL_ANON_KEY, { auth: { persistSession: false } });
  const sSuper = await signInAs('super.rls@avencis.local', pw);
  const sAvEmp = await signInAs('av.emp@avencis.local', pw);
  const sAAdmin = await signInAs('a.admin@avencis.local', pw);
  const sAMgr = await signInAs('a.mgr@avencis.local', pw);
  const sAEmp = await signInAs('a.emp@avencis.local', pw);
  const sBAdmin = await signInAs('b.admin@avencis.local', pw);

  // 2. Anon Perimeter Check
  const anonTasks = await anonClient.from('tasks').select('id');
  assert('Anon cannot read tasks table (RLS / grant blocked)', Boolean(anonTasks.error || (anonTasks.data?.length ?? 0) === 0), JSON.stringify(anonTasks.error));

  // 3. Super Admin creates internal Avencis task + Client A task + Client B task
  const { data: avTask, error: avErr } = await sSuper.client
    .from('tasks')
    .insert({
      client_id: avencis.id,
      task_ref: '',
      title: 'Avencis Internal Strategy Sync',
      assignment_scope: 'individual',
      primary_assignee_id: empAvId,
      creator_user_id: sSuper.userId,
      priority: 'p2',
      visibility: 'company',
    })
    .select('*')
    .single();
  assert('Super Admin creates internal Avencis task with auto-generated ref', Boolean(!avErr && avTask?.task_ref?.startsWith('AVENCIS-')), avErr?.message || avTask?.task_ref);

  const { data: bTask, error: bErr } = await sBAdmin.client
    .from('tasks')
    .insert({
      client_id: clientB.id,
      task_ref: '',
      title: 'Client B Secret Audit',
      assignment_scope: 'individual',
      primary_assignee_id: empBEmpId,
      creator_user_id: sBAdmin.userId,
      priority: 'p1',
      visibility: 'company',
    })
    .select('*')
    .single();
  assert('Client B Admin creates Client B task', Boolean(!bErr && bTask), bErr?.message || 'ok');

  // 4. Cross-Tenant Isolation Checks
  const { data: avEmpVisible } = await sAvEmp.client.from('tasks').select('id, client_id');
  assert(
    'Avencis ordinary employee sees ONLY Avencis tasks (zero Client B tasks)',
    Boolean(avEmpVisible && avEmpVisible.length >= 1 && avEmpVisible.every((t: any) => t.client_id === avencis.id)),
    JSON.stringify(avEmpVisible)
  );

  const { data: aReadsB } = await sAAdmin.client.from('tasks').select('id').eq('client_id', clientB.id);
  assert('Client A Admin receives 0 rows when querying Client B tasks', (aReadsB?.length ?? 0) === 0, `Rows=${aReadsB?.length}`);

  // 5. Cross-Tenant FK Injection Check (Client A Admin assigning Client B employee)
  const crossFk = await sAAdmin.client.from('tasks').insert({
    client_id: clientA.id,
    task_ref: '',
    title: 'Cross-Tenant Employee Injection',
    primary_assignee_id: empBEmpId,
    creator_user_id: sAAdmin.userId,
  });
  assert('Postgres composite FK rejects Client B employee on Client A task', Boolean(crossFk.error), crossFk.error?.message || 'unexpected success');

  // 6. Client A Task -> Client A Employee cannot mutate client_id or privilege escalate
  const { data: aTask, error: aErr } = await sAMgr.client
    .from('tasks')
    .insert({
      client_id: clientA.id,
      task_ref: '',
      title: 'SOP Verification Deliverable',
      assignment_scope: 'individual',
      primary_assignee_id: empAEmpId,
      creator_user_id: sAMgr.userId,
      requires_approval: true,
      priority: 'p1',
      visibility: 'company',
    })
    .select('*')
    .single();
  assert('Client A Manager creates approval-gated task', Boolean(!aErr && aTask), aErr?.message || 'ok');

  const tenantMutate = await sAAdmin.client
    .from('tasks')
    .update({ client_id: clientB.id })
    .eq('id', aTask.id);
  assert('Trigger blocks changing task client_id across tenants', Boolean(tenantMutate.error), tenantMutate.error?.message || 'unexpected success');

  // 7. Approval Submission & Anti-Self-Approval Atomic RPC
  const { data: appRow, error: appSubErr } = await sAEmp.client
    .from('task_approvals')
    .insert({
      client_id: clientA.id,
      task_id: aTask.id,
      submitted_by_user_id: sAEmp.userId,
      submission_notes: 'Completed SOP review',
    })
    .select('*')
    .single();
  assert('Client A Employee submits task for approval', Boolean(!appSubErr && appRow), appSubErr?.message || 'ok');

  const selfRpc = await sAEmp.client.rpc('review_task_approval_atomic', {
    p_approval_id: appRow.id,
    p_decision: 'approved',
    p_notes: 'Self approve attempt',
  });
  assert('Atomic RPC blocks employee self-approval', Boolean(selfRpc.error), selfRpc.error?.message || 'unexpected success');

  const mgrRpc = await sAMgr.client.rpc('review_task_approval_atomic', {
    p_approval_id: appRow.id,
    p_decision: 'approved',
    p_notes: 'Manager verified',
  });
  assert('Client A Manager approves via atomic RPC', Boolean(!mgrRpc.error && mgrRpc.data?.new_status === 'completed'), mgrRpc.error?.message || JSON.stringify(mgrRpc.data));

  // 8. Objective & KPI Atomic Measurement RPC
  const { data: objRow } = await sAAdmin.client
    .from('company_objectives')
    .insert({ client_id: clientA.id, title: 'Cut Rejection Rate', created_by: sAAdmin.userId })
    .select('*')
    .single();
  const { data: kpiRow } = await sAAdmin.client
    .from('company_kpis')
    .insert({
      client_id: clientA.id,
      objective_id: objRow.id,
      name: 'Rejection %',
      unit: '%',
      kpi_type: 'decreasing',
      baseline_value: 8,
      current_value: 8,
      target_value: 4,
      created_by: sAAdmin.userId,
    })
    .select('*')
    .single();

  const empKpiRpc = await sAEmp.client.rpc('record_kpi_measurement_atomic', {
    p_kpi_id: kpiRow.id,
    p_measured_value: 4,
  });
  assert('Atomic KPI RPC blocks employee measurement tampering', Boolean(empKpiRpc.error), empKpiRpc.error?.message || 'unexpected success');

  const mgrKpiRpc = await sAMgr.client.rpc('record_kpi_measurement_atomic', {
    p_kpi_id: kpiRow.id,
    p_measured_value: 6,
    p_notes: 'Q4 audit',
  });
  const { data: objAfter } = await sAAdmin.client.from('company_objectives').select('progress_percent').eq('id', objRow.id).single();
  assert(
    'Atomic KPI RPC records measurement & recomputes objective progress=50%',
    Boolean(!mgrKpiRpc.error && Number(objAfter?.progress_percent) === 50),
    mgrKpiRpc.error?.message || `Progress=${objAfter?.progress_percent}`
  );

  // 9. Circular Dependency Trigger Check
  const { error: cyc1 } = await sAMgr.client.from('task_dependencies').insert({
    client_id: clientA.id,
    source_task_id: aTask.id,
    target_task_id: avTask.id, // cross-tenant!
    dependency_type: 'blocks',
  });
  assert('Composite FK blocks cross-tenant task dependency', Boolean(cyc1), cyc1?.message || 'unexpected success');

  const passed = results.filter(r => r.passed).length;
  const failed = results.length - passed;
  console.log('\n========================================================================');
  console.log(`LOCAL POSTGRES RLS & RPC TESTS: ${passed}/${results.length} PASSED (${failed} FAILED)`);
  console.log('========================================================================');
  if (failed > 0) process.exit(1);
}

main().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
