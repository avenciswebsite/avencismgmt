import { supabase } from '../lib/supabase';
import { CallerScope } from './serviceTypes';

/**
 * Shared helper to enrich attendance regularisation and leave rows with
 * employee full names and codes, falling back to `get_manager_team()` RPC
 * for location_manager / client_manager roles when direct table RLS omits team lookups.
 */
export async function enrichRowsWithEmployeeInfo<T extends { employee_id?: string; employee_name?: string; employee_code?: string }>(
  rows: T[],
  callerScope?: CallerScope
): Promise<(T & { employee_name: string; employee_code: string })[]> {
  if (!rows || rows.length === 0) return [];

  const empMap: Record<string, { name: string; code: string }> = {};

  try {
    const empIds = Array.from(new Set(rows.map(r => r.employee_id).filter(Boolean))) as string[];
    if (empIds.length > 0) {
      const { data: empRows } = await supabase
        .from('employees')
        .select('id, first_name, last_name, employee_code')
        .in('id', empIds);

      if (empRows && empRows.length > 0) {
        empRows.forEach((e: any) => {
          empMap[e.id] = {
            name: `${e.first_name || ''} ${e.last_name || ''}`.trim() || 'Staff Member',
            code: e.employee_code || '',
          };
        });
      }

      const missingIds = empIds.filter(id => !empMap[id]);
      if (missingIds.length > 0 && (callerScope?.role === 'location_manager' || callerScope?.role === 'client_manager')) {
        const { data: teamRows } = await (supabase.rpc as any)('get_manager_team');
        if (Array.isArray(teamRows)) {
          teamRows.forEach((e: any) => {
            if (!empMap[e.id]) {
              empMap[e.id] = {
                name: `${e.first_name || ''} ${e.last_name || ''}`.trim() || 'Staff Member',
                code: e.employee_code || '',
              };
            }
          });
        }
      }
    }
  } catch (err) {
    console.warn('Could not enrich rows with employee metadata:', err);
  }

  return rows.map((r: any) => ({
    ...r,
    employee_name: empMap[r.employee_id]?.name || r.employee_name || 'Staff Member',
    employee_code: empMap[r.employee_id]?.code || r.employee_code || '',
  }));
}
