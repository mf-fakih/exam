import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ImportSantriDialog } from '../../components/ImportSantriDialog';
import { useDismiss } from '../../components/Shell';
import { BackIcon, Badge, Button, Card, OptionDot, SearchInput, Segmented, SegmentedItem } from '../../components/ui';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { DEFAULT_AVATAR, loadXlsx } from '../../lib/format';
import { isManager } from '../../lib/roles';
import { useStore } from '../../store/useStore';

const STATUS_CLS = {
  Aktif: 'border-th-green-dark bg-th-green text-th-green-darker',
  'Sedang Ujian': 'border-th-blue-dark bg-th-blue text-th-blue-darker',
  Suspended: 'border-th-rose-dark bg-th-rose text-th-rose-darker',
};
const inputCls = 'h-10 rounded-lg border border-line bg-primary px-3 text-xs outline-none focus:border-th-grey';
const filterCls = 'h-10 shrink-0 rounded-lg border border-line bg-primary px-3 text-sm text-th-grey outline-none focus:border-th-grey';
const avatarFallback = (e) => { e.currentTarget.onerror = null; e.currentTarget.src = DEFAULT_AVATAR; };

function StudentRow({ siswa, mode, subjects = [], selectable, selected, onSelect, onActivate, onRecap, onViolations, onDelete, className }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  if (mode === 'nilai') {
    const cols = `${selectable ? '32px ' : ''}220px repeat(${Math.max(subjects.length, 1)}, 68px)`;
    return (
      <article style={{ gridTemplateColumns: cols }} className={cn('grid w-max min-w-full items-center gap-2 border-t-[1.2px] border-line bg-primary px-4 py-3 text-sm', className)}>
        {selectable && <OptionDot as="button" type="button" isSelected={selected} aria-label={`${selected ? 'Batalkan pilihan' : 'Pilih'} ${siswa.nama}`} aria-pressed={selected} onClick={() => onSelect(siswa.id)} className="cursor-pointer" />}
        <div className="min-w-0 space-y-1"><h2 className="truncate font-medium">{siswa.nama}</h2><p className="text-th-grey">Kelas {siswa.kelas}</p></div>
        {subjects.map((s) => { const v = siswa.nilai?.[s]; return <span key={s} className={`text-center ${v == null ? 'text-th-grey' : 'text-ink'}`}>{v ?? '-'}</span>; })}
      </article>
    );
  }
  const menu = [
    ...(siswa.status === 'Suspended' && onActivate ? [{ label: 'Aktifkan lagi', icon: 'fi-rr-unlock', action: onActivate, highlight: true }] : []),
    { label: 'Lihat Rekap Santri', icon: 'fi-rr-chart-simple', action: onRecap },
    { label: 'Riwayat Pelanggaran', icon: 'fi-rr-triangle-warning', action: onViolations },
    ...(onDelete ? [{ label: 'Delete User', icon: 'fi-rr-trash', action: onDelete }] : []),
  ];
  return (
    <article className={cn('grid min-w-[680px] grid-cols-[minmax(260px,2fr)_120px_120px_200px] items-center gap-4 border-t-[1.2px] border-line p-3', siswa.status === 'Suspended' ? 'bg-th-rose/20' : 'bg-primary', className)}>
      <div className="flex min-w-0 items-center gap-4">
        <img src={siswa.avatar || DEFAULT_AVATAR} alt="" onError={avatarFallback} className="size-10 shrink-0 rounded-xl object-cover" />
        <div className="min-w-0 space-y-1 text-sm"><h2 className="truncate font-medium">{siswa.nama}</h2><p className="truncate text-th-grey" title={siswa.email}>Kelas {siswa.kelas} · {siswa.email || `@${siswa.username}`}</p></div>
      </div>
      <p className="truncate text-sm text-th-grey">{siswa.nis || '-'}</p>
      <Badge className={cn('w-fit px-3 py-1 text-[10px]', STATUS_CLS[siswa.status])}>{siswa.status}</Badge>
      <div ref={ref} className="relative flex items-center gap-2 justify-self-end">
        {siswa.status === 'Suspended' && onActivate && (
          <button type="button" onClick={() => onActivate(siswa)} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-th-green-dark bg-th-green/40 px-3 text-xs font-semibold text-ink hover:brightness-95"><i className="fi fi-rr-unlock text-[11px]" aria-hidden="true" />Aktifkan lagi</button>
        )}
        <button type="button" aria-label={`Opsi untuk ${siswa.nama}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}
          className={cn('flex size-8 cursor-pointer items-center justify-center rounded-lg border', siswa.status === 'Suspended' ? 'border-th-rose-dark text-th-rose-darker' : 'border-line text-th-grey')}>
          <i className="fi fi-rr-menu-dots-vertical text-xs/[70%]" aria-hidden="true" />
        </button>
        {open && (
          <div role="menu" className="absolute top-full right-0 z-30 mt-2 w-60 overflow-hidden rounded-xl border border-line bg-primary shadow-xl animate-fade-in">
            {menu.map((m, i) => (
              <button key={m.label} type="button" role="menuitem" onClick={() => { setOpen(false); m.action(siswa); }}
                className={cn('flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-sm text-th-grey', i > 0 && 'border-t border-line', m.highlight ? 'bg-th-rose/20 text-th-rose-darker hover:bg-th-rose/30' : 'hover:bg-page')}>
                <i className={`fi ${m.icon} text-base/[70%]`} aria-hidden="true" /><span>{m.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

function StudentHeader({ siswa, onBack, action }) {
  return (
    <header className="flex flex-col gap-8">
      <button type="button" onClick={onBack} className="flex w-fit cursor-pointer items-center gap-2 text-sm font-bold text-th-grey">Kembali ke Daftar Siswa<BackIcon className="size-6" /></button>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img src={siswa.avatar || DEFAULT_AVATAR} alt="" onError={avatarFallback} className="size-12 rounded-xl object-cover" />
          <div><h1 className="text-base font-semibold">{siswa.nama}</h1><p className="text-xs text-th-grey">Kelas {siswa.kelas}{siswa.nis ? ` · NIS ${siswa.nis}` : ''}</p></div>
        </div>
        {action}
      </div>
    </header>
  );
}

function Recap({ siswa, onBack }) {
  const [tipe, setTipe] = useState('SAS');
  const [subjects, setSubjects] = useState([]);
  const [results, setResults] = useState([]);
  useEffect(() => {
    Promise.all([api('/academic/master?all_subjects=1'), api(`/sessions/results?student_id=${siswa.student_id}`)])
      .then(([m, r]) => { setSubjects(m.data?.subjects || []); setResults(r.data || []); }).catch(() => {});
  }, [siswa.student_id]);
  const pick = results.filter((r) => (r.tipe || 'SAS') === tipe);
  const bars = subjects.map((s) => {
    const r = pick.find((x) => x.kode === s.kode || x.mapel === s.name);
    return r ? { mapel: s.name, nilai: Math.round(Number(r.nilai) * 100) / 100, persen: Number(r.max_poin) > 0 ? (Number(r.total_poin) / Number(r.max_poin)) * 100 : 0 } : { mapel: s.name, nilai: null, persen: 0 };
  });
  const graded = bars.filter((b) => b.nilai !== null);
  const avg = graded.length ? Math.round((graded.reduce((a, b) => a + b.nilai, 0) / graded.length) * 100) / 100 : 0;
  const deg = Math.round((avg / 100) * 360);
  const exportCsv = () => {
    const csv = [['Mata pelajaran', 'Nilai'], ...bars.map((b) => [b.mapel, b.nilai ?? 'Belum ada nilai'])].map((row) => row.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `rekap-${tipe.toLowerCase()}-${siswa.nis || 'siswa'}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return (
    <>
      <StudentHeader siswa={siswa} onBack={onBack} action={<Button onClick={exportCsv} className="gap-4 border border-th-blue-dark px-4 py-3"><i className="fi fi-rr-file-export text-base/[70%]" aria-hidden="true" />Export</Button>} />
      <section className="grid grid-cols-1 overflow-hidden rounded-2xl bg-primary md:h-85 md:grid-cols-[1fr_3fr]">
        <div className="flex flex-col justify-between gap-6 border-line p-4 md:border-r-[1.2px]">
          <Segmented value={tipe} onChange={setTipe} className="w-full"><SegmentedItem value="SAS" className="w-1/2">SAS</SegmentedItem><SegmentedItem value="STS" className="w-1/2">STS</SegmentedItem></Segmented>
          <div className="flex items-end justify-between gap-3">
            <div><p className="text-lg leading-tight font-medium">Hasil Nilai</p><p className="text-lg leading-tight font-semibold">{tipe}-{siswa.kelas}</p></div>
            <Badge className="border-th-blue-dark px-3 py-1 text-[10px] text-th-blue-darker">{avg >= 85 ? 'Sangat Baik' : avg >= 75 ? 'Baik' : graded.length ? 'Perlu Bimbingan' : 'Belum Ada'}</Badge>
          </div>
        </div>
        <div className="min-w-0 overflow-x-auto p-5">
          <div className="flex h-60 min-w-[420px] flex-col md:h-full" role="img" aria-label={`Grafik nilai ${tipe}: ${graded.length ? `${bars.length} mata pelajaran` : 'belum ada hasil'}`}>
            <div className="relative flex min-h-0 flex-1 items-end gap-3 pl-10">
              {bars.map((b) => (
                <div key={b.mapel} className="relative z-10 flex h-full min-w-0 flex-1 flex-col items-center justify-end" title={`${b.mapel}: ${b.nilai ?? 'belum ada nilai'}`}>
                  <div className="flex h-full w-full items-end"><div className={`w-full rounded-full ${b.nilai === null ? 'bg-th-offgrey' : 'border border-th-blue-dark bg-linear-180 from-th-blue to-th-blue-dark'}`} style={{ height: `${b.nilai === null ? 8 : Math.max(8, b.persen)}%` }} /></div>
                  <span className="mt-2 h-3 border-l border-th-offgrey" />
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-3 pl-10">{bars.map((b) => <span key={b.mapel} className="min-w-0 flex-1 truncate text-center text-[10px] text-th-gray">{b.mapel}</span>)}</div>
          </div>
        </div>
      </section>
      <section className="-mt-9 grid grid-cols-1 gap-6 md:grid-cols-[3fr_1fr]">
        <div className="grid grid-cols-3 overflow-hidden rounded-2xl md:h-60">
          <Card className="h-40 border-line p-6 md:h-full"><p className="text-base font-medium text-th-gray md:text-xl">Total Ujian</p><p className="mt-auto text-6xl leading-none font-semibold text-th-grey md:text-8xl">{bars.length}</p></Card>
          <Card className="h-40 rounded-r-none border-x-[1.2px] border-line p-6 md:h-full"><p className="text-base font-medium text-th-gray md:text-xl">Sudah Dinilai</p><p className="mt-auto bg-linear-180 from-th-blue to-th-blue-dark bg-clip-text text-6xl leading-none font-semibold text-transparent md:text-8xl">{graded.length}</p></Card>
          <Card className="h-40 rounded-l-none p-6 md:h-full"><p className="text-base font-medium text-th-gray md:text-xl">Belum Dinilai</p><p className="mt-auto bg-linear-180 from-th-rose to-th-rose-dark bg-clip-text text-6xl leading-none font-semibold text-transparent md:text-8xl">{bars.length - graded.length}</p></Card>
        </div>
        <div className="flex flex-col items-center justify-center gap-2 py-4">
          <p className="text-xl font-medium text-th-gray">Rata-rata</p>
          <p className="text-lg text-th-offgrey">{tipe}-{siswa.kelas}</p>
          <div className="relative flex size-31 items-center justify-center rounded-full" style={{ background: `conic-gradient(var(--th-blue) 0deg ${deg}deg, white ${deg}deg 360deg)` }} aria-label={`Nilai rata-rata ${avg}`}>
            <div className="absolute inset-1 flex items-center justify-center rounded-full bg-primary text-[40px] font-medium text-th-gray">{avg}</div>
          </div>
        </div>
      </section>
    </>
  );
}

function Violations({ siswa, onBack }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api(`/users/violations?user_id=${siswa.id}`).then((r) => setRows(r.data || [])).catch(() => setRows([])); }, [siswa.id]);
  const grid = 'grid min-w-[620px] grid-cols-[44px_minmax(250px,1fr)_minmax(220px,1fr)] items-center gap-3';
  return (
    <>
      <StudentHeader siswa={siswa} onBack={onBack} />
      <section aria-label="Riwayat pelanggaran" className="overflow-x-auto rounded-2xl bg-primary">
        <div className={`${grid} rounded-t-2xl bg-th-rose/20 px-3 py-3 text-xs font-medium text-th-rose-darker`}><span>No</span><span>Jenis pelanggaran</span><span>Ujian</span></div>
        {rows === null ? <p className="border-t border-line px-3 py-6 text-center text-xs text-th-grey">Memuat riwayat pelanggaran...</p>
          : rows.length ? rows.map((v, i) => (
            <div key={v.id} className={`${grid} border-t border-line px-3 py-3 text-xs`}>
              <span className="text-th-rose-dark">{i + 1}</span>
              <span><strong className="block font-medium">{v.jenis}</strong><span className="text-th-grey">{v.tanggal}</span></span>
              <span className="text-th-grey">{v.ujian}</span>
            </div>
          )) : <p className="border-t border-line px-3 py-6 text-center text-xs text-th-grey">Siswa ini belum memiliki catatan pelanggaran.</p>}
      </section>
    </>
  );
}

function DeleteDialog({ siswa, onCancel, onConfirm }) {
  if (!siswa) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <section role="alertdialog" aria-modal="true" aria-labelledby="delete-student-title" className="w-full max-w-md overflow-hidden rounded-2xl bg-primary shadow-2xl animate-fade-in">
        <div className="space-y-2 px-6 py-5">
          <h2 id="delete-student-title" className="text-lg font-semibold">Delete User?</h2>
          <p className="text-sm text-th-grey">Apakah Anda yakin mau menghapus {siswa.nama}?</p>
          <div className="flex gap-3 rounded-xl border border-th-rose p-3 text-xs text-th-grey">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-th-rose/20 text-th-rose-darker"><i className="fi fi-rr-triangle-warning" aria-hidden="true" /></span>
            <p>Bila anda setuju maka user dan data terkait tidak bisa dikembalikan.</p>
          </div>
        </div>
        <div className="flex justify-end gap-3 border-t border-line px-6 py-4">
          <Button onClick={onCancel} className="border border-line bg-primary text-th-grey hover:bg-page">Tidak</Button>
          <Button onClick={onConfirm} className="bg-th-rose text-th-rose-darker hover:opacity-80">Ya, Hapus</Button>
        </div>
      </section>
    </div>
  );
}

export default function DataSiswa({ mode = 'overview' }) {
  const role = useStore((s) => s.userData?.role);
  const manager = isManager(role);
  const nilai = mode === 'nilai';
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('santri');
  const [showFilters, setShowFilters] = useState(false);
  const [selected, setSelected] = useState([]);
  const [mapel, setMapel] = useState('');
  const [periode, setPeriode] = useState('');
  const [students, setStudents] = useState(null);
  const [teachers, setTeachers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [results, setResults] = useState([]);
  const [search, setSearch] = useState('');
  const [kelas, setKelas] = useState('Semua');
  const [onlySuspended, setOnlySuspended] = useState(() => params.get('status') === 'suspended');
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [toDelete, setToDelete] = useState(null);
  const [detail, setDetail] = useState(null);
  const [dialog, setDialog] = useState(() => (mode === 'overview' && params.get('tambah') ? 'santri' : null));
  const [santriForm, setSantriForm] = useState({ nis: '', nama_lengkap: '', email: '', class_id: '', password: '' });
  const [guruForm, setGuruForm] = useState({ nip: '', nama_lengkap: '', email: '', password: '', subject_ids: [] });
  const [editGuru, setEditGuru] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (params.get('tambah') || params.get('status')) setParams({}, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (m) => { setNotice(m); setTimeout(() => setNotice((n) => (n === m ? '' : n)), 6000); };
  const load = async () => {
    try {
      const calls = [api('/users/manage?role=santri'), api('/academic/master?all_subjects=1'), api('/sessions/results')];
      if (manager) calls.push(api('/users/manage?role=guru'));
      const [s, m, r, g] = await Promise.all(calls);
      const scores = {};
      for (const row of r.data || []) {
        const key = row.student_id;
        scores[key] ||= {};
        const v = Math.round(Number(row.nilai) * 100) / 100;
        for (const k of [row.kode, row.mapel]) if (k && scores[key][k] === undefined) scores[key][k] = v;
      }
      setStudents((s.data || []).map((u) => ({
        ...u, nama: u.nama_lengkap, kelas: u.kelas || '-', avatar: u.avatar || DEFAULT_AVATAR,
        status: u.status === 'suspended' ? 'Suspended' : u.status === 'in_progress' ? 'Sedang Ujian' : 'Aktif',
        nilai: scores[u.student_id] || {},
      })));
      setResults(r.data || []);
      setClasses(m.data?.classes || []);
      setSubjects(m.data?.subjects || []);
      if (g) setTeachers(g.data || []);
      setError('');
    } catch (e) {
      setStudents((x) => x || []);
      setError(e.message || 'Gagal memuat data.');
    }
  };
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
    return () => clearInterval(t);
  }, [manager]); // eslint-disable-line react-hooks/exhaustive-deps

  const subjectKeys = useMemo(() => subjects.map((s) => s.kode || s.name), [subjects]);
  const columns = useMemo(() => (mapel ? subjectKeys.filter((k) => k === mapel) : subjectKeys), [subjectKeys, mapel]);
  const filtered = useMemo(() => (students || []).filter((s) => {
    const q = search.trim().toLowerCase();
    const match = s.nama.toLowerCase().includes(q) || (s.email || '').toLowerCase().includes(q) || (s.nis || '').includes(q);
    return match && (kelas === 'Semua' || s.kelas === kelas) && (!onlySuspended || s.status === 'Suspended');
  }), [students, search, kelas, onlySuspended]);
  // Period filter recomputes the score table from the raw results.
  const nilaiRows = useMemo(() => {
    if (!periode) return filtered;
    const per = {};
    for (const r of results.filter((x) => x.tipe === periode)) {
      per[r.student_id] ||= {};
      const v = Math.round(Number(r.nilai) * 100) / 100;
      for (const k of [r.kode, r.mapel]) if (k && per[r.student_id][k] === undefined) per[r.student_id][k] = v;
    }
    return filtered.map((s) => ({ ...s, nilai: per[s.student_id] || {} }));
  }, [filtered, results, periode]);
  const ids = filtered.map((s) => s.id);
  const allSelected = ids.length > 0 && ids.every((id) => selected.includes(id));
  const teachersFiltered = teachers.filter((t) => {
    const q = search.trim().toLowerCase();
    return t.nama_lengkap?.toLowerCase().includes(q) || t.nip?.toLowerCase().includes(q) || t.mapel_diampu?.toLowerCase().includes(q);
  });

  const exportExcel = async () => {
    const chosen = nilaiRows.filter((s) => selected.includes(s.id));
    const list = chosen.length ? chosen : nilaiRows;
    setExporting(true);
    try {
      const XLSX = await loadXlsx();
      const avg = (arr) => { const n = arr.filter((x) => typeof x === 'number'); return n.length ? Math.round((n.reduce((a, b) => a + b, 0) / n.length) * 100) / 100 : ''; };
      const rekap = list.map((s) => {
        const row = { 'Nama Lengkap': s.nama, NIS: s.nis || '', Kelas: s.kelas };
        const nums = [];
        columns.forEach((c) => { const v = s.nilai?.[c]; row[c] = v ?? ''; if (typeof v === 'number') nums.push(v); });
        row['Rata-rata'] = avg(nums);
        return row;
      });
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(rekap);
      ws['!cols'] = [{ wch: 32 }, { wch: 16 }, { wch: 10 }, ...columns.map(() => ({ wch: 12 })), { wch: 10 }];
      XLSX.utils.book_append_sheet(wb, ws, 'Rekap');
      const byClass = new Map();
      rekap.forEach((r) => { const k = r.Kelas || 'Tanpa Kelas'; if (!byClass.has(k)) byClass.set(k, []); byClass.get(k).push(r); });
      [...byClass.keys()].sort((a, b) => String(a).localeCompare(String(b), 'id', { numeric: true })).forEach((k) => {
        const rows = byClass.get(k).slice().sort((a, b) => String(a['Nama Lengkap']).localeCompare(String(b['Nama Lengkap'])));
        const sheet = rows.map((r, i) => ({ No: i + 1, ...r }));
        const footer = { No: '', 'Nama Lengkap': 'Rata-rata kelas', NIS: '', Kelas: '' };
        columns.forEach((c) => { footer[c] = avg(rows.map((r) => r[c])); });
        footer['Rata-rata'] = avg(rows.map((r) => r['Rata-rata']));
        sheet.push({}, footer);
        const name = `Kelas ${k}`.replace(/[\\/?*[\]:]/g, '').slice(0, 31);
        if (!wb.SheetNames.includes(name)) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), name);
      });
      const nisSet = new Set(list.map((s) => s.student_id));
      const detailRows = results.filter((r) => nisSet.has(r.student_id) && (!periode || r.tipe === periode)).map((r) => ({
        'Nama Lengkap': r.nama_santri, NIS: r.nis || '', Kelas: r.kelas || '', Ujian: r.judul, Mapel: r.mapel || '', Tipe: r.tipe || '', Semester: r.semester || '',
        Tanggal: r.tanggal || '', Nilai: Number(r.nilai), 'Poin Maksimal': Number(r.max_poin), Benar: r.jumlah_benar, Salah: r.jumlah_salah, Kosong: r.jumlah_kosong, 'Waktu Kirim': r.submitted_at || '',
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detailRows.length ? detailRows : [{ Keterangan: 'Belum ada hasil ujian' }]), 'Detail');
      XLSX.writeFile(wb, `daftar-nilai-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e) {
      setError(e.message || 'Gagal membuat file Excel.');
    } finally { setExporting(false); }
  };

  const activate = async (s) => {
    try { await api('/users/manage', { method: 'PUT', body: { id: s.id, action: 'unsuspend_student' } }); flash(`${s.nama} diaktifkan kembali.`); load(); }
    catch (e) { setError(e.message || 'Gagal mengaktifkan santri.'); }
  };
  const remove = async () => {
    const s = toDelete;
    setToDelete(null);
    try { await api(`/users/manage?id=${s.id}`, { method: 'DELETE' }); flash(`${s.nama} dihapus.`); load(); } catch (e) { setError(e.message || 'Gagal menghapus user.'); }
  };
  const toggleId = (list, id) => (list.includes(Number(id)) ? list.filter((x) => x !== Number(id)) : [...list, Number(id)]);
  const submitForm = async (e, kind) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (kind === 'santri') {
        const nis = santriForm.nis || santriForm.email.split('@')[0];
        const res = await api('/users/manage', { method: 'POST', body: { role: 'santri', nama_lengkap: santriForm.nama_lengkap, email: santriForm.email, nis, class_id: santriForm.class_id || null, password: santriForm.password } });
        flash(`Santri ${santriForm.nama_lengkap} ditambahkan (username: ${res.data.username}).`);
        setSantriForm({ nis: '', nama_lengkap: '', email: '', class_id: '', password: '' });
      } else if (kind === 'guru') {
        const res = await api('/users/manage', { method: 'POST', body: { role: 'guru', ...guruForm } });
        flash(`Guru ${guruForm.nama_lengkap} ditambahkan (username: ${res.data.username}).`);
        setGuruForm({ nip: '', nama_lengkap: '', email: '', password: '', subject_ids: [] });
      } else {
        await api('/users/manage', { method: 'PUT', body: { id: editGuru.id, action: 'update_subjects', subject_ids: editGuru.subject_ids || [] } });
        flash(`Mapel ${editGuru.nama_lengkap} disimpan.`);
        setEditGuru(null);
      }
      setDialog(null);
      load();
    } catch (err) {
      setError(err.message || 'Gagal menyimpan.');
    } finally { setSaving(false); }
  };

  if (detail?.view === 'recap') return <Recap siswa={detail.siswa} onBack={() => setDetail(null)} />;
  if (detail?.view === 'violations') return <Violations siswa={detail.siswa} onBack={() => setDetail(null)} />;

  return (
    <>
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="shrink-0 font-title text-3xl font-bold md:text-4xl">{nilai ? 'Daftar Nilai' : tab === 'guru' ? 'Daftar Guru' : 'Daftar Santri'}</h1>
            {!nilai && manager && <Segmented value={tab} onChange={(t) => { setTab(t); setSearch(''); }} className="w-auto"><SegmentedItem value="santri">Santri</SegmentedItem><SegmentedItem value="guru">Guru</SegmentedItem></Segmented>}
          </div>
          {!nilai && manager && (
            <div className="flex flex-wrap items-center gap-2">
              {tab === 'santri' ? (
                <>
                  <Button onClick={() => setImporting(true)} className="h-10 gap-2 border border-th-blue-dark text-sm text-th-blue-darker"><i className="fi fi-rr-file-import" aria-hidden="true" />Impor dari Excel</Button>
                  <Button onClick={() => setDialog('santri')} className="h-10 gap-2 border border-line bg-primary text-sm text-th-grey"><i className="fi fi-rr-user-add" aria-hidden="true" />Tambah Santri</Button>
                </>
              ) : <Button onClick={() => setDialog('guru')} className="h-10 gap-2 border border-line bg-primary text-sm text-th-grey"><i className="fi fi-rr-user-add" aria-hidden="true" />Tambah Guru</Button>}
            </div>
          )}
        </div>
        {notice && <p role="status" className="rounded-lg bg-th-green/25 px-3 py-2 text-sm text-ink">{notice}</p>}
        {error && <p role="alert" className="rounded-lg bg-th-rose/20 px-3 py-2 text-sm text-th-rose-darker">{error}</p>}
        {nilai ? (
          <>
            <div className="flex w-full min-w-0 items-center gap-2">
              <SearchInput placeholder="Cari Siswa..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 w-full flex-1" />
              <Button aria-expanded={showFilters} aria-controls="grade-filter-options" onClick={() => setShowFilters((v) => !v)} className="h-10 w-32 shrink-0 justify-start gap-2 border border-line bg-primary px-4 text-th-grey hover:bg-page">
                <i className="fi fi-rr-settings-sliders" aria-hidden="true" />Filters<i className={`fi ${showFilters ? 'fi-rs-angle-up' : 'fi-rs-angle-down'} ml-auto text-xs/[70%] text-th-offgrey`} aria-hidden="true" />
              </Button>
            </div>
            {showFilters && (
              <div id="grade-filter-options" className="grid grid-cols-2 gap-2 md:grid-cols-4">
                <select aria-label="Filter kelas nilai" value={kelas} onChange={(e) => setKelas(e.target.value)} className={`${filterCls} h-11 min-w-0`}><option value="Semua">Semua Kelas</option>{classes.map((c) => <option key={c.id} value={c.name}>Kelas {c.name}</option>)}</select>
                <select aria-label="Filter mapel" value={mapel} onChange={(e) => setMapel(e.target.value)} className={`${filterCls} h-11 min-w-0`}><option value="">Semua Mapel</option>{subjectKeys.map((k) => <option key={k} value={k}>{k}</option>)}</select>
                <select aria-label="Filter periode ujian" value={periode} onChange={(e) => setPeriode(e.target.value)} className={`${filterCls} h-11 min-w-0`}><option value="">Periode Ujian</option><option value="STS">STS</option><option value="SAS">SAS</option><option value="UH">UH</option></select>
                <Button onClick={() => setShowFilters(false)} className="h-11 border border-th-blue-dark px-3">Tutup filter</Button>
              </div>
            )}
          </>
        ) : (
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
            <SearchInput placeholder={tab === 'guru' ? 'Cari Guru / Mapel...' : 'Cari Siswa...'} value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 w-full flex-1" />
            {tab === 'santri' && (
              <>
                <select aria-label="Filter kelas" value={kelas} onChange={(e) => setKelas(e.target.value)} className={`${filterCls} w-40`}><option value="Semua">Semua Kelas</option>{classes.map((c) => <option key={c.id} value={c.name}>Kelas {c.name}</option>)}</select>
                <label className="flex h-10 shrink-0 cursor-pointer items-center gap-2 px-2 text-xs text-th-grey">
                  <input type="checkbox" checked={onlySuspended} onChange={(e) => setOnlySuspended(e.target.checked)} className="size-4 accent-th-rose-dark" />Hanya tersuspend ({(students || []).filter((s) => s.status === 'Suspended').length})
                </label>
              </>
            )}
          </div>
        )}
      </header>

      {nilai || tab === 'santri' ? (
        <section aria-label="Daftar siswa" className="w-full min-w-0 pb-40">
          {nilai ? (
            <>
              <div className="mb-3 flex items-center justify-between gap-3">
                <button type="button" aria-pressed={allSelected} onClick={() => setSelected((s) => (allSelected ? s.filter((x) => !ids.includes(x)) : [...new Set([...s, ...ids])]))} className="cursor-pointer text-sm font-medium text-th-grey underline underline-offset-2 select-none">{allSelected ? 'Batalkan Pilih Semua' : 'Pilih Semua'}</button>
                <Button onClick={exportExcel} disabled={exporting} className="gap-2 border border-th-blue-dark py-2.5 text-xs font-bold"><i className="fi fi-rr-file-export" aria-hidden="true" />{exporting ? 'Menyiapkan...' : 'Export ke Excel'}</Button>
              </div>
              <div className="w-full overflow-x-auto rounded-2xl">
                <div className="w-max min-w-full">
                  <div style={{ gridTemplateColumns: `32px 220px repeat(${Math.max(columns.length, 1)}, 68px)` }} className="grid items-center gap-2 rounded-t-2xl bg-th-offgrey/20 p-4 text-sm text-th-grey">
                    <span aria-hidden="true" /><span>Full name</span>{columns.map((c) => <span key={c} className="text-center">{c}</span>)}
                  </div>
                  {students === null ? <p className="bg-primary py-8 text-center text-sm text-th-grey">Memuat...</p>
                    : nilaiRows.length ? nilaiRows.map((s, i) => (
                      <StudentRow key={s.id} siswa={s} mode="nilai" subjects={columns} selectable selected={selected.includes(s.id)} onSelect={(id) => setSelected((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]))} className={i === nilaiRows.length - 1 ? 'rounded-b-2xl' : ''} />
                    )) : <p className="bg-primary py-8 text-center text-sm text-th-grey">Tidak ada siswa yang cocok dengan pencarian.</p>}
                </div>
              </div>
            </>
          ) : (
            <div className="overflow-x-auto">
              <div className="grid min-w-[680px] grid-cols-[minmax(260px,2fr)_120px_120px_200px] items-center gap-4 rounded-t-2xl bg-th-offgrey/20 p-4 text-sm text-th-grey"><span>Nama</span><span>NIS</span><span>Status</span><span className="text-right">Aksi</span></div>
              {students === null ? <p className="rounded-b-2xl bg-primary py-8 text-center text-sm text-th-grey">Memuat...</p>
                : filtered.length ? filtered.map((s, i) => (
                  <StudentRow key={s.id} siswa={s} onActivate={manager ? activate : undefined} onRecap={(x) => setDetail({ view: 'recap', siswa: x })} onViolations={(x) => setDetail({ view: 'violations', siswa: x })} onDelete={manager ? setToDelete : undefined} className={i === filtered.length - 1 ? 'rounded-b-2xl' : ''} />
                )) : <p className="rounded-b-2xl bg-primary py-8 text-center text-sm text-th-grey">Tidak ada siswa yang cocok dengan pencarian.</p>}
            </div>
          )}
        </section>
      ) : (
        <section aria-label="Daftar guru" className="flex flex-col gap-3 pb-40">
          {teachersFiltered.length ? teachersFiltered.map((t) => (
            <article key={t.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-primary p-4">
              <img src={t.avatar || DEFAULT_AVATAR} alt="" onError={avatarFallback} className="size-11 shrink-0 rounded-xl object-cover" />
              <div className="min-w-0"><h2 className="truncate text-base font-medium">{t.nama_lengkap}</h2><p className="text-sm text-th-grey">NIP: {t.nip || '-'} • Mapel: <span className="font-medium text-ink">{t.mapel_diampu || 'Belum diatur'}</span></p></div>
              {manager && <Button onClick={() => { setEditGuru({ ...t, subject_ids: t.subject_ids || [] }); setDialog('edit_mapel'); }} className="ml-auto h-10 shrink-0 rounded-lg px-4 text-sm">Atur Mapel</Button>}
            </article>
          )) : <p className="py-8 text-center text-sm text-th-grey">Belum ada akun guru terdaftar.</p>}
        </section>
      )}

      {importing && <ImportSantriDialog classes={classes} onClose={() => setImporting(false)} onImported={(m) => { flash(m); load(); }} />}
      <DeleteDialog siswa={toDelete} onCancel={() => setToDelete(null)} onConfirm={remove} />
      {dialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setDialog(null); }}>
          <form onSubmit={(e) => submitForm(e, dialog)} className="flex w-full max-w-md flex-col gap-3 rounded-2xl border border-line bg-primary p-5 animate-fade-in">
            {dialog === 'santri' && (
              <>
                <h2 className="text-lg font-bold">Tambah Santri</h2>
                <input type="text" placeholder="Nama Lengkap" aria-label="Nama lengkap" value={santriForm.nama_lengkap} onChange={(e) => setSantriForm({ ...santriForm, nama_lengkap: e.target.value })} required maxLength={120} className={inputCls} />
                <input type="text" placeholder="NIS" aria-label="NIS" value={santriForm.nis} onChange={(e) => setSantriForm({ ...santriForm, nis: e.target.value })} required maxLength={30} className={inputCls} />
                <input type="email" placeholder="Email / Gmail Santri (opsional)" aria-label="Email" value={santriForm.email} onChange={(e) => setSantriForm({ ...santriForm, email: e.target.value })} maxLength={150} className={inputCls} />
                <select aria-label="Kelas" value={santriForm.class_id} onChange={(e) => setSantriForm({ ...santriForm, class_id: e.target.value })} className={inputCls}><option value="">-- Pilih Kelas --</option>{classes.map((c) => <option key={c.id} value={c.id}>Kelas {c.name}</option>)}</select>
                <input type="text" placeholder="Password (kosong = password default santri)" aria-label="Password" value={santriForm.password} onChange={(e) => setSantriForm({ ...santriForm, password: e.target.value })} maxLength={200} className={inputCls} />
              </>
            )}
            {dialog === 'guru' && (
              <>
                <h2 className="text-lg font-bold">Tambah Akun Guru</h2>
                <input type="text" placeholder="Nama Lengkap & Gelar (misal: Muhammad Ridwan, A.Md)" aria-label="Nama lengkap" value={guruForm.nama_lengkap} onChange={(e) => setGuruForm({ ...guruForm, nama_lengkap: e.target.value })} required maxLength={120} className={inputCls} />
                <input type="email" placeholder="Email / Gmail Guru" aria-label="Email" value={guruForm.email} onChange={(e) => setGuruForm({ ...guruForm, email: e.target.value })} required maxLength={150} className={inputCls} />
                <input type="text" placeholder="NIP (opsional)" aria-label="NIP" value={guruForm.nip} onChange={(e) => setGuruForm({ ...guruForm, nip: e.target.value })} maxLength={40} className={inputCls} />
                <input type="text" placeholder="Password (kosong = password default, wajib diganti saat login)" aria-label="Password" value={guruForm.password} onChange={(e) => setGuruForm({ ...guruForm, password: e.target.value })} maxLength={200} className={inputCls} />
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-th-grey">Pilih Mata Pelajaran yang Diampu (bisa lebih dari 1):</span>
                  <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-line p-2">
                    {subjects.map((s) => <label key={s.id} className="flex cursor-pointer items-center gap-2 text-xs"><input type="checkbox" checked={guruForm.subject_ids.includes(Number(s.id))} onChange={() => setGuruForm({ ...guruForm, subject_ids: toggleId(guruForm.subject_ids, s.id) })} /><span>{s.name}</span></label>)}
                  </div>
                </div>
              </>
            )}
            {dialog === 'edit_mapel' && editGuru && (
              <>
                <h2 className="text-lg font-bold">Atur Mapel: {editGuru.nama_lengkap}</h2>
                <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-line p-2">
                  {subjects.map((s) => <label key={s.id} className="flex cursor-pointer items-center gap-2 text-xs"><input type="checkbox" checked={(editGuru.subject_ids || []).includes(Number(s.id))} onChange={() => setEditGuru({ ...editGuru, subject_ids: toggleId(editGuru.subject_ids || [], s.id) })} /><span>{s.name}</span></label>)}
                </div>
              </>
            )}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setDialog(null)} className="cursor-pointer rounded-lg border border-line px-4 py-2 text-xs">Batal</button>
              <Button type="submit" disabled={saving} className="rounded-lg bg-th-grey px-4 py-2 text-xs text-primary">{saving ? 'Menyimpan...' : dialog === 'guru' ? 'Simpan Guru' : dialog === 'edit_mapel' ? 'Simpan Mapel' : 'Simpan'}</Button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
