/**
 * Avencis Workforce Management (WFM)
 * Minutes of Meeting (MOM) Domain Service
 *
 * Enforces strict visibility separation:
 * - Avencis Super Admins see/create both 'avencis_internal' (default) and 'client_visible' MOMs
 * - Client Managers see/create ONLY 'client_visible' MOMs for their own organization when MOM is enabled
 * - Client Employees have ZERO access to MOM records (enforced both in UI and PostgreSQL RLS)
 */

import { supabase } from '../lib/supabase';
import { isMockMode } from './serviceConfig';
import {
  CallerScope,
  ServiceResponse,
  errorResponse,
  successResponse,
} from './serviceTypes';
import {
  createNotFoundError,
  createPermissionError,
  createValidationError,
  handleSupabaseError,
} from './serviceErrors';

export type MomContextType = 'avencis' | 'client';
export type MomVisibility = 'avencis_internal' | 'client_visible';

export interface MomRecord {
  id: string;
  clientId: string;
  clientName?: string;
  clientCode?: string;
  contextType: MomContextType;
  title: string;
  meetingDate: string;
  content: string;
  visibility: MomVisibility;
  attendees?: string | null;
  meetingMode?: string | null;
  extraNotes?: string | null;
  isArchived: boolean;
  archivedAt?: string | null;
  archivedBy?: string | null;
  createdBy: string;
  createdByName?: string | null;
  updatedBy?: string | null;
  updatedByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MomFilterParams {
  clientId?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  includeArchived?: boolean;
  visibility?: MomVisibility | 'ALL';
}

export interface CreateMomPayload {
  clientId: string;
  contextType: MomContextType;
  title: string;
  meetingDate: string;
  content: string;
  visibility: MomVisibility;
  attendees?: string;
  meetingMode?: string;
  extraNotes?: string;
}

export interface UpdateMomPayload {
  title?: string;
  meetingDate?: string;
  content?: string;
  visibility?: MomVisibility;
  attendees?: string | null;
  meetingMode?: string | null;
  extraNotes?: string | null;
  isArchived?: boolean;
}

const CLIENT_MANAGER_ROLES = ['client_admin', 'hr_admin', 'client_manager', 'location_manager'];

const mockMomStore: MomRecord[] = [];

function mapMomRow(row: any): MomRecord {
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.clients?.name || row.clientName,
    clientCode: row.clients?.code || row.clientCode,
    contextType: (row.context_type || 'client') as MomContextType,
    title: row.title,
    meetingDate: row.meeting_date,
    content: row.content || '',
    visibility: (row.visibility || 'avencis_internal') as MomVisibility,
    attendees: row.attendees || null,
    meetingMode: row.meeting_mode || null,
    extraNotes: row.extra_notes || null,
    isArchived: Boolean(row.is_archived),
    archivedAt: row.archived_at || null,
    archivedBy: row.archived_by || null,
    createdBy: row.created_by,
    createdByName: row.created_by_name || null,
    updatedBy: row.updated_by || null,
    updatedByName: row.updated_by_name || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function assertMomAccessAllowed(callerScope?: CallerScope): void {
  const role = callerScope?.role;
  if (!role) return;
  if (role === 'super_admin') return;
  if (!CLIENT_MANAGER_ROLES.includes(role)) {
    throw createPermissionError('Minutes of Meeting is accessible only to Avencis Super Admins and Client Managers.');
  }
}

export const momService = {
  async getMomRecords(
    filter: MomFilterParams = {},
    callerScope?: CallerScope
  ): Promise<ServiceResponse<MomRecord[]>> {
    try {
      assertMomAccessAllowed(callerScope);
    } catch (permErr: any) {
      return errorResponse(permErr);
    }

    const isSuperAdmin = !callerScope?.role || callerScope.role === 'super_admin';
    if (!isSuperAdmin && filter.clientId && filter.clientId !== 'ALL' && filter.clientId !== callerScope?.clientId) {
      return errorResponse(createPermissionError('Cross-client MOM access is prohibited.'));
    }

    const applyClientFilters = (rows: MomRecord[]) =>
      rows.filter(r => {
        if (!filter.includeArchived && r.isArchived) return false;
        if (!isSuperAdmin) {
          if (r.clientId !== callerScope?.clientId) return false;
          if (r.visibility !== 'client_visible') return false;
        } else if (filter.clientId && filter.clientId !== 'ALL' && r.clientId !== filter.clientId) {
          return false;
        }
        if (filter.visibility && filter.visibility !== 'ALL' && r.visibility !== filter.visibility) {
          return false;
        }
        if (filter.dateFrom && r.meetingDate < filter.dateFrom) return false;
        if (filter.dateTo && r.meetingDate > filter.dateTo) return false;
        if (filter.search) {
          const q = filter.search.toLowerCase();
          if (
            !r.title.toLowerCase().includes(q) &&
            !r.content.toLowerCase().includes(q) &&
            !(r.attendees || '').toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      });

    if (isMockMode()) {
      return successResponse(
        applyClientFilters([...mockMomStore]).sort((a, b) => b.meetingDate.localeCompare(a.meetingDate))
      );
    }

    try {
      let query = (supabase as any)
        .from('mom_records')
        .select('*, clients(name, code)')
        .order('meeting_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(300);

      if (!filter.includeArchived) query = query.eq('is_archived', false);
      if (!isSuperAdmin && callerScope?.clientId) {
        query = query.eq('client_id', callerScope.clientId).eq('visibility', 'client_visible');
      } else if (filter.clientId && filter.clientId !== 'ALL') {
        query = query.eq('client_id', filter.clientId);
      }
      if (filter.dateFrom) query = query.gte('meeting_date', filter.dateFrom);
      if (filter.dateTo) query = query.lte('meeting_date', filter.dateTo);

      const { data, error } = await query;
      if (error) {
        return errorResponse(handleSupabaseError(error, 'momService.getMomRecords'));
      }
      return successResponse(applyClientFilters((data || []).map(mapMomRow)));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'momService.getMomRecords'));
    }
  },

  async createMomRecord(
    payload: CreateMomPayload,
    callerScope?: CallerScope & { userId?: string; fullName?: string }
  ): Promise<ServiceResponse<MomRecord>> {
    try {
      assertMomAccessAllowed(callerScope);
    } catch (permErr: any) {
      return errorResponse(permErr);
    }

    if (!payload.title || payload.title.trim().length < 2) {
      return errorResponse(createValidationError('Meeting title is required.', 'title'));
    }
    if (!payload.meetingDate) {
      return errorResponse(createValidationError('Meeting date is required.', 'meetingDate'));
    }
    if (!payload.content || payload.content.trim().length === 0) {
      return errorResponse(createValidationError('Minutes of Meeting content is required.', 'content'));
    }
    if (!payload.clientId) {
      return errorResponse(createValidationError('Organization context is required.', 'clientId'));
    }

    const isSuperAdmin = !callerScope?.role || callerScope.role === 'super_admin';
    if (!isSuperAdmin && callerScope?.clientId && payload.clientId !== callerScope.clientId) {
      return errorResponse(createPermissionError('Cannot create MOM records for another organization.'));
    }

    const effectiveContext: MomContextType = isSuperAdmin ? payload.contextType : 'client';
    const effectiveVisibility: MomVisibility =
      effectiveContext === 'avencis'
        ? 'avencis_internal'
        : isSuperAdmin
        ? payload.visibility
        : 'client_visible';

    if (isMockMode()) {
      const now = new Date().toISOString();
      const rec: MomRecord = {
        id: `mom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        clientId: payload.clientId,
        contextType: effectiveContext,
        title: payload.title.trim(),
        meetingDate: payload.meetingDate,
        content: payload.content,
        visibility: effectiveVisibility,
        attendees: payload.attendees?.trim() || null,
        meetingMode: payload.meetingMode?.trim() || null,
        extraNotes: payload.extraNotes?.trim() || null,
        isArchived: false,
        createdBy: callerScope?.userId || 'mock-user',
        createdByName: callerScope?.fullName || 'User',
        createdAt: now,
        updatedAt: now,
      };
      mockMomStore.unshift(rec);
      return successResponse(rec);
    }

    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = callerScope?.userId || authData?.user?.id;
      if (!uid) {
        return errorResponse(createPermissionError('Authenticated user session required.'));
      }

      const { data, error } = await (supabase as any)
        .from('mom_records')
        .insert({
          client_id: payload.clientId,
          context_type: effectiveContext,
          title: payload.title.trim(),
          meeting_date: payload.meetingDate,
          content: payload.content,
          visibility: effectiveVisibility,
          attendees: payload.attendees?.trim() || null,
          meeting_mode: payload.meetingMode?.trim() || null,
          extra_notes: payload.extraNotes?.trim() || null,
          created_by: uid,
          created_by_name: callerScope?.fullName || null,
        })
        .select('*, clients(name, code)')
        .single();

      if (error) {
        return errorResponse(handleSupabaseError(error, 'momService.createMomRecord'));
      }
      return successResponse(mapMomRow(data));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'momService.createMomRecord'));
    }
  },

  async updateMomRecord(
    id: string,
    patch: UpdateMomPayload,
    callerScope?: CallerScope
  ): Promise<ServiceResponse<MomRecord>> {
    try {
      assertMomAccessAllowed(callerScope);
    } catch (permErr: any) {
      return errorResponse(permErr);
    }

    if (!id) return errorResponse(createValidationError('MOM ID is required.', 'id'));

    const isSuperAdmin = !callerScope?.role || callerScope.role === 'super_admin';

    if (isMockMode()) {
      const idx = mockMomStore.findIndex(r => r.id === id);
      if (idx === -1) return errorResponse(createNotFoundError('MOM Record', id));
      const existing = mockMomStore[idx];
      if (!isSuperAdmin && (existing.clientId !== callerScope?.clientId || existing.visibility !== 'client_visible')) {
        return errorResponse(createPermissionError('Access denied to this MOM record.'));
      }
      const updated: MomRecord = {
        ...existing,
        ...patch,
        visibility: isSuperAdmin ? (patch.visibility ?? existing.visibility) : 'client_visible',
        updatedAt: new Date().toISOString(),
      };
      mockMomStore[idx] = updated;
      return successResponse(updated);
    }

    try {
      const dbPatch: Record<string, any> = {};
      if (patch.title !== undefined) dbPatch.title = patch.title.trim();
      if (patch.meetingDate !== undefined) dbPatch.meeting_date = patch.meetingDate;
      if (patch.content !== undefined) dbPatch.content = patch.content;
      if (patch.attendees !== undefined) dbPatch.attendees = patch.attendees;
      if (patch.meetingMode !== undefined) dbPatch.meeting_mode = patch.meetingMode;
      if (patch.extraNotes !== undefined) dbPatch.extra_notes = patch.extraNotes;
      if (patch.isArchived !== undefined) dbPatch.is_archived = patch.isArchived;
      if (patch.visibility !== undefined && isSuperAdmin) dbPatch.visibility = patch.visibility;

      const { data, error } = await (supabase as any)
        .from('mom_records')
        .update(dbPatch)
        .eq('id', id)
        .select('*, clients(name, code)')
        .single();

      if (error) {
        return errorResponse(handleSupabaseError(error, 'momService.updateMomRecord'));
      }
      return successResponse(mapMomRow(data));
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'momService.updateMomRecord'));
    }
  },
};
