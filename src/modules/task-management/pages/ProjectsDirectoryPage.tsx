import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  FolderKanban,
  Plus,
  Copy,
  Archive,
  Star,
  Users,
  Flag,
  MessageSquare,
  Calendar,
  ArrowLeft,
  LayoutList,
  Kanban,
  Table,
  Send,
  GanttChartSquare,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { projectService, taskCollaborationService } from '../services';
import { hasTaskCapability } from '../permissions/taskPermissions';
import { TaskComment, TaskLayout, TaskProjectMember, TaskProjectMilestone, TaskSection } from '../types';
import { TaskListLayout } from '../layouts/TaskListLayout';
import { TaskKanbanLayout } from '../layouts/TaskKanbanLayout';
import { TaskCalendarLayout } from '../layouts/TaskCalendarLayout';
import { TaskTableLayout } from '../layouts/TaskTableLayout';
import { sanitizeAndFormatComment } from '../utils/sanitize';

export const ProjectsDirectoryPage: React.FC = () => {
  const { projectId } = useParams<{ projectId?: string }>();
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { taskCompanyScope, isAllCompaniesMode, openQuickAdd, resolvedCompanyName } = useModule();
  const {
    projects,
    tasks,
    objectives,
    kpis,
    employees,
    userPrefs,
    refreshAll,
    toggleFavorite,
  } = useTaskData();

  const canManageProjects = hasTaskCapability(currentUser, 'manage_projects');
  const callerScope = currentUser
    ? { role: currentUser.role, clientId: currentUser.clientId || null, employeeId: currentUser.employeeId || null }
    : undefined;

  // Directory filters & creation modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newClientId, setNewClientId] = useState('');
  const [newVisibility, setNewVisibility] = useState<'company_public' | 'restricted' | 'personal'>('company_public');
  const [newColor, setNewColor] = useState('#000a3f');
  const [newObjectiveId, setNewObjectiveId] = useState('');
  const [newKpiId, setNewKpiId] = useState('');
  const [newStart, setNewStart] = useState('');
  const [newTarget, setNewTarget] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Project Detail state
  const activeProject = useMemo(() => projects.find(p => p.id === projectId) || null, [projects, projectId]);
  const [detailTab, setDetailTab] = useState<'tasks' | 'timeline' | 'milestones' | 'members' | 'discussion'>('tasks');
  const [projLayout, setProjLayout] = useState<TaskLayout>('list');
  const [sections, setSections] = useState<TaskSection[]>([]);
  const [members, setMembers] = useState<TaskProjectMember[]>([]);
  const [milestones, setMilestones] = useState<TaskProjectMilestone[]>([]);
  const [projComments, setProjComments] = useState<TaskComment[]>([]);
  const [newSectionName, setNewSectionName] = useState('');
  const [newMsTitle, setNewMsTitle] = useState('');
  const [newMsDate, setNewMsDate] = useState('');
  const [newComment, setNewComment] = useState('');
  const [newMemberEmpId, setNewMemberEmpId] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<TaskProjectMember['projectRole']>('member');

  useEffect(() => {
    if (!activeProject) return;
    setProjLayout(activeProject.defaultLayout || 'list');
    Promise.all([
      projectService.getSections(activeProject.id),
      projectService.getProjectMembers(activeProject.id),
      projectService.getMilestones(activeProject.id),
      taskCollaborationService.getComments({ projectId: activeProject.id }),
    ]).then(([sRes, mRes, msRes, cRes]) => {
      setSections(sRes.data || []);
      setMembers(mRes.data || []);
      setMilestones(msRes.data || []);
      setProjComments(cRes.data || []);
    });
  }, [activeProject?.id]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const targetClient = newClientId || (!isAllCompaniesMode && taskCompanyScope !== 'ALL' ? taskCompanyScope : currentUser?.clientId || '');
    if (!targetClient) {
      setErrorMsg('Please select a destination organization.');
      return;
    }
    const res = await projectService.createProject(
      {
        clientId: targetClient,
        name: newName,
        description: newDesc,
        color: newColor,
        visibility: newVisibility,
        objectiveId: newObjectiveId || null,
        kpiId: newKpiId || null,
        startDate: newStart || null,
        targetDate: newTarget || null,
        createdBy: currentUser?.id,
      },
      callerScope
    );
    if (!res.success) {
      setErrorMsg(res.error?.message || 'Failed to create project.');
      return;
    }
    setShowCreateModal(false);
    setNewName('');
    setNewDesc('');
    await refreshAll();
    if (res.data) navigate(`/tasks/projects/${res.data.id}`);
  };

  // Render Project Detail View
  if (activeProject) {
    const projectTasks = tasks
      .filter(t => t.projectId === activeProject.id && !t.isDeleted)
      .map(t => ({
        ...t,
        sectionName: sections.find(s => s.id === t.sectionId)?.name,
      }));
    const completedCount = projectTasks.filter(t => t.statusKey === 'completed').length;
    const progressPct = projectTasks.length > 0 ? Math.round((completedCount / projectTasks.length) * 100) : 0;
    const isFav = userPrefs?.favoriteItems.some(f => f.type === 'project' && f.id === activeProject.id);

    return (
      <div className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-surface-container-high">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => navigate('/tasks/projects')}
              className="inline-flex items-center gap-1 text-xs font-bold text-secondary hover:text-primary"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Projects</span>
            </button>
            <div className="flex items-center gap-2.5">
              <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: activeProject.color }} />
              <h1 className="font-serif text-2xl sm:text-3xl text-primary font-bold">{activeProject.name}</h1>
              <button
                type="button"
                onClick={() =>
                  toggleFavorite({
                    type: 'project',
                    id: activeProject.id,
                    label: activeProject.name,
                    route: `/tasks/projects/${activeProject.id}`,
                  })
                }
                className={`p-1 rounded ${isFav ? 'text-accent' : 'text-on-surface-variant hover:text-accent'}`}
                title="Favorite project"
              >
                <Star className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
              </button>
            </div>
            <p className="text-xs text-on-surface-variant">
              {activeProject.clientName} • {activeProject.visibility.replace('_', ' ')} • {completedCount}/{projectTasks.length} tasks completed ({progressPct}%)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageProjects && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    if (!currentUser) return;
                    const dupRes = await projectService.duplicateProject(
                      activeProject.id,
                      {
                        newName: `${activeProject.name} (Copy)`,
                        includeTasks: true,
                        includeDates: true,
                        includeMembers: false,
                      },
                      { userId: currentUser.id, name: currentUser.fullName },
                      callerScope
                    );
                    if (dupRes.success && dupRes.data) {
                      await refreshAll();
                      navigate(`/tasks/projects/${dupRes.data.id}`);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container-low border border-surface-container-high text-xs font-semibold text-primary"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await projectService.updateProject(
                      activeProject.id,
                      { isArchived: !activeProject.isArchived },
                      callerScope
                    );
                    await refreshAll();
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container-low border border-surface-container-high text-xs font-semibold text-primary"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>{activeProject.isArchived ? 'Restore' : 'Archive'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => openQuickAdd({ clientId: activeProject.clientId, projectId: activeProject.id })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>Add Project Task</span>
            </button>
          </div>
        </div>

        {/* Detail Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-container-high pb-2">
          <div className="flex flex-wrap gap-2 text-xs font-bold">
            {(
              [
                { id: 'tasks', label: 'Tasks', Icon: LayoutList },
                { id: 'timeline', label: 'Timeline', Icon: GanttChartSquare },
                { id: 'milestones', label: `Milestones (${milestones.length})`, Icon: Flag },
                { id: 'members', label: `Members (${members.length})`, Icon: Users },
                { id: 'discussion', label: `Comments (${projComments.length})`, Icon: MessageSquare },
              ] as const
            ).map(t => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDetailTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${
                  detailTab === t.id ? 'bg-primary text-white' : 'bg-surface-container-low text-on-surface-variant hover:text-primary'
                }`}
              >
                <t.Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          {detailTab === 'tasks' && (
            <div className="flex rounded-lg bg-surface-container-low border border-surface-container-high p-0.5 text-xs font-bold">
              {(['list', 'board', 'calendar', 'table'] as TaskLayout[]).map(l => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setProjLayout(l)}
                  className={`px-2.5 py-1 rounded-md capitalize ${
                    projLayout === l ? 'bg-primary text-white' : 'text-on-surface-variant'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>

        {detailTab === 'tasks' && (
          <div className="space-y-4">
            {canManageProjects && (
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  if (!newSectionName.trim()) return;
                  const sRes = await projectService.createSection(activeProject.clientId, activeProject.id, newSectionName);
                  if (sRes.success && sRes.data) {
                    setSections(prev => [...prev, sRes.data!]);
                    setNewSectionName('');
                  }
                }}
                className="flex gap-2 max-w-md"
              >
                <input
                  type="text"
                  value={newSectionName}
                  onChange={e => setNewSectionName(e.target.value)}
                  placeholder="New project section name..."
                  className="flex-1 px-3 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold">
                  Add Section
                </button>
              </form>
            )}

            {projLayout === 'list' && <TaskListLayout tasks={projectTasks} groupBy="section" />}
            {projLayout === 'board' && <TaskKanbanLayout tasks={projectTasks} groupBy="section" projectId={activeProject.id} />}
            {projLayout === 'calendar' && <TaskCalendarLayout tasks={projectTasks} />}
            {projLayout === 'table' && <TaskTableLayout tasks={projectTasks} />}
          </div>
        )}

        {detailTab === 'timeline' && (
          <div className="bg-surface-container-lowest rounded-xl border border-surface-container-high p-5 space-y-3">
            <h2 className="font-serif text-lg text-primary font-bold">Project Schedule & Milestone Timeline</h2>
            {projectTasks.length === 0 && milestones.length === 0 ? (
              <p className="text-xs text-on-surface-variant">Add scheduled tasks or milestones to populate the timeline.</p>
            ) : (
              <div className="space-y-2">
                {projectTasks.map(t => (
                  <div key={t.id} className="grid grid-cols-12 items-center gap-2 text-xs p-2 rounded-lg bg-surface-container-low">
                    <div className="col-span-4 font-semibold text-primary truncate">{t.taskRef}: {t.title}</div>
                    <div className="col-span-3 text-[11px] text-on-surface-variant">
                      {t.startDate || t.scheduledDate || 'Unscheduled'} → {t.hardDeadline ? t.hardDeadline.slice(0, 10) : t.scheduledDate || '—'}
                    </div>
                    <div className="col-span-5">
                      <div className="w-full h-2.5 rounded-full bg-surface-container overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${t.statusKey === 'completed' ? 100 : Math.max(15, t.completionPercent)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {detailTab === 'milestones' && (
          <div className="bg-surface-container-lowest rounded-xl border border-surface-container-high p-5 space-y-4">
            {canManageProjects && (
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  if (!newMsTitle.trim() || !newMsDate) return;
                  const res = await projectService.createMilestone({
                    clientId: activeProject.clientId,
                    projectId: activeProject.id,
                    title: newMsTitle,
                    targetDate: newMsDate,
                  });
                  if (res.success && res.data) {
                    setMilestones(prev => [...prev, res.data!]);
                    setNewMsTitle('');
                    setNewMsDate('');
                  }
                }}
                className="flex flex-wrap gap-2"
              >
                <input
                  type="text"
                  required
                  value={newMsTitle}
                  onChange={e => setNewMsTitle(e.target.value)}
                  placeholder="Milestone title..."
                  className="flex-1 px-3 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                />
                <input
                  type="date"
                  required
                  value={newMsDate}
                  onChange={e => setNewMsDate(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                />
                <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-primary text-white text-xs font-bold">
                  Add Milestone
                </button>
              </form>
            )}
            <div className="space-y-2">
              {milestones.map(m => (
                <div key={m.id} className="flex items-center justify-between p-3 rounded-xl bg-surface-container-low border border-surface-container-high text-xs">
                  <span className="font-bold text-primary">{m.title}</span>
                  <span className="font-mono text-on-surface-variant">{m.targetDate} • {m.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {detailTab === 'members' && (
          <div className="bg-surface-container-lowest rounded-xl border border-surface-container-high p-5 space-y-4">
            {canManageProjects && (
              <div className="flex flex-wrap gap-2">
                <select
                  value={newMemberEmpId}
                  onChange={e => setNewMemberEmpId(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                >
                  <option value="">Select Employee...</option>
                  {employees
                    .filter(e => e.client_id === activeProject.clientId)
                    .map(e => (
                      <option key={e.id} value={e.id}>
                        {e.first_name} {e.last_name} ({e.designation})
                      </option>
                    ))}
                </select>
                <select
                  value={newMemberRole}
                  onChange={e => setNewMemberRole(e.target.value as any)}
                  className="px-3 py-1.5 rounded-lg border border-outline-variant/50 bg-white text-xs"
                >
                  <option value="member">Member</option>
                  <option value="project_manager">Project Manager</option>
                  <option value="reviewer">Reviewer</option>
                  <option value="auditor">Read-Only Auditor</option>
                  <option value="external_guest">External Guest</option>
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    const emp = employees.find(e => e.id === newMemberEmpId);
                    if (!emp) return;
                    const res = await projectService.addProjectMember({
                      clientId: activeProject.clientId,
                      projectId: activeProject.id,
                      userId: emp.id,
                      employeeId: emp.id,
                      fullName: `${emp.first_name} ${emp.last_name}`,
                      projectRole: newMemberRole,
                    });
                    if (res.success && res.data) {
                      setMembers(prev => [...prev.filter(m => m.userId !== res.data!.userId), res.data!]);
                      setNewMemberEmpId('');
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-primary text-white text-xs font-bold"
                >
                  Add Member
                </button>
              </div>
            )}
            <div className="space-y-2">
              {members.map(m => (
                <div key={m.id} className="flex items-center justify-between p-3 rounded-xl bg-surface-container-low text-xs">
                  <span className="font-bold text-primary">{m.fullName || m.userId}</span>
                  <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-bold uppercase text-[10px]">
                    {m.projectRole.replace('_', ' ')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {detailTab === 'discussion' && (
          <div className="bg-surface-container-lowest rounded-xl border border-surface-container-high p-5 space-y-4">
            <div className="space-y-2.5">
              {projComments.map(c => (
                <div key={c.id} className="p-3 rounded-xl bg-surface-container-low border border-surface-container-high text-xs">
                  <div className="flex justify-between text-[11px] font-bold text-primary">
                    <span>{c.authorName || 'Member'}</span>
                    <span className="font-normal text-on-surface-variant">{new Date(c.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="mt-1" dangerouslySetInnerHTML={{ __html: sanitizeAndFormatComment(c.body) }} />
                </div>
              ))}
            </div>
            <form
              onSubmit={async e => {
                e.preventDefault();
                if (!newComment.trim() || !currentUser) return;
                const res = await taskCollaborationService.addComment({
                  clientId: activeProject.clientId,
                  projectId: activeProject.id,
                  authorUserId: currentUser.id,
                  authorName: currentUser.fullName,
                  body: newComment,
                });
                if (res.success && res.data) {
                  setProjComments(prev => [...prev, res.data!]);
                  setNewComment('');
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newComment}
                onChange={e => setNewComment(e.target.value)}
                placeholder="Post project update..."
                className="flex-1 px-3 py-2 rounded-lg border border-outline-variant/50 bg-white text-xs"
              />
              <button type="submit" className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-accent text-white text-xs font-bold">
                <Send className="w-3.5 h-3.5" />
                <span>Post</span>
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  // Render Projects Directory
  const displayedProjects = projects.filter(p => (showArchived ? true : !p.isArchived));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-container-high">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-accent">{resolvedCompanyName}</span>
          <h1 className="font-serif text-2xl sm:text-3xl text-primary font-bold">Projects Directory</h1>
          <p className="text-xs text-on-surface-variant">
            Tenant-isolated projects, initiatives, sections, milestones, and restricted/company-public workspaces.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowArchived(v => !v)}
            className="px-3 py-2 rounded-lg bg-surface-container-low border border-surface-container-high text-xs font-semibold text-primary"
          >
            {showArchived ? 'Hide Archived' : 'Show Archived'}
          </button>
          {canManageProjects && (
            <button
              type="button"
              onClick={() => {
                setNewClientId(
                  !isAllCompaniesMode && taskCompanyScope !== 'ALL' ? taskCompanyScope : currentUser?.clientId || ''
                );
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>New Project</span>
            </button>
          )}
        </div>
      </div>

      {displayedProjects.length === 0 ? (
        <div className="bg-surface-container-lowest rounded-2xl border border-surface-container-high p-10 text-center space-y-2">
          <FolderKanban className="w-10 h-10 text-primary/30 mx-auto" />
          <p className="font-serif text-base text-primary">No projects found</p>
          <p className="text-xs text-on-surface-variant">Create a company project or initiative to group related tasks and milestones.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {displayedProjects.map(p => {
            const pTasks = tasks.filter(t => t.projectId === p.id && !t.isDeleted);
            const done = pTasks.filter(t => t.statusKey === 'completed').length;
            const pct = pTasks.length > 0 ? Math.round((done / pTasks.length) * 100) : 0;
            return (
              <div
                key={p.id}
                onClick={() => navigate(`/tasks/projects/${p.id}`)}
                className="bg-surface-container-lowest rounded-xl border border-surface-container-high p-5 shadow-card hover:border-primary/40 cursor-pointer space-y-3 transition-all"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                    <h3 className="font-serif text-lg text-primary font-bold truncate">{p.name}</h3>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-surface-container text-[10px] font-bold uppercase text-on-surface-variant">
                    {p.visibility === 'company_public' ? 'Company' : p.visibility}
                  </span>
                </div>
                <p className="text-xs text-on-surface-variant line-clamp-2">{p.description || 'No description'}</p>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold">
                    <span className="text-primary">{p.clientName}</span>
                    <span>{done}/{pTasks.length} tasks ({pct}%)</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-surface-container overflow-hidden">
                    <div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary-dark/50 p-4">
          <form
            onSubmit={handleCreateProject}
            className="w-full max-w-lg bg-surface-container-lowest rounded-2xl border border-surface-container-high shadow-elevated overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-primary text-white font-serif text-lg">Create Project</div>
            <div className="p-5 space-y-3 text-xs">
              {errorMsg && <div className="p-2.5 rounded bg-red-50 text-red-700 font-semibold">{errorMsg}</div>}
              {currentUser?.role === 'super_admin' && (
                <div>
                  <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Company *</label>
                  <select
                    required
                    value={newClientId}
                    onChange={e => setNewClientId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant/50 bg-white"
                  >
                    <option value="">-- Select Company --</option>
                    {availableClients.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Project Name *</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant/50 bg-white"
                />
              </div>
              <div>
                <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Description</label>
                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={e => setNewDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-outline-variant/50 bg-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Visibility</label>
                  <select
                    value={newVisibility}
                    onChange={e => setNewVisibility(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-lg border border-outline-variant/50 bg-white"
                  >
                    <option value="company_public">Company Public (Tenant Only)</option>
                    <option value="restricted">Restricted Members</option>
                    <option value="personal">Personal</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Color</label>
                  <input type="color" value={newColor} onChange={e => setNewColor(e.target.value)} className="w-full h-9 rounded border" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="date" value={newStart} onChange={e => setNewStart(e.target.value)} className="px-3 py-2 rounded-lg border border-outline-variant/50 bg-white" />
                <input type="date" value={newTarget} onChange={e => setNewTarget(e.target.value)} className="px-3 py-2 rounded-lg border border-outline-variant/50 bg-white" />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-surface-container-high flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2 rounded-lg border text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-accent text-white text-xs font-bold">
                Create Project
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
