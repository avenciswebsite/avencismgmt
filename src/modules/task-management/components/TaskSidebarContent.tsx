import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Inbox,
  CalendarDays,
  CalendarRange,
  CheckSquare,
  ListChecks,
  FolderKanban,
  Target,
  BarChart2,
  ShieldCheck,
  Repeat,
  TrendingUp,
  Users,
  FileBarChart,
  History,
  Filter,
  Copy,
  Settings,
  Star,
  ChevronDown,
  ChevronRight,
  Plus,
  BellRing,
  ArrowLeftRight,
  X,
} from 'lucide-react';
import avencisSymbolDarkBg from '@/assets/avencis-symbol-darkbg.png';
import avencisWordmark from '@/assets/avencis-wordmark.png';
import { useAuth } from '../../../context/AuthContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { hasTaskCapability } from '../permissions/taskPermissions';

interface TaskSidebarContentProps {
  collapsed?: boolean;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
}

export const TaskSidebarContent: React.FC<TaskSidebarContentProps> = ({
  collapsed = false,
  isOpenMobile = false,
  onCloseMobile,
}) => {
  const { currentUser } = useAuth();
  const { resolvedCompanyName, openQuickAdd, switchModule, availableModules } = useModule();
  const { userPrefs } = useTaskData();
  const location = useLocation();
  const navigate = useNavigate();

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    workspace: true,
    work_management: true,
    management: true,
    organization: true,
    favorites: true,
  });

  const toggleSection = (key: string) =>
    setOpenSections(prev => ({ ...prev, [key]: !prev[key] }));

  const canViewReports = hasTaskCapability(currentUser, 'view_reports');
  const canApprove = hasTaskCapability(currentUser, 'approve_tasks');
  const canManageEsc = hasTaskCapability(currentUser, 'manage_escalations');

  const getNavClasses = (isActive: boolean) =>
    `group flex items-center space-x-3 px-3.5 py-2 rounded-lg text-xs transition-all select-none ${
      isActive
        ? 'bg-accent text-white font-bold shadow-md ring-1 ring-white/20'
        : 'text-white/80 hover:bg-white/10 hover:text-white font-medium'
    }`;

  const renderSectionHeader = (key: string, label: string) => (
    <button
      type="button"
      onClick={() => toggleSection(key)}
      className="w-full flex items-center justify-between px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-white/60 hover:text-white transition-colors"
    >
      <span>{label}</span>
      {openSections[key] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
    </button>
  );

  const favs = userPrefs?.favoriteItems || [];

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] lg:static ${
        collapsed ? 'lg:w-20' : 'lg:w-64'
      } bg-primary text-white flex flex-col shrink-0 border-r border-primary-active select-none transform transition-transform duration-300 ease-in-out ${
        isOpenMobile ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'
      }`}
    >
      {/* Brand Header */}
      <div className="p-4 border-b border-white/10">
        <div className="flex items-center justify-between">
          <NavLink
            to="/tasks/overview"
            onClick={onCloseMobile}
            className="flex items-center gap-3 group focus:outline-none"
          >
            <img
              src={avencisSymbolDarkBg}
              alt="Avencis Symbol"
              className="h-7 w-auto max-w-[36px] object-contain shrink-0"
            />
            <img
              src={avencisWordmark}
              alt="Avencis"
              className="h-[20px] w-auto max-w-[120px] object-contain brightness-0 invert shrink-0"
            />
          </NavLink>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 -mr-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        <div className="mt-2.5 px-0.5 flex items-center justify-between">
          <span className="text-[10px] font-mono tracking-widest uppercase text-white/75 font-semibold">
            Task & Performance
          </span>
          <span className="text-[10px] font-mono uppercase tracking-wider text-accent-light font-bold">
            MOD-02
          </span>
        </div>
      </div>

      {/* Active Company Scope & Quick Add */}
      <div className="p-3 mx-3 my-2 rounded-lg bg-white/10 border border-white/10 space-y-2">
        <div>
          <div className="text-[10px] uppercase font-bold tracking-wider text-accent-light">Company Context</div>
          <div className="font-bold text-xs text-white truncate mt-0.5">{resolvedCompanyName}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (onCloseMobile) onCloseMobile();
            openQuickAdd();
          }}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold shadow-sm transition-colors"
        >
          <Plus className="w-3.5 h-3.5 text-white" />
          <span className="text-white">Quick Add Task</span>
        </button>
      </div>

      {/* Collapsible Task Navigation */}
      <nav className="px-3 pb-3 space-y-0.5 flex-1 overflow-y-auto">
        {renderSectionHeader('workspace', 'Workspace')}
        {openSections.workspace && (
          <div className="space-y-0.5">
            <NavLink to="/tasks/overview" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span className="text-white">Overview</span>
            </NavLink>
            <NavLink to="/tasks/inbox" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <Inbox className="w-4 h-4 shrink-0" />
              <span className="text-white">Inbox</span>
            </NavLink>
            <NavLink to="/tasks/my-tasks" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <CheckSquare className="w-4 h-4 shrink-0" />
              <span className="text-white">My Tasks</span>
            </NavLink>
            <NavLink to="/tasks/today" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <CalendarDays className="w-4 h-4 shrink-0" />
              <span className="text-white">Today</span>
            </NavLink>
            <NavLink to="/tasks/upcoming" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <CalendarRange className="w-4 h-4 shrink-0" />
              <span className="text-white">Upcoming</span>
            </NavLink>
            <NavLink to="/tasks/overdue" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <BellRing className="w-4 h-4 shrink-0" />
              <span className="text-white">Overdue</span>
            </NavLink>
            <NavLink to="/tasks/completed" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <CheckSquare className="w-4 h-4 shrink-0" />
              <span className="text-white">Completed</span>
            </NavLink>
            <NavLink to="/tasks/all" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <ListChecks className="w-4 h-4 shrink-0" />
              <span className="text-white">All Tasks</span>
            </NavLink>
          </div>
        )}

        {renderSectionHeader('work_management', 'Work Management')}
        {openSections.work_management && (
          <div className="space-y-0.5">
            <NavLink to="/tasks/projects" onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <FolderKanban className="w-4 h-4 shrink-0" />
              <span className="text-white">Projects</span>
            </NavLink>
            <NavLink to="/tasks/objectives" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <Target className="w-4 h-4 shrink-0" />
              <span className="text-white">Objectives</span>
            </NavLink>
            <NavLink to="/tasks/kpis" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <BarChart2 className="w-4 h-4 shrink-0" />
              <span className="text-white">KPIs</span>
            </NavLink>
            {canApprove && (
              <NavLink to="/tasks/approvals" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span className="text-white">Approvals</span>
              </NavLink>
            )}
            {canManageEsc && (
              <NavLink to="/tasks/escalations" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
                <BellRing className="w-4 h-4 shrink-0" />
                <span className="text-white">Escalation Center</span>
              </NavLink>
            )}
            <NavLink to="/tasks/recurring" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <Repeat className="w-4 h-4 shrink-0" />
              <span className="text-white">Recurring To-Dos</span>
            </NavLink>
          </div>
        )}

        {canViewReports && (
          <>
            {renderSectionHeader('management', 'Management')}
            {openSections.management && (
              <div className="space-y-0.5">
                <NavLink to="/tasks/performance" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
                  <TrendingUp className="w-4 h-4 shrink-0" />
                  <span className="text-white">Company Performance</span>
                </NavLink>
                <NavLink to="/tasks/workload" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
                  <Users className="w-4 h-4 shrink-0" />
                  <span className="text-white">Employee Workload</span>
                </NavLink>
                <NavLink to="/tasks/reports" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
                  <FileBarChart className="w-4 h-4 shrink-0" />
                  <span className="text-white">Reports</span>
                </NavLink>
                <NavLink to="/tasks/activity" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
                  <History className="w-4 h-4 shrink-0" />
                  <span className="text-white">Activity</span>
                </NavLink>
              </div>
            )}
          </>
        )}

        {renderSectionHeader('organization', 'Organization')}
        {openSections.organization && (
          <div className="space-y-0.5">
            <NavLink to="/tasks/filters" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <Filter className="w-4 h-4 shrink-0" />
              <span className="text-white">Filters & Labels</span>
            </NavLink>
            <NavLink to="/tasks/templates" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <Copy className="w-4 h-4 shrink-0" />
              <span className="text-white">Templates</span>
            </NavLink>
            <NavLink to="/tasks/settings" end onClick={onCloseMobile} className={({ isActive }) => getNavClasses(isActive)}>
              <Settings className="w-4 h-4 shrink-0" />
              <span className="text-white">Settings</span>
            </NavLink>
          </div>
        )}

        {favs.length > 0 && (
          <>
            {renderSectionHeader('favorites', 'Favorites')}
            {openSections.favorites && (
              <div className="space-y-0.5">
                {favs.map(f => (
                  <button
                    key={`${f.type}-${f.id}`}
                    type="button"
                    onClick={() => {
                      if (onCloseMobile) onCloseMobile();
                      navigate(f.route);
                    }}
                    className={getNavClasses(location.pathname === f.route)}
                  >
                    <Star className="w-3.5 h-3.5 text-accent-light fill-current shrink-0" />
                    <span className="truncate text-white">{f.label}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </nav>

      {/* Module Switcher Footer (Switch to Workforce or MOM cleanly) */}
      <div className="p-3 border-t border-white/10 bg-white/5 space-y-2">
        {availableModules.some(m => m.id === 'mom') && (
          <button
            type="button"
            onClick={() => {
              if (onCloseMobile) onCloseMobile();
              switchModule('mom');
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
          >
            <span className="flex items-center space-x-2">
              <FileBarChart className="w-3.5 h-3.5 text-accent-light" />
              <span>Minutes of Meeting</span>
            </span>
            <span className="text-[10px] bg-primary-active px-1.5 py-0.5 rounded text-white/90 font-bold">
              MOD-03
            </span>
          </button>
        )}
        {availableModules.some(m => m.id === 'attendance_payroll') && (
          <button
            type="button"
            onClick={() => {
              if (onCloseMobile) onCloseMobile();
              switchModule('attendance_payroll');
            }}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
          >
            <span className="flex items-center space-x-2">
              <ArrowLeftRight className="w-3.5 h-3.5 text-accent-light" />
              <span>Workforce &amp; Payroll</span>
            </span>
            <span className="text-[10px] bg-primary-active px-1.5 py-0.5 rounded text-white/90 font-bold">
              MOD-01
            </span>
          </button>
        )}
      </div>
    </aside>
  );
};
