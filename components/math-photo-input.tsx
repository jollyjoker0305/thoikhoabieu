'use client';

import { useEffect, useId, useRef, useState } from 'react';

const MAX_UPLOAD_SIDE = 1280;
const UPLOAD_JPEG_QUALITY = 0.78;
const MAX_THUMB_SIDE = 480;
const THUMB_JPEG_QUALITY = 0.65;

export type MathPhotoInputProps = {
  disabled: boolean;
  imageDataUrl?: string;
  onChange: (uploadDataUrl: string | null, thumbDataUrl: string | null) => void;
};

function renderResizedJpeg(img: HTMLImageElement, maxSide: number, quality: number): string {
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) {
    throw new Error('Không đọc được kích thước ảnh.');
  }

  const longest = Math.max(naturalW, naturalH);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const targetW = Math.max(1, Math.round(naturalW * scale));
  const targetH = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  }

  // White backdrop ensures transparent PNGs stay readable as JPEG
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  if (!dataUrl || !dataUrl.startsWith('data:image/jpeg;base64,')) {
    throw new Error('Không thể nén ảnh bài làm.');
  }
  return dataUrl;
}

function compressPhotoFile(file: File): Promise<{ uploadDataUrl: string; thumbDataUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };

    img.onload = () => {
      try {
        const uploadDataUrl = renderResizedJpeg(img, MAX_UPLOAD_SIDE, UPLOAD_JPEG_QUALITY);
        const thumbDataUrl = renderResizedJpeg(img, MAX_THUMB_SIDE, THUMB_JPEG_QUALITY);
        cleanup();
        resolve({ uploadDataUrl, thumbDataUrl });
      } catch (err) {
        cleanup();
        reject(err instanceof Error ? err : new Error('Không thể xử lý ảnh này.'));
      }
    };

    img.onerror = () => {
      cleanup();
      reject(new Error('Không đọc được tệp ảnh. Em hãy chọn ảnh JPG/PNG rõ nét nhé.'));
    };

    img.src = objectUrl;
  });
}

function formatDataUrlSize(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return '';
  const base64 = dataUrl.slice(commaIdx + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const bytes = Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function MathPhotoInput({ disabled, imageDataUrl, onChange }: MathPhotoInputProps) {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const labelId = useId();

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  useEffect(() => {
    if (!imageDataUrl && lightboxOpen) {
      setLightboxOpen(false);
    }
  }, [imageDataUrl, lightboxOpen]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset input value immediately so the user can re-pick the same photo if needed
    e.target.value = '';
    if (!file || disabled) return;

    if (file.type && !file.type.startsWith('image/')) {
      setErrorMsg('Tệp vừa chọn không phải là ảnh. Em hãy chọn ảnh chụp bài làm nhé.');
      return;
    }

    setErrorMsg(null);
    setProcessing(true);
    try {
      const { uploadDataUrl, thumbDataUrl } = await compressPhotoFile(file);
      onChange(uploadDataUrl, thumbDataUrl);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không thể đọc ảnh này. Em hãy thử chụp lại hoặc chọn ảnh khác nhé.',
      );
    } finally {
      setProcessing(false);
    }
  }

  function handleClear() {
    if (disabled) return;
    setErrorMsg(null);
    setLightboxOpen(false);
    onChange(null, null);
  }

  if (disabled && !imageDataUrl) {
    return null;
  }

  const sizeLabel = imageDataUrl ? formatDataUrlSize(imageDataUrl) : '';

  return (
    <div className={`math-photo-box ${imageDataUrl ? 'has-photo' : ''}`} aria-labelledby={labelId}>
      {!disabled ? (
        <>
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="math-photo-hidden-input"
            aria-label="Chụp ảnh bài làm"
            onChange={handleFileChange}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            className="math-photo-hidden-input"
            aria-label="Chọn ảnh bài làm từ máy"
            onChange={handleFileChange}
          />
        </>
      ) : null}

      {!imageDataUrl ? (
        <div className="math-photo-empty">
          <div className="math-photo-empty-head">
            <span id={labelId} className="math-photo-title">
              Nộp ảnh bài giải viết tay (Toán)
            </span>
            <span className="math-photo-hint">
              Viết bài ra giấy rồi chụp rõ nét — AI sẽ đọc từng bước giải và chấm theo barem.
            </span>
          </div>
          <div className="math-photo-actions">
            <button
              type="button"
              className="btn math-photo-btn math-photo-btn-camera"
              disabled={disabled || processing}
              onClick={() => cameraInputRef.current?.click()}
            >
              {processing ? '⏳ Đang nén ảnh...' : '📷 Chụp ảnh bài làm'}
            </button>
            <button
              type="button"
              className="btn math-photo-btn math-photo-btn-gallery"
              disabled={disabled || processing}
              onClick={() => galleryInputRef.current?.click()}
            >
              🖼️ Chọn ảnh
            </button>
          </div>
        </div>
      ) : (
        <div className="math-photo-attached">
          <button
            type="button"
            className="math-photo-thumb-btn"
            aria-label="Xem phóng to ảnh bài làm"
            title="Bấm để phóng to ảnh bài làm"
            onClick={() => setLightboxOpen(true)}
          >
            <img src={imageDataUrl} alt="Ảnh bài làm viết tay của học sinh" className="math-photo-thumb" />
            <span className="math-photo-zoom-badge" aria-hidden="true">
              🔍 Phóng to
            </span>
          </button>

          <div className="math-photo-meta">
            <div className="math-photo-meta-text">
              <strong id={labelId}>Ảnh bài làm đã đính kèm</strong>
              <span className="math-photo-size">
                {sizeLabel ? `JPEG • ${sizeLabel}` : 'Đã nén sẵn sàng gửi AI'} • Bấm vào ảnh để xem lớn
              </span>
            </div>

            {!disabled ? (
              <div className="math-photo-attached-actions">
                <button
                  type="button"
                  className="btn math-photo-btn-sm"
                  disabled={processing}
                  onClick={() => galleryInputRef.current?.click()}
                >
                  {processing ? '⏳ Đang xử lý...' : '📷 Đổi ảnh'}
                </button>
                <button
                  type="button"
                  className="btn math-photo-btn-sm math-photo-btn-remove"
                  disabled={processing}
                  onClick={handleClear}
                >
                  ✕ Xóa ảnh
                </button>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {errorMsg ? (
        <p className="math-photo-error" role="alert">
          {errorMsg}
        </p>
      ) : null}

      {lightboxOpen && imageDataUrl ? (
        <div
          className="math-photo-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh bài làm phóng to"
          onClick={() => setLightboxOpen(false)}
        >
          <div className="math-photo-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <div className="math-photo-lightbox-head">
              <strong>Ảnh bài làm viết tay {sizeLabel ? `(${sizeLabel})` : ''}</strong>
              <button
                type="button"
                className="btn math-photo-lightbox-close"
                aria-label="Đóng xem ảnh"
                onClick={() => setLightboxOpen(false)}
              >
                ✕ Đóng
              </button>
            </div>
            <img src={imageDataUrl} alt="Ảnh bài làm phóng to" className="math-photo-lightbox-img" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
