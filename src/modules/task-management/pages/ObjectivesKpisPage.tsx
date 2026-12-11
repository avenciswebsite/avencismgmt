import React, { useState, useEffect, useMemo } from 'react';
import {
  Target,
  BarChart2,
  Plus,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ArrowLeft,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useWorkspace } from '../../../context/WorkspaceContext';
import { useModule } from '../../../context/ModuleContext';
import { useTaskData } from '../context/TaskDataContext';
import { evaluateKpiAchievement, objectiveKpiService } from '../services';
import { hasTaskCapability } from '../permissions/taskPermissions';
import { CompanyKPI, CompanyKPIMeasurement, CompanyObjective, CompanyObjectiveReview } from '../types';

export const ObjectivesKpisPage: React.FC<{ initialTab?: 'objectives' | 'kpis' }> = ({
  initialTab = 'objectives',
}) => {
  const { currentUser } = useAuth();
  const { availableClients } = useWorkspace();
  const { taskCompanyScope, isAllCompaniesMode, resolvedCompanyName } = useModule();
  const { objectives, kpis, tasks, projects, departments, employees, refreshAll } = useTaskData();

  const [activeTab, setActiveTab] = useState<'objectives' | 'kpis'>(initialTab);
  const [selectedObjective, setSelectedObjective] = useState<CompanyObjective | null>(null);
  const [selectedKpi, setSelectedKpi] = useState<CompanyKPI | null>(null);
  const [measurements, setMeasurements] = useState<CompanyKPIMeasurement[]>([]);
  const [reviews, setReviews] = useState<CompanyObjectiveReview[]>([]);

  // Modals
  const [showObjModal, setShowObjModal] = useState(false);
  const [showKpiModal, setShowKpiModal] = useState(false);
  const [showMeasModal, setShowMeasModal] = useState(false);

  // Form states
  const [formClientId, setFormClientId] = useState('');
  const [objTitle, setObjTitle] = useState('');
  const [objDesc, setObjDesc] = useState('');
  const [objCategory, setObjCategory] = useState('Operational Excellence');
  const [objFreq, setObjFreq] = useState<CompanyObjective['reviewFrequency']>('monthly');
  const [objTargetDate, setObjTargetDate] = useState('');

  const [kpiName, setKpiName] = useState('');
  const [kpiObjId, setKpiObjId] = useState('');
  const [kpiUnit, setKpiUnit] = useState('%');
  const [kpiType, setKpiType] = useState<CompanyKPI['kpiType']>('increasing');
  const [kpiBaseline, setKpiBaseline] = useState('0');
  const [kpiTarget, setKpiTarget] = useState('95');
  const [kpiFreq, setKpiFreq] = useState<CompanyKPI['reportingFrequency']>('monthly');
  const [kpiDataSource, setKpiDataSource] = useState('Operational Evidence & Monthly Review');

  const [measValue, setMeasValue] = useState('');
  const [measDate, setMeasDate] = useState(new Date().toISOString().slice(0, 10));
  const [measNotes, setMeasNotes] = useState('');
  const [measEvidence, setMeasEvidence] = useState('');

  const [reviewSummary, setReviewSummary] = useState('');
  const [reviewActions, setReviewActions] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (selectedKpi) {
      objectiveKpiService.getKPIMeasurements(selectedKpi.id).then(res => setMeasurements(res.data || []));
    }
  }, [selectedKpi?.id]);

  useEffect(() => {
    if (selectedObjective) {
      objectiveKpiService.getObjectiveReviews(selectedObjective.id).then(res => setReviews(res.data || []));
    }
  }, [selectedObjective?.id]);

  const canManageObj = hasTaskCapability(currentUser, 'manage_objectives');
  const canManageKpi = hasTaskCapability(currentUser, 'manage_kpis');
  const canRecordMeas = hasTaskCapability(currentUser, 'record_kpi_measurements');
  const callerScope = currentUser
    ? { role: currentUser.role, clientId: currentUser.clientId || null, employeeId: currentUser.employeeId || null }
    : undefined;

  const kpiSummary = useMemo(() => {
    return {
      total: kpis.length,
      achieved: kpis.filter(k => k.reviewStatus === 'achieved').length,
      onTarget: kpis.filter(k => k.reviewStatus === 'on_target').length,
      belowTarget: kpis.filter(k => k.reviewStatus === 'below_target' || k.reviewStatus === 'at_risk').length,
      pending: kpis.filter(k => k.reviewStatus === 'pending_review').length,
    };
  }, [kpis]);

  const handleCreateObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetClient = formClientId || (!isAllCompaniesMode && taskCompanyScope !== 'ALL' ? taskCompanyScope : currentUser?.clientId || '');
    const res = await objectiveKpiService.createObjective(
      {
        clientId: targetClient,
        title: objTitle,
        description: objDesc,
        strategicCategory: objCategory,
        reviewFrequency: objFreq,
        targetDate: objTargetDate || null,
        createdBy: currentUser?.id,
      },
      callerScope
    );
    if (!res.success) {
      setFeedback(res.error?.message || 'Failed to create objective.');
      return;
    }
    setShowObjModal(false);
    setObjTitle('');
    setObjDesc('');
    await refreshAll();
  };

  const handleCreateKpi = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetClient = formClientId || (!isAllCompaniesMode && taskCompanyScope !== 'ALL' ? taskCompanyScope : currentUser?.clientId || '');
    const res = await objectiveKpiService.createKPI(
      {
        clientId: targetClient,
        objectiveId: kpiObjId || null,
        name: kpiName,
        unit: kpiUnit,
        kpiType,
        baselineValue: Number(kpiBaseline),
        targetValue: Number(kpiTarget),
        reportingFrequency: kpiFreq,
        dataSource: kpiDataSource,
        createdBy: currentUser?.id,
      },
      callerScope
    );
    if (!res.success) {
      setFeedback(res.error?.message || 'Failed to create KPI.');
      return;
    }
    setShowKpiModal(false);
    setKpiName('');
    await refreshAll();
  };

  const handleSubmitMeasurement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKpi || !currentUser) return;
    const res = await objectiveKpiService.recordKPIMeasurement(
      {
        kpiId: selectedKpi.id,
        measuredValue: Number(measValue),
        measurementDate: measDate,
        notes: measNotes,
        evidenceUrl: measEvidence || undefined,
        submittedByUserId: currentUser.id,
        submittedByName: currentUser.fullName,
      },
      callerScope
    );
    if (!res.success) {
      setFeedback(res.error?.message || 'Failed to record measurement.');
      return;
    }
    setShowMeasModal(false);
    setMeasValue('');
    setMeasNotes('');
    await refreshAll();
    const measRes = await objectiveKpiService.getKPIMeasurements(selectedKpi.id);
    setMeasurements(measRes.data || []);
  };

  // Dedicated KPI Detail View
  if (selectedKpi) {
    const evalRes = evaluateKpiAchievement(selectedKpi);
    const linkedTasks = tasks.filter(t => t.kpiId === selectedKpi.id && !t.isDeleted);
    const linkedProjects = projects.filter(p => p.kpiId === selectedKpi.id);

    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-container-high">
          <div>
            <button
              type="button"
              onClick={() => setSelectedKpi(null)}
              className="inline-flex items-center gap-1 text-xs font-bold text-secondary hover:text-primary mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to KPI Dashboard</span>
            </button>
            <h1 className="font-serif text-2xl text-primary font-bold">{selectedKpi.name}</h1>
            <p className="text-xs text-on-surface-variant">
              {selectedKpi.clientName} • Type: {selectedKpi.kpiType} • Frequency: {selectedKpi.reportingFrequency} • Formula: {evalRes.formulaText}
            </p>
          </div>
          {canRecordMeas && (
            <button
              type="button"
              onClick={() => {
                setMeasValue(String(selectedKpi.currentValue));
                setShowMeasModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>Record Measurement</span>
            </button>
          )}
        </div>

        {feedback && <div className="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{feedback}</div>}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          <div className="bg-surface-container-lowest p-4 rounded-xl border border-surface-container-high">
            <div className="text-[10px] font-bold uppercase text-on-surface-variant">Baseline</div>
            <div className="font-serif text-2xl font-bold text-primary mt-1">{selectedKpi.baselineValue} {selectedKpi.unit}</div>
          </div>
          <div className="bg-surface-container-lowest p-4 rounded-xl border border-surface-container-high">
            <div className="text-[10px] font-bold uppercase text-on-surface-variant">Latest Measurement</div>
            <div className="font-serif text-2xl font-bold text-accent mt-1">{selectedKpi.currentValue} {selectedKpi.unit}</div>
          </div>
          <div className="bg-surface-container-lowest p-4 rounded-xl border border-surface-container-high">
            <div className="text-[10px] font-bold uppercase text-on-surface-variant">Business Target</div>
            <div className="font-serif text-2xl font-bold text-success mt-1">{selectedKpi.targetValue} {selectedKpi.unit}</div>
          </div>
          <div className="bg-surface-container-lowest p-4 rounded-xl border border-surface-container-high">
            <div className="text-[10px] font-bold uppercase text-on-surface-variant">KPI Achievement</div>
            <div className="font-serif text-2xl font-bold text-primary mt-1">{evalRes.percent}%</div>
          </div>
        </div>

        {/* Trend Bar Chart & History */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high space-y-3">
            <h2 className="font-serif text-lg text-primary font-bold">Historical Measurement Trend</h2>
            {measurements.length === 0 ? (
              <p className="text-xs text-on-surface-variant">No measurements recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {measurements.map(m => (
                  <div key={m.id} className="p-2.5 rounded-lg bg-surface-container-low border border-surface-container-high text-xs flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-primary">{m.measurementDate}</span>
                      <span className="ml-2 font-bold text-accent">{m.measuredValue} {selectedKpi.unit}</span>
                      {m.notes && <p className="text-[11px] text-on-surface-variant mt-0.5">{m.notes}</p>}
                    </div>
                    <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-white border">
                      {m.reviewStatus}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high space-y-3">
            <h2 className="font-serif text-lg text-primary font-bold">Supporting Projects & Tasks</h2>
            <p className="text-[11px] text-on-surface-variant">
              Note: Completing supporting tasks tracks execution effort, while KPI achievement above reflects actual measured business results.
            </p>
            <div className="space-y-2 text-xs">
              <div className="font-bold text-primary">Linked Projects ({linkedProjects.length})</div>
              {linkedProjects.map(p => (
                <div key={p.id} className="p-2 rounded bg-surface-container-low">{p.name}</div>
              ))}
              <div className="font-bold text-primary pt-2">
                Linked Tasks ({linkedTasks.filter(t => t.statusKey === 'completed').length}/{linkedTasks.length} completed)
              </div>
              {linkedTasks.map(t => (
                <div key={t.id} className="p-2 rounded bg-surface-container-low flex justify-between">
                  <span>{t.taskRef}: {t.title}</span>
                  <span className="uppercase text-[10px] font-bold">{t.statusKey}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {showMeasModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary-dark/50 p-4">
            <form onSubmit={handleSubmitMeasurement} className="w-full max-w-md bg-white rounded-2xl shadow-elevated overflow-hidden">
              <div className="px-5 py-3.5 bg-primary text-white font-serif text-lg">Record KPI Measurement</div>
              <div className="p-5 space-y-3 text-xs">
                <div>
                  <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">
                    Measured Value ({selectedKpi.unit}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={measValue}
                    onChange={e => setMeasValue(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border"
                  />
                </div>
                <div>
                  <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Measurement Date *</label>
                  <input type="date" required value={measDate} onChange={e => setMeasDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border" />
                </div>
                <div>
                  <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Notes / Commentary</label>
                  <textarea rows={2} value={measNotes} onChange={e => setMeasNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border" />
                </div>
                <div>
                  <label className="block font-bold uppercase text-[10px] text-on-surface-variant mb-1">Evidence URL / Reference</label>
                  <input type="text" value={measEvidence} onChange={e => setMeasEvidence(e.target.value)} className="w-full px-3 py-2 rounded-lg border" />
                </div>
              </div>
              <div className="px-5 py-3 border-t flex justify-end gap-2">
                <button type="button" onClick={() => setShowMeasModal(false)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-accent text-white text-xs font-bold">Save Measurement</button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // Dedicated Objective Detail View
  if (selectedObjective) {
    const objKpis = kpis.filter(k => k.objectiveId === selectedObjective.id);
    const objProjects = projects.filter(p => p.objectiveId === selectedObjective.id);
    const objTasks = tasks.filter(t => t.objectiveId === selectedObjective.id && !t.isDeleted);

    return (
      <div className="space-y-5">
        <div className="pb-3 border-b border-surface-container-high">
          <button
            type="button"
            onClick={() => setSelectedObjective(null)}
            className="inline-flex items-center gap-1 text-xs font-bold text-secondary hover:text-primary mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Objectives</span>
          </button>
          <h1 className="font-serif text-2xl text-primary font-bold">{selectedObjective.title}</h1>
          <p className="text-xs text-on-surface-variant">
            {selectedObjective.clientName} • {selectedObjective.strategicCategory} • Progress: {selectedObjective.progressPercent}% ({selectedObjective.status})
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high space-y-3">
            <h2 className="font-serif text-lg text-primary font-bold">Linked KPIs ({objKpis.length})</h2>
            {objKpis.map(k => {
              const ev = evaluateKpiAchievement(k);
              return (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setSelectedKpi(k)}
                  className="w-full text-left p-3 rounded-xl bg-surface-container-low border border-surface-container-high hover:border-primary/40 flex justify-between items-center text-xs"
                >
                  <div>
                    <div className="font-bold text-primary">{k.name}</div>
                    <div className="text-on-surface-variant">{k.currentValue} / {k.targetValue} {k.unit}</div>
                  </div>
                  <span className="font-bold text-accent">{ev.percent}%</span>
                </button>
              );
            })}
            <div className="pt-2 text-xs text-on-surface-variant">
              Linked Projects: {objProjects.length} • Linked Tasks: {objTasks.length}
            </div>
          </div>

          <div className="bg-surface-container-lowest p-5 rounded-xl border border-surface-container-high space-y-3">
            <h2 className="font-serif text-lg text-primary font-bold">Objective Review History ({reviews.length})</h2>
            {canManageObj && (
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  if (!reviewSummary.trim() || !currentUser) return;
                  const res = await objectiveKpiService.createObjectiveReview({
                    clientId: selectedObjective.clientId,
                    objectiveId: selectedObjective.id,
                    reviewerUserId: currentUser.id,
                    reviewerName: currentUser.fullName,
                    statusSnapshot: selectedObjective.status,
                    progressSnapshot: selectedObjective.progressPercent,
                    summary: reviewSummary,
                    correctiveActions: reviewActions,
                  });
                  if (res.success && res.data) {
                    setReviews(prev => [res.data!, ...prev]);
                    setReviewSummary('');
                    setReviewActions('');
                  }
                }}
                className="space-y-2 p-3 rounded-xl bg-surface-container-low border"
              >
                <input
                  type="text"
                  required
                  value={reviewSummary}
                  onChange={e => setReviewSummary(e.target.value)}
                  placeholder="Review summary & assessment..."
                  className="w-full px-3 py-1.5 rounded-lg border bg-white text-xs"
                />
                <input
                  type="text"
                  value={reviewActions}
                  onChange={e => setReviewActions(e.target.value)}
                  placeholder="Corrective actions (optional)..."
                  className="w-full px-3 py-1.5 rounded-lg border bg-white text-xs"
                />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold">
                  Log Review
                </button>
              </form>
            )}
            <div className="space-y-2">
              {reviews.map(r => (
                <div key={r.id} className="p-3 rounded-lg bg-surface-container-low text-xs">
                  <div className="flex justify-between font-bold text-primary">
                    <span>{r.reviewDate} ({r.progressSnapshot}%)</span>
                    <span className="uppercase text-[10px]">{r.statusSnapshot}</span>
                  </div>
                  <p className="mt-1">{r.summary}</p>
                  {r.correctiveActions && <p className="text-[11px] text-accent mt-0.5">Action: {r.correctiveActions}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-surface-container-high">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-accent">{resolvedCompanyName}</span>
          <h1 className="font-serif text-2xl sm:text-3xl text-primary font-bold">
            Company Objectives & KPI Performance
          </h1>
          <p className="text-xs text-on-surface-variant">
            Strategic business outcomes measured via baseline-to-target KPI tracking, independent of raw task counts.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canManageObj && (
            <button
              type="button"
              onClick={() => {
                setFormClientId(!isAllCompaniesMode && taskCompanyScope !== 'ALL' ? taskCompanyScope : currentUser?.clientId || '');
                setShowObjModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>New Objective</span>
            </button>
          )}
          {canManageKpi && (
            <button
              type="button"
              onClick={() => {
                setFormClientId(!isAllCompaniesMode && taskCompanyScope !== 'ALL' ? taskCompanyScope : currentUser?.clientId || '');
                setShowKpiModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>New KPI</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total KPIs', val: kpiSummary.total, cls: 'text-primary' },
          { label: 'Achieved', val: kpiSummary.achieved, cls: 'text-success' },
          { label: 'On Target', val: kpiSummary.onTarget, cls: 'text-info' },
          { label: 'Below / At Risk', val: kpiSummary.belowTarget, cls: 'text-error' },
          { label: 'Awaiting Review', val: kpiSummary.pending, cls: 'text-warning' },
        ].map(c => (
          <div key={c.label} className="bg-surface-container-lowest p-3.5 rounded-xl border border-surface-container-high">
            <div className="text-[10px] font-bold uppercase text-on-surface-variant">{c.label}</div>
            <div className={`font-serif text-2xl font-bold mt-1 ${c.cls}`}>{c.val}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-surface-container-high pb-2 text-xs font-bold">
        <button
          type="button"
          onClick={() => setActiveTab('objectives')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg ${
            activeTab === 'objectives' ? 'bg-primary text-white' : 'bg-surface-container-low text-on-surface-variant'
          }`}
        >
          <Target className="w-4 h-4" />
          <span>Company Objectives ({objectives.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('kpis')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg ${
            activeTab === 'kpis' ? 'bg-primary text-white' : 'bg-surface-container-low text-on-surface-variant'
          }`}
        >
          <BarChart2 className="w-4 h-4" />
          <span>KPI Dashboard ({kpis.length})</span>
        </button>
      </div>

      {activeTab === 'objectives' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {objectives.map(obj => (
            <div
              key={obj.id}
              onClick={() => setSelectedObjective(obj)}
              className="bg-surface-container-lowest rounded-xl border border-surface-container-high p-5 shadow-card hover:border-primary/40 cursor-pointer space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase text-secondary">{obj.clientName} • {obj.strategicCategory}</span>
                  <h3 className="font-serif text-lg text-primary font-bold">{obj.title}</h3>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-surface-container text-[10px] font-bold uppercase">
                  {obj.status.replace('_', ' ')}
                </span>
              </div>
              <p className="text-xs text-on-surface-variant line-clamp-2">{obj.description || 'Strategic objective'}</p>
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-semibold">
                  <span>KPI-Driven Achievement</span>
                  <span className="text-primary font-bold">{obj.progressPercent}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                  <div className="h-full bg-accent rounded-full" style={{ width: `${obj.progressPercent}%` }} />
                </div>
              </div>
            </div>
          ))}
          {objectives.length === 0 && (
            <div className="col-span-full p-10 text-center bg-surface-container-lowest rounded-xl border text-xs text-on-surface-variant">
              No company objectives defined yet.
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {kpis.map(k => {
            const ev = evaluateKpiAchievement(k);
            return (
              <div
                key={k.id}
                onClick={() => setSelectedKpi(k)}
                className="bg-surface-container-lowest rounded-xl border border-surface-container-high p-5 shadow-card hover:border-primary/40 cursor-pointer space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-secondary">{k.clientName}</span>
                    <h3 className="font-serif text-base text-primary font-bold">{k.name}</h3>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      ev.reviewStatus === 'achieved' || ev.reviewStatus === 'on_target'
                        ? 'bg-emerald-50 text-emerald-700'
                        : ev.reviewStatus === 'pending_review'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {ev.reviewStatus.replace('_', ' ')}
                  </span>
                </div>
                <div className="flex items-baseline justify-between text-xs">
                  <span>Baseline: <strong>{k.baselineValue} {k.unit}</strong></span>
                  <span>Current: <strong className="text-accent">{k.currentValue} {k.unit}</strong></span>
                  <span>Target: <strong className="text-success">{k.targetValue} {k.unit}</strong></span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                  <div className="h-full bg-primary rounded-full" style={{ width: `${ev.percent}%` }} />
                </div>
              </div>
            );
          })}
          {kpis.length === 0 && (
            <div className="col-span-full p-10 text-center bg-surface-container-lowest rounded-xl border text-xs text-on-surface-variant">
              No KPIs defined yet.
            </div>
          )}
        </div>
      )}

      {/* Create Objective Modal */}
      {showObjModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary-dark/50 p-4">
          <form onSubmit={handleCreateObjective} className="w-full max-w-lg bg-white rounded-2xl shadow-elevated overflow-hidden">
            <div className="px-5 py-3.5 bg-primary text-white font-serif text-lg">Create Company Objective</div>
            <div className="p-5 space-y-3 text-xs">
              {currentUser?.role === 'super_admin' && (
                <select required value={formClientId} onChange={e => setFormClientId(e.target.value)} className="w-full px-3 py-2 rounded-lg border">
                  <option value="">Select Company *</option>
                  {availableClients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
              <input type="text" required placeholder="Objective Title *" value={objTitle} onChange={e => setObjTitle(e.target.value)} className="w-full px-3 py-2 rounded-lg border" />
              <textarea rows={2} placeholder="Description" value={objDesc} onChange={e => setObjDesc(e.target.value)} className="w-full px-3 py-2 rounded-lg border" />
              <div className="grid grid-cols-3 gap-2">
                <input type="text" value={objCategory} onChange={e => setObjCategory(e.target.value)} placeholder="Category" className="px-2.5 py-2 rounded-lg border" />
                <select value={objFreq} onChange={e => setObjFreq(e.target.value as any)} className="px-2.5 py-2 rounded-lg border">
                  <option value="weekly">Weekly Review</option>
                  <option value="monthly">Monthly Review</option>
                  <option value="quarterly">Quarterly Review</option>
                  <option value="annually">Annual Review</option>
                </select>
                <input type="date" value={objTargetDate} onChange={e => setObjTargetDate(e.target.value)} className="px-2.5 py-2 rounded-lg border" />
              </div>
            </div>
            <div className="px-5 py-3 border-t flex justify-end gap-2">
              <button type="button" onClick={() => setShowObjModal(false)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-accent text-white text-xs font-bold">Create Objective</button>
            </div>
          </form>
        </div>
      )}

      {/* Create KPI Modal */}
      {showKpiModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary-dark/50 p-4">
          <form onSubmit={handleCreateKpi} className="w-full max-w-lg bg-white rounded-2xl shadow-elevated overflow-hidden">
            <div className="px-5 py-3.5 bg-primary text-white font-serif text-lg">Create Measurable KPI</div>
            <div className="p-5 space-y-3 text-xs">
              {currentUser?.role === 'super_admin' && (
                <select required value={formClientId} onChange={e => setFormClientId(e.target.value)} className="w-full px-3 py-2 rounded-lg border">
                  <option value="">Select Company *</option>
                  {availableClients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
              <input type="text" required placeholder="KPI Name (e.g. Reduce rejection rate from 8% to 4%) *" value={kpiName} onChange={e => setKpiName(e.target.value)} className="w-full px-3 py-2 rounded-lg border" />
              <select value={kpiObjId} onChange={e => setKpiObjId(e.target.value)} className="w-full px-3 py-2 rounded-lg border">
                <option value="">Link to Objective (optional)</option>
                {objectives.filter(o => !formClientId || o.clientId === formClientId).map(o => (
                  <option key={o.id} value={o.id}>{o.title}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select value={kpiType} onChange={e => setKpiType(e.target.value as any)} className="px-2.5 py-2 rounded-lg border">
                  <option value="increasing">Increasing (Higher is better)</option>
                  <option value="decreasing">Decreasing (Lower is better)</option>
                  <option value="threshold">Threshold Band</option>
                  <option value="milestone">Milestone Count</option>
                </select>
                <input type="text" value={kpiUnit} onChange={e => setKpiUnit(e.target.value)} placeholder="Unit (%, ₹ lakh, hrs)" className="px-2.5 py-2 rounded-lg border" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] font-bold uppercase text-on-surface-variant">Baseline</label>
                  <input type="number" step="any" required value={kpiBaseline} onChange={e => setKpiBaseline(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border" />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-on-surface-variant">Target</label>
                  <input type="number" step="any" required value={kpiTarget} onChange={e => setKpiTarget(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border" />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-on-surface-variant">Frequency</label>
                  <select value={kpiFreq} onChange={e => setKpiFreq(e.target.value as any)} className="w-full px-2.5 py-1.5 rounded-lg border">
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="annually">Annually</option>
                  </select>
                </div>
              </div>
              <input type="text" value={kpiDataSource} onChange={e => setKpiDataSource(e.target.value)} placeholder="Data Source" className="w-full px-3 py-2 rounded-lg border" />
            </div>
            <div className="px-5 py-3 border-t flex justify-end gap-2">
              <button type="button" onClick={() => setShowKpiModal(false)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-accent text-white text-xs font-bold">Create KPI</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
