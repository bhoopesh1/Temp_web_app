import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ImagePlus, Link2, Loader2, Trash2, Upload, X } from 'lucide-react';
import {
  CADENCE_LIMITS,
  type MotivationItem,
} from '../types/cadence';
import {
  compressMotivationImageFile,
  estimateDataUrlBytes,
  formatBytesCompact,
  isValidMotivationImageUrl,
  normalizeMotivationImageUrl,
} from '../lib/motivationImage';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

export interface MotivationDraftPayload {
  title: string;
  body: string;
  imageDataUrl: string | null;
  imageUrl: string | null;
  slotOrder: number;
}

interface MotivationEditorModalProps {
  open: boolean;
  editingItem: MotivationItem | null;
  defaultSlotOrder: number;
  saving?: boolean;
  onClose: () => void;
  onSave: (payload: MotivationDraftPayload) => Promise<void>;
}

type ImageSourceTab = 'upload' | 'url';

export function MotivationEditorModal({
  open,
  editingItem,
  defaultSlotOrder,
  saving = false,
  onClose,
  onSave,
}: MotivationEditorModalProps) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [slotOrder, setSlotOrder] = useState(0);
  const [imageTab, setImageTab] = useState<ImageSourceTab>('upload');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [previewBroken, setPreviewBroken] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialSnapshot = useMemo(() => {
    const initTitle = editingItem?.title ?? '';
    const initBody = editingItem?.body ?? '';
    const initSlot = Math.max(
      0,
      Math.min(
        CADENCE_LIMITS.MOTIVATIONS_MAX - 1,
        editingItem?.slotOrder ?? defaultSlotOrder,
      ),
    );
    const initDataUrl = editingItem?.imageDataUrl ?? null;
    const initUrl = editingItem?.imageUrl ?? '';
    return {
      title: initTitle,
      body: initBody,
      slotOrder: initSlot,
      imageDataUrl: initDataUrl,
      imageUrl: initUrl,
    };
  }, [editingItem, defaultSlotOrder]);

  useEffect(() => {
    if (!open) return;
    setTitle(initialSnapshot.title);
    setBody(initialSnapshot.body);
    setSlotOrder(initialSnapshot.slotOrder);
    setImageDataUrl(initialSnapshot.imageDataUrl);
    setImageUrlInput(initialSnapshot.imageUrl);
    setImageTab(
      !initialSnapshot.imageDataUrl && initialSnapshot.imageUrl ? 'url' : 'upload',
    );
    setImageError(null);
    setPreviewBroken(false);
    setCompressing(false);
    setFormError(null);
  }, [open, initialSnapshot]);

  const effectiveUrl = useMemo(
    () => normalizeMotivationImageUrl(imageUrlInput),
    [imageUrlInput],
  );

  const activePreviewSrc =
    imageTab === 'upload'
      ? imageDataUrl
      : effectiveUrl ?? null;

  const isDirty = useMemo(() => {
    if (!open) return false;
    const nextDataUrl = imageTab === 'upload' ? imageDataUrl : null;
    const nextUrl = imageTab === 'url' ? imageUrlInput.trim() : '';
    const prevDataUrl = initialSnapshot.imageDataUrl ?? null;
    const prevUrl = initialSnapshot.imageUrl.trim();
    return (
      title.trim() !== initialSnapshot.title.trim() ||
      body.trim() !== initialSnapshot.body.trim() ||
      slotOrder !== initialSnapshot.slotOrder ||
      nextDataUrl !== prevDataUrl ||
      nextUrl !== prevUrl
    );
  }, [open, title, body, slotOrder, imageTab, imageDataUrl, imageUrlInput, initialSnapshot]);

  const dismissGuard = useModalDismissGuard({
    isDirty,
    onClose,
    enabled: open,
    busy: saving || compressing,
  });

  if (!open) return null;

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageError(null);
    setPreviewBroken(false);
    setCompressing(true);
    try {
      const compressed = await compressMotivationImageFile(file);
      setImageDataUrl(compressed.dataUrl);
      setImageTab('upload');
    } catch (err) {
      setImageError(
        err instanceof Error ? err.message : 'Could not process this photo. Please try another.',
      );
    } finally {
      setCompressing(false);
    }
  }

  function handleClearImage() {
    if (imageTab === 'upload') {
      setImageDataUrl(null);
    } else {
      setImageUrlInput('');
    }
    setImageError(null);
    setPreviewBroken(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setImageError(null);

    const cleanTitle = title.trim().slice(0, CADENCE_LIMITS.MOTIVATION_TITLE_MAX);
    if (!cleanTitle) {
      setFormError('Please enter a title for this driving force.');
      return;
    }

    let nextImageDataUrl: string | null = null;
    let nextImageUrl: string | null = null;

    if (imageTab === 'upload') {
      nextImageDataUrl = imageDataUrl;
      nextImageUrl = null;
    } else {
      const trimmedUrl = imageUrlInput.trim();
      if (trimmedUrl) {
        if (!isValidMotivationImageUrl(trimmedUrl)) {
          setImageError('Enter a valid http:// or https:// image URL (up to 1000 characters).');
          return;
        }
        nextImageUrl = trimmedUrl;
      }
      nextImageDataUrl = null;
    }

    try {
      await onSave({
        title: cleanTitle,
        body: body.trim().slice(0, CADENCE_LIMITS.MOTIVATION_BODY_MAX),
        imageDataUrl: nextImageDataUrl,
        imageUrl: nextImageUrl,
        slotOrder,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save this purpose.');
    }
  }

  const approxSize = imageDataUrl ? estimateDataUrlBytes(imageDataUrl) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="motivation-editor-title"
      onMouseDown={dismissGuard.handleBackdropMouseDown}
      onClick={dismissGuard.handleBackdropClick}
      className="cadence-backdrop fixed inset-0 z-[70] bg-[#111318]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="cadence-modal w-full max-w-xl max-h-[90vh] flex flex-col bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2E3442] rounded-2xl shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E6EAF2] dark:border-[#2A303E]">
          <div>
            <h2
              id="motivation-editor-title"
              className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]"
            >
              {editingItem ? 'Edit purpose' : 'Add driving force'}
            </h2>
            <p className="text-xs text-[#5E6678] dark:text-[#9CA5B4] mt-0.5">
              Keep up to 3 core purposes. Photos compress automatically for cloud and Android sync.
            </p>
          </div>
          <button
            type="button"
            onClick={dismissGuard.handleRequestClose}
            aria-label="Close editor"
            className="p-2 rounded-xl text-[#5E6678] dark:text-[#9CA5B4] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] transition-colors duration-150 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-4">
          {formError && (
            <div className="rounded-xl border border-[#F2C4C7] dark:border-[#6A2B31] bg-[#FEF2F2] dark:bg-[#3A191D] px-3.5 py-2.5 text-xs text-[#C82E36] dark:text-[#FF8A90]">
              {formError}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="motivation-title-input"
                className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]"
              >
                Title
              </label>
              <span className="text-[11px] tabular-nums text-[#7C8596] dark:text-[#8E97A8]">
                {title.length} / {CADENCE_LIMITS.MOTIVATION_TITLE_MAX}
              </span>
            </div>
            <input
              id="motivation-title-input"
              type="text"
              autoFocus
              required
              maxLength={CADENCE_LIMITS.MOTIVATION_TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Build a life of freedom and calm"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#14171E] text-sm text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#9CA5B4] focus:outline-none focus:ring-2 focus:ring-[#4772FA]/30 focus:border-[#4772FA] dark:focus:border-[#6C92FF]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="motivation-body-input"
                className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]"
              >
                Why this drives you
              </label>
              <span className="text-[11px] tabular-nums text-[#7C8596] dark:text-[#8E97A8]">
                {body.length} / {CADENCE_LIMITS.MOTIVATION_BODY_MAX}
              </span>
            </div>
            <textarea
              id="motivation-body-input"
              rows={4}
              maxLength={CADENCE_LIMITS.MOTIVATION_BODY_MAX}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write the reminder you want to see when focus fades..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#14171E] text-sm leading-relaxed text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#9CA5B4] focus:outline-none focus:ring-2 focus:ring-[#4772FA]/30 focus:border-[#4772FA] dark:focus:border-[#6C92FF] resize-y"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              Order
            </span>
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((slot) => {
                const selected = slotOrder === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => setSlotOrder(slot)}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium tabular-nums transition-colors duration-150 cursor-pointer ${
                      selected
                        ? 'border-[#4772FA] bg-[#EEF3FF] text-[#2F5BE3] dark:border-[#6C92FF] dark:bg-[#1E2A4A] dark:text-[#A8C0FF]'
                        : 'border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#181B22] text-[#5E6678] dark:text-[#9CA5B4] hover:bg-[#F3F5FA] dark:hover:bg-[#232834]'
                    }`}
                  >
                    Purpose {slot + 1}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Optional image
              </span>
              <div className="inline-flex rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-[#F4F6FA] dark:bg-[#14171E] p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setImageTab('upload');
                    setImageError(null);
                    setPreviewBroken(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                    imageTab === 'upload'
                      ? 'bg-white dark:bg-[#232834] text-[#1A1D24] dark:text-[#F2F4F8] shadow-2xs'
                      : 'text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                  }`}
                >
                  <Upload className="w-3 h-3" />
                  <span>Upload photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImageTab('url');
                    setImageError(null);
                    setPreviewBroken(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] text-[11px] font-medium transition-colors duration-150 cursor-pointer ${
                    imageTab === 'url'
                      ? 'bg-white dark:bg-[#232834] text-[#1A1D24] dark:text-[#F2F4F8] shadow-2xs'
                      : 'text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                  }`}
                >
                  <Link2 className="w-3 h-3" />
                  <span>Image URL</span>
                </button>
              </div>
            </div>

            {imageTab === 'upload' ? (
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={compressing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#181B22] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] disabled:opacity-60 transition-colors duration-150 cursor-pointer"
                  >
                    {compressing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4772FA]" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF]" />
                    )}
                    <span>
                      {compressing
                        ? 'Compressing...'
                        : imageDataUrl
                          ? 'Replace photo'
                          : 'Choose photo'}
                    </span>
                  </button>
                  {imageDataUrl && (
                    <>
                      <span className="text-[11px] tabular-nums text-[#5E6678] dark:text-[#9CA5B4]">
                        {formatBytesCompact(approxSize)} · synced with Android
                      </span>
                      <button
                        type="button"
                        onClick={handleClearImage}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#C82E36] dark:text-[#FF6B72] hover:bg-[#FEF2F2] dark:hover:bg-[#3A191D] transition-colors duration-150 cursor-pointer ml-auto"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove image</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    maxLength={CADENCE_LIMITS.MOTIVATION_IMAGE_URL_MAX}
                    value={imageUrlInput}
                    onChange={(e) => {
                      setImageUrlInput(e.target.value);
                      setImageError(null);
                      setPreviewBroken(false);
                    }}
                    placeholder="https://example.com/your-photo.jpg"
                    className="flex-1 min-w-0 px-3.5 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#14171E] text-xs text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#9CA5B4] focus:outline-none focus:ring-2 focus:ring-[#4772FA]/30 focus:border-[#4772FA] dark:focus:border-[#6C92FF]"
                  />
                  {imageUrlInput.trim() && (
                    <button
                      type="button"
                      onClick={handleClearImage}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-[11px] font-medium text-[#C82E36] dark:text-[#FF6B72] hover:bg-[#FEF2F2] dark:hover:bg-[#3A191D] transition-colors duration-150 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
                {imageUrlInput.trim() && !effectiveUrl && (
                  <p className="text-[11px] text-[#C82E36] dark:text-[#FF8A90]">
                    Please paste a valid http:// or https:// image URL.
                  </p>
                )}
              </div>
            )}

            {imageError && (
              <p className="text-[11px] text-[#C82E36] dark:text-[#FF8A90]">{imageError}</p>
            )}

            {activePreviewSrc && !previewBroken && (
              <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-[#F4F6FA] dark:bg-[#14171E]">
                <img
                  src={activePreviewSrc}
                  alt="Motivation preview"
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewBroken(true)}
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            {activePreviewSrc && previewBroken && (
              <div className="rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-[#F4F6FA] dark:bg-[#14171E] px-3.5 py-3 text-xs text-[#5E6678] dark:text-[#9CA5B4]">
                This image link could not be loaded. Check the URL or upload a photo from your device instead.
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E6EAF2] dark:border-[#2A303E]">
            <button
              type="button"
              disabled={saving || compressing}
              onClick={dismissGuard.handleRequestClose}
              className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#181B22] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] transition-colors duration-150 cursor-pointer disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || compressing || !title.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:hover:bg-[#80A2FF] dark:text-[#0B2066] text-white text-xs font-semibold transition-colors duration-150 cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingItem ? 'Save changes' : 'Save purpose'}</span>
            </button>
          </div>
        </form>
      </div>

      <DiscardConfirmDialog
        open={dismissGuard.isConfirmOpen}
        onCancel={dismissGuard.cancelClose}
        onConfirm={dismissGuard.confirmDiscard}
      />
    </div>
  );
}
