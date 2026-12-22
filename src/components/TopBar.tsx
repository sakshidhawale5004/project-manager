import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  X,
  Menu,
  Clock,
  Play,
  Pause,
  Square,
  Plus,
  LogOut,
  Zap,
} from 'lucide-react';
import { AuthUser, RemoteTeamMember } from '../types/project';
import { TabKey } from './Sidebar';

export type { TabKey };

interface TopBarProps {
  activeTab: TabKey;
  onOpenMobileMenu: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  matchingProjectsCount?: number;
  currentUser?: AuthUser | null;
  onLogout?: () => void;
  onOpenNewProject: () => void;
  members: RemoteTeamMember[];
  activeTimer: {
    isRunning: boolean;
    projectId: string;
    projectName: string;
    member: string;
    seconds: number;
    description: string;
  };
  onTogglePrimaryTimer: () => void;
  onStopAndLogPrimaryTimer: () => void;
  onStartTrackingLead: (leadName: string) => void;
  onStopTrackingLead: (leadName: string) => void;
  onTrackAllActiveLeads: () => void;
  onPauseAllActiveLeads: () => void;
  onSwitchPrimaryTimerLead: (leadName: string) => void;
}

const PAGE_TITLES: Record<TabKey, string> = {
  overview: 'Overview',
  projects: 'Projects Ledger',
  kanban: 'Sprint Board',
  leads: 'Project Leads',
  hosting: 'Hosting & Backups',
};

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

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onOpenMobileMenu,
  searchQuery,
  onSearchChange,
  matchingProjectsCount,
  currentUser,
  onLogout,
  onOpenNewProject,
  members,
  activeTimer,
  onTogglePrimaryTimer,
  onStopAndLogPrimaryTimer,
  onStartTrackingLead,
  onStopTrackingLead,
  onTrackAllActiveLeads,
  onPauseAllActiveLeads,
  onSwitchPrimaryTimerLead,
}) => {
  const [timerOpen, setTimerOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const timerRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const trackingMembers = members.filter((m) => m.status === 'tracking');
  const firstName = currentUser?.name?.split(' ')[0] || 'there';

  // Keyboard shortcut: Cmd+K / Ctrl+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close popovers on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (timerRef.current && !timerRef.current.contains(e.target as Node)) {
        setTimerOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="sticky top-0 z-20 bg-[#F6F8FB]/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200/50 dark:border-slate-800/60 transition-colors">
      <div className="max-w-[1360px] mx-auto px-5 sm:px-8 h-18 flex items-center justify-between gap-4">
        {/* Left: Mobile menu + Greeting / Page Title */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-2 -ml-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <h1 className="text-xl sm:text-[22px] font-semibold tracking-tight font-display text-slate-900 dark:text-white truncate">
            {activeTab === 'overview'
              ? `Hey ${firstName}, welcome back!`
              : PAGE_TITLES[activeTab]}
          </h1>
        </div>

        {/* Right: Airy Search + Timer Popover + New Project + Avatar */}
        <div className="flex items-center gap-3 shrink-0">
          {/* Soft Rounded Search Pill */}
          <div className="relative hidden md:block w-64 lg:w-80">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search projects, leads, stack..."
              className="w-full h-10 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 focus:border-indigo-400 dark:focus:border-indigo-500 rounded-full pl-10 pr-12 text-[13px] text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors"
            />
            {searchQuery && (
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {matchingProjectsCount !== undefined && (
                  <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 font-medium">
                    {matchingProjectsCount}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Compact Live Timer Popover Trigger */}
          <div className="relative" ref={timerRef}>
            <button
              type="button"
              onClick={() => setTimerOpen((o) => !o)}
              className={`h-10 px-3.5 rounded-full border text-[13px] font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
                timerOpen
                  ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                  : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
              title="Open live team lead time tracker"
            >
              <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="hidden sm:inline font-mono tabular-nums text-[12px]">
                {trackingMembers.length > 0
                  ? `${trackingMembers.length} Live`
                  : 'Timer'}
              </span>
            </button>

            {/* Sleek Dropdown Popover for Live Tracking */}
            {timerOpen && (
              <div className="absolute right-0 mt-2.5 w-[340px] sm:w-[372px] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-[0_20px_50px_rgba(15,23,42,0.12)] dark:shadow-2xl p-5 z-50 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Active Leads Tracker
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {trackingMembers.length} of {members.length} leads tracking right now
                    </p>
                  </div>

                  {trackingMembers.length < members.length ? (
                    <button
                      type="button"
                      onClick={onTrackAllActiveLeads}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Track All</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onPauseAllActiveLeads}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause All</span>
                    </button>
                  )}
                </div>

                {/* Focused Session Box */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={activeTimer.member}
                      onChange={(e) => onSwitchPrimaryTimerLead(e.target.value)}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      {members.map((m) => (
                        <option key={`pop-lead-${m.id}`} value={m.name}>
                          {m.name}
                        </option>
                      ))}
                    </select>

                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatTimeHMS(activeTimer.seconds)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {activeTimer.projectName || 'Select a sprint to focus'}
                    </span>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={onTogglePrimaryTimer}
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer transition-colors"
                        title={activeTimer.isRunning ? 'Pause timer' : 'Resume timer'}
                      >
                        {activeTimer.isRunning ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={onStopAndLogPrimaryTimer}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-xs font-medium cursor-pointer transition-colors"
                        title="Stop and log session hours"
                      >
                        <Square className="w-3 h-3" />
                        <span>Log</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* All Team Leads Quick Controls */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-60 overflow-y-auto">
                  {members.map((m) => {
                    const isTracking = m.status === 'tracking';
                    return (
                      <div
                        key={`pop-row-${m.id}`}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-slate-900 dark:text-white truncate">
                              {m.name}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {isTracking ? '· Tracking' : '· Ready'}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {formatHoursMins(m.trackedTodaySeconds || 0)} today
                          </div>
                        </div>

                        {isTracking ? (
                          <button
                            type="button"
                            onClick={() => onStopTrackingLead(m.name)}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 text-[11px] font-medium cursor-pointer transition-colors shrink-0"
                          >
                            Stop & Log
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onStartTrackingLead(m.name)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-[11px] font-medium cursor-pointer transition-colors shrink-0"
                          >
                            Start
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Primary Action Button */}
          <button
            type="button"
            onClick={onOpenNewProject}
            className="h-10 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-medium flex items-center gap-1.5 shadow-[0_1px_2px_rgba(79,70,229,0.25)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">New Project</span>
          </button>

          {/* User Avatar Dropdown */}
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setProfileOpen((p) => !p)}
              className="w-10 h-10 rounded-full bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900 font-semibold text-xs flex items-center justify-center cursor-pointer shrink-0 hover:opacity-90 transition-opacity"
              title={currentUser?.name || 'Account'}
              aria-label="Account menu"
            >
              {(currentUser?.name || 'DC').substring(0, 2).toUpperCase()}
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-lg p-3 z-50 space-y-2">
                <div className="px-2 py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {currentUser?.name || 'Team Member'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {currentUser?.email || currentUser?.role}
                  </div>
                </div>
                {onLogout && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onLogout();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
