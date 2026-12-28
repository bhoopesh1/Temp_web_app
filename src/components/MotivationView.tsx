import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Compass,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { CADENCE_LIMITS, type MotivationItem } from '../types/cadence';
import {
  MotivationEditorModal,
  type MotivationDraftPayload,
} from './MotivationEditorModal';

interface MotivationViewProps {
  motivations: MotivationItem[];
  label?: string;
  onBack: () => void;
  onCreate: (payload: MotivationDraftPayload) => Promise<void>;
  onUpdate: (motivationId: string, payload: MotivationDraftPayload) => Promise<void>;
  onDelete: (motivationId: string) => Promise<void>;
}

export function MotivationView({
  motivations,
  label,
  onBack,
  onCreate,
  onUpdate,
  onDelete,
}: MotivationViewProps) {
  const resolvedLabel = label?.trim() || 'Motivation';
  const ordered = useMemo(
    () =>
      [...motivations]
        .sort((a, b) => {
          if (a.slotOrder !== b.slotOrder) return a.slotOrder - b.slotOrder;
          const aCreated = a.createdAt?.toDate().getTime() ?? a.localCreatedAtMillis ?? 0;
          const bCreated = b.createdAt?.toDate().getTime() ?? b.localCreatedAtMillis ?? 0;
          return aCreated - bCreated;
        })
        .slice(0, CADENCE_LIMITS.MOTIVATIONS_MAX),
    [motivations],
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MotivationItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MotivationItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [brokenImageKeys, setBrokenImageKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (ordered.length === 0) {
      setActiveIndex(0);
    } else if (activeIndex >= ordered.length) {
      setActiveIndex(ordered.length - 1);
    }
  }, [ordered.length, activeIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editorOpen || deleteTarget) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onBack();
        return;
      }
      if (ordered.length <= 1) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + ordered.length) % ordered.length);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % ordered.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editorOpen, deleteTarget, ordered.length, onBack]);

  const activeItem = ordered[activeIndex] ?? null;
  const activeImageSrc = activeItem?.imageDataUrl || activeItem?.imageUrl || null;
  const activeImageKey = activeItem && activeImageSrc ? `${activeItem.id}:${activeImageSrc}` : '';
  const showActiveImage = Boolean(activeImageSrc && !brokenImageKeys[activeImageKey]);

  const atLimit = ordered.length >= CADENCE_LIMITS.MOTIVATIONS_MAX;

  const nextAvailableSlot = useMemo(() => {
    const used = new Set(ordered.map((m) => m.slotOrder));
    for (let i = 0; i < CADENCE_LIMITS.MOTIVATIONS_MAX; i += 1) {
      if (!used.has(i)) return i;
    }
    return Math.min(ordered.length, CADENCE_LIMITS.MOTIVATIONS_MAX - 1);
  }, [ordered]);

  function openAddModal() {
    if (atLimit) return;
    setEditingItem(null);
    setEditorOpen(true);
  }

  function openEditModal(item: MotivationItem) {
    setEditingItem(item);
    setEditorOpen(true);
  }

  async function handleSave(payload: MotivationDraftPayload) {
    setSaving(true);
    try {
      if (editingItem) {
        await onUpdate(editingItem.id, payload);
      } else {
        await onCreate(payload);
        setActiveIndex(ordered.length);
      }
      setEditorOpen(false);
      setEditingItem(null);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDelete(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors duration-150 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D24] dark:text-[#F2F4F8] break-words">
              {resolvedLabel}
            </h1>
            <p className="text-xs text-[#5E6678] dark:text-[#9CA5B4] tabular-nums">
              Driving forces · {ordered.length} of {CADENCE_LIMITS.MOTIVATIONS_MAX}
              {atLimit ? ' · All slots filled' : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={atLimit}
          onClick={openAddModal}
          title={atLimit ? 'You can keep up to 3 driving forces. Edit or delete one to replace it.' : 'Add a driving force'}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:hover:bg-[#80A2FF] dark:text-[#0B2066] text-white text-xs font-semibold whitespace-nowrap transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>{atLimit ? '3 of 3 added' : 'Add purpose'}</span>
        </button>
      </div>

      {ordered.length === 0 ? (
        <section className="bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] rounded-2xl p-8 sm:p-12 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EEF3FF] dark:bg-[#1E2A4A] text-[#4772FA] dark:text-[#6C92FF] flex items-center justify-center">
            <Compass className="w-7 h-7 stroke-[1.75]" />
          </div>
          <div className="max-w-md mx-auto space-y-2">
            <h2 className="font-display text-xl font-bold tracking-tight text-[#1A1D24] dark:text-[#F2F4F8]">
              Anchor what moves you forward
            </h2>
            <p className="text-sm leading-relaxed text-[#5E6678] dark:text-[#9CA5B4]">
              Add up to 3 driving forces with your own words and an optional photo. Open or double-tap {resolvedLabel} on your Dashboard anytime to revisit them.
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:hover:bg-[#80A2FF] dark:text-[#0B2066] text-white text-sm font-semibold transition-colors duration-150 cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Add your first purpose (1 of 3)</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {/* Focus carousel frame showing 1 large purpose at a time */}
          <article
            key={activeItem?.id}
            className="bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] rounded-2xl overflow-hidden transition-opacity duration-150"
          >
            {showActiveImage && activeImageSrc ? (
              <div className="relative w-full aspect-[16/9] max-h-[380px] bg-[#14171E] overflow-hidden">
                <img
                  src={activeImageSrc}
                  alt={activeItem?.title ?? 'Motivation image'}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setBrokenImageKeys((prev) => ({ ...prev, [activeImageKey]: true }))
                  }
                  className="w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0E1117]/75 via-[#0E1117]/15 to-transparent" />
                <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-3">
                  <span className="font-display text-xs font-semibold tracking-wider uppercase text-white/95 bg-[#0E1117]/45 backdrop-blur-sm px-2.5 py-1 rounded-lg tabular-nums">
                    Purpose {activeIndex + 1} of {ordered.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => activeItem && openEditModal(activeItem)}
                      aria-label="Edit purpose"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E1117]/50 hover:bg-[#0E1117]/70 backdrop-blur-sm text-white text-xs font-medium transition-colors duration-150 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => activeItem && setDeleteTarget(activeItem)}
                      aria-label="Delete purpose"
                      className="inline-flex items-center justify-center p-1.5 rounded-lg bg-[#0E1117]/50 hover:bg-[#C82E36]/85 backdrop-blur-sm text-white transition-colors duration-150 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="absolute bottom-5 left-6 right-6">
                  <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white drop-shadow-sm">
                    {activeItem?.title}
                  </h2>
                </div>
              </div>
            ) : (
              <div className="relative px-6 sm:px-8 pt-6 pb-5 bg-gradient-to-br from-[#F4F7FF] via-[#F7F8FC] to-[#EEF3FF] dark:from-[#1B2336] dark:via-[#1C2029] dark:to-[#182030] border-b border-[#E6EAF2] dark:border-[#2A303E]">
                <div className="flex items-center justify-between gap-3 mb-5">
                  <span className="font-display text-xs font-semibold tracking-wider uppercase text-[#4772FA] dark:text-[#7DA0FF] tabular-nums">
                    Purpose {activeIndex + 1} of {ordered.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => activeItem && openEditModal(activeItem)}
                      aria-label="Edit purpose"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white/80 dark:bg-[#1C2029]/80 hover:bg-white dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] transition-colors duration-150 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => activeItem && setDeleteTarget(activeItem)}
                      aria-label="Delete purpose"
                      className="inline-flex items-center justify-center p-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white/80 dark:bg-[#1C2029]/80 hover:bg-[#FEF2F2] dark:hover:bg-[#3A191D] text-[#5E6678] hover:text-[#C82E36] dark:text-[#9CA5B4] dark:hover:text-[#FF8A90] transition-colors duration-150 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex items-start justify-between gap-6">
                  <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#1A1D24] dark:text-[#F2F4F8] leading-tight">
                    {activeItem?.title}
                  </h2>
                  <span
                    aria-hidden="true"
                    className="hidden sm:block font-display text-5xl font-bold tabular-nums leading-none text-[#4772FA]/15 dark:text-[#6C92FF]/20 select-none shrink-0"
                  >
                    0{activeIndex + 1}
                  </span>
                </div>
                {activeImageSrc && brokenImageKeys[activeImageKey] && (
                  <p className="text-[11px] text-[#7C8596] dark:text-[#8E97A8] mt-3">
                    The linked image could not be loaded right now. Open Edit to update the URL or upload a photo.
                  </p>
                )}
              </div>
            )}

            <div className="px-6 sm:px-8 py-6 sm:py-7">
              {activeItem?.body?.trim() ? (
                <p className="text-base sm:text-[17px] leading-relaxed text-[#2C3340] dark:text-[#DCE2EC] whitespace-pre-wrap max-w-3xl">
                  {activeItem.body}
                </p>
              ) : (
                <p className="text-sm text-[#7C8596] dark:text-[#8E97A8]">
                  No reflection text added yet. Click Edit to write why this purpose matters to you.
                </p>
              )}
            </div>
          </article>

          {/* Carousel Navigation Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <button
              type="button"
              disabled={ordered.length <= 1}
              onClick={() =>
                setActiveIndex((prev) => (prev - 1 + ordered.length) % ordered.length)
              }
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>

            <div className="flex items-center gap-2">
              {ordered.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    title={item.title}
                    aria-label={`View purpose ${idx + 1}: ${item.title}`}
                    aria-current={isActive ? 'true' : undefined}
                    className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-medium tabular-nums transition-colors duration-150 cursor-pointer border ${
                      isActive
                        ? 'border-[#4772FA] bg-[#EEF3FF] text-[#2F5BE3] dark:border-[#6C92FF] dark:bg-[#1E2A4A] dark:text-[#A8C0FF]'
                        : 'border-transparent text-[#5E6678] dark:text-[#9CA5B4] hover:bg-[#EEF1F7] dark:hover:bg-[#232834]'
                    }`}
                  >
                    {idx + 1} / {ordered.length}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={ordered.length <= 1}
              onClick={() => setActiveIndex((prev) => (prev + 1) % ordered.length)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <MotivationEditorModal
        open={editorOpen}
        editingItem={editingItem}
        defaultSlotOrder={nextAvailableSlot}
        saving={saving}
        onClose={() => {
          setEditorOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSave}
      />

      {deleteTarget && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-motivation-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeleteTarget(null);
          }}
          className="cadence-backdrop fixed inset-0 z-[80] bg-[#111318]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cadence-modal w-full max-w-sm bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2E3442] rounded-2xl shadow-xl p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h3
                id="delete-motivation-title"
                className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]"
              >
                Delete this driving force?
              </h3>
              <p className="text-xs leading-relaxed text-[#5E6678] dark:text-[#A2ABB9]">
                &ldquo;{deleteTarget.title}&rdquo; will be removed from your 3 Motivation slots and synced devices.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDelete}
                className="px-3.5 py-2 rounded-xl bg-[#E13B44] hover:bg-[#C82E36] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
