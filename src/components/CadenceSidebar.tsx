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
    <aside className="w-[256px] shrink-0 h-full bg-[#EDF0F7] dark:bg-[#181B22] border-r border-[#D5DCE6] dark:border-[#272C38] flex flex-col justify-between select-none">
      <div className="px-4 py-5 space-y-6">
        <div className="px-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/cadence/cadence_logo.jpg"
              alt="Cadence logo"
              className="w-8 h-8 rounded-lg object-cover shrink-0 border border-[#D5DCE6] dark:border-[#343A48]"
            />
            <span className="font-display text-xl font-bold tracking-tight text-[#1A1D24] dark:text-[#F2F4F8] truncate">
              Cadence
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#232732] transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <nav aria-label="Primary Navigation" className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between text-sm transition-colors duration-150 cursor-pointer ${
                  isActive
                    ? 'bg-[#DDF5EC] dark:bg-[#113F31] text-[#0A4D38] dark:text-[#C5F7E3] font-semibold'
                    : 'text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#232732] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate whitespace-nowrap">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="text-xs font-mono tabular-nums opacity-80 shrink-0 ml-2">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Wi-Fi Host Status + Account Footer */}
      <div className="p-4 border-t border-[#D5DCE6] dark:border-[#272C38] space-y-3">
        <button
          type="button"
          onClick={onOpenWifiHost}
          className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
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
              {wifiHostOnline ? 'Wi-Fi Host Ready' : 'Wi-Fi Host Connecting'}
            </span>
          </span>
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              wifiHostOnline ? 'bg-[#149E73]' : 'bg-[#D97706]'
            }`}
          />
        </button>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
              {isGuest ? 'Guest · On Device' : userDisplayName}
            </p>
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] truncate">
              {isGuest ? 'Local Wi-Fi Host Mode' : userEmail}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label={isGuest ? 'Exit Guest mode' : 'Sign out'}
            title={isGuest ? 'Exit Guest mode / Sign in with Google' : 'Sign out'}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#232732] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
