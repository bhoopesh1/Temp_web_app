import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { firebaseConfig } from '../lib/firebase';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    const rawMessage = this.state.error.message || 'An unexpected error occurred.';
    let parsedErrorMessage = rawMessage;
    let operationLabel = '';

    try {
      const parsed = JSON.parse(rawMessage) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed.error) {
        parsedErrorMessage = parsed.error;
        operationLabel = parsed.operationType
          ? `${parsed.operationType.toUpperCase()} · ${parsed.path ?? ''}`
          : '';
      }
    } catch {
      // Plain error message
    }

    const isQuotaError =
      parsedErrorMessage.toLowerCase().includes('quota exceeded') ||
      parsedErrorMessage.includes('Free daily');

    const upgradeUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

    return (
      <div className="min-h-screen bg-[#F6F7FB] dark:bg-[#111318] text-[#1A1D24] dark:text-[#F2F4F8] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-8">
          <div className="flex items-center gap-3 text-[#E13B44] mb-4">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="text-lg font-semibold">
              {isQuotaError ? 'Daily Firestore Quota Reached' : 'Workspace Sync Interrupted'}
            </h1>
          </div>

          <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed mb-4">
            {isQuotaError
              ? 'Your free-tier daily Firestore quota has been reached. Quotas reset daily at midnight Pacific Time, or you can upgrade your database plan.'
              : 'Cadence could not complete the last database operation. Please verify your network connection and sign-in status.'}
          </p>

          <div className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3.5 mb-6 text-xs font-mono text-[#1A1D24] dark:text-[#F2F4F8] break-words">
            {operationLabel && <div className="text-[#5E6678] dark:text-[#A2ABB9] mb-1">{operationLabel}</div>}
            <div>{parsedErrorMessage}</div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              Reload Workspace
            </button>
            {isQuotaError && (
              <a
                href={upgradeUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center px-4 py-2.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#181B22] text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] transition-colors whitespace-nowrap shrink-0"
              >
                Open Firebase Quota
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }
}
