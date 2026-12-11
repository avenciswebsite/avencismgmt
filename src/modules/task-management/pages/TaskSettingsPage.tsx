import React, { useState, useEffect } from 'react';
import { Sliders, Bell, Shield, Plug, CheckCircle2, Layers } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { taskFilterLabelService, taskNotificationAnalyticsService } from '../services';
import { hasTaskCapability } from '../permissions/taskPermissions';
import {
  TaskExternalIntegration,
  TaskModuleSettings,
  TaskNotificationPreferences,
  TaskRolePermission,
} from '../types';

export const TaskSettingsPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { taskCompanyScope, isAllCompaniesMode, isModuleEnabledForClient, setClientModuleEnabled } = useModule();
  const { userPrefs, refreshAll } = useTaskData();

  const isSuperAdmin = currentUser?.role === 'super_admin';
  const canManageSettings = hasTaskCapability(currentUser, 'manage_module_settings');

  const effectiveClientId =
    !isAllCompaniesMode && taskCompanyScope !== 'ALL' ? taskCompanyScope : currentUser?.clientId || availableClients[0]?.id || '';

  const [tab, setTab] = useState<'policies' | 'notifications' | 'permissions' | 'integrations' | 'modules'>('policies');
  const [settings, setSettings] = useState<TaskModuleSettings | null>(null);
  const [notifPrefs, setNotifPrefs] = useState<TaskNotificationPreferences | null>(null);
  const [rolePerms, setRolePerms] = useState<TaskRolePermission[]>([]);
  const [integrations, setIntegrations] = useState<TaskExternalIntegration[]>([]);
  const [dailyGoal, setDailyGoal] = useState<number>(userPrefs?.dailyGoal || 5);
  const [weeklyGoal, setWeeklyGoal] = useState<number>(userPrefs?.weeklyGoal || 25);
  const [vacationMode, setVacationMode] = useState<boolean>(userPrefs?.vacationMode || false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!currentUser) return;
    taskNotificationAnalyticsService.getNotificationPreferences(currentUser.id).then(r => {
      if (r.success && r.data) setNotifPrefs(r.data);
    });
    if (effectiveClientId) {
      Promise.all([
        taskNotificationAnalyticsService.getModuleSettings(effectiveClientId),
        taskNotificationAnalyticsService.getRolePermissions(effectiveClientId),
        taskNotificationAnalyticsService.getIntegrations(effectiveClientId),
      ]).then(([sRes, pRes, iRes]) => {
        if (sRes.success && sRes.data) setSettings(sRes.data);
        if (pRes.success && pRes.data) setRolePerms(pRes.data);
        if (iRes.success && iRes.data) setIntegrations(iRes.data);
      });
    }
  }, [effectiveClientId, currentUser]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const res = await taskNotificationAnalyticsService.saveModuleSettings(settings);
    if (res.success) {
      setFeedback('Company task policies saved.');
      await refreshAll();
    }
  };

  const handleSaveNotifPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (notifPrefs) {
      await taskNotificationAnalyticsService.saveNotificationPreferences(notifPrefs);
    }
    if (userPrefs) {
      await taskFilterLabelService.saveUserPreferences({
        ...userPrefs,
        dailyGoal,
        weeklyGoal,
        vacationMode,
      });
    }
    setFeedback('Notification & personal productivity preferences saved.');
    await refreshAll();
  };

  return (
    <div className="space-y-5">
      <div className="pb-3 border-b border-surface-container-high">
        <span className="text-[11px] font-bold uppercase tracking-wider text-accent">Configuration</span>
        <h1 className="font-serif text-2xl sm:text-3xl text-primary font-bold">
          Task Module Policies, Notifications & Integrations
        </h1>
        <p className="text-xs text-on-surface-variant">
          Configure company-level task governance, personal reminder settings, module availability, and integration hooks.
        </p>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-surface-container-high pb-2 text-xs font-bold">
        {canManageSettings && (
          <button
            type="button"
            onClick={() => setTab('policies')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg ${tab === 'policies' ? 'bg-primary text-white' : 'bg-surface-container-low'}`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Company Task Policies</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('notifications')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg ${tab === 'notifications' ? 'bg-primary text-white' : 'bg-surface-container-low'}`}
        >
          <Bell className="w-3.5 h-3.5" />
          <span>Notifications & Goals</span>
        </button>
        {canManageSettings && (
          <>
            <button
              type="button"
              onClick={() => setTab('permissions')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg ${tab === 'permissions' ? 'bg-primary text-white' : 'bg-surface-container-low'}`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Role Permissions</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('integrations')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg ${tab === 'integrations' ? 'bg-primary text-white' : 'bg-surface-container-low'}`}
            >
              <Plug className="w-3.5 h-3.5" />
              <span>Integrations</span>
            </button>
          </>
        )}
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setTab('modules')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg ${tab === 'modules' ? 'bg-primary text-white' : 'bg-surface-container-low'}`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Client Module Availability</span>
          </button>
        )}
      </div>

      {tab === 'policies' && settings && canManageSettings && (
        <form onSubmit={handleSaveSettings} className="bg-surface-container-lowest p-5 rounded-xl border space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Default Priority</label>
              <select
                value={settings.defaultPriority}
                onChange={e => setSettings({ ...settings, defaultPriority: e.target.value as any })}
                className="w-full px-3 py-2 rounded-lg border bg-white"
              >
                <option value="p1">P1 — Urgent</option>
                <option value="p2">P2 — High</option>
                <option value="p3">P3 — Medium</option>
                <option value="p4">P4 — Normal</option>
              </select>
            </div>
            <div>
              <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Max Subtask Depth</label>
              <input
                type="number"
                min={1}
                max={10}
                value={settings.maxSubtaskDepth}
                onChange={e => setSettings({ ...settings, maxSubtaskDepth: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border"
              />
            </div>
            <div>
              <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Max Attachment Size (MB)</label>
              <input
                type="number"
                min={1}
                max={50}
                value={settings.maxAttachmentSizeMb}
                onChange={e => setSettings({ ...settings, maxAttachmentSizeMb: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center gap-2 p-3 rounded-lg bg-surface-container-low cursor-pointer">
              <input
                type="checkbox"
                checked={settings.requireApprovalByDefault}
                onChange={e => setSettings({ ...settings, requireApprovalByDefault: e.target.checked })}
              />
              <span>Require Managerial Approval by Default</span>
            </label>
            <label className="flex items-center gap-2 p-3 rounded-lg bg-surface-container-low cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allowEmployeeTaskCreation}
                onChange={e => setSettings({ ...settings, allowEmployeeTaskCreation: e.target.checked })}
              />
              <span>Allow Employees to Create Work Tasks</span>
            </label>
            <label className="flex items-center gap-2 p-3 rounded-lg bg-surface-container-low cursor-pointer">
              <input
                type="checkbox"
                checked={settings.allowEmployeeReassignment}
                onChange={e => setSettings({ ...settings, allowEmployeeReassignment: e.target.checked })}
              />
              <span>Allow Employee Reassignment</span>
            </label>
            <div className="p-3 rounded-lg bg-surface-container-low">
              <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">
                Personal Task Visibility Policy (Disclosed)
              </label>
              <select
                value={settings.personalTaskVisibilityPolicy}
                onChange={e => setSettings({ ...settings, personalTaskVisibilityPolicy: e.target.value as any })}
                className="w-full px-2 py-1.5 rounded border bg-white"
              >
                <option value="PRIVATE_TO_CREATOR">Strictly Private to Creator / Assignee</option>
                <option value="VISIBLE_TO_MANAGERS_WITH_DISCLOSURE">Visible to Authorized Managers (Disclosed)</option>
              </select>
            </div>
          </div>

          <button type="submit" className="px-5 py-2 rounded-lg bg-accent text-white font-bold">
            Save Company Policies
          </button>
        </form>
      )}

      {tab === 'notifications' && (
        <form onSubmit={handleSaveNotifPrefs} className="bg-surface-container-lowest p-5 rounded-xl border space-y-4 text-xs">
          <h2 className="font-serif text-lg text-primary font-bold">Personal Goals & Notification Preferences</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Daily Task Goal</label>
              <input type="number" min={1} max={100} value={dailyGoal} onChange={e => setDailyGoal(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border" />
            </div>
            <div>
              <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Weekly Task Goal</label>
              <input type="number" min={1} max={500} value={weeklyGoal} onChange={e => setWeeklyGoal(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border" />
            </div>
            <label className="flex items-center gap-2 p-3 rounded-lg bg-surface-container-low cursor-pointer">
              <input type="checkbox" checked={vacationMode} onChange={e => setVacationMode(e.target.checked)} />
              <span>Vacation / Pause Streak Mode</span>
            </label>
          </div>
          {notifPrefs && (
            <div className="flex flex-wrap gap-4 pt-2 border-t">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={notifPrefs.inAppEnabled}
                  onChange={e => setNotifPrefs({ ...notifPrefs, inAppEnabled: e.target.checked })}
                />
                <span>In-App Notifications</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={notifPrefs.emailEnabled}
                  onChange={e => setNotifPrefs({ ...notifPrefs, emailEnabled: e.target.checked })}
                />
                <span>Email Delivery (Requires SMTP Provider)</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={notifPrefs.pushEnabled}
                  onChange={e => setNotifPrefs({ ...notifPrefs, pushEnabled: e.target.checked })}
                />
                <span>Web Push (Requires VAPID Credentials)</span>
              </label>
            </div>
          )}
          <button type="submit" className="px-5 py-2 rounded-lg bg-accent text-white font-bold">
            Save Preferences
          </button>
        </form>
      )}

      {tab === 'permissions' && canManageSettings && (
        <div className="bg-surface-container-lowest p-5 rounded-xl border space-y-3 text-xs">
          <h2 className="font-serif text-lg text-primary font-bold">Granular Task & Performance Role Matrix</h2>
          <p className="text-on-surface-variant">
            Enforced at database RLS level (`task_role_permissions`). Includes future roles (Project Manager, Reviewer, External Guest, Auditor).
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-container-low border-b text-[10px] uppercase font-bold">
                <tr>
                  <th className="p-2.5">Role</th>
                  <th className="p-2.5">View Org</th>
                  <th className="p-2.5">Create</th>
                  <th className="p-2.5">Assign</th>
                  <th className="p-2.5">Approve</th>
                  <th className="p-2.5">Objectives</th>
                  <th className="p-2.5">KPIs</th>
                  <th className="p-2.5">Export</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rolePerms.map(rp => (
                  <tr key={rp.id}>
                    <td className="p-2.5 font-bold text-primary capitalize">{rp.roleName.replace('_', ' ')}</td>
                    <td className="p-2.5">{rp.canViewCompanyTasks ? 'Yes' : 'No'}</td>
                    <td className="p-2.5">{rp.canCreateTasks ? 'Yes' : 'No'}</td>
                    <td className="p-2.5">{rp.canAssignTasks ? 'Yes' : 'No'}</td>
                    <td className="p-2.5">{rp.canApproveTasks ? 'Yes' : 'No'}</td>
                    <td className="p-2.5">{rp.canManageObjectives ? 'Yes' : 'No'}</td>
                    <td className="p-2.5">{rp.canManageKpis ? 'Yes' : 'No'}</td>
                    <td className="p-2.5">{rp.canExportData ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
                {rolePerms.length === 0 && (
                  <tr><td colSpan={8} className="p-4 text-center text-on-surface-variant">Default role matrix active (DB seed applied via Migration 26).</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'integrations' && canManageSettings && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {[
            { provider: 'google_calendar' as const, name: 'Google Calendar Sync', desc: 'ICS export works natively today; two-way OAuth sync requires Google OAuth client credentials.' },
            { provider: 'outlook_calendar' as const, name: 'Microsoft Outlook Calendar', desc: 'ICS export supported; Microsoft Graph sync requires Azure App credentials.' },
            { provider: 'email_to_task' as const, name: 'Email-to-Task Gateway', desc: 'Inbound webhook schema ready; requires MX/SMTP forwarding endpoint credentials.' },
            { provider: 'webhook' as const, name: 'Enterprise Outbound Webhooks', desc: 'Signed event payload dispatch requires destination webhook URL & Edge Function secret.' },
            { provider: 'ai_assist' as const, name: 'AI Task Breakdown & Clarification', desc: 'Deterministic NLP works offline; LLM breakdown requires server-side Gemini/AI API key.' },
          ].map(item => {
            const existing = integrations.find(i => i.provider === item.provider);
            return (
              <div key={item.provider} className="bg-surface-container-lowest p-4 rounded-xl border space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-serif text-base font-bold text-primary">{item.name}</span>
                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[10px] font-bold uppercase">
                    {existing?.status || 'Pending Credentials'}
                  </span>
                </div>
                <p className="text-on-surface-variant">{item.desc}</p>
                <button
                  type="button"
                  onClick={async () => {
                    if (!effectiveClientId) return;
                    await taskNotificationAnalyticsService.saveIntegration({
                      clientId: effectiveClientId,
                      provider: item.provider,
                      displayName: item.name,
                      status: 'configured_pending_credentials',
                      configMetadata: { acknowledgedBy: currentUser?.email },
                    });
                    setFeedback(`${item.name} configuration recorded (external credentials still required for live sync).`);
                  }}
                  className="px-3 py-1.5 rounded bg-surface-container-low border font-bold text-primary hover:bg-surface-container"
                >
                  Mark Integration Ready (Awaiting Credentials)
                </button>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'modules' && isSuperAdmin && (
        <div className="bg-surface-container-lowest p-5 rounded-xl border space-y-3 text-xs">
          <h2 className="font-serif text-lg text-primary font-bold">Per-Client Module Availability</h2>
          <p className="text-on-surface-variant">Control which client organizations have Module 02 (Task & Performance) enabled.</p>
          <div className="divide-y">
            {availableClients.map(c => {
              const enabled = isModuleEnabledForClient(c.id, 'task_performance');
              return (
                <div key={c.id} className="py-3 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-primary">{c.name}</div>
                    <div className="text-[10px] text-on-surface-variant">{c.code}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setClientModuleEnabled(c.id, 'task_performance', !enabled)}
                    className={`px-3 py-1.5 rounded-lg font-bold ${
                      enabled ? 'bg-success text-white' : 'bg-surface-container text-on-surface-variant'
                    }`}
                  >
                    {enabled ? 'Module 02 Enabled' : 'Disabled'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
