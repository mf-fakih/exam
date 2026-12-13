import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useNav } from '../../components/Shell';
import { Button, Card, Notice, SearchInput } from '../../components/ui';
import { api } from '../../lib/api';
import { loadXlsx } from '../../lib/format';
import { isManager } from '../../lib/roles';
import { useStore } from '../../store/useStore';

const selectCls = 'h-10 w-full rounded-lg border-[1.2px] border-line bg-primary px-3 text-sm text-th-grey outline-none focus:border-th-grey';
const filterCls = 'h-10 rounded-lg border border-line bg-primary px-3 text-sm text-th-grey outline-none focus:border-th-grey';
const STATUS_TEXT = { belum_mulai: 'Tidak mengikuti', mengerjakan: 'Belum mengumpulkan', selesai: 'Selesai', tersuspend: 'Tersuspend' };
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-').slice(0, 60);
const examTitle = (e) => [e.mapel || e.judul, e.tipe, e.kelas && `Kelas ${e.kelas}`].filter(Boolean).join(' · ');

export const isFinished = (e) => e.status === 'selesai' || (e.status === 'aktif' && Number(e.detik_menuju_selesai) < 0);
export const phaseOf = (e) => (e.status === 'draft' ? 'draft' : isFinished(e) ? (Number(e.perlu_koreksi) > 0 ? 'koreksi' : 'selesai') : 'berlangsung');

const roman = { I: 1, V: 5, X: 10 };
const classRank = (name) => {
  const t = String(name).trim().split(/\s+/)[0].toUpperCase();
  return /^[IVX]+$/.test(t) ? [...t].reduce((a, c, i, arr) => (roman[c] < (roman[arr[i + 1]] || 0) ? a - roman[c] : a + roman[c]), 0) : Number.parseInt(t, 10) || 99;
};
const byClass = (a, b) => classRank(a.name) - classRank(b.name) || String(a.name).localeCompare(String(b.name));

/* ───────────── Excel helpers ───────────── */

async function exportScores(exam) {
  const [mon, res, XLSX] = await Promise.all([api(`/exams/monitor?exam_id=${exam.id}`), api(`/sessions/results?exam_id=${exam.id}`), loadXlsx()]);
  const byStudent = new Map((res.data || []).map((r) => [Number(r.student_id), r]));
  const students = (mon.data?.santri || []).slice().sort((a, b) => String(a.kelas || '').localeCompare(String(b.kelas || ''), 'id', { numeric: true }) || a.nama.localeCompare(b.nama));
  const groups = new Map();
  students.forEach((s) => { const k = s.kelas || 'Tanpa Kelas'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
  const praktek = String(exam.kode || '').trim().toUpperCase() === 'IT';
  const wb = XLSX.utils.book_new();
  groups.forEach((rows, kelas) => {
    const data = rows.map((s, i) => {
      const r = byStudent.get(Number(s.student_id));
      return {
        No: i + 1, 'Nama Lengkap': s.nama, NIS: s.nis || '', Kelas: s.kelas || '',
        Status: r ? (r.session_status === 'submitted' ? 'Selesai (koreksi belum lengkap)' : 'Selesai') : STATUS_TEXT[s.status] || s.status,
        Pilgan: r ? Number(r.poin_pilgan) : '', Essai: r ? Number(r.poin_essai) : '',
        ...(praktek ? { Praktek: r && r.poin_praktek !== null ? Number(r.poin_praktek) : '' } : {}),
        Nilai: r ? Number(r.nilai) : '', 'Poin Maksimal': r ? Number(r.max_poin) : '',
        Benar: r ? r.jumlah_benar : '', Salah: r ? r.jumlah_salah : '', Kosong: r ? r.jumlah_kosong : '', Pelanggaran: s.pelanggaran || 0,
      };
    });
    const scores = data.map((d) => d.Nilai).filter((v) => typeof v === 'number');
    if (scores.length) {
      data.push({}, { 'Nama Lengkap': 'Rata-rata kelas', Nilai: Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 },
        { 'Nama Lengkap': 'Nilai tertinggi', Nilai: Math.max(...scores) }, { 'Nama Lengkap': 'Nilai terendah', Nilai: Math.min(...scores) },
        { 'Nama Lengkap': 'Mengikuti', Nilai: `${scores.length} dari ${rows.length} santri` });
    }
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [{ wch: 5 }, { wch: 32 }, { wch: 14 }, { wch: 8 }, { wch: 28 }, { wch: 8 }, { wch: 8 }, ...(praktek ? [{ wch: 8 }] : []), { wch: 10 }, { wch: 13 }, { wch: 7 }, { wch: 7 }, { wch: 7 }, { wch: 11 }];
    XLSX.utils.book_append_sheet(wb, ws, `Kelas ${kelas}`.slice(0, 31));
  });
  if (groups.size === 0) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ Keterangan: 'Belum ada santri di kelas tujuan ujian ini' }]), 'Nilai');
  XLSX.writeFile(wb, `nilai-${safeName(examTitle(exam).replaceAll(' · ', ' '))}.xlsx`);
}

const tipeFromText = (t) => {
  const s = String(t || '').trim().toLowerCase();
  return s.includes('kompleks') ? 'pg-kompleks' : s.includes('isian') ? 'isian' : s.includes('esai') || s.includes('essay') ? 'esai' : 'pg';
};

async function parseQuestionFile(file) {
  const XLSX = await loadXlsx();
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
  const out = [];
  for (const raw of rows) {
    const r = Object.fromEntries(Object.entries(raw).map(([k, v]) => [String(k).trim().toLowerCase(), v]));
    const pertanyaan = String(r.pertanyaan || '').trim();
    if (!pertanyaan) continue;
    const tipe = tipeFromText(r.tipe);
    const poin = Number(r.nilai || r.poin || 1) || 1;
    const gambar = String(r.gambar || '').trim() || null;
    const kunci = String(r.kunci || '').trim();
    if (tipe === 'pg' || tipe === 'pg-kompleks') {
      const map = { A: String(r.a ?? '').trim(), B: String(r.b ?? '').trim(), C: String(r.c ?? '').trim(), D: String(r.d ?? '').trim(), E: String(r.e ?? '').trim() };
      const opsi = Object.values(map).filter((v) => v !== '');
      const key = tipe === 'pg' ? map[kunci.toUpperCase()] || kunci : kunci.split(',').map((k) => k.trim().toUpperCase()).filter(Boolean).map((k) => map[k] || k).filter(Boolean);
      out.push({ tipe, pertanyaan, gambar, opsi, kunci: key, poin });
    } else out.push({ tipe, pertanyaan, gambar, opsi: [], kunci, poin });
  }
  return out;
}

async function downloadQuestionTemplate() {
  const XLSX = await loadXlsx();
  const ws = XLSX.utils.json_to_sheet([
    { tipe: 'Pilihan Ganda', pertanyaan: 'Hasil dari 2 + 3 adalah ...', a: '4', b: '5', c: '6', d: '7', e: '', kunci: 'B', nilai: 10, gambar: '' },
    { tipe: 'Pilihan Ganda Kompleks', pertanyaan: 'Pilih bilangan prima:', a: '2', b: '4', c: '5', d: '9', e: '', kunci: 'A,C', nilai: 10, gambar: '' },
    { tipe: 'Isian Singkat', pertanyaan: 'Ibu kota Indonesia adalah ...', a: '', b: '', c: '', d: '', e: '', kunci: 'Jakarta', nilai: 10, gambar: '' },
    { tipe: 'Esai', pertanyaan: 'Jelaskan proses fotosintesis!', a: '', b: '', c: '', d: '', e: '', kunci: 'Pedoman penilaian (opsional)', nilai: 20, gambar: '' },
  ]);
  ws['!cols'] = [{ wch: 22 }, { wch: 48 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 8 }, { wch: 30 }];
  const help = XLSX.utils.aoa_to_sheet([
    ['Petunjuk'], ['tipe: Pilihan Ganda / Pilihan Ganda Kompleks / Isian Singkat / Esai'],
    ['kunci PG: huruf opsi (A–E). PG Kompleks: beberapa huruf dipisah koma (A,C).'],
    ['kunci Isian: jawaban benar; pisahkan alternatif dengan titik koma (100;seratus).'],
    ['nilai: poin soal. gambar: URL https (opsional).'], ['Hapus baris contoh sebelum mengimpor.'],
  ]);
  help['!cols'] = [{ wch: 90 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Soal');
  XLSX.utils.book_append_sheet(wb, help, 'Petunjuk');
  XLSX.writeFile(wb, 'template-soal-ujian.xlsx');
}

/* ───────────── dialogs ───────────── */

function Dialog({ title, subtitle, labelId, onClose, busy, children, footer, wide = false, onSubmit }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <Card role="dialog" aria-modal="true" aria-labelledby={labelId} className={`h-max max-h-[90vh] w-full ${wide ? 'max-w-lg' : 'max-w-md'} overflow-y-auto p-0 shadow-xl animate-fade-in`}>
        <form onSubmit={onSubmit}>
          <header className="border-b border-line px-6 py-4">
            <h2 id={labelId} className="text-lg font-medium">{title}</h2>
            {subtitle && <p className="text-sm text-th-grey">{subtitle}</p>}
          </header>
          <div className="flex flex-col gap-4 p-6">{children}</div>
          <footer className="flex gap-2 border-t border-line px-6 py-4">{footer}</footer>
        </form>
      </Card>
    </div>
  );
}

function RegistrationDialog({ mode, isManagerRole, subjects, classes, teachers, onClose, onConfirm }) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [subjectId, setSubjectId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [classId, setClassId] = useState('');
  const [tipe, setTipe] = useState('STS');
  const fileRef = useRef(null);
  useEffect(() => {
    if (subjects.length && !subjectId) setSubjectId(String(subjects[0].id));
    if (classes.length && !classId) setClassId(String(classes[0].id));
    if (teachers.length && !teacherId) setTeacherId(String(teachers[0].id));
  }, [subjects, classes, teachers, subjectId, classId, teacherId]);
  if (!mode) return null;

  const submit = async (e) => {
    e.preventDefault();
    if (mode === 'import' && !file) return setError('Pilih file .xlsx terlebih dahulu.');
    setBusy(true);
    setError('');
    try {
      let questions = [];
      if (mode === 'import') {
        questions = await parseQuestionFile(file);
        if (questions.length === 0) { setError('File Excel kosong atau format kolom tidak sesuai template.'); setBusy(false); return; }
      }
      const subject = subjects.find((s) => String(s.id) === subjectId);
      const kelas = classes.find((c) => String(c.id) === classId);
      await onConfirm({
        subject_id: Number(subjectId), teacher_id: teacherId ? Number(teacherId) : undefined,
        class_ids: classId ? [Number(classId)] : [], tipe,
        judul: `${tipe} ${subject?.name || 'Ujian'} Kelas ${kelas?.name || ''}`.trim(), durasi: 90,
      }, questions);
    } catch (err) {
      setError(err.message || 'Gagal memproses file Excel.');
      setBusy(false);
    }
  };

  return (
    <Dialog labelId="exam-registration-title" title={(
      <span className="flex items-center justify-between gap-3">Registrasi Ujian
        {mode === 'import' && <button type="button" onClick={downloadQuestionTemplate} className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-medium text-th-blue-dark">Download Template<i className="fi fi-rr-file-download" aria-hidden="true" /></button>}
      </span>
    )} onClose={onClose} busy={busy} onSubmit={submit}
    footer={(
      <div className="grid w-full grid-cols-3 gap-3">
        <Button onClick={onClose} className="h-11 border border-line bg-transparent py-2 text-xs text-th-grey hover:bg-page">Batal</Button>
        <Button type="submit" disabled={busy || !subjectId} className="col-span-2 h-11 bg-th-blue py-2 text-xs font-bold text-th-blue-darker hover:opacity-90">{busy ? 'Memproses...' : 'Buat'}</Button>
      </div>
    )}>
      <label className="flex flex-col gap-2 text-sm text-th-grey">Mata Pelajaran
        <select value={subjectId} disabled={!isManagerRole && subjects.length <= 1} onChange={(e) => setSubjectId(e.target.value)} className={selectCls}>
          {subjects.length ? subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>) : <option value="">Belum ada mata pelajaran</option>}
        </select>
      </label>
      <label className="flex flex-col gap-2 text-sm text-th-grey">Guru Pengampu
        <select value={teacherId} disabled={!isManagerRole} onChange={(e) => setTeacherId(e.target.value)} className={selectCls}>
          {teachers.length ? teachers.map((t) => <option key={t.id} value={t.id}>{t.nama_lengkap}</option>) : <option value="">Belum ada guru</option>}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-2 text-sm text-th-grey">Kelas
          <select value={classId} onChange={(e) => setClassId(e.target.value)} className={selectCls}>
            {classes.length ? classes.map((c) => <option key={c.id} value={c.id}>Kelas {c.name}</option>) : <option value="">Belum ada kelas</option>}
          </select>
        </label>
        <label className="flex flex-col gap-2 text-sm text-th-grey">Ujian
          <select value={tipe} onChange={(e) => setTipe(e.target.value)} className={selectCls}>
            <option value="STS">STS</option><option value="SAS">SAS</option><option value="UH">UH</option>
          </select>
        </label>
      </div>
      <p className="rounded-lg bg-page px-3 py-2 text-xs text-th-grey">Ujian disimpan sebagai <b>Draft</b>. Jadwal (tanggal &amp; sesi jam) dan aktivasi ujian diatur oleh Super Admin lewat tombol <b>Aktivasi</b> di halaman Daftar Ujian.</p>
      {mode === 'import' && (
        <div className="relative flex h-10 items-center justify-center">
          <input ref={fileRef} id="exam-import-file" type="file" accept=".xlsx" className="sr-only" onChange={(e) => { setFile(e.target.files?.[0] || null); setError(''); }} />
          <label htmlFor="exam-import-file" className={`flex h-full w-full min-w-0 cursor-pointer items-center rounded-lg border px-3 text-sm ${file ? 'justify-start border-th-grey pr-10 text-th-grey' : 'justify-center gap-2 border-th-rose-dark text-th-rose-dark'}`}>
            {file ? <span className="truncate">{file.name}</span> : <><i className="fi fi-rs-clip text-base" aria-hidden="true" /><span>Import File (.xlsx)</span></>}
          </label>
          {file && <button type="button" aria-label="Hapus file" onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ''; }} className="absolute right-3 flex cursor-pointer text-th-grey"><i className="fi fi-rr-cross-small text-base" aria-hidden="true" /></button>}
        </div>
      )}
      {error && <p role="alert" className="-mt-2 text-xs text-th-rose-darker">{error}</p>}
    </Dialog>
  );
}

const STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft', desc: 'Belum tampil ke santri' },
  { value: 'aktif', label: 'Aktif', desc: 'Bisa dikerjakan sesuai jadwal' },
  { value: 'selesai', label: 'Selesai', desc: 'Ditutup, siap dikoreksi' },
];

function ActivationDialog({ exam, onClose, onSaved }) {
  const today = new Date();
  const [status, setStatus] = useState(exam.status || 'draft');
  const [date, setDate] = useState(String(exam.tanggal || '').slice(0, 10) || `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`);
  const [start, setStart] = useState(String(exam.jam_mulai || '07:30').slice(0, 5));
  const [end, setEnd] = useState(String(exam.jam_selesai || '09:30').slice(0, 5));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!date || !start || !end) return setError('Tanggal dan sesi jam wajib diisi.');
    if (end <= start) return setError('Jam selesai harus setelah jam mulai.');
    setBusy(true);
    setError('');
    try {
      await api('/exams/manage', { method: 'PUT', body: { id: exam.id, status, tanggal: date, jam_mulai: start, jam_selesai: end } });
      onSaved(`Aktivasi "${exam.mapel || exam.judul}" disimpan: ${STATUS_OPTIONS.find((o) => o.value === status)?.label}, ${date} ${start}–${end}.`);
    } catch (err) {
      setError(err.message || 'Gagal menyimpan aktivasi.');
      setBusy(false);
    }
  };
  return (
    <Dialog labelId="activation-title" title="Aktivasi Ujian" subtitle={`${exam.mapel || exam.judul}${exam.kelas ? ` · Kelas ${exam.kelas}` : ''} · ${exam.tipe}`} onClose={onClose} busy={busy} onSubmit={submit}
      footer={<><Button onClick={onClose} disabled={busy} className="flex-1 border border-line bg-transparent text-th-grey">Batal</Button><Button type="submit" disabled={busy} className="flex-[2] bg-th-blue text-th-blue-darker">{busy ? 'Menyimpan...' : 'Simpan Aktivasi'}</Button></>}>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm text-th-grey">Status</legend>
        <div className="grid grid-cols-3 gap-2" role="radiogroup">
          {STATUS_OPTIONS.map((o) => (
            <button key={o.value} type="button" role="radio" aria-checked={status === o.value} onClick={() => setStatus(o.value)}
              className={`cursor-pointer rounded-xl border p-2.5 text-left transition-all ${status === o.value ? 'border-2 border-th-blue-dark bg-th-blue/20' : 'border-line hover:bg-page'}`}>
              <p className="text-sm font-semibold">{o.label}</p><p className="text-[11px] leading-tight text-th-grey">{o.desc}</p>
            </button>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-2 text-sm text-th-grey">Tanggal<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={selectCls} /></label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm text-th-grey">Sesi Jam</legend>
        <div className="flex items-center gap-2">
          <input type="time" required aria-label="Jam mulai" value={start} onChange={(e) => setStart(e.target.value)} className={selectCls} />
          <span className="h-px w-3 shrink-0 bg-th-offgrey" />
          <input type="time" required aria-label="Jam selesai" value={end} onChange={(e) => setEnd(e.target.value)} className={selectCls} />
        </div>
      </fieldset>
      {status === 'aktif' && <p className="rounded-lg bg-page px-3 py-2 text-xs text-th-grey">Santri di kelas tujuan bisa mulai mengerjakan pada tanggal &amp; sesi jam di atas.</p>}
      {error && <p role="alert" className="text-sm text-th-rose-darker">{error}</p>}
    </Dialog>
  );
}

function DuplicateDialog({ exam, classes, onClose, onDone }) {
  const firstClass = String(exam.kelas || '').split(',')[0].trim();
  const [classId, setClassId] = useState(() => String(classes.find((c) => c.name === firstClass)?.id || ''));
  const [tipe, setTipe] = useState(exam.tipe || 'STS');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api('/exams/manage', { method: 'POST', body: { action: 'duplicate', id: exam.id, tipe, ...(classId ? { class_ids: [Number(classId)] } : {}) } });
      const name = classes.find((c) => String(c.id) === classId)?.name;
      onDone(`Ujian diduplikat (${res.data.jumlah_soal} soal) menjadi draft baru: ${[exam.mapel || exam.judul, tipe, name && `Kelas ${name}`].filter(Boolean).join(' · ')}.`);
    } catch (err) {
      setError(err.message || 'Gagal menduplikat ujian.');
      setBusy(false);
    }
  };
  return (
    <Dialog labelId="duplicate-title" title="Duplikat Ujian" subtitle={`${examTitle(exam)} · ${Number(exam.jumlah_soal) || 0} soal`} onClose={onClose} busy={busy} onSubmit={submit}
      footer={<><Button onClick={onClose} disabled={busy} className="flex-1 border border-line bg-transparent text-th-grey">Batal</Button><Button type="submit" disabled={busy} className="flex-[2] bg-th-blue text-th-blue-darker">{busy ? 'Menyalin...' : 'Duplikat'}</Button></>}>
      <p className="text-sm text-th-grey">Semua soal disalin ke ujian <b className="text-ink">draft</b> baru. Jawaban dan nilai santri tidak ikut disalin.</p>
      <label className="flex flex-col gap-2 text-sm text-th-grey">Untuk kelas
        <select value={classId} onChange={(e) => setClassId(e.target.value)} className={selectCls}>
          {!classId && <option value="">Sama seperti asal</option>}
          {classes.map((c) => <option key={c.id} value={c.id}>Kelas {c.name}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-2 text-sm text-th-grey">Tipe ujian
        <select value={tipe} onChange={(e) => setTipe(e.target.value)} className={selectCls}><option value="STS">STS</option><option value="SAS">SAS</option><option value="UH">UH</option></select>
      </label>
      {error && <p role="alert" className="text-sm text-th-rose-darker">{error}</p>}
    </Dialog>
  );
}

const RESET_STATUS = { mengerjakan: 'Mengerjakan', selesai: 'Selesai', tersuspend: 'Tersuspend', belum_mulai: 'Ada pelanggaran' };

function ResetDialog({ exam, canActivate, onClose, onDone }) {
  const [peserta, setPeserta] = useState(null);
  const [mode, setMode] = useState('semua');
  const [picked, setPicked] = useState([]);
  const [confirm, setConfirm] = useState('');
  const [reopen, setReopen] = useState(canActivate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/exams/monitor?exam_id=${exam.id}`).then((r) => setPeserta((r.data?.santri || []).filter((s) => s.session_status || s.pelanggaran > 0)))
      .catch((e) => { setPeserta([]); setError(e.message || 'Gagal memuat peserta.'); });
  }, [exam.id]);
  const valid = confirm.trim().toUpperCase() === 'RESET' && (mode === 'semua' || picked.length > 0);
  const submit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      const r = await api('/exams/manage', { method: 'POST', body: { action: 'reset', id: exam.id, ...(mode === 'pilih' ? { student_ids: picked } : {}) } });
      const n = r.data?.sesi_dihapus ?? 0, a = r.data?.santri_diaktifkan ?? 0;
      onDone(`Ujian ${exam.mapel || exam.judul} direset: ${n} pengerjaan santri dihapus${a > 0 ? `, ${a} akun santri diaktifkan kembali` : ''}.`, reopen);
    } catch (err) {
      setError(err.message || 'Gagal mereset ujian.');
      setBusy(false);
    }
  };
  return (
    <Dialog wide labelId="reset-title" title="Reset Ujian" subtitle={`${exam.mapel || exam.judul}${exam.kelas ? ` · Kelas ${exam.kelas}` : ''} · ${exam.tipe}`} onClose={onClose} busy={busy} onSubmit={submit}
      footer={<><Button onClick={onClose} disabled={busy} className="flex-1 border border-line bg-transparent text-th-grey">Batal</Button>
        <Button type="submit" disabled={busy || !valid} className="flex-[2] bg-th-rose text-th-rose-darker disabled:opacity-50">{busy ? 'Mereset...' : mode === 'pilih' ? `Reset ${picked.length} santri` : 'Reset semua'}</Button></>}>
      {peserta && peserta.length === 0 ? (
        <p className="rounded-lg bg-page px-3 py-2 text-sm text-ink">Belum ada santri yang mengerjakan ujian ini, jadi tidak ada jawaban atau nilai yang dihapus. Lanjutkan reset untuk membuka pengaturan <b>jadwal</b> dan mengaktifkan ujian ini kembali. Soal tidak ikut terhapus.</p>
      ) : (
        <p className="rounded-lg bg-th-rose/20 px-3 py-2 text-sm text-ink">Jawaban, nilai, dan catatan pelanggaran santri yang dipilih <b>dihapus permanen</b>. Mereka bisa mengerjakan ujian ini lagi dari awal. Soal tidak ikut terhapus.</p>
      )}
      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="mb-2 text-th-grey">Yang direset</legend>
        <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="reset-mode" checked={mode === 'semua'} onChange={() => setMode('semua')} />Semua santri {peserta && `(${peserta.length} peserta)`}</label>
        <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="reset-mode" checked={mode === 'pilih'} onChange={() => setMode('pilih')} />Pilih santri tertentu (mis. akun yang dipakai uji coba)</label>
      </fieldset>
      {mode === 'pilih' && (peserta === null ? <p className="text-sm text-th-grey">Memuat peserta...</p>
        : peserta.length === 0 ? <p className="text-sm text-th-grey">Belum ada santri yang mengerjakan ujian ini.</p>
          : (
            <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-xl border border-line p-2" aria-label="Pilih santri">
              {peserta.map((s) => (
                <li key={s.student_id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-page">
                    <input type="checkbox" checked={picked.includes(s.student_id)} onChange={() => setPicked((p) => (p.includes(s.student_id) ? p.filter((x) => x !== s.student_id) : [...p, s.student_id]))} />
                    <span className="flex-1">{s.nama}<span className="ml-2 text-xs text-th-grey">{s.kelas && `Kelas ${s.kelas}`}</span></span>
                    <span className="text-xs text-th-grey">{RESET_STATUS[s.status] || ''}</span>
                  </label>
                </li>
              ))}
            </ul>
          ))}
      {canActivate && (
        <label className="flex cursor-pointer items-start gap-2 text-sm text-th-grey">
          <input type="checkbox" checked={reopen} onChange={(e) => setReopen(e.target.checked)} className="mt-0.5" />
          <span>Setelah reset, buka pengaturan jadwal untuk mengaktifkan ujian kembali</span>
        </label>
      )}
      <label className="flex flex-col gap-2 text-sm text-th-grey">
        <span>Ketik <b className="text-ink">RESET</b> untuk konfirmasi</span>
        <input aria-label="Ketik RESET untuk konfirmasi" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" className={selectCls} />
      </label>
      {error && <p role="alert" className="text-sm text-th-rose-darker">{error}</p>}
    </Dialog>
  );
}

function TeacherDialog({ exam, exams, teachers, onClose, onDone }) {
  const [teacherId, setTeacherId] = useState(() => String(exam.pengampu_teacher_id || teachers[0]?.id || ''));
  const sameSubject = exams.filter((e) => Number(e.subject_id) === Number(exam.subject_id));
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!teacherId) return;
    setBusy(true);
    setError('');
    let ok = 0;
    for (const target of all ? sameSubject : [exam]) {
      try { await api('/exams/manage', { method: 'PUT', body: { id: target.id, teacher_id: Number(teacherId) } }); ok += 1; } catch (err) { setError(err.message || 'Gagal mengganti guru pengampu.'); }
    }
    const name = teachers.find((t) => String(t.id) === teacherId)?.nama_lengkap || 'guru';
    if (ok > 0) onDone(`${ok} ujian${exam.mapel ? ` ${exam.mapel}` : ''} sekarang dipegang ${name}.`);
    else setBusy(false);
  };
  return (
    <Dialog labelId="assign-title" title="Guru Pengampu" subtitle={`${exam.mapel || exam.judul}${exam.kelas ? ` · Kelas ${exam.kelas}` : ''} · ${exam.tipe}`} onClose={onClose} busy={busy} onSubmit={submit}
      footer={<><Button onClick={onClose} disabled={busy} className="flex-1 border border-line bg-transparent text-th-grey">Batal</Button><Button type="submit" disabled={busy || !teacherId} className="flex-[2] bg-th-blue text-th-blue-darker">{busy ? 'Menyimpan...' : 'Simpan'}</Button></>}>
      <p className="text-sm text-th-grey">Guru pengampu dapat mengelola soal, memantau, mengoreksi, dan melihat nilai ujian ini. Guru yang mengampu mapel <b className="text-ink">{exam.mapel || '-'}</b> (diatur di Data User) juga otomatis mendapat akses.</p>
      {teachers.length === 0 ? <p className="text-sm text-th-rose-darker">Belum ada akun guru. Buat dulu di menu Akun &amp; Role.</p> : (
        <label className="flex flex-col gap-2 text-sm text-th-grey">Guru
          <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className={selectCls}>{teachers.map((t) => <option key={t.id} value={t.id}>{t.nama_lengkap}</option>)}</select>
        </label>
      )}
      {sameSubject.length > 1 && (
        <label className="flex cursor-pointer items-start gap-2 text-sm text-th-grey">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="mt-0.5" />
          <span>Terapkan ke semua ujian mapel {exam.mapel} ({sameSubject.length} ujian)</span>
        </label>
      )}
      {error && <p role="alert" className="text-sm text-th-rose-darker">{error}</p>}
    </Dialog>
  );
}

/* ───────────── list ───────────── */

const STAGES = ['Soal', 'Aktivasi', 'Berlangsung', 'Koreksi', 'Nilai'];
function Stages({ exam }) {
  const phase = phaseOf(exam);
  const pos = phase === 'draft' ? (Number(exam.jumlah_soal) > 0 ? 1 : 0) : phase === 'berlangsung' ? 2 : phase === 'koreksi' ? 3 : 5;
  return (
    <ol className="flex flex-wrap items-center gap-1 text-xs" aria-label="Tahapan ujian">
      {STAGES.map((label, i) => {
        const state = i < pos ? 'done' : i === pos ? 'current' : 'todo';
        return (
          <li key={label} className="flex items-center gap-1">
            <span aria-current={state === 'current' ? 'step' : undefined}
              className={`flex items-center gap-1 rounded-full border px-2 py-0.5 ${state === 'done' ? 'border-th-green-dark bg-th-green/30 text-ink' : state === 'current' ? 'border-th-blue-dark bg-th-blue/40 font-semibold text-ink' : 'border-line text-th-offgrey'}`}>
              <i className={`fi ${state === 'done' ? 'fi-rr-check' : state === 'current' ? 'fi-rr-arrow-right' : 'fi-rr-circle'} text-[9px]`} aria-hidden="true" />{label}
              <span className="sr-only">{state === 'done' ? ' (selesai)' : state === 'current' ? ' (tahap sekarang)' : ''}</span>
            </span>
            {i < STAGES.length - 1 && <span className="h-px w-2 bg-line" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

function ExamRow({ exam, canActivate, exporting, onOpen, onActivate, onMonitor, onDelete, onKoreksi, onDuplicate, onExport, onAssignTeacher, onReset }) {
  const phase = phaseOf(exam);
  const hasSoal = Number(exam.jumlah_soal) > 0;
  const upcoming = phase === 'berlangsung' && Number(exam.detik_menuju_mulai) > 0;
  const hours = exam.jam_mulai && exam.jam_selesai ? `${String(exam.jam_mulai).slice(0, 5)}–${String(exam.jam_selesai).slice(0, 5)}` : '';
  const date = exam.tanggal ? new Date(`${String(exam.tanggal).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  let main;
  let note = '';
  if (phase === 'draft' && !hasSoal) main = { label: 'Isi Soal', icon: 'fi-rr-pen-clip', run: () => onOpen(exam, 'pertanyaan') };
  else if (phase === 'draft' && canActivate) main = { label: 'Aktivasi', icon: 'fi-rr-calendar-clock', run: () => onActivate(exam) };
  else if (phase === 'draft') { main = { label: 'Kelola Soal', icon: 'fi-rr-pen-clip', run: () => onOpen(exam, 'pertanyaan') }; note = 'Menunggu aktivasi Super Admin'; }
  else if (phase === 'berlangsung') { main = { label: 'Pantau', icon: 'fi-rr-screen', run: () => onMonitor(exam) }; if (upcoming) note = 'Belum dimulai'; }
  else if (phase === 'koreksi') main = { label: `Koreksi ${exam.perlu_koreksi} Jawaban`, icon: 'fi-rr-pen-clip', run: () => onKoreksi(exam) };
  else main = { label: 'Lihat Hasil', icon: 'fi-rr-chart-histogram', run: () => onOpen(exam, 'jawaban') };
  const btn = 'flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-primary px-3 text-sm text-th-grey hover:bg-page';
  const icon = 'flex size-10 cursor-pointer items-center justify-center rounded-xl border border-line bg-primary text-th-grey hover:bg-page hover:text-ink disabled:cursor-wait disabled:opacity-50';
  const showSoal = phase !== 'draft' || (hasSoal && canActivate);
  const canExport = phase === 'koreksi' || phase === 'selesai';
  const name = exam.mapel || exam.judul;

  return (
    <Card className="h-max flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="text-lg/[120%] font-medium">{name}</h3>
          <span className="text-sm text-th-grey">{[exam.tipe, exam.kelas && `Kelas ${exam.kelas}`, date, hours].filter(Boolean).join(' · ')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Stages exam={exam} />
          <span className="text-xs text-th-grey">{Number(exam.jumlah_soal) || 0} soal{Number(exam.jumlah_peserta) > 0 ? ` · ${exam.jumlah_peserta} peserta` : ''}</span>
          {onAssignTeacher ? (
            <button type="button" onClick={() => onAssignTeacher(exam)} title="Ganti guru pengampu" className="flex cursor-pointer items-center gap-1 text-xs text-th-grey underline-offset-2 hover:text-ink hover:underline">
              <i className="fi fi-rr-chalkboard-user text-[10px]" aria-hidden="true" />{exam.pengampu_teacher_id ? exam.nama_pengampu : 'Belum ada guru pengampu'}
            </button>
          ) : exam.pengampu_teacher_id ? <span className="flex items-center gap-1 text-xs text-th-grey"><i className="fi fi-rr-chalkboard-user text-[10px]" aria-hidden="true" /> {exam.nama_pengampu}</span> : null}
          {note && <span className="text-xs font-medium text-th-grey">{note}</span>}
          {phase === 'berlangsung' && Number(exam.perlu_koreksi) > 0 && (
            <button type="button" onClick={() => onKoreksi(exam)} className="flex cursor-pointer items-center gap-1 text-xs font-medium text-th-blue-darker underline underline-offset-2">
              <i className="fi fi-rr-pen-clip text-[10px]" aria-hidden="true" /> Koreksi {exam.perlu_koreksi} jawaban
            </button>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {showSoal ? <button type="button" onClick={() => onOpen(exam, 'pertanyaan')} className={`${btn} w-24`} title="Lihat / ubah soal"><i className="fi fi-rr-document" aria-hidden="true" /> Soal</button> : <span aria-hidden="true" className="hidden w-24 xl:block" />}
        {canActivate && (phase !== 'draft'
          ? <button type="button" onClick={() => onActivate(exam)} className={`${btn} w-28`}><i className="fi fi-rr-calendar-clock" aria-hidden="true" /> Jadwal</button>
          : <span aria-hidden="true" className="hidden w-28 xl:block" />)}
        {canExport ? (
          <button type="button" disabled={exporting} onClick={() => onExport(exam)} aria-label={`Unduh nilai ${name} ke Excel`} title="Unduh nilai (Excel)" className={icon}>
            <i className={`fi ${exporting ? 'fi-rr-refresh animate-spin' : 'fi-rr-file-export'}`} aria-hidden="true" />
          </button>
        ) : <span aria-hidden="true" className="hidden size-10 xl:block" />}
        <button type="button" onClick={() => onDuplicate(exam)} aria-label={`Duplikat ujian ${name}`} title="Duplikat ujian (salin soal)" className={icon}><i className="fi fi-rr-copy-alt" aria-hidden="true" /></button>
        {onReset && (phase === 'draft' ? <span aria-hidden="true" className="hidden size-10 xl:block" />
          : <button type="button" onClick={() => onReset(exam)} aria-label={`Reset ujian ${name}`} title="Reset ujian (hapus jawaban & nilai santri)" className={icon}><i className="fi fi-rr-rotate-left" aria-hidden="true" /></button>)}
        {onDelete && (
          <button type="button" onClick={() => onDelete(exam)} aria-label={`Hapus ujian ${name}`} title="Hapus ujian"
            className="flex size-10 cursor-pointer items-center justify-center rounded-xl border border-line bg-primary text-th-grey hover:border-th-rose-dark hover:bg-th-rose/25 hover:text-th-rose-darker">
            <i className="fi fi-rr-trash" aria-hidden="true" />
          </button>
        )}
        <button type="button" onClick={main.run} className="flex h-10 w-52 cursor-pointer items-center justify-center gap-2 rounded-xl border border-th-blue-dark bg-th-blue px-4 text-sm font-semibold text-th-blue-darker hover:brightness-95">
          <i className={`fi ${main.icon}`} aria-hidden="true" />{main.label}
        </button>
      </div>
    </Card>
  );
}

function ClassFilter({ value, onChange, options }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <span className="w-16 shrink-0 pt-2 text-sm font-medium text-th-grey">Kelas</span>
      <div role="group" aria-label="Filter kelas" className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} title={o.label}
            className={`h-9 w-28 cursor-pointer truncate rounded-full border px-3 text-sm transition-colors ${value === o.value ? 'border-th-blue-dark bg-th-blue font-medium text-th-blue-darker' : 'border-line bg-primary text-th-grey hover:bg-page'}`}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

export default function DaftarUjian() {
  const [params, setParams] = useSearchParams();
  const [registration, setRegistration] = useState(() => (params.get('buat') ? 'create' : params.get('impor') ? 'import' : null));
  const [status, setStatus] = useState(() => (['draft', 'berlangsung', 'koreksi', 'selesai'].includes(params.get('status')) ? params.get('status') : 'Semua'));
  const [activating, setActivating] = useState(null);
  const [notice, setNotice] = useState('');
  const [undoExam, setUndoExam] = useState(null);
  const [duplicating, setDuplicating] = useState(null);
  const [assigning, setAssigning] = useState(null);
  const [resetting, setResetting] = useState(null);
  const [deleted, setDeleted] = useState(null);
  const [showAllDone, setShowAllDone] = useState(false);
  const [exams, setExams] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [classes, setClasses] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [search, setSearch] = useState('');
  const [tipe, setTipe] = useState('Semua');
  const [kelas, setKelas] = useState('Semua');
  const [exportingId, setExportingId] = useState(null);
  const nav = useNav();
  const role = useStore((s) => s.userData?.role);
  const manager = isManager(role);
  const superAdmin = role === 'super_admin';

  const load = async () => {
    try {
      const [e, m] = await Promise.all([api('/exams/manage'), api('/academic/master')]);
      setExams(e.data || []);
      setSubjects(m.data?.subjects || []);
      setClasses(m.data?.classes || []);
      setTeachers(m.data?.teachers || []);
    } catch (err) {
      setExams((x) => x || []);
      setNotice(`Gagal memuat daftar ujian: ${err?.message || 'kesalahan server'}. Coba muat ulang halaman.`);
    }
  };
  useEffect(() => {
    load();
    if (params.get('buat') || params.get('impor') || params.get('status')) setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (msg, ms = 5000) => { setNotice(msg); if (ms) setTimeout(() => setNotice((n) => (n === msg ? '' : n)), ms); };
  const list = exams || [];
  const filtered = list.filter((e) => {
    const s = search.trim().toLowerCase();
    return ((e.mapel || '').toLowerCase().includes(s) || (e.judul || '').toLowerCase().includes(s))
      && (tipe === 'Semua' || e.tipe === tipe)
      && (kelas === 'Semua' || (e.kelas || '').split(',').map((k) => k.trim()).includes(kelas))
      && (status === 'Semua' || (status === 'koreksi' ? Number(e.perlu_koreksi) > 0 : phaseOf(e) === status));
  });
  const sections = [
    { key: 'berlangsung', title: 'Sedang Berlangsung / Terjadwal', empty: 'Tidak ada ujian yang sedang berlangsung.' },
    { key: 'koreksi', title: 'Perlu Dikoreksi' },
    { key: 'draft', title: 'Draft (Belum Aktif)' },
    { key: 'selesai', title: 'Selesai' },
  ].map((s) => ({ ...s, items: filtered.filter((e) => phaseOf(e) === s.key) }));

  const loadDeleted = () => api('/exams/manage?deleted=1').then((r) => setDeleted(r.data || [])).catch(() => setDeleted([]));
  const onDelete = async (exam) => {
    const n = Number(exam.jumlah_peserta) || 0;
    if (!window.confirm(n > 0 ? `Hapus ujian "${examTitle(exam)}"?\n\nUjian ini sudah dikerjakan ${n} santri. Jawaban dan nilainya tidak akan tampil lagi.` : `Hapus ujian "${examTitle(exam)}"?`)) return;
    try {
      await api(`/exams/manage?id=${exam.id}`, { method: 'DELETE' });
      setExams((x) => x.filter((e) => e.id !== exam.id));
      setUndoExam(exam);
      flash(`Ujian "${examTitle(exam)}" dihapus.`, 0);
      if (deleted) loadDeleted();
    } catch (err) {
      setUndoExam(null);
      flash(err?.message || 'Gagal menghapus ujian.');
    }
  };
  const restore = async (exam) => {
    try {
      await api('/exams/manage', { method: 'POST', body: { action: 'restore', id: exam.id } });
      setUndoExam(null);
      flash(`Ujian "${[exam.mapel || exam.judul, exam.tipe].filter(Boolean).join(' · ')}" dipulihkan.`);
      await load();
      if (deleted) loadDeleted();
    } catch (err) {
      flash(err?.message || 'Gagal memulihkan ujian.');
    }
  };
  const onExport = async (exam) => {
    if (exportingId) return;
    setExportingId(exam.id);
    try { await exportScores(exam); } catch (err) { flash(err?.message || 'Gagal mengunduh nilai.'); } finally { setExportingId(null); }
  };
  const createExam = async (body, questions = []) => {
    const res = await api('/exams/manage', { method: 'POST', body });
    const id = res.data.id;
    if (questions.length) await api('/exams/questions', { method: 'POST', body: { exam_id: id, questions } });
    setRegistration(null);
    nav(`/admin/daftar-ujian/${id}?tab=pertanyaan`);
  };

  return (
    <>
      <header className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <h1 className="shrink-0 font-title text-3xl font-bold md:text-4xl">Daftar Ujian</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setRegistration('create')} className="h-10 gap-4 border border-th-offgrey bg-primary text-sm text-th-grey"><i className="fi fi-rr-plus text-base" aria-hidden="true" />Buat Soal Ujian</Button>
          <Button onClick={() => setRegistration('import')} className="h-10 gap-4 border border-th-blue-dark text-sm text-th-blue-darker"><i className="fi fi-rr-file-import text-base" aria-hidden="true" />Impor Soal Ujian</Button>
        </div>
      </header>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <SearchInput placeholder="Cari Mapel..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 w-full md:flex-1" />
          <div className="flex gap-2">
            <select aria-label="Filter tipe ujian" value={tipe} onChange={(e) => setTipe(e.target.value)} className={`${filterCls} flex-1 md:w-40 md:flex-none`}>
              <option value="Semua">Semua Tipe</option><option value="STS">STS</option><option value="SAS">SAS</option><option value="UH">UH</option>
            </select>
            <select aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)} className={`${filterCls} flex-1 md:w-40 md:flex-none`}>
              <option value="Semua">Semua Status</option><option value="draft">Draft</option><option value="berlangsung">Berlangsung</option><option value="koreksi">Perlu Koreksi</option><option value="selesai">Selesai</option>
            </select>
          </div>
        </div>
        <ClassFilter value={kelas} onChange={setKelas} options={[{ value: 'Semua', label: 'Semua' }, ...[...classes].sort(byClass).map((c) => ({ value: c.name, label: c.name }))]} />
      </div>

      {notice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-th-green/25 px-3 py-2 text-sm text-ink">
          <span>{notice}</span>
          <span className="flex items-center gap-3">
            {undoExam && <button type="button" onClick={() => restore(undoExam)} className="flex cursor-pointer items-center gap-1.5 font-semibold underline underline-offset-2"><i className="fi fi-rr-undo text-xs" aria-hidden="true" /> Urungkan</button>}
            <button type="button" aria-label="Tutup pemberitahuan" onClick={() => { setNotice(''); setUndoExam(null); }} className="cursor-pointer text-th-grey hover:text-ink"><i className="fi fi-rr-cross-small" aria-hidden="true" /></button>
          </span>
        </div>
      )}

      {exams === null ? <p className="text-sm text-th-grey">Memuat...</p> : sections.map((sec) => {
        if (sec.items.length === 0 && (sec.key !== 'berlangsung' || status !== 'Semua')) return null;
        const clip = sec.key === 'selesai' && !showAllDone && status === 'Semua';
        const shown = clip ? sec.items.slice(0, 4) : sec.items;
        return (
          <section key={sec.key} className="flex flex-col gap-4">
            <h2 className="text-2xl font-medium">{sec.title} <span className="text-base font-normal text-th-grey">({sec.items.length})</span></h2>
            {shown.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {shown.map((e) => (
                  <li key={e.id}>
                    <ExamRow exam={e} canActivate={superAdmin} exporting={exportingId === e.id}
                      onOpen={(x, tab = 'pertanyaan') => nav(`/admin/daftar-ujian/${x.id}?tab=${tab}`)}
                      onActivate={setActivating} onMonitor={(x) => nav(`/admin/pantau-ujian?exam=${x.id}`)}
                      onDelete={manager ? onDelete : undefined} onKoreksi={(x) => nav(`/admin/daftar-ujian/${x.id}/koreksi`)}
                      onDuplicate={setDuplicating} onExport={onExport}
                      onAssignTeacher={manager ? setAssigning : undefined} onReset={manager ? setResetting : undefined} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-th-grey">{sec.empty}</p>}
            {clip && sec.items.length > 4 && <Button onClick={() => setShowAllDone(true)} className="mx-auto border border-line bg-transparent px-8 py-4 font-bold text-th-grey">Lihat Semua ({sec.items.length})</Button>}
          </section>
        );
      })}
      {exams !== null && filtered.length === 0 && <p className="text-sm text-th-grey">Tidak ada ujian yang cocok dengan filter. Klik &quot;Buat Soal Ujian&quot; untuk membuat ujian baru.</p>}

      {manager && (
        <section aria-labelledby="judul-terhapus" className="flex flex-col gap-3 border-t border-line pt-6">
          <button type="button" aria-expanded={deleted !== null} onClick={() => (deleted === null ? loadDeleted() : setDeleted(null))} className="flex w-fit cursor-pointer items-center gap-2 text-sm text-th-grey hover:text-ink">
            <i className="fi fi-rr-trash-restore" aria-hidden="true" /><span id="judul-terhapus">Ujian Terhapus</span>
            <i className={`fi ${deleted === null ? 'fi-rr-angle-small-down' : 'fi-rr-angle-small-up'} text-xs`} aria-hidden="true" />
          </button>
          {deleted !== null && (deleted.length === 0 ? <p className="text-sm text-th-grey">Tidak ada ujian yang terhapus.</p> : (
            <ul className="flex flex-col overflow-hidden rounded-2xl border border-line bg-primary">
              {deleted.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0">
                  <span className="flex flex-col">
                    <span className="font-medium">{examTitle(e)}</span>
                    <span className="text-xs text-th-grey">{e.jumlah_soal} soal{e.jumlah_peserta > 0 ? ` · ${e.jumlah_peserta} peserta` : ''} · dihapus {new Date(`${String(e.deleted_at).replace(' ', 'T')}Z`).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  </span>
                  <button type="button" onClick={() => restore(e)} className="flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm text-th-grey hover:bg-page"><i className="fi fi-rr-undo" aria-hidden="true" /> Pulihkan</button>
                </li>
              ))}
            </ul>
          ))}
        </section>
      )}

      {assigning && <TeacherDialog exam={assigning} exams={list} teachers={teachers} onClose={() => setAssigning(null)} onDone={(m) => { setAssigning(null); setUndoExam(null); flash(m); load(); }} />}
      {resetting && <ResetDialog exam={resetting} canActivate={superAdmin} onClose={() => setResetting(null)} onDone={async (m, reopen) => { const e = resetting; setResetting(null); setUndoExam(null); flash(m); await load(); if (reopen) setActivating(e); }} />}
      {duplicating && <DuplicateDialog exam={duplicating} classes={classes} onClose={() => setDuplicating(null)} onDone={(m) => { setDuplicating(null); setUndoExam(null); flash(m); setStatus('Semua'); load(); }} />}
      {activating && <ActivationDialog exam={activating} onClose={() => setActivating(null)} onSaved={async (m) => { setActivating(null); flash(m); await load(); }} />}
      <RegistrationDialog mode={registration} isManagerRole={manager} subjects={subjects} classes={classes} teachers={teachers} onClose={() => setRegistration(null)} onConfirm={createExam} />
    </>
  );
}
