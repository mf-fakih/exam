import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { motion } from 'motion/react';
import { ArabicKeyboard } from '../components/ArabicKeyboard';
import { useNav } from '../components/Shell';
import { AnswerInput, Button, Copyright, OptionGroup, OptionItem } from '../components/ui';
import { api } from '../lib/api';
import { ANTICHEAT_ENABLED, guardActive, layoutAnomalies, setGuard, tamperSignals } from '../lib/anticheat';
import { examLabel } from '../lib/format';
import { useStore } from '../store/useStore';

const toView = (q) => ({
  id: q.id,
  type: q.tipe === 'isian' ? 'isian-singkat' : q.tipe === 'esai' ? 'essay' : q.tipe,
  poin: q.poin,
  pertanyaan: q.pertanyaan,
  gambar: q.gambar || undefined,
  opsi: q.opsi?.length ? q.opsi : undefined,
  opsi_ids: q.opsi_ids || [],
});
const TYPE_LABEL = { pg: 'Pilihan Ganda', 'pg-kompleks': 'PG Kompleks', 'isian-singkat': 'Isian Singkat', essay: 'Esai' };
const exitFullscreen = () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };
const answered = (v) => !(v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0));

export default function ExamPage() {
  const navigate = useNavigate();
  const nav = useNav();
  const { id } = useParams();
  const preview = id === 'preview';
  const previewExam = useStore((s) => s.previewExam);
  const user = useStore((s) => s.userData);

  const [examInfo, setExamInfo] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [loading, setLoading] = useState(!preview);
  const exam = preview ? previewExam : examInfo;
  const list = preview ? (previewExam?.soal || []).map(toView) : questions;

  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState({});
  const [arabic, setArabic] = useState(false);
  const textRef = useRef(null);
  const debounce = useRef({});
  const [showGrid, setShowGrid] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [phase, setPhase] = useState('prepare');
  const [remaining, setRemaining] = useState(3600);
  const [fsReady, setFsReady] = useState(!ANTICHEAT_ENABLED);
  const [fsError, setFsError] = useState('');
  const [offline, setOffline] = useState(!navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const leaving = useRef(false);
  const submittingRef = useRef(false);
  const submitIntent = useRef(false);
  const [blockedBack, setBlockedBack] = useState(false);

  const backupKey = `cbt_backup_exam_${id}_user_${user?.id || 'guest'}`;
  const writeBackup = (data, sid = sessionId) => {
    if (preview || !sid) return;
    try { localStorage.setItem(backupKey, JSON.stringify({ session_id: Number(sid), answers: data })); } catch { /* quota */ }
  };
  const readBackup = (sid = sessionId) => {
    try {
      const raw = JSON.parse(localStorage.getItem(backupKey) || 'null');
      if (!raw || Number(raw.session_id) !== Number(sid)) { localStorage.removeItem(backupKey); return {}; }
      return raw.answers || {};
    } catch { return {}; }
  };
  const clearBackup = () => { try { localStorage.removeItem(backupKey); } catch { /* noop */ } };

  const toPayload = (q, v) => {
    if (q.type === 'pg' && typeof v === 'number') return { question_id: q.id, selected_option_ids: q.opsi_ids[v] ? [q.opsi_ids[v]] : [], answer_text: null };
    if (q.type === 'pg-kompleks' && Array.isArray(v)) return { question_id: q.id, selected_option_ids: v.map((i) => q.opsi_ids[i]).filter(Boolean), answer_text: null };
    return { question_id: q.id, selected_option_ids: null, answer_text: String(v ?? '') };
  };
  const saveRemote = (q, v, sid) => {
    if (!sid || !q) return Promise.resolve();
    if (!navigator.onLine) return Promise.reject(new Error('offline'));
    return api('/sessions/save_answer', { method: 'POST', body: { session_id: sid, ...toPayload(q, v) } });
  };

  /* Session expired mid-exam: keep answers locally, send the student back to login. */
  const onSessionLost = () => {
    if (leaving.current) return;
    leaving.current = true;
    setGuard(false);
    writeBackup(answers);
    sessionStorage.setItem('cbt_offline_notice', 'Sesi login Anda sempat berakhir. Jawaban Anda aman tersimpan—tekan "Mulai Ujian" pada ujian yang sama untuk melanjutkan dan mengirim jawaban.');
    exitFullscreen();
    useStore.setState({ isAuthenticated: false });
    navigate('/auth', { replace: true });
  };

  /* Any integrity violation ends the exam and suspends the account (server side). */
  const reportViolation = async (type, description) => {
    if (!guardActive() || preview || !sessionId || leaving.current || submittingRef.current) return;
    if (submitIntent.current) { setBlockedBack(true); return; }
    leaving.current = true;
    try {
      const res = await api('/sessions/suspend_and_submit', { method: 'POST', body: { session_id: sessionId, violation_type: type, description } });
      clearBackup();
      if (res?.data?.suspended === false) { nav(`/hasil?session_id=${sessionId}`); return; }
    } catch { /* show suspended screen anyway */ }
    setGuard(false);
    sessionStorage.setItem('cbt_suspend_reason', description || '');
    useStore.setState((s) => ({ userData: s.userData ? { ...s.userData, status: 'suspended' } : s.userData }));
    nav('/suspended');
  };

  const enterFullscreen = async () => {
    if (!ANTICHEAT_ENABLED) { setFsReady(true); return; }
    setFsError('');
    if (tamperSignals().length > 0) {
      setFsError('Terdeteksi ekstensi browser yang mengubah halaman (misalnya Grammarly, Google Translate, atau pemblokir iklan). Matikan ekstensi tersebut atau gunakan jendela Incognito, lalu muat ulang halaman.');
      return;
    }
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen();
    } catch {
      setFsError('Browser menolak mode layar penuh otomatis. Klik tombol di bawah untuk memulai ujian dalam layar penuh.');
      return;
    }
    let tries = 0;
    const verify = () => {
      if (layoutAnomalies({ requireFullscreen: true }).length === 0) setFsReady(true);
      else if (++tries < 8) setTimeout(verify, 300);
      else setFsError('Mode layar penuh gagal diverifikasi (pastikan DevTools tertutup dan jendela tidak di-split screen).');
    };
    setTimeout(verify, 300);
  };

  useEffect(() => { if (!preview && phase === 'ready' && !fsReady) enterFullscreen(); }, [phase, preview, fsReady]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Integrity guard while the exam is running. */
  useEffect(() => {
    if (preview || phase !== 'ready' || !fsReady || !sessionId || !ANTICHEAT_ENABLED) return undefined;
    setGuard(true, { onBackground: (d) => reportViolation('ALWAYS_ACTIVE_BYPASS', d), onViolation: (t, d) => reportViolation(t, d) });
    const onFs = () => { if (guardActive() && !document.fullscreenElement) reportViolation('EXIT_FULLSCREEN', 'Santri keluar dari mode layar penuh saat ujian berlangsung'); };
    const onHide = () => { if (guardActive() && document.hidden) reportViolation('TAB_SWITCH', 'Santri berpindah tab atau meminimalkan jendela ujian'); };
    let strikes = 0;
    const poll = setInterval(() => {
      if (!guardActive()) return;
      const t = tamperSignals();
      if (t.length) { reportViolation(t[0].split(':')[0], t[0]); return; }
      const a = layoutAnomalies({ requireFullscreen: true });
      strikes = a.length ? strikes + 1 : 0;
      if (strikes >= 2) reportViolation(a[0].split(':')[0], a[0]);
    }, 2000);
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('blur', onHide);
    return () => {
      setGuard(false);
      clearInterval(poll);
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('blur', onHide);
    };
  }, [phase, fsReady, sessionId, preview]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Offline handling: answers stay in localStorage and are synced when the connection returns. */
  useEffect(() => {
    if (preview) return undefined;
    const goOffline = () => setOffline(true);
    const goOnline = async () => {
      setOffline(false);
      const saved = Object.entries(readBackup());
      if (!sessionId || saved.length === 0) return;
      setSyncing(true);
      try {
        await Promise.all(saved.map(([qid, v]) => saveRemote(list.find((q) => String(q.id) === qid), v, sessionId)));
      } catch { /* retried on submit */ } finally { setSyncing(false); }
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => { window.removeEventListener('offline', goOffline); window.removeEventListener('online', goOnline); };
  }, [sessionId, list, preview]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Load exam + questions and start (or resume) the session. */
  useEffect(() => {
    if (preview) { setRemaining((previewExam?.durasi ?? 60) * 60); return undefined; }
    let alive = true;
    (async () => {
      try {
        const [examsRes, qRes, startRes] = await Promise.all([
          api('/exams/manage'),
          api(`/exams/questions?exam_id=${id}`),
          api('/sessions/start', { method: 'POST', body: { exam_id: Number(id) } }),
        ]);
        if (!alive) return;
        const info = (examsRes.data || []).find((e) => Number(e.id) === Number(id));
        const qs = (qRes.data || []).map(toView);
        const fromServer = {};
        const saved = startRes.data?.saved_answers || {};
        qs.forEach((q) => {
          const s = saved[q.id];
          if (!s) return;
          if (q.type === 'pg' && s.selected_option_ids?.length) {
            const i = q.opsi_ids.indexOf(Number(s.selected_option_ids[0]));
            if (i >= 0) fromServer[q.id] = i;
          } else if (q.type === 'pg-kompleks' && Array.isArray(s.selected_option_ids)) {
            fromServer[q.id] = s.selected_option_ids.map((x) => q.opsi_ids.indexOf(Number(x))).filter((i) => i >= 0);
          } else if (s.answer_text) fromServer[q.id] = s.answer_text;
        });
        const sid = startRes.data?.session_id || null;
        const local = sid ? readBackup(sid) : {};
        const merged = { ...fromServer, ...local };
        if (sid && Object.keys(merged).length) writeBackup(merged, sid);
        Object.entries(local).forEach(([qid, v]) => saveRemote(qs.find((q) => String(q.id) === qid), v, sid).catch(() => {}));
        setExamInfo(info ? { ...info, kelas: user?.kelas || info.kelas } : null);
        setQuestions(qs);
        setSessionId(sid);
        setRemaining(startRes.data?.remaining_seconds ?? (info?.durasi ?? 60) * 60);
        setAnswers(merged);
      } catch (err) {
        exitFullscreen();
        sessionStorage.setItem('cbt_offline_notice', err.message || 'Gagal memulai sesi ujian.');
        navigate('/', { replace: true });
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [id, preview]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Intro animation → ready. */
  useEffect(() => {
    if (loading) return undefined;
    if (phase === 'prepare') { const t = setTimeout(() => setPhase('reveal'), 2000); return () => clearTimeout(t); }
    if (phase === 'reveal') { const t = setTimeout(() => setPhase('ready'), 1200); return () => clearTimeout(t); }
    return undefined;
  }, [phase, loading]);

  /* Local countdown + server resync every 30 s (handles added time from the monitor). */
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    const t = setInterval(() => setRemaining((r) => (r > 0 ? r - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [phase]);
  useEffect(() => {
    if (phase !== 'ready' || preview || !sessionId) return undefined;
    const t = setInterval(() => {
      api(`/sessions/time?session_id=${sessionId}`).then((r) => {
        const sec = Number(r.data?.remaining_seconds);
        if (r.data?.status === 'in_progress' && Number.isFinite(sec)) setRemaining(sec);
      }).catch((e) => { if (e.status === 401) onSessionLost(); });
    }, 30000);
    return () => clearInterval(t);
  }, [phase, preview, sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const missing = list.reduce((acc, q, i) => (answered(answers[q.id]) ? acc : [...acc, i + 1]), []);

  const setAnswer = (qid, value) => {
    setAnswers((prev) => {
      const next = { ...prev, [qid]: value };
      writeBackup(next);
      return next;
    });
    if (preview || !sessionId) return;
    const q = list.find((x) => x.id === qid);
    if (!q) return;
    if (typeof value === 'string') {
      clearTimeout(debounce.current[qid]);
      debounce.current[qid] = setTimeout(() => { delete debounce.current[qid]; saveRemote(q, value, sessionId).catch((e) => e.status === 401 && onSessionLost()); }, 1000);
    } else saveRemote(q, value, sessionId).catch((e) => e.status === 401 && onSessionLost());
  };

  const submit = async () => {
    if (preview) { nav(`/admin/daftar-ujian/${exam.adminExamId}`); return; }
    if (!sessionId || submittingRef.current) return;
    if (missing.length > 0 && remaining > 0) { setShowMissing(true); return; }
    if (!navigator.onLine) { setSubmitError('Koneksi internet sedang terputus. Tunggu hingga koneksi kembali stabil, lalu tekan Kirim Ulang.'); return; }
    submittingRef.current = true;
    submitIntent.current = true;
    setSubmitError('');
    setSubmitting(true);
    Object.values(debounce.current).forEach(clearTimeout);
    debounce.current = {};
    try {
      const payload = Object.entries(answers).map(([qid, v]) => {
        const q = list.find((x) => String(x.id) === String(qid));
        return q ? toPayload(q, v) : null;
      }).filter(Boolean);
      let lastErr = null;
      for (const wait of [0, 2000, 5000]) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        try {
          await api('/sessions/submit', { method: 'POST', body: { session_id: sessionId, answers: payload }, timeoutMs: 45000 });
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          if (e?.status && e.status < 500 && ![408, 429].includes(e.status) && !e.invalidResponse) break;
        }
      }
      if (lastErr) throw lastErr;
      setGuard(false);
      clearBackup();
      nav(`/hasil?session_id=${sessionId}&animate=1`);
    } catch (e) {
      submittingRef.current = false;
      setSubmitting(false);
      if (e?.status === 401) { onSessionLost(); return; }
      setSubmitError(e.message || 'Gagal mengirim ujian karena koneksi tidak stabil.');
    }
  };

  /* Auto-submit when time is up; auto-retry after a failed submit. */
  useEffect(() => {
    if (preview || phase !== 'ready' || !sessionId || offline || remaining > 0 || submitError) return undefined;
    const t = setTimeout(submit, 0);
    return () => clearTimeout(t);
  }, [remaining, phase, sessionId, offline, submitError, preview]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (preview || phase !== 'ready' || !sessionId || offline || !submitError) return undefined;
    const t = setTimeout(submit, 10000);
    return () => clearTimeout(t);
  }, [phase, sessionId, offline, submitError, preview]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Keep the active number visible in the scrollable strip. */
  const stripRef = useRef(null);
  const scrollTo = (i) => {
    const strip = stripRef.current;
    const el = strip?.children[i];
    if (!strip || !el) return;
    const sr = strip.getBoundingClientRect(), er = el.getBoundingClientRect();
    strip.scrollTo({ left: Math.max(0, strip.scrollLeft + (er.left - sr.left) - (strip.clientWidth - er.width) / 2), behavior: 'smooth' });
  };
  useEffect(() => { scrollTo(current); }, [current]);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return undefined;
    const onWheel = (e) => {
      if (strip.scrollWidth <= strip.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      strip.scrollLeft += e.deltaY;
    };
    strip.addEventListener('wheel', onWheel, { passive: false });
    return () => strip.removeEventListener('wheel', onWheel);
  });

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center bg-primary text-sm text-th-grey">Menyiapkan Ujian...</div>;
  }
  if (!exam || list.length === 0) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 select-none">
        <p className="font-medium text-th-grey">Soal ujian belum tersedia.</p>
        <Button onClick={() => navigate(preview ? -1 : '/')}>Kembali</Button>
      </div>
    );
  }

  const q = list[Math.min(current, list.length - 1)];
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');
  const arabicToggle = (
    <div className="mt-2 flex justify-end">
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setArabic((v) => !v)} aria-pressed={arabic}
        className={`flex h-9 cursor-pointer items-center gap-2 rounded-xl border-[1.2px] px-3 text-sm transition-colors ${arabic ? 'border-th-blue-dark bg-th-blue text-th-blue-darker' : 'border-line bg-primary text-th-grey hover:bg-page'}`}>
        <i className="fi fi-rr-keyboard -mb-1" aria-hidden="true" />{arabic ? 'Tutup Keyboard Arab' : 'Keyboard Arab'} <span lang="ar" className="text-base">ع</span>
      </button>
    </div>
  );

  return (
    <div className="mx-auto flex h-full min-h-screen w-full flex-col items-center justify-between bg-page px-4 py-6 font-sans text-ink select-none md:w-[85%] md:p-6 lg:w-[70%]">
      {(phase === 'reveal' || phase === 'ready') && (
        <>
          <header className="flex w-full flex-wrap items-center justify-center gap-4 py-2 sm:w-[90%] sm:gap-13">
            <Button onClick={() => setShowGrid(true)} className="border-[1.2px] border-th-rose-dark bg-th-rose text-sm font-semibold text-th-rose-darker sm:text-base">Lihat Semua Soal</Button>
            <span className="flex items-center gap-2" role="timer" aria-label={`Sisa waktu ${mm} menit ${ss} detik`}>
              <span className="flex size-12 items-center justify-center text-2xl font-light text-th-grey">{mm}</span>
              <span className="text-2xl text-th-offgrey">:</span>
              <span className="flex size-12 items-center justify-center text-2xl font-light text-th-grey">{ss}</span>
            </span>
            <Button onClick={submit} aria-describedby={!preview && missing.length ? 'pengingat-soal-kosong' : undefined}
              className={`border-[1.2px] text-sm font-semibold sm:text-base ${!preview && missing.length > 0 && remaining > 0 ? 'border-line bg-primary text-th-grey' : 'border-th-blue-dark'}`}>
              {preview ? 'Kembali ke Admin' : 'Submit Ujian'}
            </Button>
          </header>
          {!preview && missing.length > 0 && (
            <p id="pengingat-soal-kosong" role="status" className="mt-1 rounded-lg bg-th-rose/20 px-3 py-1 text-center text-xs font-medium text-th-rose-darker">
              <i className="fi fi-rr-info mr-1.5" aria-hidden="true" />{missing.length} soal belum dijawab. Jawab semua soal untuk bisa submit.
            </p>
          )}
          {(offline || syncing) && (
            <div className={`mt-2 rounded-xl border px-4 py-2 text-xs font-medium ${offline ? 'border-th-rose-dark bg-th-rose/20 text-th-rose-darker' : 'border-th-blue-dark bg-th-blue/20 text-th-blue-darker'}`}>
              {offline ? 'Koneksi terputus — Jawaban tetap tersimpan otomatis di perangkat ini. Jangan tutup tab sampai koneksi kembali.' : 'Menyinkronkan jawaban tersimpan ke server...'}
            </div>
          )}

          <main className="mx-auto my-auto flex max-h-full w-full flex-col items-center overflow-y-auto py-6">
            <div className="mb-4 text-center">
              <p className="text-sm tracking-wide text-th-grey">{TYPE_LABEL[q.type]} • {q.poin} Poin</p>
            </div>
            {q.gambar && <div className="mb-4 w-full max-w-md overflow-hidden rounded-2xl"><img src={q.gambar} alt="Gambar soal" className="h-48 w-full object-cover" /></div>}
            <h2 dir="auto" className="mb-12 max-w-xl text-center text-lg leading-relaxed font-medium whitespace-pre-wrap text-ink">{q.pertanyaan}</h2>
            <div className="w-full">
              {q.type === 'pg' && (
                <OptionGroup value={answers[q.id] ?? null} onChange={(v) => setAnswer(q.id, v)} className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {(q.opsi || []).map((o, i) => <OptionItem key={i}>{o}</OptionItem>)}
                </OptionGroup>
              )}
              {q.type === 'pg-kompleks' && (
                <OptionGroup multiple numbered value={answers[q.id] ?? []} onChange={(v) => setAnswer(q.id, v)} className="flex flex-col gap-2">
                  {(q.opsi || []).map((o, i) => <OptionItem key={i}>{o}</OptionItem>)}
                </OptionGroup>
              )}
              {(q.type === 'isian-singkat' || q.type === 'essay') && (
                <div className="w-full">
                  <AnswerInput key={q.id} inputRef={textRef} multiline={q.type === 'essay'} value={answers[q.id] || ''} onChange={(v) => setAnswer(q.id, v)}
                    placeholder={q.type === 'essay' ? 'Tuliskan jawaban lengkap kamu di sini...' : 'Tuliskan jawaban singkat...'} className={q.type === 'essay' ? '' : 'text-center'} maxLength={20000} />
                  {arabicToggle}
                  {arabic && <ArabicKeyboard className="mt-2" inputRef={textRef} multiline={q.type === 'essay'} value={answers[q.id] || ''} onChange={(v) => setAnswer(q.id, v)} />}
                </div>
              )}
            </div>
          </main>

          <footer className="flex w-full flex-col items-center gap-2">
            <p className="rounded-lg border-[1.2px] border-th-offgrey bg-primary px-4 py-1.5 text-xs font-medium text-th-grey">{exam.mapel}{exam.kelas ? ` ${exam.kelas}` : ''}</p>
            <div className="flex max-w-full shrink-0 items-center gap-3 overflow-x-auto pb-8 sm:gap-8">
              <Button disabled={current === 0} onClick={() => setCurrent((c) => c - 1)} className="shrink-0 gap-1 border-[1.2px] border-line bg-primary px-4 py-2 text-sm text-th-grey hover:bg-page">
                <i className="fi fi-rr-arrow-left -mb-1" aria-hidden="true" /> Prev
              </Button>
              <div ref={stripRef} className="fade-x scrollbar-none flex max-w-40 items-center gap-1.5 overflow-x-auto sm:max-w-80.5">
                {list.map((item, i) => {
                  const done = answered(answers[item.id]);
                  const active = current === i;
                  return (
                    <button key={item.id} type="button" onClick={() => setCurrent(i)} aria-label={`Soal ${i + 1}${done ? ' (sudah dijawab)' : ''}`} aria-current={active ? 'step' : undefined}
                      className={`flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border-[1.2px] text-lg transition-all ${done ? 'border-th-blue-dark bg-th-blue' : 'border-line bg-primary hover:bg-page'} ${active ? 'border-th-blue-dark font-bold text-th-blue-darker' : done ? 'text-th-blue-darker' : 'text-th-grey'}`}>
                      {i + 1}
                    </button>
                  );
                })}
              </div>
              <Button disabled={current === list.length - 1} onClick={() => setCurrent((c) => c + 1)} className="shrink-0 gap-1 border-[1.2px] border-line bg-primary px-4 py-2 text-sm text-th-grey hover:bg-page">
                Next <i className="fi fi-rr-arrow-right -mb-1" aria-hidden="true" />
              </Button>
            </div>
            <Copyright />
          </footer>
        </>
      )}

      {(submitting || submitError) && !preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div role="alertdialog" aria-modal="true" aria-labelledby="judul-kirim" className="w-full max-w-md rounded-2xl bg-primary p-6 text-center animate-fade-in">
            {submitting ? (
              <>
                <h2 id="judul-kirim" className="text-lg font-bold text-ink">{remaining > 0 ? 'Mengirim jawaban...' : 'Waktu habis — mengirim jawaban...'}</h2>
                <p className="mt-1 text-sm text-th-grey">Mohon tunggu dan jangan tutup halaman ini.</p>
              </>
            ) : (
              <>
                <h2 id="judul-kirim" className="text-lg font-bold text-ink">Jawaban belum terkirim</h2>
                <p className="mt-1 text-sm text-th-grey">{submitError}</p>
                <p className="mt-2 text-xs text-th-grey">{remaining > 0 ? '' : 'Waktu habis. '}Jawaban Anda tetap tersimpan dan akan dikirim ulang otomatis dalam beberapa detik.</p>
                <div className="mt-5 flex gap-2">
                  {remaining > 0 && !blockedBack && (
                    <Button onClick={() => { submitIntent.current = false; setSubmitError(''); }} className="flex-1 rounded-lg border-[1.2px] border-line bg-primary py-3 font-semibold text-th-grey">Kembali ke Soal</Button>
                  )}
                  <Button onClick={submit} className="flex-[2] rounded-lg py-3 font-bold">Kirim Ulang</Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showMissing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div role="alertdialog" aria-modal="true" aria-labelledby="judul-soal-kosong" className="w-full max-w-md rounded-2xl bg-primary p-6 animate-fade-in">
            <h2 id="judul-soal-kosong" className="text-lg font-bold text-ink">Masih ada soal yang belum dijawab</h2>
            <p className="mt-1 text-sm text-th-grey">Ujian belum bisa dikirim. Jawab dulu {missing.length} soal berikut (klik nomor untuk menuju soal):</p>
            <div className="mt-4 grid max-h-48 grid-cols-6 gap-1.5 overflow-y-auto p-1">
              {missing.map((n) => (
                <button key={n} type="button" onClick={() => { setCurrent(n - 1); setShowMissing(false); }}
                  className="aspect-square w-full cursor-pointer rounded-lg border-[1.2px] border-th-rose-dark bg-th-rose/20 text-base font-semibold text-th-rose-darker">{n}</button>
              ))}
            </div>
            <Button onClick={() => { setCurrent(missing[0] - 1); setShowMissing(false); }} className="mt-5 w-full rounded-lg py-3 font-bold">Kerjakan Soal Nomor {missing[0]}</Button>
          </div>
        </div>
      )}

      {showGrid && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-black/40 p-4 backdrop-blur-xs" onClick={(e) => e.target === e.currentTarget && setShowGrid(false)}>
          <div className="w-full max-w-133 rounded-2xl bg-primary p-6 animate-fade-in sm:p-8">
            <div className="grid max-h-[60vh] grid-cols-6 gap-1 overflow-y-auto p-1">
              {list.map((item, i) => {
                const done = answered(answers[item.id]);
                return (
                  <button key={item.id} type="button" onClick={() => { setCurrent(i); setShowGrid(false); }}
                    className={`flex aspect-square w-full cursor-pointer items-center justify-center rounded-lg border-[1.2px] text-base font-semibold transition-all ${done ? 'border-th-blue-dark bg-th-blue text-th-blue-darker' : 'border-line bg-primary text-th-grey'} ${current === i ? 'border-th-blue font-bold' : ''}`}>
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
          <Button onClick={() => setShowGrid(false)} className="rounded-lg border-[1.2px] border-th-rose-dark bg-th-rose px-6 py-4 font-bold text-th-rose-darker">Kembali</Button>
        </div>
      )}

      {!preview && phase === 'ready' && !fsReady && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-primary p-6 text-center">
          <div className="max-w-md space-y-2">
            <h2 className="text-2xl font-bold text-ink">Mode Layar Penuh Wajib</h2>
            <p className="text-sm text-th-grey">Ujian ini wajib dikerjakan dalam mode layar penuh (Fullscreen). Keluar dari layar penuh, berpindah tab, split screen, atau menggunakan ekstensi browser akan langsung menghentikan ujian dan menangguhkan akun Anda.</p>
            {fsError && <p className="rounded-xl border border-th-rose-dark bg-th-rose/20 px-4 py-2 text-xs text-th-rose-darker">{fsError}</p>}
          </div>
          <Button onClick={enterFullscreen} className="rounded-xl bg-th-blue px-6 py-3 text-sm font-bold text-th-blue-darker">Masuk Layar Penuh &amp; Mulai Ujian</Button>
        </div>
      )}

      {phase !== 'ready' && (
        <>
          <motion.div className="fixed inset-0 z-40 bg-primary" initial={{ opacity: 1 }} animate={{ opacity: phase === 'reveal' ? 0 : 1 }}
            transition={phase === 'reveal' ? { delay: 0.35, duration: 0.8, ease: 'easeInOut' } : { duration: 0 }} />
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center overflow-hidden select-none">
            <motion.div animate={{ opacity: phase === 'prepare' ? 1 : 0, scale: phase === 'prepare' ? 1 : 0.9 }} transition={{ duration: 0.4, ease: 'easeOut' }} className="flex flex-col items-center gap-2 px-4">
              <h1 className="text-center text-[clamp(48px,9vw,130px)] leading-none font-black tracking-tight text-th-blue">{exam.mapel}</h1>
              <p className="text-sm font-medium tracking-wide text-th-grey">{examLabel(exam)}</p>
              <motion.p animate={{ opacity: [0.35, 1, 0.35] }} transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }} className="mt-8 text-sm text-th-grey">
                {preview ? 'Mode Preview Ujian...' : 'Menyiapkan Ujian...'}
              </motion.p>
            </motion.div>
          </div>
        </>
      )}
    </div>
  );
}
