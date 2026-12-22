import React from 'react';
import {
  LayoutDashboard,
  FolderKanban,
  Columns3,
  Users,
  ShieldCheck,
  Clock,
  Download,
  Sun,
  Moon,
  RotateCcw,
  LogOut,
  X,
} from 'lucide-react';
import { DigitalCoyotesLogo } from './DigitalCoyotesLogo';

export type TabKey = 'overview' | 'projects' | 'kanban' | 'leads' | 'hosting';

interface SidebarProps {
  activeTab: TabKey;
  setActiveTab: (tab: TabKey) => void;
  urgentChangesCount: number;
  trackingLeadsCount: number;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onOpenLogTime: () => void;
  onExportCSV: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onResetData: () => void;
  onLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  urgentChangesCount,
  trackingLeadsCount,
  isOpenMobile,
  onCloseMobile,
  onOpenLogTime,
  onExportCSV,
  isDark,
  onToggleTheme,
  onResetData,
  onLogout,
}) => {
  const navItems: {
    id: TabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    badgeTone?: 'amber' | 'emerald';
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'projects', label: 'Projects Ledger', icon: FolderKanban },
    {
      id: 'kanban',
      label: 'Sprint Board',
      icon: Columns3,
      badge: urgentChangesCount > 0 ? urgentChangesCount : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'leads',
      label: 'Project Leads',
      icon: Users,
      badge: trackingLeadsCount > 0 ? trackingLeadsCount : undefined,
      badgeTone: 'emerald',
    },
    { id: 'hosting', label: 'Hosting & Backups', icon: ShieldCheck },
  ];

  const handleSelect = (id: TabKey) => {
    setActiveTab(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="h-full flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800/90 transition-colors">
      {/* Brand Zone */}
      <div className="h-18 px-6 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => handleSelect('overview')}
          className="flex items-center gap-2.5 cursor-pointer group whitespace-nowrap shrink-0"
        >
          <DigitalCoyotesLogo className="w-7 h-7 text-[#F05A28] shrink-0 transition-transform group-hover:scale-105" />
          <span className="text-[17px] font-bold tracking-tight font-display text-slate-900 dark:text-white">
            Digital Coyotes
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-[14px] transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-indigo-50/90 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 font-medium'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    isActive
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>

              {item.badge !== undefined && (
                <span
                  className={`text-[11px] font-semibold font-mono tabular-nums px-1.5 py-0.5 rounded-md min-w-[22px] text-center ${
                    item.badgeTone === 'amber'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        <div className="my-4 mx-2 border-t border-slate-100 dark:border-slate-800/80" />

        <button
          type="button"
          onClick={() => {
            onOpenLogTime();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[14px] font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Clock className="w-[18px] h-[18px] text-slate-400 dark:text-slate-500 shrink-0" />
          <span>Log Time Entry</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onExportCSV();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[14px] font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="w-[18px] h-[18px] text-slate-400 dark:text-slate-500 shrink-0" />
          <span>Export CSV</span>
        </button>
      </nav>

      {/* Bottom Settings & Session Utilities */}
      <div className="px-3 py-4 border-t border-slate-100 dark:border-slate-800/80 space-y-1 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-[13px] font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          {isDark ? (
            <Sun className="w-[17px] h-[17px] text-amber-400 shrink-0" />
          ) : (
            <Moon className="w-[17px] h-[17px] text-slate-400 shrink-0" />
          )}
          <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
        </button>

        <button
          type="button"
          onClick={onResetData}
          className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-[13px] font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-[17px] h-[17px] text-slate-400 dark:text-slate-500 shrink-0" />
          <span>Reset Data</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-[13px] font-medium text-slate-600 dark:text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-[17px] h-[17px] text-slate-400 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
            onClick={onCloseMobile}
          />
          <div className="relative w-[264px] max-w-[82vw] h-full shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
