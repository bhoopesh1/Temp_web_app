import { BookOpen, Calendar, CheckCircle2, Clock, Cloud, Wifi } from 'lucide-react';

interface SignInViewProps {
  onSignIn: () => void;
  onContinueAsGuest: () => void;
  isSigningIn: boolean;
  authError: string | null;
}

export function SignInView({
  onSignIn,
  onContinueAsGuest,
  isSigningIn,
  authError,
}: SignInViewProps) {
  return (
    <div className="min-h-screen bg-[#F6F7FB] dark:bg-[#111318] text-[#1A1D24] dark:text-[#F2F4F8] flex flex-col justify-between">
      <header className="w-full max-w-6xl mx-auto px-8 py-6 flex items-center justify-between border-b border-[#E7ECF3] dark:border-[#272C38]">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <img
            src="/assets/cadence/cadence_logo.jpg"
            alt="Cadence logo"
            className="w-9 h-9 rounded-xl object-cover shrink-0 border border-[#D5DCE6] dark:border-[#343A48]"
          />
          <span className="font-display text-xl font-bold tracking-tight">Cadence</span>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onContinueAsGuest}
            disabled={isSigningIn}
            className="px-4 py-2.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Guest · Wi-Fi Host
          </button>
          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="px-5 py-2.5 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isSigningIn ? 'Signing in...' : 'Sign in with Google'}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-8 py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <p className="text-xs font-semibold tracking-wide text-[#4772FA]">
              Cadence Desktop Workspace
            </p>
            <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight leading-[1.12]">
              Calm daily tasks, time blocking, and reflection—synced with mobile.
            </h1>
            <p className="text-base text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed max-w-xl">
              Sign in with Google for Firebase Cloud Sync, or launch in Guest Wi-Fi Host mode to
              sync directly with Cadence Android over your local Wi-Fi or Windows Hotspot.
            </p>

            {authError && (
              <div
                role="alert"
                className="p-3.5 rounded-xl border border-[#E13B44]/40 bg-white dark:bg-[#1C2029] text-sm text-[#E13B44]"
              >
                {authError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-3.5 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#149E73] mt-0.5 shrink-0" />
                <div className="text-xs">
                  <p className="font-semibold">Priority Tasks &amp; Subtasks</p>
                  <p className="text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                    Checklists, reminders &amp; daily filters
                  </p>
                </div>
              </div>
              <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-3.5 flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-[#4772FA] mt-0.5 shrink-0" />
                <div className="text-xs">
                  <p className="font-semibold">Time Blocking</p>
                  <p className="text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                    5m–1d slots, planning window &amp; Combine 2
                  </p>
                </div>
              </div>
              <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-3.5 flex items-start gap-2.5">
                <Calendar className="w-4 h-4 text-[#D97706] mt-0.5 shrink-0" />
                <div className="text-xs">
                  <p className="font-semibold">1D to 1Y Calendar</p>
                  <p className="text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                    Multi-range schedule &amp; daily habits
                  </p>
                </div>
              </div>
              <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-3.5 flex items-start gap-2.5">
                <BookOpen className="w-4 h-4 text-[#149E73] mt-0.5 shrink-0" />
                <div className="text-xs">
                  <p className="font-semibold">Daily Journal &amp; LAN Host</p>
                  <p className="text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                    Mood streaks &amp; offline Wi-Fi sync
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onSignIn}
                disabled={isSigningIn}
                className="inline-flex items-center gap-2.5 px-6 py-3 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Cloud className="w-4 h-4" />
                <span>{isSigningIn ? 'Connecting...' : 'Continue with Google'}</span>
              </button>

              <button
                type="button"
                onClick={onContinueAsGuest}
                disabled={isSigningIn}
                className="inline-flex items-center gap-2.5 px-5 py-3 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-[#1A1D24] dark:text-[#F2F4F8] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Wifi className="w-4 h-4 text-[#149E73]" />
                <span>Continue as Guest (Wi-Fi Host)</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl overflow-hidden flex flex-col">
            <div className="flex-1 min-h-[260px] bg-[#EDF0F7] dark:bg-[#181B22]">
              <img
                src="/assets/cadence/img_welcome_editorial.jpg"
                alt="Cadence editorial daily planner illustration"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-1">
              <p className="font-display text-sm font-semibold">
                Built to mirror Cadence Android
              </p>
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                Identical Tasks, Subtasks, TimeBlocks, and JournalEntries data model with both
                Firebase Cloud and local Wi-Fi Hotspot sync.
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-8 py-5 border-t border-[#E7ECF3] dark:border-[#272C38] flex items-center justify-between text-xs text-[#5E6678] dark:text-[#A2ABB9]">
        <span>Cadence Desktop</span>
        <span>Cloud Firestore &amp; Local Wi-Fi Host Sync</span>
      </footer>
    </div>
  );
}
