import { useEffect, useState } from 'react';
import {
  CADENCE_LIMITS,
  JOURNAL_MOOD_META,
  PRESET_JOURNAL_MOODS,
  type JournalMood,
} from '../types/cadence';

interface MoodSelectorProps {
  mood: JournalMood;
  customMood?: string | null;
  customMoods?: string[];
  onChange: (mood: JournalMood, customMood: string) => void;
  variant?: 'select' | 'grid';
  size?: 'sm' | 'md';
  ariaLabel?: string;
  className?: string;
  inputClassName?: string;
  selectClassName?: string;
  columnsClassName?: string;
  autoFocusInput?: boolean;
}

export function MoodSelector({
  mood,
  customMood = '',
  customMoods = [],
  onChange,
  variant = 'select',
  size = 'sm',
  ariaLabel = 'Mood',
  className = '',
  inputClassName = '',
  selectClassName = '',
  columnsClassName = 'grid-cols-3',
  autoFocusInput = true,
}: MoodSelectorProps) {
  const safeCustomMood = customMood ?? '';
  const matchedSavedMood =
    mood === 'OTHER' && safeCustomMood
      ? customMoods.find((m) => m.toLowerCase() === safeCustomMood.toLowerCase()) ?? null
      : null;

  const [typingOther, setTypingOther] = useState(
    () => mood === 'OTHER' && !matchedSavedMood,
  );

  useEffect(() => {
    if (mood !== 'OTHER') {
      setTypingOther(false);
    } else if (!matchedSavedMood) {
      setTypingOther(true);
    }
  }, [mood, matchedSavedMood]);

  const showCustomInput = mood === 'OTHER' && (typingOther || !matchedSavedMood);
  const selectValue =
    mood === 'OTHER'
      ? showCustomInput
        ? 'OTHER'
        : matchedSavedMood
          ? `CUSTOM:${matchedSavedMood}`
          : 'OTHER'
      : mood;

  if (variant === 'select') {
    return (
      <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
        <select
          value={selectValue}
          onChange={(e) => {
            const val = e.target.value;
            if (val === 'OTHER') {
              setTypingOther(true);
              onChange('OTHER', matchedSavedMood ? '' : safeCustomMood);
              return;
            }
            if (val.startsWith('CUSTOM:')) {
              const label = val.slice('CUSTOM:'.length);
              setTypingOther(false);
              onChange('OTHER', label);
              return;
            }
            setTypingOther(false);
            onChange(val as JournalMood, '');
          }}
          aria-label={ariaLabel}
          className={
            selectClassName ||
            'px-2 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[11px] text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none'
          }
        >
          {PRESET_JOURNAL_MOODS.map((m) => (
            <option key={m} value={m}>
              {JOURNAL_MOOD_META[m].label}
            </option>
          ))}
          {customMoods.map((label) => (
            <option key={`custom_${label}`} value={`CUSTOM:${label}`}>
              {label}
            </option>
          ))}
          <option value="OTHER">Other</option>
        </select>

        {showCustomInput && (
          <input
            type="text"
            value={safeCustomMood}
            maxLength={CADENCE_LIMITS.CUSTOM_MOOD_MAX}
            autoFocus={autoFocusInput}
            onChange={(e) => onChange('OTHER', e.target.value)}
            placeholder="Custom mood of the day..."
            aria-label="Custom mood of the day"
            className={
              inputClassName ||
              'w-40 px-2.5 py-1.5 rounded-lg border border-[#7C3AED]/50 dark:border-[#A78BFA]/50 bg-white dark:bg-[#181B22] text-[11px] text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#7C8596] focus:border-[#7C3AED] dark:focus:border-[#C4B5FD] focus:outline-none'
            }
          />
        )}
      </div>
    );
  }

  const btnPadding = size === 'md' ? 'px-2.5 py-2 text-xs' : 'px-2.5 py-1.5 text-[11px]';

  return (
    <div className={`space-y-2 ${className}`}>
      <div className={`grid ${columnsClassName} gap-1.5`}>
        {PRESET_JOURNAL_MOODS.map((m) => {
          const active = mood === m;
          return (
            <button
              key={m}
              type="button"
              onClick={() => {
                setTypingOther(false);
                onChange(m, '');
              }}
              className={`${btnPadding} rounded-lg border font-medium cursor-pointer transition-colors truncate ${
                active
                  ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DCE6FF]'
                  : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
              }`}
            >
              {JOURNAL_MOOD_META[m].label}
            </button>
          );
        })}

        {customMoods.map((label) => {
          const active =
            mood === 'OTHER' &&
            !showCustomInput &&
            safeCustomMood.toLowerCase() === label.toLowerCase();
          return (
            <button
              key={`custom_${label}`}
              type="button"
              onClick={() => {
                setTypingOther(false);
                onChange('OTHER', label);
              }}
              className={`${btnPadding} rounded-lg border font-medium cursor-pointer transition-colors truncate ${
                active
                  ? 'border-[#7C3AED] bg-[#F5F3FF] dark:bg-[#2E1065]/60 text-[#6D28D9] dark:text-[#DDD6FE]'
                  : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
              }`}
            >
              {label}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setTypingOther(true);
            onChange('OTHER', matchedSavedMood ? '' : safeCustomMood);
          }}
          className={`${btnPadding} rounded-lg border font-medium cursor-pointer transition-colors truncate ${
            showCustomInput
              ? 'border-[#7C3AED] bg-[#F5F3FF] dark:bg-[#2E1065]/60 text-[#6D28D9] dark:text-[#DDD6FE]'
              : 'border-dashed border-[#B9C3D4] dark:border-[#464F63] text-[#5E6678] dark:text-[#A2ABB9] hover:border-[#7C3AED] hover:text-[#6D28D9] dark:hover:text-[#DDD6FE]'
          }`}
        >
          Other
        </button>
      </div>

      {showCustomInput && (
        <input
          type="text"
          value={safeCustomMood}
          maxLength={CADENCE_LIMITS.CUSTOM_MOOD_MAX}
          autoFocus={autoFocusInput}
          onChange={(e) => onChange('OTHER', e.target.value)}
          placeholder="Custom mood of the day (e.g., Focused, Hopeful)..."
          aria-label="Custom mood of the day"
          className={
            inputClassName ||
            'w-full px-3 py-2 rounded-xl border border-[#7C3AED]/55 dark:border-[#A78BFA]/55 bg-[#F6F7FB] dark:bg-[#181B22] text-xs text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#7C8596] focus:border-[#7C3AED] dark:focus:border-[#C4B5FD] focus:outline-none'
          }
        />
      )}
    </div>
  );
}
