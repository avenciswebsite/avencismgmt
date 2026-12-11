/**
 * Avencis Workforce Management (WFM)
 * Module 02 — Comments, Mentions, Private File Attachments & Activity Logs
 */

import { supabase } from '../../../lib/supabase';
import { isMockMode } from '../../../services/serviceConfig';
import {
  ServiceResponse,
  errorResponse,
  successResponse,
} from '../../../services/serviceTypes';
import {
  createNotFoundError,
  createPermissionError,
  createValidationError,
  handleSupabaseError,
} from '../../../services/serviceErrors';
import { TaskActivityLog, TaskAttachment, TaskComment } from '../types';
import { taskStore } from '../stores/taskStore';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.ms-excel',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/wav',
]);

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export const taskCollaborationService = {
  async getComments(target: { taskId?: string; projectId?: string }): Promise<ServiceResponse<TaskComment[]>> {
    if (isMockMode() || !isOnline()) {
      const list = taskStore.getState().comments.filter(c => {
        if (c.isDeleted) return false;
        if (target.taskId) return c.taskId === target.taskId;
        if (target.projectId) return c.projectId === target.projectId;
        return false;
      });
      return successResponse(list);
    }

    try {
      let query = (supabase as any)
        .from('task_comments')
        .select('*')
        .eq('is_deleted', false)
        .order('created_at', { ascending: true });
      if (target.taskId) query = query.eq('task_id', target.taskId);
      else if (target.projectId) query = query.eq('project_id', target.projectId);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'taskCollaborationService.getComments'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          taskId: r.task_id,
          projectId: r.project_id,
          parentCommentId: r.parent_comment_id,
          authorUserId: r.author_user_id,
          body: r.body,
          mentions: Array.isArray(r.mentions) ? r.mentions : [],
          voiceNotePath: r.voice_note_path,
          isEdited: Boolean(r.is_edited),
          editedAt: r.edited_at,
          isDeleted: Boolean(r.is_deleted),
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskCollaborationService.getComments'));
    }
  },

  async addComment(params: {
    clientId: string;
    taskId?: string | null;
    projectId?: string | null;
    authorUserId: string;
    authorName: string;
    body: string;
    mentions?: { userId: string; name: string }[];
    voiceNotePath?: string | null;
  }): Promise<ServiceResponse<TaskComment>> {
    if (!params.body.trim() && !params.voiceNotePath) {
      return errorResponse(createValidationError('Comment body cannot be empty.'));
    }
    const now = new Date().toISOString();

    if (isMockMode() || !isOnline()) {
      const comment: TaskComment = {
        id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        clientId: params.clientId,
        taskId: params.taskId || null,
        projectId: params.projectId || null,
        authorUserId: params.authorUserId,
        authorName: params.authorName,
        body: params.body.trim(),
        mentions: params.mentions || [],
        voiceNotePath: params.voiceNotePath || null,
        isEdited: false,
        isDeleted: false,
        createdAt: now,
      };
      taskStore.getState().comments.push(comment);
      taskStore.saveCache();
      return successResponse(comment);
    }

    try {
      const { data, error } = await (supabase as any)
        .from('task_comments')
        .insert({
          client_id: params.clientId,
          task_id: params.taskId || null,
          project_id: params.projectId || null,
          author_user_id: params.authorUserId,
          body: params.body.trim(),
          mentions: params.mentions || [],
          voice_note_path: params.voiceNotePath || null,
        })
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'taskCollaborationService.addComment'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        taskId: data.task_id,
        projectId: data.project_id,
        authorUserId: data.author_user_id,
        authorName: params.authorName,
        body: data.body,
        mentions: data.mentions || [],
        voiceNotePath: data.voice_note_path,
        isEdited: false,
        isDeleted: false,
        createdAt: data.created_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskCollaborationService.addComment'));
    }
  },

  async editComment(commentId: string, body: string, actorUserId: string): Promise<ServiceResponse<TaskComment>> {
    if (!body.trim()) return errorResponse(createValidationError('Comment body cannot be empty.'));
    if (isMockMode() || !isOnline()) {
      const c = taskStore.getState().comments.find(x => x.id === commentId);
      if (!c) return errorResponse(createNotFoundError('Comment', commentId));
      if (c.authorUserId !== actorUserId) return errorResponse(createPermissionError('Cannot edit another user comment.'));
      c.body = body.trim();
      c.isEdited = true;
      c.editedAt = new Date().toISOString();
      taskStore.saveCache();
      return successResponse(c);
    }
    try {
      const { data, error } = await (supabase as any)
        .from('task_comments')
        .update({ body: body.trim(), is_edited: true, edited_at: new Date().toISOString() })
        .eq('id', commentId)
        .select('*')
        .single();
      if (error) return errorResponse(handleSupabaseError(error, 'taskCollaborationService.editComment'));
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        taskId: data.task_id,
        projectId: data.project_id,
        authorUserId: data.author_user_id,
        body: data.body,
        mentions: data.mentions || [],
        isEdited: data.is_edited,
        editedAt: data.edited_at,
        isDeleted: data.is_deleted,
        createdAt: data.created_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskCollaborationService.editComment'));
    }
  },

  async deleteComment(commentId: string): Promise<ServiceResponse<boolean>> {
    if (isMockMode() || !isOnline()) {
      const c = taskStore.getState().comments.find(x => x.id === commentId);
      if (!c) return errorResponse(createNotFoundError('Comment', commentId));
      c.isDeleted = true;
      taskStore.saveCache();
      return successResponse(true);
    }
    try {
      const { error } = await (supabase as any)
        .from('task_comments')
        .update({ is_deleted: true })
        .eq('id', commentId);
      if (error) return errorResponse(handleSupabaseError(error, 'taskCollaborationService.deleteComment'));
      return successResponse(true);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskCollaborationService.deleteComment'));
    }
  },

  // --- Private Attachments (Signed URLs, MIME & Size Validation) ---
  async getAttachments(target: { taskId?: string; projectId?: string }): Promise<ServiceResponse<TaskAttachment[]>> {
    if (isMockMode() || !isOnline()) {
      const list = taskStore.getState().attachments.filter(a => {
        if (target.taskId) return a.taskId === target.taskId;
        if (target.projectId) return a.projectId === target.projectId;
        return false;
      });
      return successResponse(list);
    }

    try {
      let query = (supabase as any).from('task_attachments').select('*').order('created_at', { ascending: false });
      if (target.taskId) query = query.eq('task_id', target.taskId);
      else if (target.projectId) query = query.eq('project_id', target.projectId);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'taskCollaborationService.getAttachments'));

      const rows: TaskAttachment[] = [];
      for (const r of data || []) {
        let signedUrl: string | undefined;
        try {
          const { data: urlData } = await supabase.storage
            .from(r.bucket_name || 'task-attachments')
            .createSignedUrl(r.storage_path, 3600);
          signedUrl = urlData?.signedUrl;
        } catch {
          // ignore signed URL error if bucket unavailable
        }
        rows.push({
          id: r.id,
          clientId: r.client_id,
          taskId: r.task_id,
          projectId: r.project_id,
          commentId: r.comment_id,
          bucketName: r.bucket_name,
          storagePath: r.storage_path,
          fileName: r.file_name,
          mimeType: r.mime_type,
          fileSizeBytes: Number(r.file_size_bytes),
          isCompletionEvidence: Boolean(r.is_completion_evidence),
          uploadedByUserId: r.uploaded_by_user_id,
          signedUrl,
          createdAt: r.created_at,
        });
      }
      return successResponse(rows);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskCollaborationService.getAttachments'));
    }
  },

  async uploadAttachment(params: {
    clientId: string;
    taskId?: string | null;
    projectId?: string | null;
    file: File;
    isCompletionEvidence?: boolean;
    uploadedByUserId: string;
    uploadedByName?: string;
    maxFileSizeMb?: number;
  }): Promise<ServiceResponse<TaskAttachment>> {
    const maxBytes = (params.maxFileSizeMb || 10) * 1024 * 1024;
    if (params.file.size <= 0 || params.file.size > maxBytes) {
      return errorResponse(
        createValidationError(`File size must be between 1 byte and ${params.maxFileSizeMb || 10} MB.`)
      );
    }
    const mime = params.file.type || 'application/octet-stream';
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      return errorResponse(
        createValidationError(`Unsupported file type '${mime}'. Allowed: PDF, Images, Office docs, CSV, Text, Audio.`)
      );
    }

    const safeFileName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const entityFolder = params.taskId || params.projectId || 'general';
    const storagePath = `${params.clientId}/${entityFolder}/${Date.now()}_${safeFileName}`;

    if (isMockMode() || !isOnline()) {
      const att: TaskAttachment = {
        id: `att-${Date.now()}`,
        clientId: params.clientId,
        taskId: params.taskId || null,
        projectId: params.projectId || null,
        bucketName: 'task-attachments',
        storagePath,
        fileName: params.file.name,
        mimeType: mime,
        fileSizeBytes: params.file.size,
        isCompletionEvidence: Boolean(params.isCompletionEvidence),
        uploadedByUserId: params.uploadedByUserId,
        uploadedByName: params.uploadedByName,
        createdAt: new Date().toISOString(),
      };
      taskStore.getState().attachments.unshift(att);
      taskStore.saveCache();
      return successResponse(att);
    }

    try {
      const { error: uploadErr } = await supabase.storage
        .from('task-attachments')
        .upload(storagePath, params.file, { contentType: mime, upsert: false });

      if (uploadErr) {
        return errorResponse(handleSupabaseError(uploadErr, 'taskCollaborationService.uploadAttachment'));
      }

      const { data, error } = await (supabase as any)
        .from('task_attachments')
        .insert({
          client_id: params.clientId,
          task_id: params.taskId || null,
          project_id: params.projectId || null,
          bucket_name: 'task-attachments',
          storage_path: storagePath,
          file_name: params.file.name,
          mime_type: mime,
          file_size_bytes: params.file.size,
          is_completion_evidence: Boolean(params.isCompletionEvidence),
          uploaded_by_user_id: params.uploadedByUserId,
        })
        .select('*')
        .single();

      if (error) return errorResponse(handleSupabaseError(error, 'taskCollaborationService.uploadAttachment'));

      const { data: urlData } = await supabase.storage.from('task-attachments').createSignedUrl(storagePath, 3600);
      return successResponse({
        id: data.id,
        clientId: data.client_id,
        taskId: data.task_id,
        projectId: data.project_id,
        bucketName: data.bucket_name,
        storagePath: data.storage_path,
        fileName: data.file_name,
        mimeType: data.mime_type,
        fileSizeBytes: Number(data.file_size_bytes),
        isCompletionEvidence: Boolean(data.is_completion_evidence),
        uploadedByUserId: data.uploaded_by_user_id,
        signedUrl: urlData?.signedUrl,
        createdAt: data.created_at,
      });
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskCollaborationService.uploadAttachment'));
    }
  },

  async deleteAttachment(attachmentId: string, storagePath: string): Promise<ServiceResponse<boolean>> {
    if (isMockMode() || !isOnline()) {
      const state = taskStore.getState();
      state.attachments = state.attachments.filter(a => a.id !== attachmentId);
      taskStore.saveCache();
      return successResponse(true);
    }
    try {
      await supabase.storage.from('task-attachments').remove([storagePath]);
      const { error } = await (supabase as any).from('task_attachments').delete().eq('id', attachmentId);
      if (error) return errorResponse(handleSupabaseError(error, 'taskCollaborationService.deleteAttachment'));
      return successResponse(true);
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskCollaborationService.deleteAttachment'));
    }
  },

  async getActivityLogs(params: { clientId?: string | 'ALL'; entityId?: string; limit?: number }): Promise<ServiceResponse<TaskActivityLog[]>> {
    if (isMockMode() || !isOnline()) {
      let list = [...taskStore.getState().activityLogs];
      if (params.clientId && params.clientId !== 'ALL') list = list.filter(l => l.clientId === params.clientId);
      if (params.entityId) list = list.filter(l => l.entityId === params.entityId);
      return successResponse(list.slice(0, params.limit || 100));
    }
    try {
      let query = (supabase as any)
        .from('task_activity_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(params.limit || 100);
      if (params.clientId && params.clientId !== 'ALL') query = query.eq('client_id', params.clientId);
      if (params.entityId) query = query.eq('entity_id', params.entityId);
      const { data, error } = await query;
      if (error) return errorResponse(handleSupabaseError(error, 'taskCollaborationService.getActivityLogs'));
      return successResponse(
        (data || []).map((r: any) => ({
          id: r.id,
          clientId: r.client_id,
          entityType: r.entity_type,
          entityId: r.entity_id,
          action: r.action,
          actorUserId: r.actor_user_id,
          actorName: r.actor_name,
          previousValues: r.previous_values,
          newValues: r.new_values,
          reason: r.reason,
          createdAt: r.created_at,
        }))
      );
    } catch (err) {
      return errorResponse(handleSupabaseError(err, 'taskCollaborationService.getActivityLogs'));
    }
  },
};
