import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { SearchInput } from '../../components/ui';
import { api } from '../../lib/api';

const REFRESH_MS = 10000;
const STATUS = {
  belum_mulai: { label: 'Belum mulai', icon: 'fi-rr-time-quarter-to', cls: 'border-line bg-page text-th-grey' },
  mengerjakan: { label: 'Mengerjakan', icon: 'fi-rr-pen-clip', cls: 'border-th-blue-dark bg-th-blue/40 text-th-blue-darker' },
  selesai: { label: 'Selesai', icon: 'fi-rr-check-circle', cls: 'border-th-green-dark bg-th-green/30 text-ink' },
  tersuspend: { label: 'Tersuspend', icon: 'fi-rr-lock', cls: 'border-th-rose-dark bg-th-rose/30 text-th-rose-darker' },
};
const ORDER = ['tersuspend', 'mengerjakan', 'belum_mulai', 'selesai'];
const PHASE = {
  belum_mulai: { label: 'Belum mulai', cls: 'border-line bg-page text-th-grey' },
  berlangsung: { label: 'Berlangsung', cls: 'border-th-blue-dark bg-th-blue/40 text-th-blue-darker' },
  berakhir: { label: 'Berakhir', cls: 'border-th-green-dark bg-th-green/30 text-ink' },
};
const bySchedule = (a, b) => String(a.tanggal || '').localeCompare(String(b.tanggal || '')) || String(a.jam_mulai || '').localeCompare(String(b.jam_mulai || ''));
const longDate = (d) => {
  const dt = new Date(`${String(d).slice(0, 10)}T00:00:00`);
  return Number.isNaN(dt.getTime()) ? String(d) : dt.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
};
const mmss = (s) => (s == null ? '–' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const rowKey = (r) => `${r.exam_id}-${r.student_id}`;
const canReopen = (r) => r.exam_aktif && r.session_status && r.session_status !== 'in_progress' && (r.status !== 'tersuspend' || r.can_manage);
const canOpenLate = (r) => r.exam_aktif && r.berakhir && !r.session_status && (r.status !== 'tersuspend' || r.can_manage);
const canUnsuspend = (r) => r.status === 'tersuspend' && r.can_manage && (!r.berakhir || r.session_status);
const incomplete = (r) => r.status === 'selesai' && r.total_soal > 0 && r.terjawab < r.total_soal;

function TimeDialog({ target, onClose, onConfirm, busy }) {
  const bulk = target.action === 'bulk_open';
  const late = target.action === 'open_late' || (bulk && target.rows.every((r) => !r.session_status));
  const [minutes, setMinutes] = useState(late && target.durasi > 0 ? Math.min(180, target.durasi) : 10);
  const reopen = target.action === 'reopen' || late || bulk;
  const presets = [...new Set([5, 10, 15, 30, ...(late && target.durasi > 0 ? [Math.min(180, target.durasi)] : [])])].sort((a, b) => a - b);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="judul-waktu" className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4" onClick={onClose}>
      <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onConfirm(minutes); }} className="flex w-full max-w-md flex-col gap-4 rounded-2xl bg-primary p-6 shadow-xl animate-fade-in">
        <h2 id="judul-waktu" className="text-xl font-semibold">{bulk ? `Buka lagi ujian ${target.rows.length} santri` : late ? 'Buka ujian susulan' : reopen ? 'Buka lagi ujian' : 'Tambah waktu'}</h2>
        <p className="text-sm text-th-grey">
          {bulk ? <>Ujian dibuka untuk <b className="text-ink">{target.rows.length} santri</b>{target.rows.length <= 6 && <> ({target.rows.map((r) => r.nama).join(', ')})</>}. Jawaban yang sudah ada tetap tersimpan; santri yang belum ikut mendapat ujian susulan. Waktu mengerjakan baru mulai berjalan saat masing-masing santri masuk ke ujian.{target.rows.some((r) => r.status === 'tersuspend') && ' Akun yang tersuspend juga diaktifkan kembali.'}</>
            : late ? <><b className="text-ink">{target.row.nama}</b> belum mengerjakan <b className="text-ink">{target.row.mapel}</b>. Ujian dibuka khusus untuknya walau jadwal sudah lewat. Waktu mengerjakan baru mulai berjalan saat santri masuk ke ujian.{target.row.status === 'tersuspend' && ' Akunnya juga diaktifkan kembali.'}</>
              : reopen ? <>Ujian <b className="text-ink">{target.row.nama}</b> dibuka lagi. Jawaban yang sudah ada tetap tersimpan, nilainya dihitung ulang setelah dikumpulkan kembali. Waktu mengerjakan baru mulai berjalan saat santri masuk lagi ke ujian.{target.row.status === 'tersuspend' && ' Akunnya juga diaktifkan kembali.'}</>
                : <>Sisa waktu <b className="text-ink">{target.row.nama}</b> ditambah. Layar santri ikut diperbarui dalam ±30 detik.</>}
        </p>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm text-th-grey">{reopen ? 'Waktu mengerjakan' : 'Tambahan'}</legend>
          <div className="flex flex-wrap gap-2">
            {presets.map((m) => (
              <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className={`h-10 min-w-16 cursor-pointer rounded-xl border px-3 text-sm font-medium ${minutes === m ? 'border-th-blue-dark bg-th-blue/40 text-th-blue-darker' : 'border-line bg-primary text-th-grey hover:bg-page'}`}>{m} menit</button>
            ))}
            <label className="flex h-10 items-center gap-2 rounded-xl border border-line px-3 text-sm text-th-grey">Lainnya
              <input type="number" min={1} max={180} value={minutes} onChange={(e) => setMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 1)))} className="w-14 bg-transparent text-ink outline-none" />
            </label>
          </div>
        </fieldset>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 cursor-pointer rounded-xl border border-line px-4 text-sm text-th-grey hover:bg-page">Batal</button>
          <button type="submit" disabled={busy} className="h-10 cursor-pointer rounded-xl border border-th-blue-dark bg-th-blue px-4 text-sm font-semibold text-th-blue-darker hover:brightness-95 disabled:cursor-wait disabled:opacity-50">
            {busy ? 'Memproses...' : bulk || reopen ? (late && !bulk ? `Buka ${minutes} menit` : `Buka lagi ${minutes} menit`) : `Tambah ${minutes} menit`}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function PantauUjian() {
  const [params, setParams] = useSearchParams();
  const [classes, setClasses] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('semua');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState(null);
  const [focusExam, setFocusExam] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const classId = Number(params.get('kelas')) || null;
  const examId = classId ? null : Number(params.get('exam')) || null;
  const key = classId ? `k${classId}` : examId ? `e${examId}` : null;
  const current = detail && detail.key === key ? detail : null;

  const loadClasses = useCallback(() => api('/exams/monitor').then((r) => setClasses(r.data?.kelas || [])).catch(() => setClasses((c) => c || [])), []);
  useEffect(() => {
    if (!classId && !examId && classes?.length > 0) {
      const pick = classes.find((c) => c.berlangsung) || classes.find((c) => c.sudah_mulai) || classes[0];
      setParams({ kelas: String(pick.id) }, { replace: true });
    }
  }, [classId, examId, classes, setParams]);
  const refresh = useCallback(() => {
    loadClasses();
    if (!key) return Promise.resolve();
    return api(classId ? `/exams/monitor?class_id=${classId}` : `/exams/monitor?exam_id=${examId}`)
      .then((r) => { setDetail({ ...r.data, key }); setError(''); setUpdatedAt(new Date()); })
      .catch((e) => setError(e.message || 'Gagal memuat data pemantauan.'));
  }, [classId, examId, key, loadClasses]);
  useEffect(() => {
    refresh();
    const t = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  const flash = (m, ms = 6000) => { setNotice(m); setTimeout(() => setNotice((n) => (n === m ? '' : n)), ms); };
  const unsuspend = async (row) => {
    setBusy(row.user_id);
    try {
      await api('/users/manage', { method: 'PUT', body: { id: row.user_id, action: 'unsuspend_student' } });
      flash(`${row.nama} diaktifkan kembali dan bisa login lagi.`);
      await refresh();
    } catch (e) { flash(e.message || 'Gagal mengaktifkan santri.'); } finally { setBusy(null); }
  };
  const runBulk = async (rows, label, fn) => {
    setBusy('bulk');
    let ok = 0;
    const failed = [];
    for (const r of rows) { try { await fn(r); ok += 1; } catch (e) { failed.push(`${r.nama}: ${e.message || 'gagal'}`); } }
    flash(`${label} ${ok} santri.${failed.length ? ` Gagal ${failed.length}: ${failed.join('; ')}` : ''}`, failed.length ? 15000 : 6000);
    setSelected(new Set());
    setBusy(null);
    await refresh();
  };

  const examFocus = classId && focusExam && (current?.ujian || []).some((e) => e.id === focusExam) ? focusExam : null;
  const base = useMemo(() => (examFocus ? (current?.semua || []).filter((r) => r.exam_id === examFocus) : current?.santri || []), [current, examFocus]);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return base.filter((r) => filter === 'semua' || (filter === 'belum_lengkap' ? incomplete(r) : r.status === filter))
      .filter((r) => !s || r.nama.toLowerCase().includes(s) || String(r.nis || '').includes(s))
      .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.nama.localeCompare(b.nama));
  }, [base, search, filter]);
  const counts = useMemo(() => {
    const c = { belum_mulai: 0, mengerjakan: 0, selesai: 0, tersuspend: 0, belum_lengkap: 0 };
    base.forEach((r) => { c[r.status] = (c[r.status] || 0) + 1; if (incomplete(r)) c.belum_lengkap += 1; });
    return c;
  }, [base]);
  const actionable = rows.filter((r) => canReopen(r) || canOpenLate(r) || canUnsuspend(r));
  const picked = rows.filter((r) => selected.has(rowKey(r)));
  const pickedOpen = picked.filter((r) => canReopen(r) || canOpenLate(r));
  const pickedUnsuspend = picked.filter(canUnsuspend);
  const allPicked = actionable.length > 0 && actionable.every((r) => selected.has(rowKey(r)));
  const exams = current?.ujian || [];
  const showExamCol = exams.length > 1 && !examFocus;
  const classList = classes || [];
  const actionBtn = 'inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line bg-primary px-3 text-xs font-medium text-th-grey hover:bg-page';

  const confirmDialog = async (minutes) => {
    if (dialog.action === 'bulk_open') {
      const list = dialog.rows;
      setDialog(null);
      await runBulk(list, 'Ujian dibuka lagi untuk', (r) => api('/exams/monitor', { method: 'POST', body: { action: r.session_status ? 'reopen' : 'open_late', exam_id: r.exam_id, student_id: r.student_id, menit: minutes } }));
      return;
    }
    const { row, action } = dialog;
    setBusy(row.user_id);
    try {
      const res = await api('/exams/monitor', { method: 'POST', body: { action, exam_id: row.exam_id, student_id: row.student_id, menit: minutes } });
      flash(`${row.nama}: ${res.message}`);
      setDialog(null);
      await refresh();
    } catch (e) { flash(e.message || 'Gagal memproses.'); setDialog(null); } finally { setBusy(null); }
  };

  return (
    <>
      <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="font-title text-3xl font-bold md:text-4xl">Pantau Ujian</h1>
          <p className="mt-1 text-sm text-th-grey">Diperbarui otomatis tiap 10 detik{updatedAt && ` · terakhir ${updatedAt.toLocaleTimeString('id-ID')}`}</p>
        </div>
        {(classList.length > 0 || examId) && (
          <select aria-label="Pilih kelas" value={classId || ''} onChange={(e) => { setFilter('semua'); setFocusExam(null); setSelected(new Set()); setParams({ kelas: e.target.value }); }}
            className="h-11 min-w-56 cursor-pointer rounded-xl border-[1.2px] border-line bg-primary px-3 text-sm text-ink outline-none focus:border-th-grey">
            {!classId && <option value="">Pilih kelas…</option>}
            {classList.map((c) => <option key={c.id} value={c.id}>Kelas {c.name}{c.sudah_mulai ? (c.semua_berakhir ? ' (sudah berakhir)' : '') : ' (belum mulai)'}</option>)}
          </select>
        )}
      </header>

      {classes === null && !examId ? <p className="text-sm text-th-grey">Memuat...</p>
        : classList.length === 0 && !examId ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line px-6 py-12 text-center text-th-grey">
            <i className="fi fi-rr-screen text-3xl text-th-offgrey" aria-hidden="true" />
            <p className="text-lg font-medium">Tidak ada ujian yang sedang berlangsung</p>
            <p className="text-sm">Ujian yang sudah diaktivasi akan muncul di sini, termasuk yang berakhir dalam 7 hari terakhir.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {current && (exams.length === 0 ? <p className="text-sm text-th-grey">Tidak ada ujian yang berlangsung untuk kelas ini.</p> : (
              <div className="flex flex-col gap-2">
                {classId && exams.length > 1 && (
                  <p className="text-sm text-th-grey">{examFocus ? <>Menampilkan semua santri pada ujian terpilih. <button type="button" onClick={() => { setFocusExam(null); setFilter('semua'); }} className="cursor-pointer font-medium text-th-blue-darker underline">Tampilkan semua ujian</button></>
                    : 'Klik kartu ujian untuk melihat semua santri pada ujian itu, termasuk yang belum ikut atau jawabannya belum lengkap.'}</p>
                )}
                <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Ujian kelas ini">
                  {[...exams].sort(bySchedule).map((e) => {
                    const ph = e.berakhir ? PHASE.berakhir : e.belum_mulai ? PHASE.belum_mulai : PHASE.berlangsung;
                    const clickable = classId && exams.length > 1;
                    const active = examFocus === e.id;
                    const toggle = () => { setFocusExam(active ? null : e.id); setFilter('semua'); setSelected(new Set()); };
                    return (
                      <li key={e.id} {...(clickable ? { role: 'button', tabIndex: 0, 'aria-pressed': active, onClick: toggle, onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(); } } } : {})}
                        className={`flex flex-col gap-3 rounded-2xl border bg-primary p-4 ${clickable ? 'cursor-pointer hover:bg-page' : ''} ${active ? 'border-th-blue-dark ring-2 ring-th-blue' : 'border-line'}`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0"><p className="truncate font-medium text-ink">{e.mapel || e.judul}</p>{e.tipe && <p className="text-xs text-th-grey">{e.tipe}</p>}</div>
                          <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium ${ph.cls}`}>{ph.label}</span>
                        </div>
                        <div className="flex flex-col gap-1.5 text-sm text-th-grey">
                          {e.tanggal && <span className="flex items-center gap-2"><i className="fi fi-rr-calendar-clock flex text-th-offgrey" aria-hidden="true" />{longDate(e.tanggal)}</span>}
                          {e.jam_mulai && <span className="flex items-center gap-2"><i className="fi fi-rr-clock flex text-th-offgrey" aria-hidden="true" />{String(e.jam_mulai).slice(0, 5)} – {String(e.jam_selesai).slice(0, 5)}</span>}
                          <span className="flex items-center gap-2"><i className="fi fi-rr-document flex text-th-offgrey" aria-hidden="true" />{e.total_soal} soal · {e.durasi} menit</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}

            <div className="flex flex-wrap gap-2" role="group" aria-label="Saring status santri">
              {[{ key: 'semua', label: 'Semua', count: base.length }, ...ORDER.map((k) => ({ key: k, label: STATUS[k].label, count: counts[k] || 0, icon: STATUS[k].icon })), { key: 'belum_lengkap', label: 'Belum lengkap', count: counts.belum_lengkap, icon: 'fi-rr-list-check' }].map((f) => (
                <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setSelected(new Set()); }}
                  className={`flex h-14 min-w-36 flex-1 cursor-pointer items-center justify-between gap-3 rounded-2xl border px-4 text-left transition-colors sm:flex-none ${filter === f.key ? 'border-th-blue-dark bg-th-blue/30' : 'border-line bg-primary hover:bg-page'}`}>
                  <span className="flex items-center gap-2 text-sm text-th-grey">{f.icon && <i className={`fi ${f.icon}`} aria-hidden="true" />}{f.label}</span>
                  <span className="text-2xl font-semibold text-ink">{f.count}</span>
                </button>
              ))}
            </div>
            <SearchInput placeholder="Cari nama atau NIS..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 w-full" />
            {notice && <p role="status" className="rounded-lg bg-th-green/25 px-3 py-2 text-sm text-ink">{notice}</p>}
            {error && <p role="alert" className="rounded-lg bg-th-rose/20 px-3 py-2 text-sm text-th-rose-darker">{error}</p>}
            {picked.length > 0 && (
              <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-th-blue-dark bg-th-blue/20 px-4 py-3 text-sm">
                <span className="font-medium text-ink">{picked.length} santri dipilih</span>
                {pickedOpen.length > 0 && (
                  <button type="button" disabled={busy === 'bulk'} className={actionBtn}
                    onClick={() => setDialog({ action: 'bulk_open', rows: pickedOpen, row: pickedOpen[0], durasi: new Set(pickedOpen.map((r) => r.exam_id)).size === 1 && pickedOpen.every((r) => !r.session_status) ? exams.find((e) => e.id === pickedOpen[0].exam_id)?.durasi || 0 : 0 })}>
                    <i className="fi fi-rr-rotate-right" aria-hidden="true" /> Buka lagi ({pickedOpen.length})
                  </button>
                )}
                {pickedUnsuspend.length > 0 && (
                  <button type="button" disabled={busy === 'bulk'} onClick={async () => {
                    const seen = new Set();
                    const list = pickedUnsuspend.filter((r) => !seen.has(r.user_id) && seen.add(r.user_id));
                    if (list.length && window.confirm(`Aktifkan kembali ${list.length} santri? Mereka bisa login lagi.`)) await runBulk(list, 'Diaktifkan kembali:', (r) => api('/users/manage', { method: 'PUT', body: { id: r.user_id, action: 'unsuspend_student' } }));
                  }} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-th-green-dark bg-th-green/40 px-3 text-xs font-semibold text-ink hover:brightness-95 disabled:cursor-wait disabled:opacity-50">
                    <i className="fi fi-rr-unlock" aria-hidden="true" /> Aktifkan lagi ({pickedUnsuspend.length})
                  </button>
                )}
                {busy === 'bulk' && <span className="text-th-grey">Memproses...</span>}
                <button type="button" onClick={() => setSelected(new Set())} className="ml-auto cursor-pointer text-xs text-th-grey underline">Batal pilih</button>
              </div>
            )}
            {current ? (
              <div className="overflow-x-auto rounded-2xl border border-line bg-primary">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="bg-page text-left text-th-grey">
                    <tr>
                      <th scope="col" className="w-10 py-3 pl-4"><input type="checkbox" aria-label="Pilih semua santri yang bisa diproses" checked={allPicked} disabled={actionable.length === 0} onChange={() => setSelected(allPicked ? new Set() : new Set(actionable.map(rowKey)))} className="h-4 w-4 cursor-pointer accent-th-blue-dark disabled:cursor-default" /></th>
                      <th scope="col" className="px-4 py-3 font-medium">Santri</th>
                      {showExamCol && <th scope="col" className="px-4 py-3 font-medium">Ujian</th>}
                      <th scope="col" className="px-4 py-3 font-medium">Status</th>
                      <th scope="col" className="px-4 py-3 font-medium">Terjawab</th>
                      <th scope="col" className="px-4 py-3 font-medium">Sisa waktu</th>
                      <th scope="col" className="px-4 py-3 font-medium">Pelanggaran</th>
                      <th scope="col" className="px-4 py-3 text-right font-medium">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 && <tr><td colSpan={showExamCol ? 8 : 7} className="px-4 py-8 text-center text-th-grey">Tidak ada santri yang cocok.</td></tr>}
                    {rows.map((r) => {
                      const st = r.status === 'belum_mulai' && r.berakhir ? { ...STATUS.belum_mulai, label: 'Tidak mengikuti' } : STATUS[r.status];
                      const pct = r.total_soal > 0 ? Math.min(100, Math.round((r.terjawab / r.total_soal) * 100)) : 0;
                      return (
                        <tr key={rowKey(r)} className="border-t border-line align-middle">
                          <td className="py-3 pl-4">{(canReopen(r) || canOpenLate(r) || canUnsuspend(r)) && (
                            <input type="checkbox" aria-label={`Pilih ${r.nama}`} checked={selected.has(rowKey(r))} onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(rowKey(r))) n.delete(rowKey(r)); else n.add(rowKey(r)); return n; })} className="h-4 w-4 cursor-pointer accent-th-blue-dark" />
                          )}</td>
                          <td className="px-4 py-3"><p className="font-medium">{r.nama}</p><p className="text-xs text-th-grey">{[r.nis && `NIS ${r.nis}`, r.kelas && `Kelas ${r.kelas}`].filter(Boolean).join(' · ')}</p></td>
                          {showExamCol && <td className="px-4 py-3 text-th-grey">{r.mapel}{r.belum_ujian?.length > 0 && <p className="text-xs text-th-offgrey">Belum: {r.belum_ujian.join(', ')}</p>}</td>}
                          <td className="px-4 py-3"><span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${st.cls}`}><i className={`fi ${st.icon} text-[10px]`} aria-hidden="true" />{st.label}</span></td>
                          <td className="px-4 py-3">{r.status === 'belum_mulai' ? <span className="text-th-offgrey">–</span> : (
                            <span className="flex items-center gap-2">
                              <span className="h-2 w-24 overflow-hidden rounded-full bg-page" aria-hidden="true"><span className="block h-full rounded-full bg-th-blue-dark" style={{ width: `${pct}%` }} /></span>
                              <span className="tabular-nums">{r.terjawab}/{r.total_soal}</span>
                              {incomplete(r) && <span className="text-xs text-th-rose-darker">belum lengkap</span>}
                            </span>
                          )}</td>
                          <td className="px-4 py-3 tabular-nums">
                            {r.status === 'mengerjakan' && !r.menunggu_masuk ? mmss(r.sisa_detik) : '–'}
                            {r.menunggu_masuk && <span className="ml-2 text-xs text-th-grey">mulai saat santri masuk</span>}
                            {r.status === 'mengerjakan' && !r.menunggu_masuk && r.tambahan_menit > 0 && <span className="ml-2 text-xs text-th-grey">+{r.tambahan_menit} mnt</span>}
                          </td>
                          <td className="px-4 py-3">{r.pelanggaran > 0 ? (
                            <span title={r.pelanggaran_terakhir || ''} className="inline-flex items-center gap-1 text-th-rose-darker"><i className="fi fi-rr-shield-exclamation text-xs" aria-hidden="true" />{r.pelanggaran}{r.pelanggaran_terakhir && <span className="ml-1 max-w-56 truncate text-xs text-th-grey">{r.pelanggaran_terakhir}</span>}</span>
                          ) : <span className="text-th-offgrey">0</span>}</td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              {r.exam_aktif && r.status === 'mengerjakan' && <button type="button" onClick={() => setDialog({ row: r, action: 'add_time' })} className={actionBtn}><i className="fi fi-rr-alarm-plus" aria-hidden="true" /> Waktu</button>}
                              {canReopen(r) && <button type="button" onClick={() => setDialog({ row: r, action: 'reopen' })} className={actionBtn}><i className="fi fi-rr-rotate-right" aria-hidden="true" /> Buka lagi</button>}
                              {canOpenLate(r) && <button type="button" onClick={() => setDialog({ row: r, action: 'open_late', durasi: exams.find((e) => e.id === r.exam_id)?.durasi || 0 })} className={actionBtn}><i className="fi fi-rr-unlock" aria-hidden="true" /> Buka ujian</button>}
                              {canUnsuspend(r) && (
                                <button type="button" disabled={busy === r.user_id} onClick={() => unsuspend(r)} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-th-green-dark bg-th-green/40 px-3 text-xs font-semibold text-ink hover:brightness-95 disabled:cursor-wait disabled:opacity-50">
                                  <i className="fi fi-rr-unlock" aria-hidden="true" />{busy === r.user_id ? 'Memproses...' : 'Aktifkan lagi'}
                                </button>
                              )}
                              {r.status === 'tersuspend' && !r.can_manage && <span className="text-xs text-th-grey">Hubungi admin</span>}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="text-sm text-th-grey">Memuat data santri...</p>}
          </div>
        )}
      {dialog && <TimeDialog target={dialog} busy={busy === dialog.row?.user_id || busy === 'bulk'} onClose={() => setDialog(null)} onConfirm={confirmDialog} />}
    </>
  );
}
