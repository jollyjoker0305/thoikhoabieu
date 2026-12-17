'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import QRCode from 'qrcode';
import { SiteNav } from '@/components/site-nav';
import {
  THU_HO_MONTHS,
  formatVnd,
  normalizeSearch,
  type ThuHoPayload,
  type ThuHoStudent,
  type ThuHoSummary,
  type ThuHoWebhookLog,
  type ThuHoWebhookLogStatus,
} from '@/lib/thu-ho-data';
import { generateEMVQRCode } from '@/lib/vietqr';

type TabId = 'lookup' | 'admin';
type FilterId = 'all' | 'unpaid' | 'paid';

interface QueuedPaymentUpdate {
  studentId: string;
  studentName: string;
  paid: boolean;
  note: string;
  changedPaid: boolean;
}

function recomputeSummary(students: readonly ThuHoStudent[]): ThuHoSummary {
  let paidCount = 0;
  let totalMonths = 0;
  let totalAmount = 0;
  let paidAmount = 0;
  for (const student of students) {
    totalMonths += student.monthCount;
    totalAmount += student.amount;
    if (student.paid) {
      paidCount += 1;
      paidAmount += student.amount;
    }
  }
  return {
    totalStudents: students.length,
    paidCount,
    unpaidCount: students.length - paidCount,
    totalMonths,
    totalAmount,
    paidAmount,
    unpaidAmount: totalAmount - paidAmount,
  };
}

function formatPaidDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatPaidConfirmation(iso: string | null): string {
  if (!iso) return 'Đã xác nhận đóng';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Đã xác nhận đóng';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(date);
    const getPart = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value ?? '';
    const hh = getPart('hour');
    const mm = getPart('minute');
    const dd = getPart('day');
    const mo = getPart('month');
    const yyyy = getPart('year');
    if (hh && mm && dd && mo && yyyy) {
      return `Đã xác nhận đóng vào lúc ${hh}:${mm} ngày ${dd}/${mo}/${yyyy}`;
    }
  } catch {
    // Fallback below if timeZone formatting is unavailable.
  }
  return 'Đã xác nhận đóng';
}

function formatWebhookTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const getPart = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value ?? '';
    const hh = getPart('hour');
    const mm = getPart('minute');
    const dd = getPart('day');
    const mo = getPart('month');
    if (hh && mm && dd && mo) return `${hh}:${mm} ${dd}/${mo}`;
  } catch {
    // Fallback below.
  }
  return '';
}

function webhookStatusMeta(status: ThuHoWebhookLogStatus): { label: string; className: string } {
  switch (status) {
    case 'matched':
      return { label: '✓ Tự động', className: 'is-matched' };
    case 'pending_review':
      return { label: '⚠ Chờ duyệt', className: 'is-pending' };
    case 'already_paid':
      return { label: 'Đã đóng trước đó', className: 'is-already' };
    case 'resolved':
      return { label: '✓ Đã duyệt tay', className: 'is-resolved' };
    case 'dismissed':
      return { label: 'Đã bỏ qua', className: 'is-dismissed' };
  }
}

function formatMonthsShort(months: readonly number[]): string {
  if (months.length === 0) return '';
  if (months.length === 1) return `T${months[0]}`;
  const isContiguous = months.every((m, idx) => idx === 0 || m === months[idx - 1] + 1);
  if (isContiguous && months.length >= 3) {
    return `T${months[0]}–T${months[months.length - 1]}`;
  }
  return months.map((m) => `T${m}`).join(', ');
}

function qrDownloadFilename(student: ThuHoStudent): string {
  const base = student.transferContent
    .replace(/\s+ToanTA$/i, '')
    .trim()
    .replace(/\s+/g, '-');
  return `QR-${base}.png`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below.
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function ThuHoClient({
  initialData,
  initialUser,
}: {
  initialData: ThuHoPayload;
  initialUser: string | null;
}) {
  const [data, setData] = useState<ThuHoPayload>(initialData);
  const [tab, setTab] = useState<TabId>('lookup');
  const [adminUser, setAdminUser] = useState<string | null>(initialUser);

  // Lookup state
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string>('');
  const qrCardRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Admin state
  const [adminQuery, setAdminQuery] = useState('');
  const [filter, setFilter] = useState<FilterId>('all');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const pendingQueueRef = useRef<Map<string, QueuedPaymentUpdate>>(new Map());
  const inFlightRef = useRef<Map<string, QueuedPaymentUpdate>>(new Map());
  const isFlushingRef = useRef(false);
  const lastConfirmedRef = useRef<ThuHoPayload>(initialData);

  // Admin webhook logs state
  const [webhookLogs, setWebhookLogs] = useState<ThuHoWebhookLog[]>(initialData.webhookLogs ?? []);
  const [logsOpen, setLogsOpen] = useState(false);
  const [logsLoading, setLogsLoading] = useState(false);
  const logsAutoOpenedRef = useRef(false);
  const [logSelections, setLogSelections] = useState<Record<string, string>>({});
  const [resolvingLogIds, setResolvingLogIds] = useState<Set<string>>(() => new Set());

  // Auth form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Toast
  const [toast, setToast] = useState('');
  const toastTimerRef = useRef<number | null>(null);

  function showToast(message: string) {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2400);
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const selectedStudent = useMemo(
    () => (selectedId ? data.students.find((s) => s.id === selectedId) ?? null : null),
    [data.students, selectedId],
  );

  // Generate QR client-side whenever selected student changes
  useEffect(() => {
    let cancelled = false;
    if (!selectedStudent || selectedStudent.paid) {
      setQrDataUrl('');
      setQrError('');
      return;
    }

    setQrError('');
    try {
      const emvString = generateEMVQRCode(
        data.bank.code,
        data.bank.account,
        selectedStudent.amount,
        selectedStudent.transferContent,
      );
      QRCode.toDataURL(emvString, {
        width: 320,
        margin: 2,
        errorCorrectionLevel: 'M',
      })
        .then((url) => {
          if (!cancelled) setQrDataUrl(url);
        })
        .catch(() => {
          if (!cancelled) setQrError('Không tạo được mã QR. Vui lòng thử lại.');
        });
    } catch {
      setQrError('Không tạo được mã QR.');
    }

    return () => {
      cancelled = true;
    };
  }, [data.bank.account, data.bank.code, selectedStudent]);

  const filteredLookup = useMemo(() => {
    const norm = normalizeSearch(query);
    if (!norm) return data.students;
    return data.students.filter(
      (s) => normalizeSearch(s.name).includes(norm) || String(s.stt) === norm,
    );
  }, [data.students, query]);

  const filteredAdmin = useMemo(() => {
    const norm = normalizeSearch(adminQuery);
    return data.students.filter((s) => {
      if (filter === 'paid' && !s.paid) return false;
      if (filter === 'unpaid' && s.paid) return false;
      if (!norm) return true;
      return (
        normalizeSearch(s.name).includes(norm) ||
        normalizeSearch(s.note).includes(norm) ||
        String(s.stt) === norm
      );
    });
  }, [adminQuery, data.students, filter]);

  const progressPct =
    data.summary.totalStudents > 0
      ? Math.round((data.summary.paidCount / data.summary.totalStudents) * 100)
      : 0;

  const pendingLogCount = useMemo(
    () => webhookLogs.filter((log) => log.status === 'pending_review').length,
    [webhookLogs],
  );

  const studentsForSelect = useMemo(() => {
    const unpaid = data.students.filter((s) => !s.paid);
    const paid = data.students.filter((s) => s.paid);
    return [...unpaid, ...paid];
  }, [data.students]);

  function handleSelectStudent(student: ThuHoStudent) {
    setSelectedId(student.id);
    if (typeof window !== 'undefined' && window.innerWidth <= 860) {
      window.setTimeout(() => {
        qrCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }

  async function handleCopy(key: string, value: string, label: string) {
    const ok = await copyText(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? '' : prev));
      }, 1800);
      showToast(`Đã chép ${label}`);
    } else {
      showToast('Không sao chép được, vui lòng chép thủ công');
    }
  }

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    if (authBusy) return;
    setAuthBusy(true);
    setLoginError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setLoginError(json.error || 'Sai tên đăng nhập hoặc mật khẩu');
        return;
      }
      const meRes = await fetch('/api/auth/me', { cache: 'no-store' });
      const meJson = (await meRes.json().catch(() => ({}))) as { ok?: boolean; user?: string };
      setAdminUser(meJson.user || username || 'ad');
      setPassword('');
      setNoteDrafts({});
      showToast('Đã đăng nhập quản trị');

      // Refresh latest state (including admin webhookLogs) on login
      await refreshAdminState();
    } catch {
      setLoginError('Lỗi kết nối. Vui lòng thử lại.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setAdminUser(null);
      setWebhookLogs([]);
      setLogsOpen(false);
      logsAutoOpenedRef.current = false;
      setLogSelections({});
      setAuthBusy(false);
      showToast('Đã đăng xuất');
    }
  }

  function syncPendingIds() {
    const next = new Set<string>();
    for (const id of inFlightRef.current.keys()) next.add(id);
    for (const id of pendingQueueRef.current.keys()) next.add(id);
    setPendingIds(next);
  }

  const mergeWithPending = useCallback((base: ThuHoPayload): ThuHoPayload => {
    if (pendingQueueRef.current.size === 0 && inFlightRef.current.size === 0) {
      return base;
    }
    const optimisticNow = new Date().toISOString();
    const students = base.students.map((student) => {
      const override = pendingQueueRef.current.get(student.id) ?? inFlightRef.current.get(student.id);
      if (!override) return student;
      return {
        ...student,
        paid: override.paid,
        paidAt: override.paid ? (student.paid && student.paidAt ? student.paidAt : optimisticNow) : null,
        note: override.note,
      };
    });
    return {
      ...base,
      summary: recomputeSummary(students),
      students,
    };
  }, []);

  const refreshAdminState = useCallback(
    async (notify = false) => {
      setLogsLoading(true);
      try {
        const fresh = await fetch('/api/thu-ho', { cache: 'no-store' });
        if (!fresh.ok) return;
        const payload = (await fresh.json()) as ThuHoPayload;
        lastConfirmedRef.current = payload;
        setData(mergeWithPending(payload));
        const nextLogs = Array.isArray(payload.webhookLogs) ? payload.webhookLogs : [];
        setWebhookLogs(nextLogs);
        if (!logsAutoOpenedRef.current && nextLogs.some((l) => l.status === 'pending_review')) {
          logsAutoOpenedRef.current = true;
          setLogsOpen(true);
        }
        if (notify) showToast('Đã làm mới nhật ký');
      } catch {
        if (notify) showToast('Không thể làm mới dữ liệu');
      } finally {
        setLogsLoading(false);
      }
    },
    [mergeWithPending],
  );

  useEffect(() => {
    if (adminUser && tab === 'admin') {
      void refreshAdminState(false);
    }
  }, [adminUser, tab, refreshAdminState]);

  async function handleResolveLog(log: ThuHoWebhookLog, assign: boolean) {
    if (resolvingLogIds.has(log.id)) return;
    const chosenStudentId = assign
      ? (logSelections[log.id] ?? log.studentId ?? log.candidateIds?.[0] ?? '')
      : '';
    if (assign && !chosenStudentId) {
      showToast('Vui lòng chọn học sinh trước khi gán');
      return;
    }

    setResolvingLogIds((prev) => {
      const next = new Set(prev);
      next.add(log.id);
      return next;
    });

    try {
      const res = await fetch('/api/thu-ho', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          assign
            ? { action: 'resolveLog', logId: log.id, studentId: chosenStudentId, markPaid: true }
            : { action: 'resolveLog', logId: log.id, markPaid: false },
        ),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<ThuHoPayload> & {
        ok?: boolean;
        error?: string;
      };

      if (res.status === 401) {
        setAdminUser(null);
        setWebhookLogs([]);
        showToast('Phiên đăng nhập đã hết hạn');
        return;
      }

      if (!res.ok || !json.ok || !json.students || !json.summary) {
        showToast(json.error || 'Không xử lý được mục nhật ký');
        return;
      }

      const confirmed: ThuHoPayload = {
        bank: json.bank ?? lastConfirmedRef.current.bank,
        feePerMonth: json.feePerMonth ?? lastConfirmedRef.current.feePerMonth,
        updatedAt: json.updatedAt ?? null,
        summary: json.summary,
        students: json.students,
      };
      lastConfirmedRef.current = confirmed;
      setData(mergeWithPending(confirmed));
      if (Array.isArray(json.webhookLogs)) {
        setWebhookLogs(json.webhookLogs);
      }
      setLogSelections((prev) => {
        if (!(log.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[log.id];
        return copy;
      });
      showToast(assign ? 'Đã gán & đánh dấu đã đóng' : 'Đã bỏ qua giao dịch');
    } catch {
      showToast('Lỗi mạng, chưa xử lý được');
    } finally {
      setResolvingLogIds((prev) => {
        const next = new Set(prev);
        next.delete(log.id);
        return next;
      });
    }
  }

  async function flushPaymentQueue() {
    if (isFlushingRef.current) return;
    isFlushingRef.current = true;
    try {
      while (pendingQueueRef.current.size > 0) {
        const batch = Array.from(pendingQueueRef.current.values());
        pendingQueueRef.current.clear();
        inFlightRef.current = new Map(batch.map((item) => [item.studentId, item]));
        syncPendingIds();

        try {
          const res = await fetch('/api/thu-ho', {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              updates: batch.map(({ studentId, paid, note }) => ({ studentId, paid, note })),
            }),
          });
          const json = (await res.json().catch(() => ({}))) as Partial<ThuHoPayload> & {
            ok?: boolean;
            error?: string;
          };

          if (res.status === 401) {
            inFlightRef.current.clear();
            pendingQueueRef.current.clear();
            setData(lastConfirmedRef.current);
            setAdminUser(null);
            setWebhookLogs([]);
            showToast('Phiên đăng nhập đã hết hạn');
            break;
          }

          if (!res.ok || !json.ok || !json.students || !json.summary) {
            inFlightRef.current.clear();
            setData(mergeWithPending(lastConfirmedRef.current));
            showToast(json.error || 'Không lưu được thay đổi');
            continue;
          }

          inFlightRef.current.clear();
          const confirmed: ThuHoPayload = {
            bank: json.bank ?? lastConfirmedRef.current.bank,
            feePerMonth: json.feePerMonth ?? lastConfirmedRef.current.feePerMonth,
            updatedAt: json.updatedAt ?? null,
            summary: json.summary,
            students: json.students,
          };
          lastConfirmedRef.current = confirmed;
          setData(mergeWithPending(confirmed));
          if (Array.isArray(json.webhookLogs)) {
            setWebhookLogs(json.webhookLogs);
          }

          setNoteDrafts((prev) => {
            let changed = false;
            const copy = { ...prev };
            for (const item of batch) {
              if (
                item.studentId in copy &&
                !pendingQueueRef.current.has(item.studentId) &&
                copy[item.studentId].trim() === item.note
              ) {
                delete copy[item.studentId];
                changed = true;
              }
            }
            return changed ? copy : prev;
          });

          if (pendingQueueRef.current.size === 0) {
            if (batch.length === 1) {
              const [item] = batch;
              showToast(
                item.changedPaid
                  ? item.paid
                    ? `Đã đánh dấu: ${item.studentName}`
                    : `Đã bỏ đánh dấu: ${item.studentName}`
                  : `Đã lưu ghi chú: ${item.studentName}`,
              );
            } else {
              showToast(`Đã lưu ${batch.length} thay đổi`);
            }
          }
        } catch {
          inFlightRef.current.clear();
          setData(mergeWithPending(lastConfirmedRef.current));
          showToast('Lỗi mạng, chưa lưu được');
        }
      }
    } finally {
      inFlightRef.current.clear();
      isFlushingRef.current = false;
      syncPendingIds();
    }
  }

  function updatePayment(student: ThuHoStudent, nextPaid: boolean, noteOverride?: string) {
    const noteToSend = (
      noteOverride !== undefined
        ? noteOverride
        : noteDrafts[student.id] !== undefined
          ? noteDrafts[student.id]
          : student.note
    )
      .trim()
      .slice(0, 200);

    pendingQueueRef.current.set(student.id, {
      studentId: student.id,
      studentName: student.name,
      paid: nextPaid,
      note: noteToSend,
      changedPaid: nextPaid !== student.paid,
    });

    const optimisticNow = new Date().toISOString();
    setData((prev) => {
      const nextStudents = prev.students.map((s) => {
        if (s.id !== student.id) return s;
        return {
          ...s,
          paid: nextPaid,
          paidAt: nextPaid ? (s.paid && s.paidAt ? s.paidAt : optimisticNow) : null,
          note: noteToSend,
        };
      });
      return {
        ...prev,
        summary: recomputeSummary(nextStudents),
        students: nextStudents,
      };
    });

    syncPendingIds();
    void flushPaymentQueue();
  }

  return (
    <div className="page scene-page">
      <header className="app-bar">
        <SiteNav current="thu-ho" />
        <div className="bar-actions">
          {adminUser ? (
            <button
              type="button"
              className="btn site-nav-link"
              onClick={handleLogout}
              disabled={authBusy}
            >
              Đăng xuất ({adminUser})
            </button>
          ) : (
            <button
              type="button"
              className="btn site-nav-link"
              onClick={() => setTab('admin')}
            >
              Quản trị
            </button>
          )}
        </div>
      </header>

      <main className="scene thu-ho-main">
        <section className="thu-ho-hero">
          <div className="thu-ho-hero-top">
            <div>
              <h1>Thu hộ Toán Tiếng Anh</h1>
              <p className="thu-ho-sub">
                Lớp 6A01 • HK I (T9–T12) • {formatVnd(data.feePerMonth)}đ / tháng
              </p>
            </div>
            <div className="thu-ho-progress-pill" aria-live="polite">
              <span>
                Đã đóng <strong>{data.summary.paidCount}</strong> / {data.summary.totalStudents} học sinh
              </span>
              <div className="thu-ho-progress-track" aria-hidden="true">
                <div className="thu-ho-progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          </div>

          <div className="thu-ho-tabs" role="tablist" aria-label="Chế độ Thu hộ">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'lookup'}
              className={tab === 'lookup' ? 'btn btn-primary thu-ho-tab' : 'btn thu-ho-tab'}
              onClick={() => setTab('lookup')}
            >
              Tra cứu &amp; Mã QR
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'admin'}
              className={tab === 'admin' ? 'btn btn-primary thu-ho-tab' : 'btn thu-ho-tab'}
              onClick={() => setTab('admin')}
            >
              Quản trị
            </button>
          </div>
        </section>

        {tab === 'lookup' ? (
          <div className="thu-ho-lookup-grid">
            <section className="thu-ho-card thu-ho-list-panel" aria-label="Danh sách học sinh">
              <div className="thu-ho-search-wrap">
                <input
                  ref={searchInputRef}
                  type="search"
                  className="thu-ho-search"
                  placeholder="Tìm tên học sinh (không cần dấu)..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Tìm tên học sinh"
                />
                {query ? (
                  <button
                    type="button"
                    className="thu-ho-search-clear"
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Xóa tìm kiếm"
                  >
                    ×
                  </button>
                ) : null}
              </div>

              <div className="thu-ho-list-meta">
                <span>
                  Hiển thị {filteredLookup.length} / {data.summary.totalStudents} học sinh
                </span>
                <span>Chạm tên để xem mã QR</span>
              </div>

              <ul className="thu-ho-student-list">
                {filteredLookup.length === 0 ? (
                  <li className="thu-ho-empty">Không tìm thấy học sinh phù hợp.</li>
                ) : (
                  filteredLookup.map((student) => {
                    const active = student.id === selectedId;
                    return (
                      <li key={student.id}>
                        <button
                          type="button"
                          className={`thu-ho-student-btn${active ? ' is-active' : ''}${student.paid ? ' is-paid' : ''}`}
                          onClick={() => handleSelectStudent(student)}
                          aria-pressed={active}
                        >
                          <span className="thu-ho-stt">{student.stt}</span>
                          <span className="thu-ho-student-info">
                            <strong>{student.name}</strong>
                            <small>
                              {student.monthCount} tháng ({formatMonthsShort(student.months)}) •{' '}
                              {formatVnd(student.amount)}đ
                            </small>
                          </span>
                          <span
                            className={`thu-ho-badge${student.paid ? ' is-paid' : ' is-unpaid'}`}
                          >
                            {student.paid ? '✓ Đã đóng' : 'Chưa đóng'}
                          </span>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </section>

            <section
              ref={qrCardRef}
              className="thu-ho-card thu-ho-qr-panel"
              aria-label="Thông tin chuyển khoản VietQR"
            >
              {!selectedStudent ? (
                <div className="thu-ho-placeholder">
                  <div className="thu-ho-placeholder-icon" aria-hidden="true">
                    QR
                  </div>
                  <h2>Chọn tên học sinh</h2>
                  <p>
                    Tìm và chạm vào tên học sinh ở danh sách để xem số tháng học, số tiền cần đóng
                    và mã <strong>VietQR</strong> điền sẵn nội dung chuyển khoản.
                  </p>
                </div>
              ) : (
                <div className="thu-ho-qr-content">
                  <div className="thu-ho-qr-head">
                    <div>
                      <span className="thu-ho-qr-stt">STT #{selectedStudent.stt}</span>
                      <h2>{selectedStudent.name}</h2>
                    </div>
                    <span
                      className={`thu-ho-badge thu-ho-badge-lg${selectedStudent.paid ? ' is-paid' : ' is-unpaid'}`}
                    >
                      {selectedStudent.paid
                        ? `✓ Đã đóng${selectedStudent.paidAt ? ` • ${formatPaidDate(selectedStudent.paidAt)}` : ''}`
                        : 'Chưa đóng'}
                    </span>
                  </div>

                  <div className="thu-ho-fee-box">
                    <div className="thu-ho-months" aria-label="Các tháng theo học">
                      {THU_HO_MONTHS.map((m) => {
                        const active = selectedStudent.months.includes(m);
                        return (
                          <span
                            key={m}
                            className={`thu-ho-month-chip${active ? ' is-on' : ''}`}
                          >
                            T{m}
                          </span>
                        );
                      })}
                    </div>
                    <p className="thu-ho-formula">
                      {selectedStudent.monthCount} tháng × {formatVnd(data.feePerMonth)}đ ={' '}
                      <strong>{formatVnd(selectedStudent.amount)}đ</strong>
                    </p>
                  </div>

                  {selectedStudent.paid ? (
                    <div
                      className="thu-ho-paid-banner"
                      role="status"
                      style={{ padding: '24px 18px', textAlign: 'center' }}
                    >
                      <div style={{ fontSize: '1.8rem', lineHeight: 1, marginBottom: '10px' }} aria-hidden="true">
                        ✓
                      </div>
                      <p style={{ margin: 0, fontSize: '1.02rem' }}>
                        {formatPaidConfirmation(selectedStudent.paidAt)}
                      </p>
                      {selectedStudent.note ? (
                        <p style={{ margin: '8px 0 0', fontSize: '0.9rem', fontWeight: 500 }}>
                          Ghi chú: {selectedStudent.note}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <>
                      <div className="thu-ho-qr-frame">
                        {qrError ? (
                          <p className="thu-ho-qr-error">{qrError}</p>
                        ) : qrDataUrl ? (
                          <img
                            src={qrDataUrl}
                            alt={`Mã VietQR chuyển khoản cho ${selectedStudent.name}`}
                            width={260}
                            height={260}
                            className="thu-ho-qr-img"
                          />
                        ) : (
                          <div className="thu-ho-qr-loading">Đang tạo mã QR...</div>
                        )}
                        <span className="thu-ho-qr-caption">
                          Quét bằng mọi ứng dụng ngân hàng (VietQR / NAPAS 247)
                        </span>
                      </div>

                      <dl className="thu-ho-details">
                        <div className="thu-ho-detail-row">
                          <div>
                            <dt>Ngân hàng</dt>
                            <dd>
                              {data.bank.shortName} ({data.bank.code})
                            </dd>
                          </div>
                          <button
                            type="button"
                            className="btn thu-ho-copy-btn"
                            onClick={() => handleCopy('bank', data.bank.shortName, 'tên ngân hàng')}
                          >
                            {copiedKey === 'bank' ? 'Đã chép!' : 'Sao chép'}
                          </button>
                        </div>

                        <div className="thu-ho-detail-row">
                          <div>
                            <dt>Số tài khoản</dt>
                            <dd className="thu-ho-mono">{data.bank.account}</dd>
                          </div>
                          <button
                            type="button"
                            className="btn thu-ho-copy-btn"
                            onClick={() => handleCopy('acc', data.bank.account, 'số tài khoản')}
                          >
                            {copiedKey === 'acc' ? 'Đã chép!' : 'Sao chép'}
                          </button>
                        </div>

                        <div className="thu-ho-detail-row">
                          <div>
                            <dt>Số tiền</dt>
                            <dd className="thu-ho-amount">{formatVnd(selectedStudent.amount)} đ</dd>
                          </div>
                          <button
                            type="button"
                            className="btn thu-ho-copy-btn"
                            onClick={() =>
                              handleCopy('amt', String(selectedStudent.amount), 'số tiền')
                            }
                          >
                            {copiedKey === 'amt' ? 'Đã chép!' : 'Sao chép'}
                          </button>
                        </div>

                        <div className="thu-ho-detail-row">
                          <div>
                            <dt>Nội dung CK</dt>
                            <dd className="thu-ho-mono">{selectedStudent.transferContent}</dd>
                          </div>
                          <button
                            type="button"
                            className="btn thu-ho-copy-btn"
                            onClick={() =>
                              handleCopy('des', selectedStudent.transferContent, 'nội dung CK')
                            }
                          >
                            {copiedKey === 'des' ? 'Đã chép!' : 'Sao chép'}
                          </button>
                        </div>
                      </dl>
                    </>
                  )}

                  <div className="thu-ho-qr-actions">
                    {!selectedStudent.paid && qrDataUrl ? (
                      <a
                        href={qrDataUrl}
                        download={qrDownloadFilename(selectedStudent)}
                        className="btn btn-primary thu-ho-download-btn"
                      >
                        Tải mã QR (PNG)
                      </a>
                    ) : null}
                    <button
                      type="button"
                      className="btn thu-ho-back-list-btn"
                      onClick={() => {
                        searchInputRef.current?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'center',
                        });
                      }}
                    >
                      Chọn học sinh khác
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        ) : !adminUser ? (
          <section className="thu-ho-card thu-ho-login-card" aria-label="Đăng nhập quản trị">
            <h2>Đăng nhập quản trị</h2>
            <p>Sử dụng tài khoản quản trị lớp 6A01 để đánh dấu học sinh đã đóng tiền.</p>
            <form onSubmit={handleLogin}>
              {loginError ? <p className="thu-ho-error">{loginError}</p> : null}
              <label className="field">
                Tài khoản
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                Mật khẩu
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </label>
              <button
                type="submit"
                className="btn btn-primary thu-ho-login-submit"
                disabled={authBusy}
              >
                {authBusy ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
            </form>
          </section>
        ) : (
          <section className="thu-ho-admin" aria-label="Quản trị thu hộ">
            <div className="thu-ho-stats">
              <div className="thu-ho-stat">
                <span>Tổng phải thu</span>
                <strong>{formatVnd(data.summary.totalAmount)}đ</strong>
              </div>
              <div className="thu-ho-stat is-paid">
                <span>Đã thu</span>
                <strong>{formatVnd(data.summary.paidAmount)}đ</strong>
              </div>
              <div className="thu-ho-stat is-unpaid">
                <span>Còn lại</span>
                <strong>{formatVnd(data.summary.unpaidAmount)}đ</strong>
              </div>
              <div className="thu-ho-stat">
                <span>Đã đóng</span>
                <strong>
                  {data.summary.paidCount}/{data.summary.totalStudents}
                </strong>
              </div>
            </div>

            <div className="thu-ho-card thu-ho-webhook-card">
              <div className="thu-ho-webhook-head">
                <button
                  type="button"
                  className="thu-ho-webhook-toggle"
                  aria-expanded={logsOpen}
                  onClick={() => setLogsOpen((prev) => !prev)}
                >
                  <span className="thu-ho-webhook-title">
                    🔔 Nhật ký tự động MB Bank ({webhookLogs.length})
                  </span>
                  {pendingLogCount > 0 ? (
                    <span className="thu-ho-webhook-pending-pill">
                      {pendingLogCount} chờ duyệt
                    </span>
                  ) : null}
                  <span className="thu-ho-webhook-chevron" aria-hidden="true">
                    {logsOpen ? '▴' : '▾'}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn thu-ho-webhook-refresh"
                  disabled={logsLoading}
                  onClick={() => void refreshAdminState(true)}
                >
                  {logsLoading ? 'Đang tải...' : 'Làm mới'}
                </button>
              </div>

              {logsOpen ? (
                <div className="thu-ho-webhook-body">
                  {webhookLogs.length === 0 ? (
                    <p className="thu-ho-webhook-empty">
                      Chưa có giao dịch tự động nào từ MB Bank.
                    </p>
                  ) : (
                    <ul className="thu-ho-webhook-list">
                      {webhookLogs.map((log) => {
                        const meta = webhookStatusMeta(log.status);
                        const isPending = log.status === 'pending_review';
                        const isBusy = resolvingLogIds.has(log.id);
                        const selectedStudentId =
                          logSelections[log.id] ?? log.studentId ?? log.candidateIds?.[0] ?? '';
                        const noteText =
                          log.displayNote || log.cleanNote || log.rawNote || 'Không có nội dung';
                        return (
                          <li
                            key={log.id}
                            className={`thu-ho-webhook-row ${meta.className}`}
                          >
                            <div className="thu-ho-webhook-row-top">
                              <span className="thu-ho-webhook-time">
                                {formatWebhookTime(log.txAt) || log.txTimeRaw || '—'}
                              </span>
                              <span className={`thu-ho-webhook-status ${meta.className}`}>
                                {meta.label}
                              </span>
                              <strong className="thu-ho-webhook-amt">
                                +{formatVnd(log.amount)}đ
                              </strong>
                            </div>

                            <div className="thu-ho-webhook-meta">
                              {log.sender ? (
                                <p className="thu-ho-webhook-sender">
                                  <span>Từ:</span> {log.sender}
                                </p>
                              ) : null}
                              <p className="thu-ho-webhook-note">
                                <span>ND:</span> {noteText}
                              </p>
                              {log.studentName && !isPending ? (
                                <p className="thu-ho-webhook-match">
                                  <span>Học sinh:</span> <strong>{log.studentName}</strong>
                                  {log.reason && log.status === 'already_paid'
                                    ? ` — ${log.reason}`
                                    : ''}
                                </p>
                              ) : log.reason ? (
                                <p className="thu-ho-webhook-reason">
                                  {log.reason}
                                  {log.studentName && isPending ? ` (${log.studentName})` : ''}
                                </p>
                              ) : null}
                            </div>

                            {isPending ? (
                              <div className="thu-ho-webhook-actions">
                                <select
                                  className="thu-ho-webhook-select"
                                  value={selectedStudentId}
                                  disabled={isBusy}
                                  aria-label="Chọn học sinh để gán giao dịch"
                                  onChange={(e) =>
                                    setLogSelections((prev) => ({
                                      ...prev,
                                      [log.id]: e.target.value,
                                    }))
                                  }
                                >
                                  <option value="">— Chọn học sinh —</option>
                                  {studentsForSelect.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      #{s.stt} {s.name} — {formatVnd(s.amount)}đ
                                      {s.paid ? ' (Đã đóng)' : ''}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-primary thu-ho-log-assign-btn"
                                  disabled={isBusy || !selectedStudentId}
                                  onClick={() => void handleResolveLog(log, true)}
                                >
                                  {isBusy ? 'Đang xử lý...' : 'Gán & đánh dấu đã đóng'}
                                </button>
                                <button
                                  type="button"
                                  className="btn thu-ho-log-dismiss-btn"
                                  disabled={isBusy}
                                  onClick={() => void handleResolveLog(log, false)}
                                >
                                  Bỏ qua
                                </button>
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>

            <div className="thu-ho-card thu-ho-admin-panel">
              <div className="thu-ho-admin-toolbar">
                <div className="thu-ho-filters" role="group" aria-label="Lọc trạng thái">
                  <button
                    type="button"
                    className={filter === 'all' ? 'btn btn-primary thu-ho-filter' : 'btn thu-ho-filter'}
                    onClick={() => setFilter('all')}
                  >
                    Tất cả ({data.summary.totalStudents})
                  </button>
                  <button
                    type="button"
                    className={filter === 'unpaid' ? 'btn btn-primary thu-ho-filter' : 'btn thu-ho-filter'}
                    onClick={() => setFilter('unpaid')}
                  >
                    Chưa đóng ({data.summary.unpaidCount})
                  </button>
                  <button
                    type="button"
                    className={filter === 'paid' ? 'btn btn-primary thu-ho-filter' : 'btn thu-ho-filter'}
                    onClick={() => setFilter('paid')}
                  >
                    Đã đóng ({data.summary.paidCount})
                  </button>
                </div>

                <div className="thu-ho-search-wrap thu-ho-admin-search">
                  <input
                    type="search"
                    className="thu-ho-search"
                    placeholder="Tìm tên hoặc ghi chú..."
                    value={adminQuery}
                    onChange={(e) => setAdminQuery(e.target.value)}
                    aria-label="Tìm học sinh trong quản trị"
                  />
                  {adminQuery ? (
                    <button
                      type="button"
                      className="thu-ho-search-clear"
                      onClick={() => setAdminQuery('')}
                      aria-label="Xóa tìm kiếm"
                    >
                      ×
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="thu-ho-admin-list">
                {filteredAdmin.length === 0 ? (
                  <p className="thu-ho-empty">Không có học sinh nào trong mục này.</p>
                ) : (
                  filteredAdmin.map((student) => {
                    const draft = noteDrafts[student.id] ?? student.note;
                    const noteDirty = draft.trim() !== student.note.trim();
                    const isSaving = pendingIds.has(student.id);
                    return (
                      <div
                        key={student.id}
                        className={`thu-ho-admin-row${student.paid ? ' is-paid' : ''}`}
                      >
                        <div className="thu-ho-admin-main">
                          <span className="thu-ho-stt">{student.stt}</span>
                          <div className="thu-ho-admin-info">
                            <strong>{student.name}</strong>
                            <small>
                              {formatMonthsShort(student.months)} ({student.monthCount} tháng) •{' '}
                              <b className="thu-ho-admin-amt">{formatVnd(student.amount)}đ</b>
                              {student.paid && student.paidAt
                                ? ` • ${formatPaidDate(student.paidAt)}`
                                : ''}
                            </small>
                          </div>
                        </div>

                        <div className="thu-ho-admin-controls">
                          <div className="thu-ho-note-group">
                            <input
                              type="text"
                              className="thu-ho-note-input"
                              placeholder="Ghi chú..."
                              maxLength={200}
                              value={draft}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({
                                  ...prev,
                                  [student.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && noteDirty) {
                                  e.preventDefault();
                                  void updatePayment(student, student.paid, draft);
                                }
                              }}
                              aria-label={`Ghi chú cho ${student.name}`}
                            />
                            {noteDirty ? (
                              <button
                                type="button"
                                className="btn thu-ho-note-save"
                                disabled={isSaving}
                                onClick={() => void updatePayment(student, student.paid, draft)}
                              >
                                Lưu
                              </button>
                            ) : null}
                          </div>

                          <button
                            type="button"
                            className={`btn thu-ho-toggle-btn${student.paid ? ' is-paid' : ' btn-primary'}`}
                            aria-busy={isSaving}
                            onClick={() => updatePayment(student, !student.paid)}
                          >
                            {isSaving
                              ? 'Đang lưu...'
                              : student.paid
                                ? '✓ Đã đóng — Bỏ đánh dấu'
                                : 'Đánh dấu đã đóng'}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {toast ? (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
