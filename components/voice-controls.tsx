'use client';

import { useEffect, useId, useRef, useState } from 'react';

export type SpeechLang = 'vi' | 'en';

type SpeechPlayState = 'idle' | 'loading' | 'playing';

type SttStatus = {
  sttEnabled: boolean;
  provider: string | null;
};

type SpeechRecognitionAlternativeLike = {
  transcript: string;
};

type SpeechRecognitionResultLike = {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
};

type SpeechRecognitionErrorEventLike = {
  error: string;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

/**
 * Strip RichText highlight/underline/bold markers and normalize newlines
 * so TTS reads clean natural sentences.
 */
export function stripSpeechMarkers(raw: string): string {
  return raw
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ==================== Singleton HTML5 Audio Manager ==================== */

const MAX_AUDIO_CACHE = 140;
const DEFAULT_TTS_SPEED = 1.3;
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

type PitchPreservingAudioElement = HTMLAudioElement & {
  preservesPitch?: boolean;
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
};

function applyAudioPlaybackSpeed(audio: HTMLAudioElement, rate = DEFAULT_TTS_SPEED): void {
  const pitchEl = audio as PitchPreservingAudioElement;
  try {
    pitchEl.preservesPitch = true;
    pitchEl.mozPreservesPitch = true;
    pitchEl.webkitPreservesPitch = true;
  } catch {
    // Ignore pitch-preservation errors on unsupported browsers
  }
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
}
const audioUrlCache = new Map<string, string>();
const playbackListeners = new Set<() => void>();

let activeClipId: string | null = null;
let activePlayState: SpeechPlayState = 'idle';
let activeAudio: HTMLAudioElement | null = null;
let activeAbort: AbortController | null = null;

function notifyPlaybackListeners(): void {
  playbackListeners.forEach((listener) => listener());
}

function getPlaybackSnapshot(): { clipId: string | null; state: SpeechPlayState } {
  return { clipId: activeClipId, state: activePlayState };
}

function cacheAudioUrl(key: string, url: string): void {
  if (audioUrlCache.size >= MAX_AUDIO_CACHE) {
    const oldestKey = audioUrlCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldUrl = audioUrlCache.get(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      audioUrlCache.delete(oldestKey);
    }
  }
  audioUrlCache.set(key, url);
}

export function stopAllSpeech(): void {
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  if (activeAudio) {
    activeAudio.onended = null;
    activeAudio.onerror = null;
    activeAudio.onpause = null;
    activeAudio.onloadedmetadata = null;
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // Ignore audio element reset errors
    }
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
  if (activeClipId !== null || activePlayState !== 'idle') {
    activeClipId = null;
    activePlayState = 'idle';
    notifyPlaybackListeners();
  }
}

function speakWithBrowserFallback(clipId: string, cleanText: string, lang: SpeechLang): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    if (activeClipId === clipId) {
      activeClipId = null;
      activePlayState = 'idle';
      notifyPlaybackListeners();
    }
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = lang === 'en' ? 'en-US' : 'vi-VN';
    utterance.rate = DEFAULT_TTS_SPEED;

    const finish = () => {
      if (activeClipId === clipId) {
        activeClipId = null;
        activePlayState = 'idle';
        notifyPlaybackListeners();
      }
    };

    utterance.onend = finish;
    utterance.onerror = finish;

    activeClipId = clipId;
    activePlayState = 'playing';
    notifyPlaybackListeners();
    window.speechSynthesis.speak(utterance);
  } catch {
    if (activeClipId === clipId) {
      activeClipId = null;
      activePlayState = 'idle';
      notifyPlaybackListeners();
    }
  }
}

async function playSpeechClip(clipId: string, rawText: string, lang: SpeechLang): Promise<void> {
  const cleanText = stripSpeechMarkers(rawText);
  if (!cleanText) return;

  if (activeClipId === clipId && activePlayState !== 'idle') {
    stopAllSpeech();
    return;
  }

  stopAllSpeech();

  const cacheKey = `${lang}:${cleanText}`;
  const audio = new Audio();
  audio.preload = 'auto';
  applyAudioPlaybackSpeed(audio);

  const attachAudioHandlers = (el: HTMLAudioElement) => {
    const clearIfCurrent = () => {
      if (activeAudio === el && activeClipId === clipId) {
        activeAudio = null;
        activeClipId = null;
        activePlayState = 'idle';
        notifyPlaybackListeners();
      }
    };
    el.onloadedmetadata = () => {
      applyAudioPlaybackSpeed(el);
    };
    el.onended = clearIfCurrent;
    el.onerror = clearIfCurrent;
  };

  const cachedUrl = audioUrlCache.get(cacheKey);
  if (cachedUrl) {
    activeClipId = clipId;
    activePlayState = 'playing';
    activeAudio = audio;
    attachAudioHandlers(audio);
    notifyPlaybackListeners();
    audio.src = cachedUrl;
    applyAudioPlaybackSpeed(audio);
    try {
      await audio.play();
      applyAudioPlaybackSpeed(audio);
    } catch {
      if (activeClipId === clipId) {
        speakWithBrowserFallback(clipId, cleanText, lang);
      }
    }
    return;
  }

  const controller = new AbortController();
  activeClipId = clipId;
  activePlayState = 'loading';
  activeAudio = audio;
  activeAbort = controller;
  notifyPlaybackListeners();

  // Unlock HTML5 audio synchronously inside the click gesture for iOS Safari / WebViews
  try {
    audio.src = SILENT_WAV_DATA_URI;
    const unlockPromise = audio.play();
    if (unlockPromise) {
      unlockPromise
        .then(() => {
          if (audio.src === SILENT_WAV_DATA_URI) {
            audio.pause();
          }
        })
        .catch(() => {});
    }
  } catch {
    // Ignore unlock failures on browsers that do not need it
  }

  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText, lang }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`TTS HTTP ${res.status}`);
    }

    const blob = await res.blob();
    if (blob.size < 100) {
      throw new Error('TTS returned empty audio');
    }

    if (activeAbort !== controller || activeClipId !== clipId) {
      return;
    }

    const objectUrl = URL.createObjectURL(blob);
    cacheAudioUrl(cacheKey, objectUrl);

    activeAbort = null;
    activePlayState = 'playing';
    attachAudioHandlers(audio);
    notifyPlaybackListeners();

    audio.src = objectUrl;
    applyAudioPlaybackSpeed(audio);
    await audio.play();
    applyAudioPlaybackSpeed(audio);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    if (activeClipId !== clipId) {
      return;
    }
    activeAbort = null;
    activeAudio = null;
    speakWithBrowserFallback(clipId, cleanText, lang);
  }
}

/* ==================== Shared STT Status Loader ==================== */

let sttStatusPromise: Promise<SttStatus> | null = null;
let cachedSttStatus: SttStatus | null = null;

function fetchSttStatus(): Promise<SttStatus> {
  if (cachedSttStatus) return Promise.resolve(cachedSttStatus);
  if (!sttStatusPromise) {
    sttStatusPromise = fetch('/api/stt')
      .then((res) => (res.ok ? res.json() : { sttEnabled: false, provider: null }))
      .then((data: Partial<SttStatus>) => {
        const status: SttStatus = {
          sttEnabled: Boolean(data.sttEnabled),
          provider: typeof data.provider === 'string' ? data.provider : null,
        };
        cachedSttStatus = status;
        return status;
      })
      .catch(() => {
        const fallback: SttStatus = { sttEnabled: false, provider: null };
        cachedSttStatus = fallback;
        return fallback;
      });
  }
  return sttStatusPromise;
}

function pickSupportedAudioMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore unsupported probe
    }
  }
  return '';
}

function extensionForMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'mp4';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  return 'webm';
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/* ==================== <SpeakButton /> ==================== */

export function SpeakButton({
  text,
  lang = 'vi',
  label,
  compact = false,
  className = '',
  ariaLabel,
}: {
  text: string;
  lang?: SpeechLang;
  label?: string;
  compact?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const clipId = useId();
  const [snap, setSnap] = useState(getPlaybackSnapshot);

  useEffect(() => {
    const sync = () => setSnap(getPlaybackSnapshot());
    playbackListeners.add(sync);
    sync();
    return () => {
      playbackListeners.delete(sync);
      if (activeClipId === clipId) {
        stopAllSpeech();
      }
    };
  }, [clipId]);

  const isMine = snap.clipId === clipId;
  const isLoading = isMine && snap.state === 'loading';
  const isPlaying = isMine && snap.state === 'playing';
  const defaultLabel = label ?? 'Nghe';

  const accessibleLabel =
    ariaLabel ??
    (isPlaying
      ? 'Dừng đọc'
      : isLoading
        ? 'Đang tải giọng đọc'
        : `${defaultLabel}${lang === 'en' ? ' (tiếng Anh)' : ''}`);

  const buttonClasses = [
    'voice-speak-btn',
    compact ? 'is-compact' : '',
    isLoading ? 'is-loading' : '',
    isPlaying ? 'is-playing' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={buttonClasses}
      aria-label={accessibleLabel}
      aria-pressed={isPlaying}
      title={accessibleLabel}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void playSpeechClip(clipId, text, lang);
      }}
    >
      {isLoading ? (
        <>
          <span className="voice-spinner" aria-hidden="true" />
          {!compact ? <span>Đang tải...</span> : null}
        </>
      ) : isPlaying ? (
        <>
          <span className="voice-icon" aria-hidden="true">
            ⏹
          </span>
          {!compact ? <span>Dừng</span> : null}
        </>
      ) : (
        <>
          <span className="voice-icon" aria-hidden="true">
            🔊
          </span>
          {!compact ? <span>{defaultLabel}</span> : null}
        </>
      )}
    </button>
  );
}

/* ==================== <VoiceInputButton /> ==================== */

const MAX_RECORDING_SECONDS = 90;

export function VoiceInputButton({
  lang = 'vi',
  disabled = false,
  onTranscript,
}: {
  lang?: SpeechLang;
  disabled?: boolean;
  onTranscript: (text: string) => void;
}) {
  const [sttStatus, setSttStatus] = useState<SttStatus | null>(cachedSttStatus);
  const [phase, setPhase] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const browserTranscriptRef = useRef<string>('');
  const noticeTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    void fetchSttStatus().then((status) => {
      if (mountedRef.current) setSttStatus(status);
    });
    return () => {
      mountedRef.current = false;
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      try {
        recorderRef.current?.stop();
      } catch {
        // Ignore
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore
      }
    };
  }, []);

  useEffect(() => {
    if (phase !== 'recording') return;
    setSeconds(0);
    let elapsed = 0;
    const id = window.setInterval(() => {
      elapsed += 1;
      setSeconds(elapsed);
      if (elapsed >= MAX_RECORDING_SECONDS) {
        stopRecording();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  function showNotice(msg: string) {
    if (!mountedRef.current) return;
    setNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setNotice(null);
    }, 7000);
  }

  function releaseMediaStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        releaseMediaStream();
        if (mountedRef.current) setPhase('idle');
      }
      return;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        if (mountedRef.current) setPhase('idle');
      }
    }
  }

  function startBrowserRecognition(): boolean {
    if (typeof window === 'undefined') return false;
    const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Ctor) return false;

    try {
      const recognition = new Ctor();
      recognition.lang = lang === 'en' ? 'en-US' : 'vi-VN';
      recognition.continuous = true;
      recognition.interimResults = false;
      browserTranscriptRef.current = '';

      recognition.onresult = (event) => {
        let piece = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          if (res.isFinal && res[0]?.transcript) {
            piece += `${res[0].transcript.trim()} `;
          }
        }
        if (piece.trim()) {
          browserTranscriptRef.current = `${browserTranscriptRef.current} ${piece.trim()}`.trim();
        }
      };

      recognition.onerror = (event) => {
        if (!mountedRef.current) return;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          showNotice('Trình duyệt chưa được cấp quyền Micro. Em hãy cho phép dùng Micro rồi thử lại nhé.');
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          showNotice('Không nhận diện được giọng nói trên trình duyệt này. Em thử nói lại hoặc gõ tay nhé.');
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (!mountedRef.current) return;
        const text = browserTranscriptRef.current.trim();
        browserTranscriptRef.current = '';
        setPhase('idle');
        if (text) {
          onTranscript(text);
        } else {
          showNotice('Chưa nghe rõ lời nói, em hãy bấm lại và nói rõ hơn nhé.');
        }
      };

      recognitionRef.current = recognition;
      setNotice(null);
      setPhase('recording');
      recognition.start();
      return true;
    } catch {
      return false;
    }
  }

  async function startServerRecording() {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      if (!startBrowserRecognition()) {
        showNotice('Trình duyệt không hỗ trợ ghi âm trực tiếp. Em hãy mở bằng Chrome hoặc Safari mới nhất nhé.');
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const actualMime = recorder.mimeType || mimeType || chunksRef.current[0]?.type || 'audio/webm';
        const audioBlob = new Blob(chunksRef.current, { type: actualMime });
        chunksRef.current = [];
        recorderRef.current = null;
        releaseMediaStream();

        if (!mountedRef.current) return;
        if (audioBlob.size < 200) {
          setPhase('idle');
          showNotice('Đoạn ghi âm quá ngắn. Em hãy bấm ghi âm, nói câu trả lời rồi mới bấm dừng nhé.');
          return;
        }

        setPhase('transcribing');
        try {
          const ext = extensionForMime(actualMime);
          const form = new FormData();
          form.append('audio', audioBlob, `recording.${ext}`);
          form.append('lang', lang);

          const res = await fetch('/api/stt', {
            method: 'POST',
            body: form,
          });
          const data = (await res.json().catch(() => ({}))) as {
            text?: string;
            error?: string;
            needsKey?: boolean;
          };

          if (!mountedRef.current) return;
          setPhase('idle');

          if (res.ok && data.text?.trim()) {
            onTranscript(data.text.trim());
          } else if (res.ok) {
            showNotice('Chưa nghe rõ lời nói, em hãy nói to và rõ hơn nhé.');
          } else if (data.needsKey) {
            showNotice(
              'Để bật nhập giọng nói trên mọi điện thoại, thêm khóa miễn phí GEMINI_API_KEY hoặc GROQ_API_KEY vào cấu hình máy chủ.',
            );
          } else {
            showNotice(data.error ?? 'Không chuyển được giọng nói sang chữ. Em hãy thử lại nhé.');
          }
        } catch {
          if (!mountedRef.current) return;
          setPhase('idle');
          showNotice('Lỗi kết nối khi nhận diện giọng nói. Em kiểm tra mạng rồi thử lại nhé.');
        }
      };

      setNotice(null);
      setPhase('recording');
      recorder.start();
    } catch (err) {
      releaseMediaStream();
      if (!mountedRef.current) return;
      setPhase('idle');
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        showNotice('Trình duyệt chưa được cấp quyền Micro. Em hãy bấm "Cho phép" Micro rồi thử lại nhé.');
      } else {
        showNotice('Không mở được Micro trên thiết bị này. Em kiểm tra quyền Micro hoặc gõ tay nhé.');
      }
    }
  }

  async function handleToggle() {
    if (disabled || phase === 'transcribing') return;

    if (phase === 'recording') {
      stopRecording();
      return;
    }

    stopAllSpeech();
    const status = sttStatus ?? (await fetchSttStatus());
    if (!mountedRef.current) return;
    setSttStatus(status);

    if (status.sttEnabled) {
      await startServerRecording();
      return;
    }

    if (startBrowserRecognition()) {
      return;
    }

    showNotice(
      'Thiết bị chưa hỗ trợ nhận diện giọng nói trực tiếp. Để dùng nhập giọng nói trên mọi điện thoại (kể cả iPhone/Zalo), hãy thêm khóa miễn phí GEMINI_API_KEY hoặc GROQ_API_KEY trên máy chủ.',
    );
  }

  return (
    <div className="voice-input-wrap">
      <button
        type="button"
        disabled={disabled || phase === 'transcribing'}
        className={`voice-input-btn ${phase === 'recording' ? 'is-recording' : ''} ${
          phase === 'transcribing' ? 'is-transcribing' : ''
        }`}
        onClick={() => void handleToggle()}
        aria-pressed={phase === 'recording'}
      >
        {phase === 'recording' ? (
          <>
            <span className="voice-rec-dot" aria-hidden="true" />
            <span>Đang ghi âm... Bấm để dừng</span>
            <span className="voice-rec-timer">{formatDuration(seconds)}</span>
          </>
        ) : phase === 'transcribing' ? (
          <>
            <span className="voice-spinner" aria-hidden="true" />
            <span>Đang chuyển giọng nói...</span>
          </>
        ) : (
          <>
            <span className="voice-icon" aria-hidden="true">
              🎙️
            </span>
            <span>Nói câu trả lời</span>
          </>
        )}
      </button>

      {notice ? (
        <p className="voice-notice" role="status" aria-live="polite">
          <span>{notice}</span>
          <button
            type="button"
            className="voice-notice-close"
            aria-label="Đóng thông báo"
            onClick={() => setNotice(null)}
          >
            ✕
          </button>
        </p>
      ) : null}
    </div>
  );
}
