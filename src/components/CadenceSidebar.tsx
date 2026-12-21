import {
  BookOpen,
  Calendar,
  CheckCircle2,
  LayoutGrid,
  LogOut,
  Moon,
  Settings,
  Sun,
  Target,
  View,
  Wifi,
} from 'lucide-react';
import type { CadenceTab } from '../types/cadence';

interface CadenceSidebarProps {
  activeTab: CadenceTab;
  onSelectTab: (tab: CadenceTab) => void;
  activeAimsCount?: number;
  activeTasksCount: number;
  todayBlocksCount: number;
  journalStreak: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  userDisplayName: string;
  userEmail: string;
  isGuest: boolean;
  wifiHostOnline: boolean;
  onOpenWifiHost: () => void;
  onSignOut: () => void;
}

export function CadenceSidebar({
  activeTab,
  onSelectTab,
  activeAimsCount = 0,
  activeTasksCount,
  todayBlocksCount,
  journalStreak,
  darkMode,
  onToggleDarkMode,
  userDisplayName,
  userEmail,
  isGuest,
  wifiHostOnline,
  onOpenWifiHost,
  onSignOut,
}: CadenceSidebarProps) {
  const navItems: {
    id: CadenceTab;
    label: string;
    icon: typeof LayoutGrid;
    badge?: number | string;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
    { id: 'aims', label: 'Aims', icon: Target, badge: activeAimsCount || undefined },
    { id: 'tasks', label: 'Tasks', icon: CheckCircle2, badge: activeTasksCount },
    { id: 'calendar', label: 'Calendar', icon: Calendar },
    { id: 'blocks', label: 'Blocks', icon: View, badge: todayBlocksCount || undefined },
    {
      id: 'journal',
      label: 'Journal',
      icon: BookOpen,
      badge: journalStreak > 0 ? `${journalStreak}d` : undefined,
    },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <aside className="w-[252px] shrink-0 h-full bg-[#EEF1F7] dark:bg-[#161920] border-r border-[#DCE2EC] dark:border-[#242936] flex flex-col justify-between select-none">
      <div className="px-3.5 py-5 space-y-6">
        <div className="px-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/cadence/cadence_logo.jpg"
              alt="Cadence logo"
              className="w-8 h-8 rounded-lg object-cover shrink-0 border border-[#D5DCE6] dark:border-[#2E3442] shadow-xs"
            />
            <span className="font-display text-lg font-bold tracking-tight text-[#1A1D24] dark:text-[#F2F4F8] truncate">
              Cadence
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E2E7F1] dark:hover:bg-[#222632] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] transition-colors duration-150 cursor-pointer shrink-0"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <nav aria-label="Primary Navigation" className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between text-[13.5px] transition-colors duration-150 cursor-pointer ${
                  isActive
                    ? 'bg-[#DDF5EC] dark:bg-[#13382D] text-[#0A4D38] dark:text-[#A7F3D0] font-semibold'
                    : 'text-[#555E70] dark:text-[#9CA5B4] hover:bg-[#E3E8F2] dark:hover:bg-[#20242F] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] font-medium'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 transition-opacity ${
                      isActive ? 'opacity-100' : 'opacity-80'
                    }`}
                  />
                  <span className="truncate whitespace-nowrap">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`text-[11px] font-mono tabular-nums shrink-0 ml-2 ${
                      isActive
                        ? 'text-[#0A4D38]/80 dark:text-[#A7F3D0]/85 font-semibold'
                        : 'text-[#5E6678]/85 dark:text-[#8E97A6]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Wi-Fi Host Status + Account Footer */}
      <div className="p-3.5 border-t border-[#DCE2EC] dark:border-[#242936] space-y-2.5">
        <button
          type="button"
          onClick={onOpenWifiHost}
          className="w-full min-h-[38px] px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#2C3240] bg-white/90 dark:bg-[#1C2029] hover:bg-white dark:hover:bg-[#232834] hover:border-[#BFC8D8] dark:hover:border-[#3A4254] flex items-center justify-between gap-2 text-xs transition-colors duration-150 cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Wifi
              className={`w-3.5 h-3.5 shrink-0 ${
                wifiHostOnline
                  ? 'text-[#149E73] dark:text-[#34D399]'
                  : 'text-[#D97706] dark:text-[#FBBF24]'
              }`}
            />
            <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
              {wifiHostOnline ? 'Wi-Fi Host Ready' : 'Wi-Fi Connecting'}
            </span>
          </span>
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              wifiHostOnline ? 'bg-[#149E73]' : 'bg-[#D97706]'
            }`}
          />
        </button>

        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
              {isGuest ? 'Guest · On Device' : userDisplayName}
            </p>
            <p className="text-[11px] text-[#5E6678] dark:text-[#8E97A6] truncate">
              {isGuest ? 'Local Wi-Fi Host Mode' : userEmail}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label={isGuest ? 'Exit Guest mode' : 'Sign out'}
            title={isGuest ? 'Exit Guest mode / Sign in with Google' : 'Sign out'}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#9CA5B4] hover:bg-[#E2E7F1] dark:hover:bg-[#222632] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] transition-colors duration-150 shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
