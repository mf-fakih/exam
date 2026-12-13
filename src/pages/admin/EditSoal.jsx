import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useNav } from '../../components/Shell';
import { Button, Card, OptionDot, Segmented, SegmentedItem } from '../../components/ui';
import { api } from '../../lib/api';
import { isStaff } from '../../lib/roles';
import { useStore } from '../../store/useStore';

const TYPES = ['Pilihan Ganda', 'Pilihan Ganda Kompleks', 'Isian Singkat', 'Isian Paragraf'];
const TO_API = { 'Pilihan Ganda': 'pg', 'Pilihan Ganda Kompleks': 'pg-kompleks', 'Isian Singkat': 'isian', 'Isian Paragraf': 'esai' };
const FROM_API = { pg: 'Pilihan Ganda', 'pg-kompleks': 'Pilihan Ganda Kompleks', isian: 'Isian Singkat', esai: 'Isian Paragraf' };
const TAB_LABEL = { pertanyaan: 'Pertanyaan', jawaban: 'Jawaban', setelan: 'Setelan' };
const selectCls = 'h-10 w-full rounded-lg border border-line bg-primary px-3 text-sm text-th-grey outline-none focus:border-th-grey';
const isChoice = (t) => t === 'Pilihan Ganda' || t === 'Pilihan Ganda Kompleks';
const blankQuestion = (id) => ({ id, title: 'Pertanyaan Tanpa Judul', type: 'Pilihan Ganda', options: ['Opsi 1', 'Opsi 2', 'Opsi 3', 'Opsi 4'], correctOptions: [0], answer: '', points: 10, image: '' });

function QuestionEditor({ question: q, index, locked, onUpdate, onUpdateOption, onToggleCorrect, onAddOption, onRemoveOption, onDuplicate, onDelete, onImage }) {
  const fileId = `question-image-${q.id}`;
  const [uploading, setUploading] = useState(false);
  return (
    <Card className="h-max overflow-hidden rounded-2xl p-0">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-primary text-sm text-th-grey">{index + 1}</span>
        <textarea aria-label={`Pertanyaan ${index + 1}`} value={q.title} rows={1} disabled={locked} onChange={(e) => onUpdate({ title: e.target.value })}
          className="field-sizing-content min-h-10 min-w-32 flex-1 resize-none border-b border-line bg-page px-3 py-2 text-sm text-ink outline-none focus:border-th-blue" />
        <input id={fileId} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={locked}
          onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setUploading(true); await onImage(f); setUploading(false); }} />
        <label htmlFor={fileId} title="Tambah gambar" className={`flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-lg text-th-grey hover:bg-page ${uploading ? 'animate-pulse' : ''}`}>
          <i className="fi fi-rr-picture" aria-hidden="true" /><span className="sr-only">Tambah gambar soal {index + 1}</span>
        </label>
        <select aria-label={`Jenis soal ${index + 1}`} value={q.type} disabled={locked} onChange={(e) => onUpdate({ type: e.target.value })} className="h-10 min-w-40 rounded-lg border border-line bg-primary px-3 text-sm text-th-grey outline-none focus:border-th-grey">
          {TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
      </div>
      <div className="flex flex-col border-b border-line">
        {q.image && (
          <div className="relative p-4">
            <img src={q.image} alt="Gambar soal" className="max-h-64 w-full rounded-xl object-contain" />
            {!locked && <button type="button" onClick={() => onUpdate({ image: '' })} aria-label="Hapus gambar" className="absolute top-6 right-6 flex size-8 cursor-pointer items-center justify-center rounded-lg bg-primary/90 text-th-rose-darker shadow"><i className="fi fi-rr-trash" aria-hidden="true" /></button>}
          </div>
        )}
        {isChoice(q.type) ? (
          <div className="flex flex-col py-2">
            {q.options.map((opt, i) => {
              const correct = q.correctOptions.includes(i);
              return (
                <div key={`${q.id}-${i}`} className={`group relative flex min-h-10 items-center gap-3 px-8 transition-colors ${correct ? 'bg-th-blue/15' : ''}`}>
                  <OptionDot as="button" type="button" isSelected={correct} disabled={locked} aria-label={`${correct ? 'Hapus' : 'Tandai'} ${opt} sebagai jawaban benar`} onClick={() => onToggleCorrect(i)} className="cursor-pointer" />
                  <span className="flex min-w-0 flex-1 items-center border-line group-hover:border-b has-focus:border-th-blue">
                    <input aria-label={`Opsi ${i + 1}`} value={opt} disabled={locked} onChange={(e) => onUpdateOption(i, e.target.value)} maxLength={1000} className="h-10 w-full min-w-0 bg-transparent px-1 text-sm text-th-grey outline-none" />
                    {correct && <i className="fi fi-rr-check text-xs text-th-blue-dark" aria-hidden="true" />}
                  </span>
                  {!locked && q.options.length > 2 && (
                    <button type="button" aria-label={`Hapus opsi ${i + 1}`} onClick={() => onRemoveOption(i)} className="flex size-7 shrink-0 cursor-pointer items-center justify-center text-lg text-ink"><i className="fi fi-rr-cross-small" aria-hidden="true" /></button>
                  )}
                </div>
              );
            })}
            {!locked && q.options.length < 10 && (
              <button type="button" onClick={onAddOption} className="flex h-10 cursor-pointer items-center gap-3 px-8 text-sm text-th-offgrey hover:text-th-grey"><span className="size-4 rounded-full border border-line" />Tambahkan opsi</button>
            )}
          </div>
        ) : q.type === 'Isian Singkat' ? (
          <input aria-label={`Jawaban soal ${index + 1}`} value={q.answer} disabled={locked} onChange={(e) => onUpdate({ answer: e.target.value })} placeholder="Teks Jawaban Singkat (pisahkan alternatif dengan ;)" className="m-4 h-14 rounded-xl border border-line bg-primary px-5 text-sm outline-none focus:border-th-blue" />
        ) : (
          <textarea aria-label={`Jawaban soal ${index + 1}`} value={q.answer} disabled={locked} onChange={(e) => onUpdate({ answer: e.target.value })} placeholder="Teks Jawaban Panjang (pedoman penilaian)" className="m-4 min-h-20 resize-y rounded-xl border border-line bg-primary px-5 py-4 text-sm outline-none focus:border-th-blue" />
        )}
      </div>
      <footer className="flex items-center justify-between p-4">
        <label className="flex items-center gap-2 text-sm text-th-grey">
          <input aria-label={`Poin pertanyaan ${index + 1}`} type="number" min="0" max="1000" value={q.points} disabled={locked} onChange={(e) => onUpdate({ points: Math.max(0, Number(e.target.value) || 0) })} className="w-12 border-b border-line bg-transparent text-center text-sm outline-none focus:border-th-blue" />Poin
        </label>
        {!locked && (
          <div className="flex items-center gap-3">
            <button type="button" aria-label="Duplikasi soal" onClick={onDuplicate} className="cursor-pointer text-lg text-th-grey hover:text-ink"><i className="fi fi-rr-copy" aria-hidden="true" /></button>
            <button type="button" aria-label="Hapus soal" onClick={onDelete} className="cursor-pointer text-lg text-th-grey hover:text-th-rose-darker"><i className="fi fi-rr-trash" aria-hidden="true" /></button>
          </div>
        )}
      </footer>
    </Card>
  );
}

export default function EditSoal() {
  const { examId } = useParams();
  const [params, setParams] = useSearchParams();
  const nav = useNav();
  const setPreviewExam = useStore((s) => s.setPreviewExam);
  const role = useStore((s) => s.userData?.role);
  const tabs = isStaff(role) ? ['pertanyaan', 'jawaban', 'setelan'] : ['pertanyaan', 'jawaban'];
  const tab = tabs.includes(params.get('tab')) ? params.get('tab') : 'pertanyaan';

  const [header, setHeader] = useState({ title: 'Memuat...', subtitle: '', status: 'draft' });
  const [subjects, setSubjects] = useState([]);
  const [classes, setClasses] = useState([]);
  const [questions, setQuestions] = useState(() => [blankQuestion(1)]);
  const [nextId, setNextId] = useState(2);
  const [flash, setFlash] = useState('');
  const [saveState, setSaveState] = useState('idle');
  const [saveError, setSaveError] = useState('');
  const [savedAt, setSavedAt] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [sessionId, setSessionId] = useState('');
  const [graded, setGraded] = useState([]);
  const [answerTab, setAnswerTab] = useState('essay');
  const [praktek, setPraktek] = useState(false);
  const [praktekMax, setPraktekMax] = useState('');
  const [praktekScore, setPraktekScore] = useState('');
  const [praktekError, setPraktekError] = useState('');
  const [settings, setSettings] = useState({ subject_id: '', class_id: '', tipe: 'STS', judul: '', date: '', startTime: '', endTime: '', durasi: 90, kkm: 75, status: 'draft' });
  const [settingsMsg, setSettingsMsg] = useState('');

  const praktekFor = (list, sid) => {
    const r = list.find((s) => String(s.session_id) === String(sid));
    return r && r.poin_praktek !== null && r.poin_praktek !== undefined ? String(Number(r.poin_praktek)) : '';
  };
  const loadAnswers = async (sid) => {
    if (!sid) return;
    const res = await api(`/sessions/results?session_id=${sid}`);
    setGraded((res.data?.answers || []).map((a) => ({
      id: a.question_id, title: a.pertanyaan, type: FROM_API[a.tipe] || 'Pilihan Ganda',
      options: (a.options || []).map((o) => o.teks_opsi),
      correctOption: (a.options || []).findIndex((o) => Number(o.is_correct) === 1),
      selectedOption: (a.options || []).findIndex((o) => (a.selected_option_ids || []).includes(Number(o.id))),
      answer: a.answer_text || '', points: Number(a.max_poin) || 10, score: a.poin_diperoleh === null ? '' : String(a.poin_diperoleh),
    })));
  };

  const load = async () => {
    if (!examId) return;
    const [all, master, qs, results] = await Promise.all([
      api('/exams/manage'), api('/academic/master'), api(`/exams/questions?exam_id=${examId}`), api(`/sessions/results?exam_id=${examId}`),
    ]);
    const subs = master.data?.subjects || [];
    const cls = master.data?.classes || [];
    setSubjects(subs);
    setClasses(cls);
    const exam = (all.data || []).find((e) => String(e.id) === String(examId));
    if (!exam) throw new Error('Ujian tidak ditemukan atau Anda tidak memiliki akses.');
    setPraktek(String(exam.kode || '').trim().toUpperCase() === 'IT');
    setPraktekMax(Number(exam.poin_praktek_maks) > 0 ? String(Number(exam.poin_praktek_maks)) : '');
    const firstClass = cls.find((c) => c.name === String(exam.kelas || '').split(',')[0].trim());
    setHeader({ title: exam.mapel, subtitle: `${exam.tipe}-${exam.kode}-${exam.kelas || '-'}-${String(exam.tanggal || new Date().getFullYear()).slice(0, 4)}-Semester ${exam.semester}`, status: exam.status });
    setSettings({ subject_id: String(exam.subject_id || ''), class_id: String(firstClass?.id || ''), tipe: exam.tipe || 'STS', judul: exam.judul || '', date: exam.tanggal || '', startTime: exam.jam_mulai || '', endTime: exam.jam_selesai || '', durasi: exam.durasi || 90, kkm: exam.kkm || 75, status: exam.status || 'draft' });
    if (Number(exam.jumlah_peserta) > 0) {
      setSaveState('locked');
      setSaveError('Soal terkunci: sudah ada santri yang mengerjakan ujian ini, jadi perubahan tidak disimpan.');
    }
    const list = qs.data || [];
    if (list.length) {
      const mapped = list.map((x, i) => {
        const options = x.opsi?.length ? x.opsi : ['Opsi 1', 'Opsi 2', 'Opsi 3', 'Opsi 4'];
        let correct = [];
        if (x.tipe === 'pg') { const k = options.indexOf(x.kunci); correct = k >= 0 ? [k] : [0]; }
        if (x.tipe === 'pg-kompleks' && Array.isArray(x.kunci)) correct = x.kunci.map((k) => options.indexOf(k)).filter((k) => k >= 0);
        return { id: x.id || i + 1, title: x.pertanyaan || '', type: FROM_API[x.tipe] || 'Pilihan Ganda', options, correctOptions: correct, answer: typeof x.kunci === 'string' ? x.kunci : '', points: Number(x.poin) || 0, image: x.gambar || '' };
      });
      setQuestions(mapped);
      setNextId(Math.max(...mapped.map((m) => Number(m.id) || 0), 0) + 1);
      setSnapshot(JSON.stringify(mapped));
    } else setSnapshot(JSON.stringify([blankQuestion(1)]));
    const res = results.data || [];
    setSessions(res);
    if (res.length) {
      const sid = String(res[0].session_id);
      setSessionId(sid);
      setPraktekScore(praktekFor(res, sid));
      loadAnswers(sid);
    }
  };
  useEffect(() => {
    load().catch((e) => setHeader((h) => ({ ...h, title: 'Ujian tidak dapat dibuka', subtitle: e.message || 'Gagal memuat ujian.' })));
  }, [examId]); // eslint-disable-line react-hooks/exhaustive-deps

  const totalPoints = questions.reduce((a, q) => a + Number(q.points || 0), 0) + (praktek ? Number(praktekMax) || 0 : 0);
  const earned = graded.reduce((a, g) => a + (Number(g.score) || 0), 0) + (praktek ? Number(praktekScore) || 0 : 0);
  const sessionIdx = sessions.findIndex((s) => String(s.session_id) === String(sessionId));
  const visibleAnswers = graded.filter((g) => (answerTab === 'essay' ? !isChoice(g.type) : isChoice(g.type)));
  const locked = saveState === 'locked';

  const update = (id, patch) => setQuestions((qs) => qs.map((q) => {
    if (q.id !== id) return q;
    const next = { ...q, ...patch };
    if (patch.type === 'Pilihan Ganda' && next.correctOptions.length > 1) next.correctOptions = next.correctOptions.slice(0, 1);
    if (patch.type && isChoice(patch.type) && next.correctOptions.length === 0) next.correctOptions = [0];
    return next;
  }));
  const updateOption = (id, i, v) => setQuestions((qs) => qs.map((q) => (q.id === id ? { ...q, options: q.options.map((o, j) => (j === i ? v : o)) } : q)));
  const toggleCorrect = (id, i) => setQuestions((qs) => qs.map((q) => {
    if (q.id !== id) return q;
    const cur = q.correctOptions;
    return { ...q, correctOptions: q.type === 'Pilihan Ganda Kompleks' ? (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]) : [i] };
  }));
  const addQuestion = () => { setQuestions((qs) => [...qs, blankQuestion(nextId)]); setNextId((n) => n + 1); };
  const duplicate = (q) => {
    setQuestions((qs) => {
      const i = qs.findIndex((x) => x.id === q.id);
      return [...qs.slice(0, i + 1), { ...q, id: nextId, options: [...q.options], correctOptions: [...q.correctOptions] }, ...qs.slice(i + 1)];
    });
    setNextId((n) => n + 1);
  };
  const remove = (id) => setQuestions((qs) => (qs.length > 1 ? qs.filter((q) => q.id !== id) : qs));
  const uploadImage = async (id, file) => {
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await api('/exams/upload_image', { method: 'POST', body: fd });
      update(id, { image: res.data.url });
    } catch (e) {
      setSaveError(e.message || 'Gagal mengunggah gambar.');
      setSaveState('error');
    }
  };

  const saving = useRef(false);
  const save = async ({ silent = false } = {}) => {
    if (saving.current || locked) return;
    saving.current = true;
    const snap = JSON.stringify(questions);
    const payload = questions.map((q) => {
      const t = TO_API[q.type] || 'pg';
      let kunci = q.answer;
      if (t === 'pg') kunci = q.options[q.correctOptions[0]] || '';
      if (t === 'pg-kompleks') kunci = q.correctOptions.map((i) => q.options[i]).filter(Boolean);
      return { tipe: t, pertanyaan: q.title, gambar: q.image || null, opsi: isChoice(q.type) ? q.options : [], kunci, poin: Number(q.points) || 0 };
    });
    setSaveState('saving');
    try {
      await api('/exams/questions', { method: 'POST', body: { exam_id: Number(examId), questions: payload } });
      setSnapshot(snap);
      setSavedAt(new Date());
      setSaveError('');
      setSaveState('saved');
      if (!silent) { setFlash('Seluruh soal tersimpan.'); setTimeout(() => setFlash(''), 4000); }
    } catch (e) {
      setSaveError(e.message || 'Gagal menyimpan soal.');
      setSaveState(e.status === 409 ? 'locked' : 'error');
    } finally {
      saving.current = false;
    }
  };
  const autosave = header.status === 'draft' && !locked;
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });
  const dirty = snapshot !== null && JSON.stringify(questions) !== snapshot;
  useEffect(() => {
    if (!autosave || !dirty) return undefined;
    const t = setTimeout(() => saveRef.current({ silent: true }), 2000);
    return () => clearTimeout(t);
  }, [questions, autosave, dirty]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const statusText = locked ? saveError : saveState === 'error' ? `Gagal menyimpan: ${saveError}` : saveState === 'saving' ? 'Menyimpan...'
    : dirty ? (autosave ? 'Ada perubahan, menyimpan otomatis...' : 'Ujian sudah aktif: ada perubahan yang belum disimpan, klik Simpan Sekarang')
      : savedAt ? `Tersimpan pukul ${savedAt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` : autosave ? 'Perubahan tersimpan otomatis' : 'Semua perubahan tersimpan';

  const pickSession = (sid) => { setSessionId(sid); setPraktekScore(praktekFor(sessions, sid)); setPraktekError(''); loadAnswers(sid); };
  const saveGrades = async () => {
    if (!sessionId) return;
    setPraktekError('');
    const max = praktekMax === '' ? 0 : Number(praktekMax);
    const score = praktekScore === '' ? null : Number(praktekScore);
    if (praktek) {
      if (!Number.isFinite(max) || max < 0 || max > 1000) return setPraktekError('Poin maksimal praktek harus antara 0 dan 1000.');
      if (score !== null && (!Number.isFinite(score) || score < 0 || score > max)) return setPraktekError(max > 0 ? `Nilai praktek harus antara 0 dan ${max}.` : 'Isi dulu poin maksimal praktek.');
    }
    try {
      await api('/sessions/results', { method: 'PUT', body: { session_id: Number(sessionId), grades: graded.filter((g) => g.score !== '').map((g) => ({ question_id: g.id, poin_diperoleh: Number(g.score) || 0 })) } });
      if (praktek) {
        const r = await api('/sessions/praktek', { method: 'PUT', body: { exam_id: Number(examId), poin_praktek_maks: max, nilai: [{ session_id: Number(sessionId), poin_praktek: score }] } });
        const map = new Map((r.data?.peserta || []).map((p) => [String(p.session_id), p.poin_praktek]));
        setSessions((list) => list.map((s) => (map.has(String(s.session_id)) ? { ...s, poin_praktek: map.get(String(s.session_id)) } : s)));
      }
      setFlash('Nilai santri berhasil diperbarui!');
      setTimeout(() => setFlash(''), 4000);
      loadAnswers(sessionId);
    } catch (e) {
      setPraktekError(e.message || 'Gagal menyimpan nilai.');
    }
  };

  const openPreview = () => {
    setPreviewExam({
      id: `preview-${examId}`, adminExamId: examId, mapel: header.title, judul: settings.judul || header.title, tipe: settings.tipe || 'STS',
      kelas: classes.find((c) => String(c.id) === settings.class_id)?.name || '', tanggal: settings.date, durasi: Number(settings.durasi) || 60, status: 'aktif',
      soal: questions.map((q) => ({ id: `preview-soal-${q.id}`, tipe: TO_API[q.type] || 'pg', pertanyaan: q.title, gambar: q.image || null, opsi: isChoice(q.type) ? q.options : [], poin: Number(q.points) || 0 })),
    });
    nav('/ujian/preview');
  };

  return (
    <>
      <header className="flex flex-col justify-between gap-5 md:flex-row md:items-start">
        <div>
          <button type="button" onClick={() => nav('/admin/daftar-ujian')} className="mb-2 flex cursor-pointer items-center gap-2 text-sm text-th-grey hover:text-ink"><i className="fi fi-rr-arrow-left text-xs" aria-hidden="true" /> Daftar Ujian</button>
          <h1 className="font-title text-3xl font-bold md:text-4xl">{header.title}</h1>
          <p className="mt-1 text-lg text-th-grey">{header.subtitle}</p>
        </div>
        <Segmented value={tab} onChange={(t) => setParams({ tab: t })} className="h-12 w-auto gap-1 text-base">
          {tabs.map((t) => <SegmentedItem key={t} value={t}>{TAB_LABEL[t]}</SegmentedItem>)}
        </Segmented>
      </header>

      {tab === 'pertanyaan' && (
        <>
          <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-primary px-5 py-3 shadow-sm">
            <div className="flex flex-col">
              <p className="text-sm font-medium text-ink">{questions.length} soal · Total poin {totalPoints}{flash && <span className="ml-3 text-xs text-th-green-dark">• {flash}</span>}</p>
              <p role="status" className={`flex items-center gap-1.5 text-xs ${saveState === 'error' || locked ? 'text-th-rose-darker' : 'text-th-grey'}`}>
                <i className={`fi ${saveState === 'error' || locked ? 'fi-rr-exclamation' : saveState === 'saving' || dirty ? 'fi-rr-refresh' : 'fi-rr-cloud-check'} text-[11px]`} aria-hidden="true" />{statusText}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={openPreview} className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 text-xs font-medium text-th-grey hover:bg-page"><i className="fi fi-rr-eye" aria-hidden="true" /> Preview</button>
              {!locked && <button type="button" onClick={addQuestion} className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 text-xs font-medium text-th-grey hover:bg-page"><i className="fi fi-rr-plus" aria-hidden="true" /> Tambah Soal</button>}
              <Button disabled={saveState === 'saving' || locked} onClick={() => save()} className="h-9 rounded-lg border border-th-blue-dark bg-th-blue px-4 text-xs font-bold text-th-blue-darker disabled:opacity-50">Simpan Sekarang</Button>
            </div>
          </div>
          <section className="flex flex-col gap-4">
            {questions.map((q, i) => (
              <QuestionEditor key={q.id} question={q} index={i} locked={locked}
                onUpdate={(p) => update(q.id, p)} onUpdateOption={(oi, v) => updateOption(q.id, oi, v)} onToggleCorrect={(oi) => toggleCorrect(q.id, oi)}
                onAddOption={() => update(q.id, { options: [...q.options, `Opsi ${q.options.length + 1}`] })}
                onRemoveOption={(oi) => update(q.id, { options: q.options.filter((_, j) => j !== oi), correctOptions: q.correctOptions.filter((c) => c !== oi).map((c) => (c > oi ? c - 1 : c)) })}
                onDuplicate={() => duplicate(q)} onDelete={() => remove(q.id)} onImage={(f) => uploadImage(q.id, f)} />
            ))}
            {!locked && <Button onClick={addQuestion} className="mx-auto gap-3 border border-line bg-primary px-6 py-3 text-sm text-th-grey">Tambah Pertanyaan <i className="fi fi-rr-plus" aria-hidden="true" /></Button>}
          </section>
        </>
      )}

      {tab === 'jawaban' && (
        <div className="mb-auto flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-primary px-5 py-3">
            <div className="flex items-center gap-5">
              <button type="button" aria-label="Santri sebelumnya" disabled={sessionIdx <= 0} onClick={() => { const s = sessions[sessionIdx - 1]; if (s) pickSession(String(s.session_id)); }} className="cursor-pointer text-th-grey disabled:cursor-default disabled:text-th-offgrey"><i className="fi fi-rr-angle-left" aria-hidden="true" /></button>
              <span className="text-sm text-th-grey">{sessions.length ? sessionIdx + 1 : 0} <span className="mx-2">dari</span> {sessions.length}</span>
              <button type="button" aria-label="Santri berikutnya" disabled={sessionIdx < 0 || sessionIdx >= sessions.length - 1} onClick={() => { const s = sessions[sessionIdx + 1]; if (s) pickSession(String(s.session_id)); }} className="cursor-pointer text-th-grey disabled:cursor-default disabled:text-th-offgrey"><i className="fi fi-rr-angle-right" aria-hidden="true" /></button>
            </div>
            <button type="button" onClick={() => nav(`/admin/daftar-ujian/${examId}/koreksi`)} className="ml-auto flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm text-th-grey hover:bg-page"><i className="fi fi-rr-list-check" aria-hidden="true" /> Koreksi per Soal</button>
            {sessionId && <button type="button" onClick={() => nav(`/hasil?session_id=${sessionId}`)} className="flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm text-th-grey hover:bg-page"><i className="fi fi-rr-chart-histogram" aria-hidden="true" /> Lembar Hasil</button>}
          </div>
          <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-3">
            <div className="flex flex-wrap items-center gap-2 justify-self-start">
              <div className="relative flex items-center">
                <select aria-label="Pilih santri" value={sessionId} onChange={(e) => pickSession(e.target.value)} className="h-10 w-56 rounded-lg border border-line bg-primary pr-10 pl-3 text-sm text-th-grey outline-none focus:border-th-grey">
                  {sessions.length ? sessions.map((s) => <option key={s.session_id} value={s.session_id}>{s.nama_santri}</option>) : <option value="">Belum ada peserta mengumpulkan</option>}
                </select>
                {graded.some((g) => g.score === '') && <span aria-label="Belum dinilai" className="pointer-events-none absolute right-8 size-2.5 rounded-full bg-th-rose" />}
              </div>
              {sessions.length > 0 && <Button onClick={saveGrades} className="h-10 shrink-0 rounded-lg bg-th-blue px-3.5 text-xs font-bold text-th-blue-darker">Simpan</Button>}
            </div>
            <p className="text-sm font-medium whitespace-nowrap text-th-blue-dark md:justify-self-center">{earned} dari {totalPoints} poin {flash && <span className="ml-2 text-xs text-ink">• {flash}</span>}</p>
            <Segmented value={answerTab} onChange={setAnswerTab} className="w-auto md:justify-self-end">
              <SegmentedItem className="px-4 whitespace-nowrap" value="pg">Pilihan Ganda</SegmentedItem>
              <SegmentedItem className="px-4 whitespace-nowrap" value="essay">Essay</SegmentedItem>
            </Segmented>
          </div>
          {praktek && sessions.length > 0 && (
            <Card className="h-max rounded-2xl p-5">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-primary text-th-grey"><i className="fi fi-rr-computer" aria-hidden="true" /></span>
                  <div className="min-w-0"><h2 className="text-sm font-medium text-th-grey">Nilai Praktek</h2><p className="text-xs text-th-offgrey">Nilai akhir = Pilgan + Essai + Praktek. Klik Simpan setelah mengisi.</p></div>
                </div>
                <label className="flex items-center gap-2 text-xs text-th-grey">Poin maksimal
                  <input aria-label="Poin maksimal praktek" type="number" min="0" max="1000" value={praktekMax} onChange={(e) => setPraktekMax(e.target.value)} className="w-16 rounded-lg border border-line bg-primary px-2 py-1 text-center text-sm text-th-grey outline-none focus:border-th-blue" />
                </label>
                <div className="flex items-center gap-2 text-sm text-th-grey">
                  <input aria-label="Nilai praktek santri" type="number" min="0" max={praktekMax || undefined} value={praktekScore} placeholder="-" onChange={(e) => setPraktekScore(e.target.value)} className="w-14 border-b border-line bg-transparent text-center text-sm text-th-grey outline-none focus:border-th-blue" />
                  <span>/ {Number(praktekMax) || 0}</span>
                </div>
              </div>
              {praktekError && <p className="mt-3 text-xs text-th-rose-darker">{praktekError}</p>}
            </Card>
          )}
          {!praktek && praktekError && <p role="alert" className="text-xs text-th-rose-darker">{praktekError}</p>}
          {sessions.length === 0 ? <p className="rounded-2xl bg-primary py-10 text-center text-sm text-th-grey">Belum ada santri yang mengumpulkan ujian ini.</p>
            : visibleAnswers.length === 0 ? <p className="rounded-2xl bg-primary py-10 text-center text-sm text-th-grey">Tidak ada soal {answerTab === 'essay' ? 'Essay / Isian' : 'Pilihan Ganda'} pada ujian ini.</p>
              : (
                <section className="flex flex-col gap-5 pb-10">
                  {visibleAnswers.map((g, i) => {
                    const low = g.score !== '' && Number(g.score) < g.points;
                    const full = g.score !== '' && Number(g.score) >= g.points;
                    return (
                      <Card key={g.id} className="h-max overflow-hidden rounded-2xl p-0">
                        <header className="flex items-center justify-between gap-4 border-b border-line p-5">
                          <div className="flex min-w-0 flex-1 items-center gap-4">
                            <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-sm font-medium ${low ? 'bg-th-rose text-th-rose-darker' : full ? 'bg-th-blue text-th-blue-darker' : 'border border-line bg-primary text-th-grey'}`}>{i + 1}</span>
                            <h2 className="min-w-0 flex-1 text-sm font-medium whitespace-pre-wrap text-th-grey">{g.title}</h2>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-sm text-th-grey">
                            <input aria-label={`Nilai soal ${i + 1}`} type="number" min="0" max={g.points} value={g.score === '' ? '' : Number(g.score)}
                              onChange={(e) => setGraded((list) => list.map((x) => (x.id === g.id ? { ...x, score: e.target.value } : x)))} className="w-12 border-b border-line bg-transparent text-center text-sm text-th-grey outline-none focus:border-th-blue" />
                            <span>/ {g.points}</span>
                          </div>
                        </header>
                        {isChoice(g.type) ? (
                          <div className="flex flex-col py-2">
                            {g.options.map((o, oi) => {
                              const correct = oi === g.correctOption, picked = oi === g.selectedOption, wrong = picked && !correct;
                              return (
                                <div key={`${g.id}-${oi}`} className={`flex min-h-10 items-center gap-3 px-8 text-sm ${wrong ? 'bg-th-rose/15 text-th-rose-darker' : picked && correct ? 'bg-th-blue/15 text-th-blue-darker' : 'text-th-grey'}`}>
                                  <OptionDot isSelected={picked} isWrong={wrong} /><span className="flex-1">{o}</span>
                                  {wrong && <i className="fi fi-rr-cross-small text-lg" aria-label="Jawaban salah" />}
                                  {correct && <i className="fi fi-rr-check text-th-blue-dark" aria-label="Jawaban benar" />}
                                </div>
                              );
                            })}
                          </div>
                        ) : g.answer ? (
                          <p className="m-4 min-h-14 rounded-xl border border-line bg-primary px-5 py-4 text-sm leading-relaxed whitespace-pre-wrap text-th-grey">{g.answer}</p>
                        ) : <p className="m-4 h-14 rounded-xl border border-line bg-primary px-5 py-4 text-sm leading-6 text-th-offgrey">Santri tidak menjawab soal ini.</p>}
                      </Card>
                    );
                  })}
                </section>
              )}
        </div>
      )}

      {tab === 'setelan' && (
        <>
          <section className="grid gap-5 md:grid-cols-2">
            <label className="flex flex-col gap-2 text-sm text-th-grey">Mata Pelajaran
              <select value={settings.subject_id} onChange={(e) => setSettings({ ...settings, subject_id: e.target.value })} className={selectCls}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </label>
            <label className="flex flex-col gap-2 text-sm text-th-grey">Kelas
              <select value={settings.class_id} onChange={(e) => setSettings({ ...settings, class_id: e.target.value })} className={selectCls}>{classes.map((c) => <option key={c.id} value={c.id}>Kelas {c.name}</option>)}</select>
            </label>
            <label className="flex flex-col gap-2 text-sm text-th-grey">Tipe Ujian
              <select value={settings.tipe} onChange={(e) => setSettings({ ...settings, tipe: e.target.value })} className={selectCls}><option value="STS">STS</option><option value="SAS">SAS</option><option value="UH">UH</option></select>
            </label>
            <label className="flex flex-col gap-2 text-sm text-th-grey">Judul Ujian
              <input value={settings.judul} maxLength={200} onChange={(e) => setSettings({ ...settings, judul: e.target.value })} className={selectCls} />
            </label>
            <label className="flex flex-col gap-2 text-sm text-th-grey">Durasi (menit)
              <input type="number" min="1" max="600" value={settings.durasi} onChange={(e) => setSettings({ ...settings, durasi: e.target.value })} className={selectCls} />
            </label>
            <label className="flex flex-col gap-2 text-sm text-th-grey">KKM
              <input type="number" min="0" max="100" value={settings.kkm} onChange={(e) => setSettings({ ...settings, kkm: e.target.value })} className={selectCls} />
            </label>
          </section>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-page px-3 py-2 text-xs text-th-grey">
            <span><i className="fi fi-rr-calendar-clock mr-1.5" aria-hidden="true" />Status: <b className="text-ink">{{ draft: 'Draft', aktif: 'Aktif', selesai: 'Selesai' }[settings.status] || settings.status}</b></span>
            <span>Jadwal: <b className="text-ink">{settings.date || '-'} · {String(settings.startTime || '').slice(0, 5)}–{String(settings.endTime || '').slice(0, 5)}</b></span>
            <span>Aktivasi &amp; jadwal diatur Super Admin lewat tombol <b>Aktivasi</b> di halaman Daftar Ujian.</span>
          </p>
          {settingsMsg && <p role="status" className="text-sm text-th-blue-dark">{settingsMsg}</p>}
          <footer className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              <Button onClick={() => nav('/admin/daftar-ujian')} className="border border-line bg-transparent text-th-grey">Batal</Button>
              <Button onClick={async () => {
                try {
                  await api('/exams/manage', { method: 'PUT', body: { id: Number(examId), subject_id: Number(settings.subject_id), class_ids: settings.class_id ? [Number(settings.class_id)] : [], tipe: settings.tipe, judul: settings.judul, durasi: Number(settings.durasi) || 90, kkm: Number(settings.kkm) || 75 } });
                  setSettingsMsg('Pengaturan ujian berhasil disimpan.');
                  load();
                } catch (e) { setSettingsMsg(e.message || 'Gagal menyimpan pengaturan.'); }
              }}>Simpan</Button>
            </div>
            <Button onClick={async () => {
              if (!window.confirm('Yakin ingin menghapus ujian ini?')) return;
              try { await api(`/exams/manage?id=${examId}`, { method: 'DELETE' }); nav('/admin/daftar-ujian'); } catch (e) { setSettingsMsg(e.message || 'Gagal menghapus ujian.'); }
            }} className="gap-2 bg-th-rose text-th-rose-darker">Delete Ujian <i className="fi fi-rr-trash" aria-hidden="true" /></Button>
          </footer>
        </>
      )}
    </>
  );
}
