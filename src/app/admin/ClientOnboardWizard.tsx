import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useModule } from '../../context/ModuleContext';
import { CONFIGURABLE_MODULES } from '../../modules/moduleRegistry';
import { ClientModuleConfig } from '../../types';
import { policyService, formatErrorMessage } from '../../services';
import { 
  Building2, 
  FileCheck2, 
  MapPin, 
  Sliders, 
  Users, 
  CheckCircle2, 
  ArrowRight, 
  ArrowLeft, 
  Save, 
  AlertTriangle,
  Sparkles,
  Loader2,
  Layers,
  Plus,
  Trash2,
  RotateCcw,
  Tag
} from 'lucide-react';

interface DepartmentDraft {
  name: string;
  code: string;
}

const DEFAULT_DEPARTMENTS: DepartmentDraft[] = [
  { name: 'Operations', code: 'OPS' },
  { name: 'Human Resources', code: 'HR' },
  { name: 'Engineering & IT', code: 'ENG' },
  { name: 'Finance & Accounts', code: 'FIN' },
  { name: 'Sales & Marketing', code: 'SALES' },
  { name: 'General Administration', code: 'ADMIN' },
];

export const ClientOnboardWizard: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { switchClient, refreshWorkspace } = useWorkspace();
  const { updateClientModuleConfig } = useModule();

  const [step, setStep] = useState(1);
  const totalSteps = 6;
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Step 1: Organisation Profile & Module Availability
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [industry, setIndustry] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [moduleConfig, setModuleConfig] = useState<ClientModuleConfig>({
    attendance_workforce: true,
    payroll: true,
    task_management: true,
    mom: true,
  });

  const handleToggleModule = (modId: keyof ClientModuleConfig) => {
    setModuleConfig(prev => {
      const next = { ...prev, [modId]: !prev[modId] };
      if (modId === 'attendance_workforce' && !next.attendance_workforce) {
        next.payroll = false;
      }
      if (modId === 'payroll' && next.payroll) {
        next.attendance_workforce = true;
      }
      return next;
    });
  };

  // Step 2: Legal & Payroll Entity
  const [legalName, setLegalName] = useState('');
  const [pan, setPan] = useState('');
  const [gstin, setGstin] = useState('');
  const [pfCode, setPfCode] = useState('');
  const [esicCode, setEsicCode] = useState('');
  const [address, setAddress] = useState('');

  // Step 3: Primary Work Location
  const [locationName, setLocationName] = useState('');
  const [locationAddress, setLocationAddress] = useState('');
  const [latitude, setLatitude] = useState('18.5204');
  const [longitude, setLongitude] = useState('73.8567');
  const [radiusMeters, setRadiusMeters] = useState('200');

  // Step 4: Operational Departments & Cost Centers
  const [departmentsList, setDepartmentsList] = useState<DepartmentDraft[]>(DEFAULT_DEPARTMENTS);
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptCode, setNewDeptCode] = useState('');
  const [deptFormError, setDeptFormError] = useState('');

  // Step 5: Initial Policy Configuration (The 20 Domains)
  const [salaryDivisor, setSalaryDivisor] = useState<'26' | '30' | 'calendar_days'>('30');
  const [overtimeMethod, setOvertimeMethod] = useState<'multiplier' | 'flat_rate' | 'comp_off' | 'disabled'>('multiplier');
  const [overtimeRate, setOvertimeRate] = useState('1.5');
  const [lateGraceMinutes, setLateGraceMinutes] = useState('15');
  const [monthlyLeave, setMonthlyLeave] = useState('2.0');
  const [pfEnabled, setPfEnabled] = useState(true);
  const [esicEnabled, setEsicEnabled] = useState(true);
  const [ptEnabled, setPtEnabled] = useState(true);

  // Status
  const [savedClientId, setSavedClientId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const handleAddDepartment = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmedName = newDeptName.trim();
    if (!trimmedName) {
      setDeptFormError('Department name is required.');
      return;
    }
    const codeToUse = newDeptCode.trim()
      ? newDeptCode.trim().toUpperCase()
      : trimmedName.substring(0, 4).toUpperCase();

    if (departmentsList.some(d => d.code.toUpperCase() === codeToUse)) {
      setDeptFormError(`Department code "${codeToUse}" is already in the list.`);
      return;
    }

    setDepartmentsList([...departmentsList, { name: trimmedName, code: codeToUse }]);
    setNewDeptName('');
    setNewDeptCode('');
    setDeptFormError('');
  };

  const handleRemoveDepartment = (codeToRemove: string) => {
    setDepartmentsList(departmentsList.filter(d => d.code !== codeToRemove));
  };

  const handleResetDepartments = () => {
    setDepartmentsList(DEFAULT_DEPARTMENTS);
    setDeptFormError('');
  };

  const handleCreateClient = async (activateNow = false) => {
    if (!name.trim() || !code.trim()) {
      setErrorMsg('Client Organisation Name and Unique Code are mandatory.');
      return;
    }

    if (currentUser?.role && currentUser.role !== 'super_admin') {
      setErrorMsg('Access Denied: Only Super Admins have permission to onboard new client organisations.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');

    try {
      // 1. Create Client via policyService
      const isConsultancyOnly = !moduleConfig.attendance_workforce && !moduleConfig.payroll;
      const clientRes = await policyService.createClient({
        name: name.trim(),
        code: code.toUpperCase().trim(),
        industry: industry.trim() || 'Enterprise Client',
        status: activateNow ? 'active' : 'onboarding',
        contact_person: contactPerson.trim() || 'Operations Contact',
        contact_email: contactEmail.trim() || 'admin@client.com',
        contact_phone: contactPhone.trim() || '+91 98000 00000',
        ...( { is_consultancy: isConsultancyOnly } as any ),
      });

      if (!clientRes.success || !clientRes.data) {
        setErrorMsg(clientRes.error ? formatErrorMessage(clientRes.error) : 'Failed to register client organization.');
        setIsSubmitting(false);
        return;
      }

      const createdClientId = clientRes.data.id;

      // Persist selected client-wise modules
      await updateClientModuleConfig(
        createdClientId,
        moduleConfig,
        'Configured during client onboarding'
      );

      // 2. Add Legal Entity if provided
      if (legalName.trim()) {
        const leRes = await policyService.createLegalEntity({
          client_id: createdClientId,
          legal_name: legalName.trim(),
          registration_type: 'PRIVATE_LIMITED',
          pan: (pan.trim() || 'AABCC1234D').toUpperCase(),
          gstin: gstin.trim() || undefined,
          pf_establishment_code: pfCode.trim() || undefined,
          esic_registration_code: esicCode.trim() || undefined,
          registered_address: address.trim() || 'Corporate Registered Office',
          is_primary: true,
        });

        if (!leRes.success) {
          console.warn('[Avencis WFM] Legal entity registration warning:', leRes.error);
        }
      }

      // 3. Add Location if provided
      if (locationName.trim()) {
        const locRes = await policyService.createWorkLocation({
          client_id: createdClientId,
          name: locationName.trim(),
          address: locationAddress.trim() || 'Operational Work Site',
          state: 'Maharashtra',
          latitude: parseFloat(latitude) || 18.5204,
          longitude: parseFloat(longitude) || 73.8567,
          radius_meters: parseInt(radiusMeters) || 200,
        });

        if (!locRes.success) {
          console.warn('[Avencis WFM] Work location registration warning:', locRes.error);
        }
      }

      // 4. Add Departments
      const deptsToCreate = departmentsList.length > 0 ? departmentsList : DEFAULT_DEPARTMENTS;
      if (deptsToCreate.length > 0) {
        const deptRes = await policyService.createDepartmentsBatch(
          deptsToCreate.map(d => ({
            client_id: createdClientId,
            name: d.name.trim(),
            code: d.code.toUpperCase().trim(),
          }))
        );

        if (!deptRes.success) {
          console.warn('[Avencis WFM] Department batch registration warning:', deptRes.error);
        }
      }

      // 5. Save Policy Configuration (only required when Attendance or Payroll is enabled)
      if (moduleConfig.attendance_workforce || moduleConfig.payroll) {
        await policyService.updateClientPolicy(createdClientId, {
          is_configured: true,
          salary_divisor: salaryDivisor,
          overtime_method: overtimeMethod,
          overtime_rate: parseFloat(overtimeRate) || 1.5,
          late_grace_minutes: parseInt(lateGraceMinutes) || 15,
          monthly_paid_leave_accrual: parseFloat(monthlyLeave) || 2.0,
          pf_enabled: pfEnabled,
          esic_enabled: esicEnabled,
          pt_enabled: ptEnabled,
        });
      }

      setSavedClientId(createdClientId);
      refreshWorkspace();
      await switchClient(createdClientId);
      setIsSubmitting(false);
      setStep(6); // Completion Screen
    } catch (err: any) {
      setErrorMsg(err.message || 'An unexpected error occurred during client onboarding.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between pb-4 border-b border-surface-container-high">
        <div>
          <button
            onClick={() => navigate('/admin')}
            className="text-xs font-bold text-accent hover:text-accent-hover flex items-center space-x-1 mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Cancel and Return to Master Admin</span>
          </button>
          <h1 className="text-2xl font-serif font-bold text-primary">Client Organisation Onboarding</h1>
          <p className="text-xs text-on-surface-variant">
            Guided 14-point structured onboarding wizard for new client enterprises.
          </p>
        </div>

        <div className="text-right">
          <span className="text-xs font-bold text-primary">Step {step} of {totalSteps}</span>
          <div className="w-32 bg-surface-container-high h-2 rounded-full overflow-hidden mt-1">
            <div 
              className="bg-accent h-full transition-all duration-300"
              style={{ width: `${(step / totalSteps) * 100}%` }}
            ></div>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 bg-error/10 border border-error/20 rounded-lg text-xs font-semibold text-error flex items-center space-x-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Step 1: Organisation Details */}
      {step === 1 && (
        <div className="bg-surface-container-lowest p-6 rounded-xl border border-surface-container-high shadow-card space-y-4">
          <div className="flex items-center space-x-2 pb-2 border-b border-surface-container-high">
            <Building2 className="w-5 h-5 text-accent" />
            <h2 className="text-base font-serif font-bold text-primary">1. Client Organisation Profile</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="font-bold text-on-surface block mb-1">Client Legal / Trading Name *</label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Acme Corporation"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">Unique Client Identifier Code *</label>
              <input
                type="text"
                value={code}
                onChange={e => setCode(e.target.value)}
                placeholder="e.g. ACME or CORP"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs uppercase"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">Industry Sector</label>
              <input
                type="text"
                value={industry}
                onChange={e => setIndustry(e.target.value)}
                placeholder="e.g. Logistics & Fleet, Retail, IT Services"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">Primary Operational Contact</label>
              <input
                type="text"
                value={contactPerson}
                onChange={e => setContactPerson(e.target.value)}
                placeholder="e.g. Suresh Patil"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">Contact Email Address</label>
              <input
                type="email"
                value={contactEmail}
                onChange={e => setContactEmail(e.target.value)}
                placeholder="admin@client.com"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">Contact Phone Number</label>
              <input
                type="tel"
                value={contactPhone}
                onChange={e => setContactPhone(e.target.value)}
                placeholder="+91 98000 00000"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            {/* Client-Wise Service Modules Configuration */}
            <div className="sm:col-span-2 pt-2 border-t border-surface-container-high space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-primary text-xs block">Enabled Service Modules for This Client</span>
                  <span className="text-[11px] text-on-surface-variant">
                    Consultancy-only clients can disable Attendance &amp; Payroll and activate right away without statutory setup.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setModuleConfig({
                      attendance_workforce: false,
                      payroll: false,
                      task_management: false,
                      mom: false,
                    })
                  }
                  className="px-2.5 py-1 rounded border border-outline-variant/40 bg-surface-container-low hover:bg-surface-container text-[11px] font-semibold text-primary"
                >
                  Preset: Consultancy Context Only
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {CONFIGURABLE_MODULES.map(mod => {
                  const enabled = moduleConfig[mod.id];
                  const depBlocked = mod.id === 'payroll' && !moduleConfig.attendance_workforce;
                  return (
                    <label
                      key={mod.id}
                      className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                        enabled
                          ? 'bg-primary/5 border-primary/40'
                          : 'bg-surface-container-low border-surface-container-high opacity-80'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => handleToggleModule(mod.id)}
                        className="mt-0.5 accent-primary"
                      />
                      <div className="space-y-0.5">
                        <div className="font-bold text-primary text-xs flex items-center gap-1.5">
                          <span>{mod.name}</span>
                          <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-surface-container text-on-surface-variant">
                            {enabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </div>
                        <p className="text-[11px] text-on-surface-variant leading-snug">{mod.description}</p>
                        {depBlocked && (
                          <p className="text-[10px] text-amber-700 font-semibold">
                            Enabling Payroll automatically enables Attendance &amp; Workforce.
                          </p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="pt-4 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleCreateClient(true)}
              className="flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold transition-colors disabled:opacity-50 shadow-sm"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Onboarding Client...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Create &amp; Activate Client Now</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!name.trim() || !code.trim()) {
                  setErrorMsg('Organisation name and unique code are required.');
                  return;
                }
                setErrorMsg('');
                setStep(2);
              }}
              className="flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-colors"
            >
              <span>Continue to Multi-Entity Setup</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Legal Entity */}
      {step === 2 && (
        <div className="bg-surface-container-lowest p-6 rounded-xl border border-surface-container-high shadow-card space-y-4">
          <div className="flex items-center space-x-2 pb-2 border-b border-surface-container-high">
            <FileCheck2 className="w-5 h-5 text-accent" />
            <h2 className="text-base font-serif font-bold text-primary">2. Client Legal & Payroll Entity</h2>
          </div>

          <div className="text-xs text-on-surface-variant bg-surface-container-low p-3 rounded-lg">
            <strong>Confirmed Business Rule:</strong> Payroll is processed under the client's own legal registration, not Avencis. Please enter the statutory details for this client.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="sm:col-span-2">
              <label className="font-bold text-on-surface block mb-1">Corporate Legal Registered Name *</label>
              <input
                type="text"
                value={legalName}
                onChange={e => setLegalName(e.target.value)}
                placeholder="e.g. Acme Enterprises Private Limited"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">Company PAN</label>
              <input
                type="text"
                value={pan}
                onChange={e => setPan(e.target.value.toUpperCase())}
                placeholder="AABCS1234F"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs uppercase"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">GSTIN Number</label>
              <input
                type="text"
                value={gstin}
                onChange={e => setGstin(e.target.value.toUpperCase())}
                placeholder="27AABCS1234F1Z5"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs uppercase"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">PF Establishment Code</label>
              <input
                type="text"
                value={pfCode}
                onChange={e => setPfCode(e.target.value)}
                placeholder="MH/PUN/0045678/000"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">ESIC Registration Code</label>
              <input
                type="text"
                value={esicCode}
                onChange={e => setEsicCode(e.target.value)}
                placeholder="31000567890001001"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="font-bold text-on-surface block mb-1">Registered Corporate Address</label>
              <textarea
                value={address}
                onChange={e => setAddress(e.target.value)}
                rows={2}
                placeholder="Full official registered address for statutory filings and payslips..."
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>
          </div>

          <div className="pt-4 flex justify-between">
            <button
              onClick={() => setStep(1)}
              className="flex items-center space-x-1.5 px-4 py-2 rounded-lg border border-surface-container-high text-xs font-bold text-on-surface"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <button
              onClick={() => setStep(3)}
              className="flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-colors"
            >
              <span>Continue to Work Locations</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Work Locations & Geofence */}
      {step === 3 && (
        <div className="bg-surface-container-lowest p-6 rounded-xl border border-surface-container-high shadow-card space-y-4">
          <div className="flex items-center space-x-2 pb-2 border-b border-surface-container-high">
            <MapPin className="w-5 h-5 text-accent" />
            <h2 className="text-base font-serif font-bold text-primary">3. Primary Work Site & Geofence</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="sm:col-span-2">
              <label className="font-bold text-on-surface block mb-1">Work Site / Branch Name</label>
              <input
                type="text"
                value={locationName}
                onChange={e => setLocationName(e.target.value)}
                placeholder="e.g. Pune Central Depot or BKC Corporate Office"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="font-bold text-on-surface block mb-1">Physical Site Address</label>
              <input
                type="text"
                value={locationAddress}
                onChange={e => setLocationAddress(e.target.value)}
                placeholder="Street address, city, pin code..."
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">GPS Latitude (Decimal)</label>
              <input
                type="text"
                value={latitude}
                onChange={e => setLatitude(e.target.value)}
                placeholder="18.5913"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs font-mono"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">GPS Longitude (Decimal)</label>
              <input
                type="text"
                value={longitude}
                onChange={e => setLongitude(e.target.value)}
                placeholder="73.7389"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="font-bold text-on-surface block mb-1">
                Geofence Radius (Meters): <span className="text-primary font-bold">{radiusMeters}m</span>
              </label>
              <input
                type="range"
                min="50"
                max="1000"
                step="25"
                value={radiusMeters}
                onChange={e => setRadiusMeters(e.target.value)}
                className="w-full accent-accent"
              />
              <div className="flex justify-between text-[10px] text-on-surface-variant mt-1">
                <span>50m (Strict Building)</span>
                <span>200m (Standard Campus)</span>
                <span>1000m (Industrial Zone)</span>
              </div>
            </div>
          </div>

          <div className="pt-4 flex justify-between">
            <button
              onClick={() => setStep(2)}
              className="flex items-center space-x-1.5 px-4 py-2 rounded-lg border border-surface-container-high text-xs font-bold text-on-surface"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <button
              onClick={() => setStep(4)}
              className="flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-colors"
            >
              <span>Continue to Departments</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Operational Departments & Cost Centers */}
      {step === 4 && (
        <div className="bg-surface-container-lowest p-6 rounded-xl border border-surface-container-high shadow-card space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-surface-container-high">
            <div className="flex items-center space-x-2">
              <Layers className="w-5 h-5 text-accent" />
              <h2 className="text-base font-serif font-bold text-primary">4. Operational Departments & Org Units</h2>
            </div>
            <span className="text-xs font-mono font-bold text-accent px-2 py-0.5 bg-accent/10 rounded">
              {departmentsList.length} Configured
            </span>
          </div>

          <div className="text-xs text-on-surface-variant bg-surface-container-low p-3 rounded-lg flex items-center justify-between">
            <p>
              <strong>Department Assignment:</strong> Every employee onboarded for this client is assigned to a department for roster management, leave approval routing, and payroll accounting.
            </p>
            <button
              type="button"
              onClick={handleResetDepartments}
              className="ml-3 shrink-0 text-[11px] font-bold text-accent hover:text-accent-hover flex items-center space-x-1"
              title="Reset to standard default departments"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Standard Presets</span>
            </button>
          </div>

          {/* Quick Add Department Form */}
          <form onSubmit={handleAddDepartment} className="p-3.5 bg-surface-container-low rounded-lg border border-surface-container-high space-y-3">
            <span className="text-xs font-bold text-primary block">Add New Department to Client</span>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <label className="text-[11px] font-bold text-on-surface block mb-1">Department Name *</label>
                <input
                  type="text"
                  value={newDeptName}
                  onChange={e => {
                    setNewDeptName(e.target.value);
                    if (!newDeptCode && e.target.value) {
                      setNewDeptCode(e.target.value.substring(0, 4).toUpperCase());
                    }
                  }}
                  placeholder="e.g. Quality Assurance or Logistics"
                  className="w-full px-3 py-2 bg-surface-container-lowest rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="text-[11px] font-bold text-on-surface block mb-1">Unique Code *</label>
                <input
                  type="text"
                  value={newDeptCode}
                  onChange={e => setNewDeptCode(e.target.value.toUpperCase())}
                  placeholder="e.g. QA or LOG"
                  className="w-full px-3 py-2 bg-surface-container-lowest rounded-lg border border-surface-container-high focus:outline-none focus:border-primary text-xs font-mono uppercase"
                />
              </div>

              <div className="sm:col-span-2 flex items-end">
                <button
                  type="submit"
                  className="w-full h-[34px] flex items-center justify-center space-x-1 px-3 bg-primary hover:bg-primary-dark text-white rounded-lg text-xs font-bold transition-colors shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Dept</span>
                </button>
              </div>
            </div>

            {deptFormError && (
              <p className="text-[11px] font-semibold text-error flex items-center space-x-1">
                <AlertTriangle className="w-3 h-3" />
                <span>{deptFormError}</span>
              </p>
            )}
          </form>

          {/* Department List Grid */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-on-surface block">Configured Departments ({departmentsList.length})</label>
            {departmentsList.length === 0 ? (
              <div className="p-6 text-center border-2 border-dashed border-surface-container-high rounded-xl text-xs text-on-surface-variant">
                <p>No departments configured. Employees will have no departments to select during onboarding.</p>
                <button
                  type="button"
                  onClick={handleResetDepartments}
                  className="mt-2 text-xs font-bold text-accent hover:underline"
                >
                  Load 6 Standard Departments Now
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
                {departmentsList.map(dept => (
                  <div
                    key={dept.code}
                    className="p-3 bg-surface-container-low border border-surface-container-high rounded-lg flex items-center justify-between group hover:border-accent/40 transition-colors"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="font-bold text-xs text-primary truncate">{dept.name}</div>
                      <div className="font-mono text-[10px] text-on-surface-variant font-semibold tracking-wider">
                        CODE: {dept.code}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveDepartment(dept.code)}
                      className="p-1 text-on-surface-variant hover:text-error hover:bg-error/10 rounded transition-colors"
                      title={`Remove ${dept.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 flex justify-between border-t border-surface-container-high">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="flex items-center space-x-1.5 px-4 py-2 rounded-lg border border-surface-container-high text-xs font-bold text-on-surface"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <button
              type="button"
              onClick={() => setStep(5)}
              className="flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-xs font-bold transition-colors"
            >
              <span>Continue to Policy Engine</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 5: Policy Configuration */}
      {step === 5 && (
        <div className="bg-surface-container-lowest p-6 rounded-xl border border-surface-container-high shadow-card space-y-4">
          <div className="flex items-center space-x-2 pb-2 border-b border-surface-container-high">
            <Sliders className="w-5 h-5 text-accent" />
            <h2 className="text-base font-serif font-bold text-primary">5. Client Policy Configuration</h2>
          </div>

          <div className="text-xs text-on-surface-variant bg-surface-container-low p-3 rounded-lg">
            <strong>Mandatory Policy Baseline:</strong> All employees belonging to this client will inherit these settings.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="font-bold text-on-surface block mb-1">Monthly Salary Divisor Rule *</label>
              <select
                value={salaryDivisor}
                onChange={e => setSalaryDivisor(e.target.value as any)}
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high font-semibold text-xs"
              >
                <option value="30">Fixed 30 Days Basis</option>
                <option value="26">Fixed 26 Days Basis (Excludes Sundays)</option>
                <option value="calendar_days">Actual Calendar Days in Month</option>
              </select>
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">Overtime Calculation Method *</label>
              <select
                value={overtimeMethod}
                onChange={e => setOvertimeMethod(e.target.value as any)}
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high font-semibold text-xs"
              >
                <option value="multiplier">Hourly Multiplier (e.g., 1.5x Base)</option>
                <option value="flat_rate">Flat Rate (e.g., ₹120 / hr)</option>
                <option value="comp_off">Accrue as Compensatory Off</option>
                <option value="disabled">Overtime Disabled</option>
              </select>
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">Late Arrival Grace Period (Minutes)</label>
              <input
                type="number"
                value={lateGraceMinutes}
                onChange={e => setLateGraceMinutes(e.target.value)}
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high text-xs"
              />
            </div>

            <div>
              <label className="font-bold text-on-surface block mb-1">Monthly Paid Leave Accrual (Days)</label>
              <input
                type="number"
                step="0.25"
                value={monthlyLeave}
                onChange={e => setMonthlyLeave(e.target.value)}
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg border border-surface-container-high text-xs"
              />
            </div>

            <div className="sm:col-span-2 pt-2 border-t border-surface-container-high">
              <label className="font-bold text-on-surface block mb-2">Statutory Applicability Flags</label>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pfEnabled}
                    onChange={e => setPfEnabled(e.target.checked)}
                    className="accent-primary rounded"
                  />
                  <span>Provident Fund (12% EPF)</span>
                </label>

                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={esicEnabled}
                    onChange={e => setEsicEnabled(e.target.checked)}
                    className="accent-primary rounded"
                  />
                  <span>ESIC (0.75% / 3.25%)</span>
                </label>

                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ptEnabled}
                    onChange={e => setPtEnabled(e.target.checked)}
                    className="accent-primary rounded"
                  />
                  <span>Professional Tax (State PT)</span>
                </label>
              </div>
            </div>
          </div>

          <div className="pt-4 flex justify-between">
            <button
              onClick={() => setStep(4)}
              className="flex items-center space-x-1.5 px-4 py-2 rounded-lg border border-surface-container-high text-xs font-bold text-on-surface"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <div className="flex items-center space-x-3">
              <button
                disabled={isSubmitting}
                onClick={() => handleCreateClient(false)}
                className="px-4 py-2 rounded-lg border border-surface-container-high hover:bg-surface-container-low text-xs font-bold text-on-surface transition-colors disabled:opacity-50"
              >
                Save as Draft Onboarding
              </button>

              <button
                disabled={isSubmitting}
                onClick={() => handleCreateClient(true)}
                className="flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold shadow-md transition-all disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Registering Client...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Complete & Activate Client Workspace</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 6: Success & Handover */}
      {step === 6 && (
        <div className="bg-surface-container-lowest p-8 rounded-xl border border-surface-container-high shadow-elevated text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-success/10 text-success mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <h2 className="text-2xl font-serif font-bold text-primary">Client Organisation Successfully Onboarded!</h2>
          <p className="text-xs text-on-surface-variant max-w-md mx-auto">
            <strong>{name} ({code})</strong> has been registered with its own legal entity, work locations, and client-level policy configuration.
          </p>

          <div className="pt-4 flex flex-wrap justify-center gap-3">
            <button
              onClick={() => navigate('/admin/dashboard')}
              className="px-4 py-2 rounded-lg border border-surface-container-high text-xs font-bold text-on-surface hover:bg-surface-container-low transition-colors"
            >
              Back to Master Admin
            </button>

            <button
              onClick={() => navigate('/admin/clients')}
              className="px-4 py-2 rounded-lg border border-surface-container-high text-xs font-bold text-on-surface hover:bg-surface-container-low transition-colors"
            >
              View in Clients Directory
            </button>

            <button
              onClick={() => {
                if (savedClientId) navigate(`/workspace/${savedClientId}`);
              }}
              className="flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-xs font-bold shadow-md transition-all"
            >
              <span>Enter {name} Workspace</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
