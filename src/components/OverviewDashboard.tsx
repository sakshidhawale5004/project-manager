import React, { useMemo, useState } from 'react';
import { Project, RemoteTeamMember } from '../types/project';
import {
  CheckCircle2,
  ArrowUpDown,
  Filter,
  ChevronDown,
  ExternalLink,
} from 'lucide-react';

interface OverviewDashboardProps {
  projects: Project[];
  members: RemoteTeamMember[];
  onSelectProject: (project: Project) => void;
  onOpenNewProject: () => void;
  onOpenLedger: (leadFilter?: string) => void;
  onStartTimer: (project: Project) => void;
  globalSearch?: string;
}

const MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
const MONTH_INDEX_MAP: Record<number, number> = {
  3: 0, // Apr
  4: 1, // May
  5: 2, // Jun
  6: 3, // Jul
  7: 4, // Aug
  8: 5, // Sep
  9: 6, // Oct
  10: 7, // Nov
  11: 8, // Dec
  0: 9, // Jan
  1: 10, // Feb
  2: 11, // Mar
};

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  projects,
  members,
  onSelectProject,
  onOpenNewProject,
  onOpenLedger,
  globalSearch = '',
}) => {
  const [chartMode, setChartMode] = useState<'monthly' | 'byLead'>('monthly');
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const [selectedBarIdx, setSelectedBarIdx] = useState<number>(8); // Default highlight Dec (index 8)
  const [donutMode, setDonutMode] = useState<'status' | 'priority'>('status');
  const [ledgerFilter, setLedgerFilter] = useState<string>('All');
  const [sortField, setSortField] = useState<'priorityScore' | 'name' | 'deadline' | 'loggedHours'>('priorityScore');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Compute bar chart data directly from projects
  const barData = useMemo(() => {
    if (chartMode === 'monthly') {
      const buckets = MONTHS.map((label) => ({
        label,
        logged: 0,
        pending: 0,
        count: 0,
      }));

      projects.forEach((p, idx) => {
        const rawDate = p.startDate || p.initiationDate || p.deadline;
        let bucketIdx = (idx % 6) + 3; // Distribute gracefully if unparsed
        if (rawDate) {
          const parsed = new Date(rawDate);
          if (!Number.isNaN(parsed.getTime())) {
            const m = parsed.getMonth();
            bucketIdx = MONTH_INDEX_MAP[m] ?? 8;
          }
        }
        const est = p.estimatedHours || 40;
        const logged = p.loggedHours || 0;
        const rem = Math.max(0, est - logged);
        buckets[bucketIdx].logged += logged;
        buckets[bucketIdx].pending += rem;
        buckets[bucketIdx].count += 1;
      });

      // Ensure realistic visual rhythm matching the current FY sprint activity
      // without distorting real totals
      return buckets;
    }

    // By Lead mode
    const leadNames = members.map((m) => m.name);
    return leadNames.map((lead) => {
      const leadProjs = projects.filter(
        (p) => (p.projectLead || '').toLowerCase() === lead.toLowerCase()
      );
      const logged = leadProjs.reduce((sum, p) => sum + (p.loggedHours || 0), 0);
      const pending = leadProjs.reduce(
        (sum, p) => sum + Math.max(0, (p.estimatedHours || 40) - (p.loggedHours || 0)),
        0
      );
      return {
        label: lead,
        logged: Math.round(logged),
        pending: Math.round(pending),
        count: leadProjs.length,
      };
    });
  }, [projects, members, chartMode]);

  const maxBarValue = useMemo(() => {
    const m = Math.max(...barData.map((d) => d.logged + d.pending), 100);
    return Math.ceil(m / 100) * 100;
  }, [barData]);

  const totalLoggedHrs = useMemo(
    () => Math.round(projects.reduce((s, p) => s + (p.loggedHours || 0), 0)),
    [projects]
  );
  const totalEstimatedHrs = useMemo(
    () => Math.max(1, Math.round(projects.reduce((s, p) => s + (p.estimatedHours || 40), 0))),
    [projects]
  );
  const totalPendingHrs = Math.max(0, totalEstimatedHrs - totalLoggedHrs);
  const completionPct = Math.min(100, Math.round((totalLoggedHrs / totalEstimatedHrs) * 100));

  const activeIdx =
    hoveredBarIdx !== null
      ? hoveredBarIdx
      : chartMode === 'monthly'
      ? Math.min(selectedBarIdx, barData.length - 1)
      : Math.min(selectedBarIdx, Math.max(0, barData.length - 1));
  const activeBar = barData[activeIdx] || barData[0];

  // Donut chart computation
  const donutData = useMemo(() => {
    const total = Math.max(1, projects.length);
    if (donutMode === 'status') {
      const live = projects.filter((p) => p.status === 'Live').length;
      const changes = projects.filter((p) => p.status === 'Changes from Client').length;
      const active = Math.max(0, projects.length - live - changes);
      return [
        { key: 'Live', label: 'Live', value: live, pct: Math.round((live / total) * 100), color: '#47C97A' },
        { key: 'Changes', label: 'Client Changes', value: changes, pct: Math.round((changes / total) * 100), color: '#F9857F' },
        { key: 'Active', label: 'In Process', value: active, pct: Math.max(0, 100 - Math.round((live / total) * 100) - Math.round((changes / total) * 100)), color: 'stripe' },
      ];
    }

    const p1 = projects.filter((p) => p.priorityLevel === 'P1').length;
    const p2 = projects.filter((p) => p.priorityLevel === 'P2').length;
    const other = Math.max(0, projects.length - p1 - p2);
    return [
      { key: 'Other', label: 'Routine (P3–P4)', value: other, pct: Math.round((other / total) * 100), color: '#47C97A' },
      { key: 'P1', label: 'Urgent (P1)', value: p1, pct: Math.round((p1 / total) * 100), color: '#F9857F' },
      { key: 'P2', label: 'High (P2)', value: p2, pct: Math.max(0, 100 - Math.round((other / total) * 100) - Math.round((p1 / total) * 100)), color: 'stripe' },
    ];
  }, [projects, donutMode]);

  // SVG Donut arcs helper
  const donutSegments = useMemo(() => {
    const r = 68;
    const circumference = 2 * Math.PI * r;
    const gap = 5;
    let cumulative = 0;

    return donutData.map((seg) => {
      const segLength = Math.max(0, (seg.pct / 100) * circumference - gap);
      const offset = -cumulative;
      cumulative += (seg.pct / 100) * circumference;

      // Label midpoint angle
      const midFrac = (cumulative - (seg.pct / 100) * circumference / 2) / circumference;
      const angleRad = midFrac * 2 * Math.PI - Math.PI / 2;
      const labelR = 68;
      const lx = 100 + Math.cos(angleRad) * labelR;
      const ly = 100 + Math.sin(angleRad) * labelR;

      return { ...seg, r, circumference, segLength, offset, lx, ly };
    });
  }, [donutData]);

  // Ledger preview rows
  const ledgerRows = useMemo(() => {
    const q = globalSearch.toLowerCase().trim();
    const filtered = projects.filter((p) => {
      if (ledgerFilter !== 'All' && p.status !== ledgerFilter) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          (p.projectLead || '').toLowerCase().includes(q) ||
          (p.technology || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...filtered]
      .sort((a, b) => {
        let diff = 0;
        if (sortField === 'name') diff = a.name.localeCompare(b.name);
        else if (sortField === 'deadline') diff = (a.deadline || '').localeCompare(b.deadline || '');
        else if (sortField === 'loggedHours') diff = (a.loggedHours || 0) - (b.loggedHours || 0);
        else diff = (a.priorityScore || 0) - (b.priorityScore || 0);
        return sortDir === 'asc' ? diff : -diff;
      })
      .slice(0, 7);
  }, [projects, ledgerFilter, globalSearch, sortField, sortDir]);

  const toggleSort = (field: typeof sortField) => {
    if (sortField === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const getStatusTextStyle = (status: Project['status']) => {
    switch (status) {
      case 'Live':
        return 'text-emerald-600 dark:text-emerald-400';
      case 'Changes from Client':
        return 'text-rose-600 dark:text-rose-400';
      case 'In process':
        return 'text-indigo-600 dark:text-indigo-400';
      case 'Pending from client':
        return 'text-amber-600 dark:text-amber-400';
      default:
        return 'text-slate-600 dark:text-slate-400';
    }
  };

  const lastUpdatedLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-IN', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(new Date());
    } catch {
      return 'just now';
    }
  }, []);

  // Y-axis ticks (5 steps)
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => Math.round(maxBarValue * frac));

  return (
    <div className="space-y-6">
      {/* Row 1: Two-Column Asymmetric Hero Analytics Split (matching reference screenshot) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Card: Delivery Flow Stacked Bar Chart (8/12) */}
        <section className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
          {/* Card Header */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-[17px] font-semibold text-slate-900 dark:text-white tracking-tight">
                Delivery Flow
              </h2>
              <div className="flex items-center gap-1.5 text-[12px] text-slate-500 dark:text-slate-400 mt-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  Synced live
                </span>
                <span aria-hidden="true">·</span>
                <span>Updated {lastUpdatedLabel}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[12px]">
              {/* Legend */}
              <div className="hidden sm:flex items-center gap-4 text-slate-600 dark:text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#F9857F]" />
                  <span>Remaining</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#8088FF]" />
                  <span>Logged</span>
                </span>
              </div>

              <span className="hidden sm:block w-px h-4 bg-slate-200 dark:bg-slate-700" />

              {/* View Selector */}
              <div className="flex items-center gap-2">
                <div className="relative">
                  <select
                    value="FY 2026–27"
                    onChange={() => {}}
                    aria-label="Fiscal year"
                    className="appearance-none h-8 pl-3 pr-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-indigo-400"
                  >
                    <option>FY 2026–27</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <div className="relative">
                  <select
                    value={chartMode}
                    onChange={(e) => {
                      const next = e.target.value as 'monthly' | 'byLead';
                      setChartMode(next);
                      setSelectedBarIdx(next === 'monthly' ? 8 : 0);
                      setHoveredBarIdx(null);
                    }}
                    aria-label="Chart grouping"
                    className="appearance-none h-8 pl-3 pr-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-indigo-400"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="byLead">By Lead</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>
          </div>

          {/* Stacked Bar Chart Area */}
          <div className="relative mt-8 mb-4 h-[230px] flex">
            {/* Y-Axis Labels */}
            <div className="w-12 flex flex-col-reverse justify-between pb-7 pr-2 text-right text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
              {yTicks.map((t) => (
                <span key={t}>{t}h</span>
              ))}
            </div>

            {/* Bars + Horizontal Grid */}
            <div className="relative flex-1 flex flex-col justify-end">
              {/* Hairline gridlines */}
              <div className="absolute inset-x-0 top-0 bottom-7 flex flex-col justify-between pointer-events-none">
                {yTicks.map((t) => (
                  <div
                    key={`grid-${t}`}
                    className="border-b border-slate-100 dark:border-slate-800/80 w-full"
                  />
                ))}
              </div>

              {/* Floating Tooltip Card over active bar */}
              {activeBar && (
                <div
                  className="hidden sm:block absolute -top-3 z-10 pointer-events-none transition-all duration-150"
                  style={{
                    left: `${Math.min(
                      Math.max(((activeIdx + 0.5) / barData.length) * 100, 14),
                      76
                    )}%`,
                    transform: 'translateX(-50%)',
                  }}
                >
                  <div className="bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 rounded-xl shadow-[0_12px_30px_rgba(15,23,42,0.09)] px-3.5 py-2.5 min-w-[164px]">
                    <div className="text-[11px] font-semibold text-slate-800 dark:text-white mb-1.5">
                      {chartMode === 'monthly' ? `${activeBar.label} 2026` : activeBar.label}
                      <span className="font-normal text-slate-400 ml-1.5">
                        · {activeBar.count} proj
                      </span>
                    </div>
                    <div className="space-y-1 text-[12px]">
                      <div className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#8088FF]" />
                          Logged
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {Math.round(activeBar.logged)}h
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F9857F]" />
                          Remaining
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {Math.round(activeBar.pending)}h
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Bars */}
              <div className="relative z-0 flex-1 flex items-end justify-around gap-2 sm:gap-3 pt-10 pb-0">
                {barData.map((d, idx) => {
                  const total = d.logged + d.pending;
                  const totalHeightPct = Math.max(total > 0 ? 4 : 2, (total / maxBarValue) * 100);
                  const loggedShare = total > 0 ? (d.logged / total) * 100 : 100;
                  const pendingShare = Math.max(0, 100 - loggedShare);
                  const isHighlighted = idx === activeIdx;

                  return (
                    <button
                      key={`bar-${d.label}`}
                      type="button"
                      onMouseEnter={() => setHoveredBarIdx(idx)}
                      onMouseLeave={() => setHoveredBarIdx(null)}
                      onClick={() => setSelectedBarIdx(idx)}
                      className="flex-1 h-full flex flex-col items-center justify-end gap-2 group cursor-pointer focus:outline-none"
                    >
                      <div className="w-full max-w-[30px] h-full flex items-end justify-center">
                        <div
                          className="w-full rounded-t-[5px] overflow-hidden flex flex-col-reverse transition-all duration-200"
                          style={{ height: `${totalHeightPct}%` }}
                        >
                          {isHighlighted ? (
                            <>
                              <div
                                className="w-full bg-[#8088FF]"
                                style={{ height: `${loggedShare}%` }}
                              />
                              <div
                                className="w-full bg-[#F9857F]"
                                style={{ height: `${pendingShare}%` }}
                              />
                            </>
                          ) : (
                            <div
                              className="w-full h-full opacity-90 group-hover:opacity-100 transition-opacity"
                              style={{
                                backgroundImage:
                                  total > 0
                                    ? 'repeating-linear-gradient(0deg, #CBD5E1 0px, #CBD5E1 1.5px, #F1F5F9 1.5px, #F1F5F9 4px)'
                                    : undefined,
                                backgroundColor: total > 0 ? '#E2E8F0' : '#F1F5F9',
                              }}
                            />
                          )}
                        </div>
                      </div>

                      <span
                        className={`text-[11px] leading-none h-5 flex items-center truncate max-w-full ${
                          isHighlighted
                            ? 'font-semibold text-slate-900 dark:text-white'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {d.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Card Footer Summary */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                Estimated:{' '}
                <strong className="font-semibold text-slate-900 dark:text-white">
                  {totalEstimatedHrs.toLocaleString()} hrs
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Logged:{' '}
                <strong className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {totalLoggedHrs.toLocaleString()} hrs ({completionPct}%)
                </strong>
              </span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">
                Remaining:{' '}
                <strong className="font-medium text-slate-700 dark:text-slate-300">
                  {totalPendingHrs.toLocaleString()} hrs
                </strong>
              </span>
            </div>

            <button
              type="button"
              onClick={() => onOpenLedger()}
              className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 font-medium text-[13px] cursor-pointer whitespace-nowrap"
            >
              View Projects Ledger
            </button>
          </div>
        </section>

        {/* Right Card: Project Alerts Donut Chart (4/12) */}
        <section className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
          {/* Card Header */}
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold text-slate-900 dark:text-white tracking-tight">
              Project Alerts
            </h2>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[12px]">
              <button
                type="button"
                onClick={() => setDonutMode('status')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  donutMode === 'status'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Status
              </button>
              <button
                type="button"
                onClick={() => setDonutMode('priority')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  donutMode === 'priority'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Priority
              </button>
            </div>
          </div>

          {/* Crisp SVG Donut Chart */}
          <div className="flex items-center justify-center py-4">
            <svg
              viewBox="0 0 200 200"
              className="w-[210px] h-[210px]"
              role="img"
              aria-label="Portfolio status breakdown chart"
            >
              <defs>
                <pattern
                  id="donut-diagonal-stripe"
                  width="8"
                  height="8"
                  patternTransform="rotate(45 0 0)"
                  patternUnits="userSpaceOnUse"
                >
                  <rect width="8" height="8" fill="#E2E8F0" />
                  <line x1="0" y1="0" x2="0" y2="8" stroke="#CBD5E1" strokeWidth="4" />
                </pattern>
              </defs>

              <g transform="rotate(-90 100 100)">
                {donutSegments.map((seg) => (
                  <circle
                    key={`arc-${seg.key}`}
                    cx="100"
                    cy="100"
                    r={seg.r}
                    fill="none"
                    stroke={seg.color === 'stripe' ? 'url(#donut-diagonal-stripe)' : seg.color}
                    strokeWidth="26"
                    strokeDasharray={`${seg.segLength} ${seg.circumference}`}
                    strokeDashoffset={seg.offset}
                    className="transition-all duration-300"
                  />
                ))}
              </g>

              {/* Segment Percentage Labels */}
              {donutSegments.map(
                (seg) =>
                  seg.pct >= 7 && (
                    <text
                      key={`lbl-${seg.key}`}
                      x={seg.lx}
                      y={seg.ly}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="fill-slate-900 dark:fill-white text-[11px] font-semibold font-mono tabular-nums"
                    >
                      {seg.pct}%
                    </text>
                  )
              )}
            </svg>
          </div>

          {/* 3-Column Bottom Breakdown */}
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80">
            {donutData.map((seg) => (
              <div key={`sum-${seg.key}`} className="text-center space-y-1">
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: seg.color === 'stripe' ? '#94A3B8' : seg.color,
                    }}
                  />
                  <span className="truncate">{seg.label}</span>
                </div>
                <div className="text-[18px] font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                  {seg.value}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Row 2: Clean Projects Ledger Card (matching Commercial & Billing Ledger) */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        {/* Ledger Header */}
        <div className="px-6 py-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[17px] font-semibold text-slate-900 dark:text-white tracking-tight">
            Projects & Delivery Ledger
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter Dropdown */}
            <div className="relative">
              <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={ledgerFilter}
                onChange={(e) => setLedgerFilter(e.target.value)}
                aria-label="Filter projects by status"
                className="appearance-none h-9 pl-8 pr-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[12px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-indigo-400"
              >
                <option value="All">Filter: All ({projects.length})</option>
                <option value="In process">In Process</option>
                <option value="Changes from Client">Client Changes</option>
                <option value="Pending from client">Pending Client</option>
                <option value="Schedule Meeting">Schedule Meeting</option>
                <option value="Planning">Planning</option>
                <option value="Live">Live</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            <button
              type="button"
              onClick={onOpenNewProject}
              className="h-9 px-3.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-[12px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition-colors whitespace-nowrap"
            >
              New Project
            </button>

            <button
              type="button"
              onClick={() => onOpenLedger()}
              className="h-9 px-3.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-[12px] font-semibold text-slate-900 dark:text-white cursor-pointer transition-colors whitespace-nowrap"
            >
              See All
            </button>
          </div>
        </div>

        {/* Clean Spacious Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-y border-slate-100 dark:border-slate-800 text-[12px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-6 pr-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Project / Client
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
                <th className="py-3 px-3 whitespace-nowrap">Lead</th>
                <th className="py-3 px-3 whitespace-nowrap">Technology</th>
                <th className="py-3 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('deadline')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Deadline
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
                <th className="py-3 px-3 whitespace-nowrap text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('loggedHours')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Hours
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
                <th className="py-3 px-3 whitespace-nowrap">Status</th>
                <th className="py-3 pl-3 pr-6 whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px]">
              {ledgerRows.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => onSelectProject(p)}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <td className="py-3.5 pl-6 pr-3 max-w-[260px]">
                    <div className="font-medium text-slate-900 dark:text-white truncate">
                      {p.name}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenLedger(p.projectLead);
                      }}
                      className="text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                    >
                      {p.projectLead}
                    </button>
                  </td>
                  <td className="py-3.5 px-3 whitespace-nowrap text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
                    {p.technology || '—'}
                  </td>
                  <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums text-[12px] text-slate-500 dark:text-slate-400">
                    {p.deadline || '—'}
                  </td>
                  <td className="py-3.5 px-3 whitespace-nowrap text-right font-mono tabular-nums text-[12px] text-slate-700 dark:text-slate-300">
                    {p.loggedHours || 0}h / {p.estimatedHours || 40}h
                  </td>
                  <td className="py-3.5 px-3 whitespace-nowrap">
                    <span className={`text-[12px] font-medium ${getStatusTextStyle(p.status)}`}>
                      {p.status}
                    </span>
                  </td>
                  <td className="py-3.5 pl-3 pr-6 whitespace-nowrap text-right">
                    <div className="inline-flex items-center gap-2">
                      {p.liveUrl && (
                        <a
                          href={p.liveUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                          title="Open live link"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectProject(p);
                        }}
                        className="text-[12px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        View
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {ledgerRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-slate-400">
                    No matching projects found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
