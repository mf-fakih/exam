import { useEffect, useMemo, useState } from 'react';
import { ExamCard, StartExamPopup } from '../../components/ExamCard';
import { useNav } from '../../components/Shell';
import { Button, Checkbox, SearchInput, Segmented, SegmentedItem } from '../../components/ui';
import { api } from '../../lib/api';
import { useStore } from '../../store/useStore';

export default function SemuaUjian() {
  const [search, setSearch] = useState('');
  const [tipe, setTipe] = useState('Semua');
  const [onlyDone, setOnlyDone] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [exams, setExams] = useState(null);
  const [error, setError] = useState('');
  const user = useStore((s) => s.userData);
  const openPopup = useStore((s) => s.openStartExamPopup);
  const nav = useNav();

  useEffect(() => {
    api('/exams/manage').then((r) => setExams(r.data || [])).catch((e) => { setExams([]); setError(e.message); });
  }, []);

  const filtered = useMemo(() => (exams || []).map((e) => {
    const done = e.session_status === 'submitted' || e.session_status === 'graded';
    return { ...e, kelas: user?.kelas, status: done ? 'selesai' : e.status };
  }).filter((e) => {
    const s = search.toLowerCase();
    const match = (e.mapel || '').toLowerCase().includes(s) || (e.judul || '').toLowerCase().includes(s);
    return match && (tipe === 'Semua' || e.tipe === tipe) && (!onlyDone || e.status === 'selesai');
  }), [exams, search, tipe, onlyDone, user?.kelas]);

  const running = filtered.filter((e) => e.status === 'aktif');
  const others = filtered.filter((e) => e.status !== 'aktif');
  const shownRunning = showAll ? running : running.slice(0, 4);
  const shownOthers = showAll ? others : others.slice(0, 4);
  const onAction = (e) => { if (e.status === 'aktif') openPopup(e); };
  const doneProps = (e) => (e.status === 'selesai' ? { actionLabel: 'Sudah Dikerjakan', actionDisabled: true } : {});

  return (
    <>
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <h1 className="shrink-0 font-title text-3xl font-bold md:text-4xl">Semua Ujian</h1>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput className="h-10 w-full sm:w-70" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Segmented value={tipe} onChange={setTipe}>
            <SegmentedItem value="Semua">Semua</SegmentedItem>
            <SegmentedItem value="SAS">SAS</SegmentedItem>
            <SegmentedItem value="STS">STS</SegmentedItem>
          </Segmented>
          <div className="flex gap-4 pl-1"><Checkbox label="Selesai" checked={onlyDone} onChange={setOnlyDone} /></div>
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg bg-th-rose/20 px-3 py-2 text-sm text-th-rose-darker">{error}</p>}

      <div className="flex flex-col gap-4">
        <h2 className="text-2xl font-medium">Ujian Berlangsung</h2>
        <ul className="flex flex-col gap-2">
          {exams === null ? <li className="h-20 animate-pulse rounded-2xl bg-primary" />
            : running.length > 0 ? shownRunning.map((e) => <li key={e.id}><ExamCard examData={e} cardStyle="list" onAction={onAction} {...doneProps(e)} /></li>)
              : <p className="py-2 text-th-offgrey">Tidak ada ujian yang sedang berlangsung.</p>}
        </ul>
      </div>

      <div className="flex flex-col gap-4">
        <h2 className="text-2xl font-medium">Daftar Ujian Lainnya</h2>
        <ul className="flex flex-col gap-2">
          {exams === null ? <li className="h-20 animate-pulse rounded-2xl bg-primary" />
            : others.length > 0 ? shownOthers.map((e) => <li key={e.id}><ExamCard examData={e} cardStyle="list" onAction={onAction} {...doneProps(e)} /></li>)
              : <p className="py-2 text-th-grey italic">Tidak ada ujian lainnya.</p>}
        </ul>
      </div>

      {(running.length > 4 || others.length > 4) && (
        <Button onClick={() => setShowAll((v) => !v)} className="mx-auto -mt-2 border border-line bg-transparent px-8 py-4 font-bold text-th-grey">
          {showAll ? 'Tampilkan Lebih Sedikit' : 'Lihat Semua'}
        </Button>
      )}
      <StartExamPopup onStartExam={(e) => nav(`/ujian/${e.id}`)} />
    </>
  );
}
