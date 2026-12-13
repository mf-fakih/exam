import { useEffect, useState } from 'react';
import { ExamCard, StartExamPopup } from '../../components/ExamCard';
import { useNav } from '../../components/Shell';
import { Badge, Card } from '../../components/ui';
import { api } from '../../lib/api';
import { examLabel, greeting, pad2 } from '../../lib/format';
import { useStore } from '../../store/useStore';

const isDone = (e) => e.session_status === 'submitted' || e.session_status === 'graded';

export default function StudentDashboard() {
  const [now, setNow] = useState(new Date());
  const [exams, setExams] = useState(null);
  const [results, setResults] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(() => sessionStorage.getItem('cbt_offline_notice') || '');
  const user = useStore((s) => s.userData);
  const openPopup = useStore((s) => s.openStartExamPopup);
  const nav = useNav();

  useEffect(() => { sessionStorage.removeItem('cbt_offline_notice'); }, []);
  useEffect(() => {
    Promise.all([api('/exams/manage'), api('/sessions/results')])
      .then(([e, r]) => { setExams(e.data || []); setResults(r.data || []); })
      .catch((e) => { setExams([]); setError(e.message); });
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const list = exams || [];
  const today = list.filter((e) => e.status === 'aktif').map((e) => ({ ...e, status: isDone(e) ? 'selesai' : e.status }));
  const stats = {
    total: list.length,
    selesai: results.length,
    pelanggaran: list.reduce((a, e) => a + Number(e.jumlah_pelanggaran || 0), 0),
  };
  const ref = list[0] ? examLabel({ ...list[0], kelas: user?.kelas }) : `STS-${user?.kelas || ''}`;
  const date = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const name = user?.nama?.panggilan || user?.nama?.lengkap;

  const onAction = (e) => {
    if (isDone(e) || e.status !== 'aktif') return;
    openPopup({ ...e, kelas: user?.kelas });
  };

  return (
    <>
      {notice && (
        <div className="-mb-9 flex items-center justify-between rounded-2xl border border-th-blue-dark bg-th-blue/20 px-5 py-3 text-sm text-th-blue-darker">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="ml-4 cursor-pointer text-xs font-bold underline">Tutup</button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <span className="flex flex-col">
          <p className="text-lg font-medium text-th-gray">{date}</p>
          <h1 className="font-title text-3xl font-bold md:text-4xl">{greeting(now)}, {name}</h1>
        </span>
        <span className="flex items-center gap-2" aria-label={`Pukul ${pad2(now.getHours())}.${pad2(now.getMinutes())}`}>
          <span className="flex items-center justify-center rounded-2xl p-2 text-4xl font-light text-th-grey md:text-5xl">{pad2(now.getHours())}</span>
          <span className="text-4xl font-light text-th-grey md:text-5xl">:</span>
          <span className="flex items-center justify-center rounded-2xl p-2 text-4xl font-light text-th-grey md:text-5xl">{pad2(now.getMinutes())}</span>
        </span>
      </div>

      <div className="flex flex-col gap-11">
        <div className="grid grid-cols-3 overflow-hidden rounded-2xl md:h-60 md:grid-cols-5">
          <Card className="col-span-3 h-32 items-start justify-between rounded-none border-b border-line md:col-span-2 md:h-full md:border-r md:border-b-0">
            <Badge className="border-page bg-transparent text-th-grey">Statistik Santri</Badge>
            <p className="text-xl font-medium">Rangkuman {ref}</p>
          </Card>
          {[
            { label: 'Total Ujian', value: stats.total, grad: 'bg-th-grey' },
            { label: 'Selesai', value: stats.selesai, grad: 'bg-linear-180 from-th-blue to-th-blue-dark' },
            { label: 'Pelanggaran', value: stats.pelanggaran, grad: 'bg-linear-180 from-th-rose to-th-rose-dark' },
          ].map((s, i) => (
            <Card key={s.label} className={`h-40 justify-between rounded-none md:h-full ${i < 2 ? 'border-r border-line' : ''}`}>
              <p className="text-base font-medium text-th-grey md:text-lg">{s.label}</p>
              <span className={`flex bg-clip-text ${s.grad}`}>
                <p className="text-6xl leading-[90%] font-semibold text-transparent md:text-[96px]">{exams ? s.value : '–'}</p>
              </span>
            </Card>
          ))}
        </div>

        <div className="flex flex-col gap-6">
          <h2 className="text-2xl font-medium">Ujian Hari ini</h2>
          {error && <p role="alert" className="rounded-lg bg-th-rose/20 px-3 py-2 text-sm text-th-rose-darker">{error}</p>}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {exams === null ? (
              [0, 1, 2].map((i) => <div key={i} className="h-48 animate-pulse rounded-2xl bg-primary" />)
            ) : today.length > 0 ? (
              today.map((e) => (
                <ExamCard key={e.id} examData={e} cardStyle="card" onAction={onAction}
                  {...(e.status === 'selesai' ? { actionLabel: 'Sudah Dikerjakan', actionDisabled: true } : {})} />
              ))
            ) : (
              <div className="col-span-full flex h-48 items-center justify-center rounded-2xl border border-dashed border-line text-xl font-medium text-th-offgrey">Tidak ada ujian hari ini</div>
            )}
          </div>
        </div>
      </div>
      <StartExamPopup onStartExam={(e) => e?.id && nav(`/ujian/${e.id}`)} />
    </>
  );
}
