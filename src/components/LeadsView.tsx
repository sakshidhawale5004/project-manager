import React, { useState, useMemo } from 'react';
import {
  Project,
  RemoteTeamMember,
  AuthUser,
  TimeEntry,
  LeadActivityItem,
} from '../types/project';
import {
  Clock,
  CheckCircle2,
  Search,
  ChevronRight,
  Plus,
  X,
  Play,
  Pause,
  Square,
  Zap,
  UserCheck,
  History,
  ArrowRightLeft,
  Users,
  ScanLine,
} from 'lucide-react';
import { LeadCRMPanel } from './LeadCRMPanel';
import { STORAGE_KEYS } from '../utils/crm';

interface LeadsViewProps {
  members: RemoteTeamMember[];
  projects: Project[];
  timeEntries?: TimeEntry[];
  activityFeed?: LeadActivityItem[];
  currentUser?: AuthUser | null;
  activeTimer?: {
    isRunning: boolean;
    projectId: string;
    projectName: string;
    member: string;
    seconds: number;
    description: string;
  };
  onSelectProject: (project: Project) => void;
  onFilterByLeadInLedger: (leadName: string) => void;
  onQuickAssignNewProject?: (leadName: string, templateData?: Partial<Project>) => void;
  onReassignProjectLead?: (projectId: string, newLead: string) => void;
  onStartTrackingLead?: (leadName: string, projectId?: string) => void;
  onStopTrackingLead?: (leadName: string) => void;
  onTrackAllActiveLeads?: () => void;
  onPauseAllActiveLeads?: () => void;
  onUpdateLeadCurrentProject?: (leadName: string, projectName: string) => void;
}

const formatTimeHMS = (secs: number) => {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${rem.toString().padStart(2, '0')}`;
};

const formatHoursMins = (secs: number) => {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}h ${m}m`;
};

const formatRelativeTime = (ts: number) => {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
};

export const LeadsView: React.FC<LeadsViewProps> = ({
  members,
  projects,
  timeEntries = [],
  activityFeed = [],
  onSelectProject,
  onFilterByLeadInLedger,
  onQuickAssignNewProject,
  onReassignProjectLead,
  onStartTrackingLead,
  onStopTrackingLead,
  onTrackAllActiveLeads,
  onPauseAllActiveLeads,
  onUpdateLeadCurrentProject,
}) => {
  const [activeLeadsSection, setActiveLeadsSection] = useState<'team' | 'crm'>('team');
  const [dueFollowUpsCount, setDueFollowUpsCount] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LEADS);
      if (!raw) return 0;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return 0;
      const today = new Date().toISOString().slice(0, 10);
      return parsed.filter(
        (l: { status?: string; seq?: string; followUpDate?: string }) =>
          l.status !== 'Won' &&
          l.status !== 'Lost' &&
          l.seq !== 'paused' &&
          !!l.followUpDate &&
          l.followUpDate <= today
      ).length;
    } catch {
      return 0;
    }
  });
  const [leadSearch, setLeadSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'tracking' | 'active'>('all');
  const [activityLeadFilter, setActivityLeadFilter] = useState<'all' | 'Sanika' | 'Kunal'>('all');

  // Quick Assign Modal state
  const [quickAssignTargetLead, setQuickAssignTargetLead] = useState<RemoteTeamMember | null>(null);
  const [customProjectTitle, setCustomProjectTitle] = useState<string>('');
  const [reassignSearchQuery, setReassignSearchQuery] = useState<string>('');
  const [successToast, setSuccessToast] = useState<string | null>(null);

  const handleOpenQuickAssignModalByName = (leadName: string) => {
    const found = members.find((m) => m.name.toLowerCase() === leadName.toLowerCase());
    if (found) {
      setQuickAssignTargetLead(found);
      setCustomProjectTitle('');
      setReassignSearchQuery('');
    }
  };

  const handleInstantCreate = (
    leadName: string,
    title: string,
    tech = 'Meta Business / Canva Pro',
    framework = 'Social Campaign & Content Strategy'
  ) => {
    if (onQuickAssignNewProject) {
      onQuickAssignNewProject(leadName, {
        name: title,
        technology: tech,
        framework,
        status: 'In process',
        startDate: new Date().toISOString().split('T')[0],
      });
      setSuccessToast(`Assigned "${title}" to ${leadName}.`);
      setTimeout(() => setSuccessToast(null), 3500);
    }
  };

  // Deduplicated lead stats
  const leadStats = useMemo(() => {
    const seen = new Set<string>();
    const unique: RemoteTeamMember[] = [];
    members.forEach((m) => {
      if (!m || !m.name) return;
      const key = m.name.toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        unique.push({ ...m, id: m.id || `mem-${key}` });
      }
    });

    return unique.map((member) => {
      const primaryProjects = projects.filter(
        (p) => (p.projectLead || '').toLowerCase() === member.name.toLowerCase()
      );
      const inProcess = primaryProjects.filter((p) => p.status === 'In process').length;
      const clientChanges = primaryProjects.filter(
        (p) => p.status === 'Changes from Client'
      ).length;
      const live = primaryProjects.filter((p) => p.status === 'Live').length;
      const totalHours = Number(
        primaryProjects.reduce((acc, p) => acc + (p.loggedHours || 0), 0).toFixed(1)
      );

      return {
        member,
        primaryProjects,
        totalCount: primaryProjects.length,
        inProcess,
        clientChanges,
        live,
        totalHours,
      };
    });
  }, [members, projects]);

  const filteredLeadStats = useMemo(() => {
    return leadStats.filter(({ member }) => {
      const q = leadSearch.toLowerCase().trim();
      const matchesSearch =
        !q ||
        member.name.toLowerCase().includes(q) ||
        member.role.toLowerCase().includes(q) ||
        member.email.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'all' || member.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [leadStats, leadSearch, statusFilter]);

  // Compact Recent Activity feed strictly for Sanika & Kunal (status changes & logged time entries)
  const socialRecentActivity = useMemo(() => {
    const targetLeads = ['sanika', 'kunal'];
    const merged: LeadActivityItem[] = [];

    // 1. Explicit status change / assignment / tracking events
    activityFeed.forEach((item) => {
      const lower = (item.leadName || '').toLowerCase();
      if (targetLeads.includes(lower)) {
        merged.push(item);
      }
    });

    // 2. Time entries logged by Sanika or Kunal (avoid duplicating matching timestamps/ids)
    const seenIds = new Set(merged.map((m) => m.id));
    timeEntries.forEach((entry) => {
      const lower = (entry.member || '').toLowerCase();
      if (targetLeads.includes(lower)) {
        const mappedId = `entry-${entry.id}`;
        if (!seenIds.has(mappedId) && !merged.some((m) => m.projectId === entry.projectId && Math.abs(m.timestamp - entry.timestamp) < 5000 && m.type === 'time_entry')) {
          merged.push({
            id: mappedId,
            leadName: entry.member,
            type: 'time_entry',
            projectId: entry.projectId,
            projectName: entry.projectName,
            summary: `Logged ${formatHoursMins(entry.durationSeconds)}`,
            detail: entry.description,
            timestamp: entry.timestamp,
          });
        }
      }
    });

    // Sort newest first
    const sorted = merged.sort((a, b) => b.timestamp - a.timestamp);
    if (activityLeadFilter === 'all') return sorted.slice(0, 6);
    return sorted
      .filter((item) => item.leadName.toLowerCase() === activityLeadFilter.toLowerCase())
      .slice(0, 6);
  }, [activityFeed, timeEntries, activityLeadFilter]);

  const trackingCount = members.filter((m) => m.status === 'tracking').length;
  const totalTrackedTodaySecs = members.reduce(
    (sum, m) => sum + (m.trackedTodaySeconds || 0),
    0
  );
  const activeSprintsTotal = projects.filter((p) => p.status === 'In process').length;
  const urgentChangesTotal = projects.filter((p) => p.status === 'Changes from Client').length;

  const handleOpenProjectById = (projectId: string) => {
    const found = projects.find((p) => p.id === projectId);
    if (found) onSelectProject(found);
  };

  return (
    <div className="space-y-6">
      {/* Segmented Section Switcher: Team Leads vs OCR Capture & CRM */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 text-[13px]">
          <button
            type="button"
            onClick={() => setActiveLeadsSection('team')}
            className={`h-8 px-3.5 rounded-lg font-medium flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
              activeLeadsSection === 'team'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Team Leads &amp; Tracking</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveLeadsSection('crm')}
            className={`h-8 px-3.5 rounded-lg font-medium flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
              activeLeadsSection === 'crm'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ScanLine className="w-3.5 h-3.5" />
            <span>OCR Capture &amp; CRM</span>
            {dueFollowUpsCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold font-mono tabular-nums bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                {dueFollowUpsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {activeLeadsSection === 'crm' ? (
        <LeadCRMPanel onDueCountChange={setDueFollowUpsCount} />
      ) : (
        <>
      {/* Toast Feedback */}
      {successToast && (
        <div className="flex items-center justify-between px-4 py-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-[13px] font-medium text-emerald-800 dark:text-emerald-200">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            {successToast}
          </span>
          <button
            type="button"
            onClick={() => setSuccessToast(null)}
            className="text-emerald-600 dark:text-emerald-400 hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Row 1: Calm Summary Metrics + Filter Strip (Single Airy White Card) */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <h2 className="text-[17px] font-semibold text-slate-900 dark:text-white tracking-tight">
              Team Leads & Live Tracking
            </h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
              Monitor active delivery leads, track live sessions, and assign social media projects to Sanika or Kunal.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {trackingCount < members.length ? (
              <button
                type="button"
                onClick={() => onTrackAllActiveLeads?.()}
                className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Track All Active</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onPauseAllActiveLeads?.()}
                className="h-9 px-4 rounded-lg bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[13px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause All</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean Unboxed KPI Divider Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 pt-5 border-t border-slate-100 dark:border-slate-800/80">
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Active Leads</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {members.length}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Tracking Now</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {trackingCount} <span className="text-sm font-normal text-slate-400">/ {members.length}</span>
            </div>
          </div>
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Logged Today</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {formatHoursMins(totalTrackedTodaySecs)}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Sprints · Client Changes</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {activeSprintsTotal} <span className="text-sm font-normal text-slate-400">·</span>{' '}
              <span className="text-rose-600 dark:text-rose-400">{urgentChangesTotal}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: Two-Column Split — Recent Activity (Sanika & Kunal) + Quick Assign */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Compact Recent Activity Feed for Sanika & Kunal */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-400 shrink-0" />
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                Recent Activity
              </h3>
              <span className="text-[12px] text-slate-400">· Sanika &amp; Kunal</span>
            </div>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[12px]">
              {(['all', 'Sanika', 'Kunal'] as const).map((tab) => (
                <button
                  key={`act-tab-${tab}`}
                  type="button"
                  onClick={() => setActivityLeadFilter(tab)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    activityLeadFilter === tab
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {tab === 'all' ? 'All' : tab}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 flex-1">
            {socialRecentActivity.length > 0 ? (
              socialRecentActivity.map((item) => {
                const isSanika = item.leadName.toLowerCase() === 'sanika';
                return (
                  <div
                    key={item.id}
                    className="py-3 flex items-start justify-between gap-3 text-[13px]"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0 mt-0.5 ${
                          isSanika
                            ? 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-950/60 dark:text-fuchsia-300'
                            : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300'
                        }`}
                      >
                        {item.leadName.substring(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-slate-800 dark:text-slate-200">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {item.leadName}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {item.summary}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleOpenProjectById(item.projectId)}
                            className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline truncate max-w-[200px] cursor-pointer"
                          >
                            {item.projectName}
                          </button>
                        </div>
                        {item.detail && (
                          <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate mt-0.5 max-w-[440px]">
                            {item.detail}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0 pt-0.5">
                      {item.type === 'status_change' ? (
                        <ArrowRightLeft className="w-3 h-3 text-slate-400" />
                      ) : (
                        <Clock className="w-3 h-3 text-slate-400" />
                      )}
                      <span>{formatRelativeTime(item.timestamp)}</span>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="py-10 text-center text-[13px] text-slate-400">
                No recent status changes or time entries logged by Sanika or Kunal yet.
              </div>
            )}
          </div>
        </section>

        {/* Quick Assign Card for Social Media Handlers */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
              Quick Assign Social Leads
            </h3>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">
              Launch a new campaign or reassign an existing project to Sanika or Kunal in one click.
            </p>
          </div>

          <div className="space-y-3">
            {/* Sanika */}
            <div className="flex items-center justify-between gap-3 py-3 border-y border-slate-100 dark:border-slate-800/80">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-fuchsia-100 dark:bg-fuchsia-950/70 text-fuchsia-700 dark:text-fuchsia-300 font-semibold text-xs flex items-center justify-center shrink-0">
                  SA
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-slate-900 dark:text-white">
                    Sanika
                  </div>
                  <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
                    Social Media Handler · Reels &amp; Content
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleOpenQuickAssignModalByName('Sanika')}
                className="h-8 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-[12px] font-medium flex items-center gap-1 cursor-pointer transition-colors shrink-0 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Assign</span>
              </button>
            </div>

            {/* Kunal */}
            <div className="flex items-center justify-between gap-3 pb-1">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-cyan-100 dark:bg-cyan-950/70 text-cyan-700 dark:text-cyan-300 font-semibold text-xs flex items-center justify-center shrink-0">
                  KU
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-slate-900 dark:text-white">
                    Kunal
                  </div>
                  <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
                    Social Media Handler · Paid Ads &amp; Video
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleOpenQuickAssignModalByName('Kunal')}
                className="h-8 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-[12px] font-medium flex items-center gap-1 cursor-pointer transition-colors shrink-0 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Assign</span>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                handleInstantCreate(
                  'Sanika',
                  'Herbiage Reels & Launch Campaign',
                  'Meta Business / Canva Pro',
                  'Instagram Reels'
                )
              }
              className="text-[12px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              + Herbiage Reels (Sanika)
            </button>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() =>
                handleInstantCreate(
                  'Kunal',
                  'Atharv Enterprises Paid Ads',
                  'Meta Ads / Figma',
                  'Conversion Ads'
                )
              }
              className="text-[12px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              + Atharv Ads (Kunal)
            </button>
          </div>
        </section>
      </div>

      {/* Row 3: Search + Status Filter Toolbar above Lead Roster */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={leadSearch}
            onChange={(e) => setLeadSearch(e.target.value)}
            placeholder="Filter leads by name or role..."
            className="w-full h-9 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-full pl-9 pr-3 text-[13px] text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-indigo-400"
          />
        </div>

        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/60 dark:bg-slate-800 text-[12px] self-start sm:self-auto">
          {(['all', 'tracking', 'active'] as const).map((st) => (
            <button
              key={`st-${st}`}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1 rounded-md font-medium capitalize transition-colors cursor-pointer ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {st === 'all' ? 'All Leads' : st === 'tracking' ? 'Tracking' : 'On-Call'}
            </button>
          ))}
        </div>
      </div>

      {/* Row 4: Spacious, Airy Lead Roster Cards (3-col max for generous breathing room) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {filteredLeadStats.map(
          ({ member, primaryProjects, totalCount, inProcess, clientChanges, live, totalHours }) => {
            const isTracking = member.status === 'tracking';
            const isSocial =
              member.name.toLowerCase() === 'sanika' || member.name.toLowerCase() === 'kunal';
            const currentProject =
              member.currentProject || primaryProjects[0]?.name || 'Active Sprint';
            const dailyTargetSecs = 8 * 3600;
            const progressPct = Math.min(
              100,
              Math.round(((member.trackedTodaySeconds || 0) / dailyTargetSecs) * 100)
            );

            return (
              <article
                key={`lead-card-${member.id}`}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between gap-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                {/* Header */}
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-full flex items-center justify-center font-semibold text-sm shrink-0 ${
                          isSocial
                            ? member.name.toLowerCase() === 'sanika'
                              ? 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-950/70 dark:text-fuchsia-300'
                              : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {member.name.substring(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white truncate">
                          {member.name}
                        </h3>
                        <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
                          {member.role}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`text-[12px] font-medium shrink-0 ${
                        isTracking
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {isTracking ? 'Tracking' : 'Active'}
                    </span>
                  </div>

                  {/* Clean Timer Row (No heavy black box!) */}
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 space-y-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] text-slate-500 dark:text-slate-400">
                        Tracked today
                      </span>
                      <span
                        className={`text-xl font-semibold font-mono tabular-nums ${
                          isTracking
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {formatTimeHMS(member.trackedTodaySeconds || 0)}
                      </span>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isTracking ? 'bg-emerald-500' : 'bg-[#8088FF]'
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                      <span>{progressPct}% of 8h daily target</span>
                      <span>{totalHours}h total</span>
                    </div>
                  </div>

                  {/* Active Sprint Dropdown */}
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      Active assignment
                    </label>
                    <select
                      value={currentProject}
                      onChange={(e) =>
                        onUpdateLeadCurrentProject?.(member.name, e.target.value)
                      }
                      className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[12px] font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-400 cursor-pointer truncate"
                    >
                      {primaryProjects.length > 0 ? (
                        primaryProjects.map((p) => (
                          <option key={`sel-${member.id}-${p.id}`} value={p.name}>
                            {p.name} ({p.status})
                          </option>
                        ))
                      ) : (
                        <option value={currentProject}>{currentProject}</option>
                      )}
                    </select>
                  </div>

                  {/* Quiet Unboxed Workload Line */}
                  <div className="flex items-center justify-between text-[12px] text-slate-500 dark:text-slate-400 pt-1">
                    <span className="tabular-nums">
                      <strong className="font-semibold text-slate-900 dark:text-white">
                        {totalCount}
                      </strong>{' '}
                      projects · {inProcess} sprint · {clientChanges} changes · {live} live
                    </span>
                    <button
                      type="button"
                      onClick={() => onFilterByLeadInLedger(member.name)}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                    >
                      Ledger
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Actions */}
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 flex items-center gap-2">
                  {isTracking ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onPauseAllActiveLeads?.()}
                        className="flex-1 h-9 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        <span>Pause</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onStopTrackingLead?.(member.name)}
                        className="flex-1 h-9 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Square className="w-3 h-3" />
                        <span>Stop &amp; Log</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onStartTrackingLead?.(member.name)}
                      className="flex-1 h-9 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Start Tracking</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setQuickAssignTargetLead(member);
                      setCustomProjectTitle('');
                      setReassignSearchQuery('');
                    }}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[12px] font-medium cursor-pointer transition-colors shrink-0"
                    title={`Assign a project to ${member.name}`}
                  >
                    Assign
                  </button>
                </div>
              </article>
            );
          }
        )}
      </div>

      {/* Quick Assign Modal */}
      {quickAssignTargetLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[2px]">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[88vh] overflow-hidden flex flex-col shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-semibold text-slate-900 dark:text-white">
                  Assign Project to {quickAssignTargetLead.name}
                </h3>
                <p className="text-[12px] text-slate-500 dark:text-slate-400">
                  {quickAssignTargetLead.role}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setQuickAssignTargetLead(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6 overflow-y-auto flex-1">
              {/* Instant Templates */}
              <div className="space-y-3">
                <h4 className="text-[13px] font-semibold text-slate-900 dark:text-white">
                  Instant Templates
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(quickAssignTargetLead.name.toLowerCase() === 'sanika'
                    ? [
                        {
                          title: 'Herbiage Reels & Launch Campaign',
                          tech: 'Meta Business / Canva Pro',
                          framework: 'Instagram Reels & Content Strategy',
                          desc: 'Full reels syndication, daily brand stories, and creator collaborations.',
                        },
                        {
                          title: 'Digital Coyotes Social Syndication',
                          tech: 'Meta Suite / Hootsuite',
                          framework: 'Multi-Channel Brand Awareness',
                          desc: 'Weekly carousel releases, client spotlights, and hashtag research.',
                        },
                      ]
                    : quickAssignTargetLead.name.toLowerCase() === 'kunal'
                    ? [
                        {
                          title: 'Atharv Enterprises Paid Ad Creatives',
                          tech: 'Meta Ads / Figma Pro',
                          framework: 'High-ROAS Conversion Ads',
                          desc: 'Ad creative variants, hook copywriting, and A/B test campaign setup.',
                        },
                        {
                          title: 'LinkedIn B2B Leadership & Video Reels',
                          tech: 'Premiere Pro / LinkedIn',
                          framework: 'Shorts & Executive Video',
                          desc: 'Weekly founder insights, case study carousels, and B2B outreach.',
                        },
                      ]
                    : [
                        {
                          title: `${quickAssignTargetLead.name} Web Sprint`,
                          tech: 'React / Next.js / Tailwind',
                          framework: 'Vite / Edge Runtime',
                          desc: 'Responsive web application build, API integration, and polish.',
                        },
                        {
                          title: `${quickAssignTargetLead.name} Client Deployment`,
                          tech: 'WordPress / PHP / Astra',
                          framework: 'Custom Theme',
                          desc: 'Client revisions, migration, and staging verification.',
                        },
                      ]
                  ).map((template, idx) => (
                    <div
                      key={`tmpl-${idx}`}
                      className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-xl p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="text-[13px] font-semibold text-slate-900 dark:text-white">
                          {template.title}
                        </div>
                        <p className="text-[12px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          {template.desc}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          handleInstantCreate(
                            quickAssignTargetLead.name,
                            template.title,
                            template.tech,
                            template.framework
                          );
                          setQuickAssignTargetLead(null);
                        }}
                        className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[12px] font-medium cursor-pointer transition-colors"
                      >
                        Assign &amp; Launch
                      </button>
                    </div>
                  ))}
                </div>

                {/* Custom Title */}
                <div className="flex flex-col sm:flex-row gap-2 pt-2">
                  <input
                    type="text"
                    value={customProjectTitle}
                    onChange={(e) => setCustomProjectTitle(e.target.value)}
                    placeholder={`Or enter custom project name for ${quickAssignTargetLead.name}...`}
                    className="flex-1 h-9 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-indigo-400"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && customProjectTitle.trim()) {
                        handleInstantCreate(quickAssignTargetLead.name, customProjectTitle.trim());
                        setQuickAssignTargetLead(null);
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={!customProjectTitle.trim()}
                    onClick={() => {
                      if (customProjectTitle.trim()) {
                        handleInstantCreate(quickAssignTargetLead.name, customProjectTitle.trim());
                        setQuickAssignTargetLead(null);
                      }
                    }}
                    className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-[12px] font-medium cursor-pointer disabled:opacity-40 transition-colors shrink-0"
                  >
                    Create &amp; Assign
                  </button>
                </div>
              </div>

              {/* Reassign Existing */}
              <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-900 dark:text-white">
                  <UserCheck className="w-4 h-4 text-slate-400" />
                  <span>Reassign Existing Project</span>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={reassignSearchQuery}
                    onChange={(e) => setReassignSearchQuery(e.target.value)}
                    placeholder="Search project name or current lead..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[12px] text-slate-900 dark:text-white focus:outline-none focus:border-indigo-400"
                  />
                </div>

                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {projects
                    .filter((p) => {
                      if (
                        p.projectLead.toLowerCase() === quickAssignTargetLead.name.toLowerCase()
                      ) {
                        return false;
                      }
                      const q = reassignSearchQuery.toLowerCase().trim();
                      if (!q) return true;
                      return (
                        p.name.toLowerCase().includes(q) ||
                        p.projectLead.toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 8)
                    .map((p) => (
                      <div
                        key={`reass-${p.id}`}
                        className="py-2.5 flex items-center justify-between gap-3 text-[12px]"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-white truncate">
                            {p.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Currently: {p.projectLead} · {p.status}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (onReassignProjectLead) {
                              onReassignProjectLead(p.id, quickAssignTargetLead.name);
                              setSuccessToast(
                                `Reassigned "${p.name}" to ${quickAssignTargetLead.name}.`
                              );
                              setTimeout(() => setSuccessToast(null), 3500);
                              setQuickAssignTargetLead(null);
                            }
                          }}
                          className="h-7 px-3 rounded-md bg-slate-100 hover:bg-indigo-600 text-slate-700 hover:text-white dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-indigo-600 text-[11px] font-medium cursor-pointer transition-colors shrink-0"
                        >
                          Assign
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};
