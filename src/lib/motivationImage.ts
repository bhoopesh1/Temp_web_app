import { CADENCE_LIMITS } from '../types/cadence';

export interface CompressedMotivationImage {
  dataUrl: string;
  approxBytes: number;
  width: number;
  height: number;
}

const TARGET_DATA_URL_MAX = 220_000;
const HARD_DATA_URL_MAX = CADENCE_LIMITS.MOTIVATION_IMAGE_DATA_URL_MAX;
const MAX_DIMENSION_STEPS = [1024, 800, 640, 480];
const QUALITY_STEPS = [0.82, 0.72, 0.6, 0.5, 0.4, 0.32];

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const b64Len = dataUrl.length - (commaIdx + 1);
  return Math.max(0, Math.round((b64Len * 3) / 4));
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function isValidMotivationImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > CADENCE_LIMITS.MOTIVATION_IMAGE_URL_MAX) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeMotivationImageUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return isValidMotivationImageUrl(trimmed) ? trimmed : null;
}

export function isValidMotivationDataUrl(raw?: string | null): boolean {
  if (!raw || raw.length > HARD_DATA_URL_MAX) return false;
  return /^data:image\/(jpeg|jpg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(raw);
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode this image file. Try a JPEG, PNG, or WebP photo.'));
    img.src = src;
  });
}

/**
 * Resizes and compresses a selected photo client-side into a compact JPEG data URL
 * so all 3 Motivation images fit safely inside Cloud Firestore, localStorage, and
 * Android Wi-Fi LAN sync payloads.
 */
export async function compressMotivationImageFile(file: File): Promise<CompressedMotivationImage> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (JPEG, PNG, or WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(objectUrl);
    const srcW = Math.max(1, img.naturalWidth || img.width);
    const srcH = Math.max(1, img.naturalHeight || img.height);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is not available in this browser.');
    }

    let bestDataUrl = '';
    let bestW = srcW;
    let bestH = srcH;

    for (const maxDim of MAX_DIMENSION_STEPS) {
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      for (const quality of QUALITY_STEPS) {
        const candidate = canvas.toDataURL('image/jpeg', quality);
        bestDataUrl = candidate;
        bestW = w;
        bestH = h;
        if (candidate.length <= TARGET_DATA_URL_MAX) {
          return {
            dataUrl: candidate,
            approxBytes: estimateDataUrlBytes(candidate),
            width: w,
            height: h,
          };
        }
      }
    }

    if (!bestDataUrl || bestDataUrl.length > HARD_DATA_URL_MAX) {
      throw new Error('This image could not be compressed small enough for sync. Please pick a simpler photo.');
    }

    return {
      dataUrl: bestDataUrl,
      approxBytes: estimateDataUrlBytes(bestDataUrl),
      width: bestW,
      height: bestH,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
