import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { examLabel, examMinutes, formatDate } from '../lib/format';
import { useStore } from '../store/useStore';
import { Badge, Button, Card } from './ui';

const STYLES = (list) => ({
  selesai: {
    label: 'Ujian Selesai', btnText: 'Lihat Hasil', statusClass: 'bg-th-blue text-th-blue-darker border-th-blue-dark',
    cardBorder: 'border-th-blue', icon: 'fi-sr-check', iconColor: 'text-th-blue-dark',
    dotBg: list ? 'bg-th-green border-th-green-dark' : 'bg-th-blue border-th-blue-dark',
    btnClass: list ? 'border-[1.2px] border-th-green-dark bg-th-green text-th-green-darker text-sm/[90%] font-bold self-stretch w-41' : 'border-none text-xs font-semibold',
    showBtnInCard: true,
  },
  aktif: {
    label: 'Sedang Berlangsung', btnText: 'Mulai Ujian', statusClass: 'bg-th-rose text-th-rose-darker border-th-rose-dark',
    cardBorder: 'border-th-rose', icon: 'fi-sr-arrow-up-right', iconColor: 'text-th-rose-dark', dotBg: 'bg-th-blue border-th-blue-dark',
    btnClass: list ? 'border-none text-sm/[90%] font-bold self-stretch w-41 bg-th-blue text-th-blue-darker' : 'border-none text-xs font-semibold bg-th-rose text-th-rose-darker',
    showBtnInCard: true,
  },
  terjadwal: {
    label: 'Terjadwal', btnText: 'Lihat Jadwal', statusClass: 'bg-transparent text-th-grey border-line',
    cardBorder: 'border-line', icon: 'fi-rr-clock', iconColor: 'text-th-offgrey', dotBg: 'bg-th-blue border-th-blue-dark',
    btnClass: list ? 'border-none text-sm/[90%] font-bold self-stretch w-41 bg-th-blue text-th-blue-darker' : 'text-xs font-semibold bg-page text-th-grey border-[1.2px] border-line',
    showBtnInCard: true,
  },
  draft: {
    label: 'Belum Mulai', btnText: 'Belum Mulai', statusClass: 'bg-transparent text-th-grey border-line',
    cardBorder: 'border-line', icon: 'fi-rr-clock', iconColor: 'text-th-offgrey', dotBg: 'bg-page border-line',
    btnClass: 'bg-transparent text-th-grey border-[1.2px] border-line text-sm/[90%] font-bold self-stretch w-41 cursor-not-allowed',
    showBtnInCard: false,
  },
});

/** Exam card ("card" grid tile or "list" row) used on dashboards and exam lists. */
export function ExamCard({ cardStyle = 'card', examData: exam = {}, onAction, actionLabel, actionClassName = '', examLabelOverride, extraAction = null, actionDisabled = false }) {
  const list = cardStyle === 'list';
  let state = exam.status === 'active' ? 'aktif' : exam.status === 'finished' ? 'selesai' : exam.status || 'draft';
  if (state === 'aktif' && Number(exam.detik_menuju_mulai) > 0) state = 'terjadwal';
  const s = STYLES(list)[state] || STYLES(list).draft;
  const label = examLabelOverride ?? examLabel(exam);
  const date = formatDate(exam.tanggal, { month: 'short' });
  const minutes = examMinutes(exam);
  const hours = exam.jam_mulai && exam.jam_selesai
    ? `${String(exam.jam_mulai).slice(0, 5)} - ${String(exam.jam_selesai).slice(0, 5)} (${minutes} Menit)`
    : minutes > 0 ? `${minutes} Menit` : '00:00';
  const meta = list ? `${date}${date ? ', ' : ''}${hours}` : hours;
  const act = () => {
    if (actionDisabled || (state === 'draft' && !onAction)) return;
    onAction?.(exam);
  };

  return (
    <Card className={list ? 'relative h-max flex-col gap-3 sm:flex-row sm:justify-between' : `relative h-48 items-start justify-between overflow-hidden border-[1.2px] ${s.cardBorder}`}>
      {!list && <i aria-hidden="true" className={`fi ${s.icon} pointer-events-none absolute -right-5 -bottom-12 z-0 text-[144px] ${s.iconColor}`} />}
      {!list && <span className="relative z-10"><Badge className={s.statusClass}>{s.label}</Badge></span>}
      <div className={list ? 'flex w-full items-center gap-4' : 'relative z-10 flex h-full w-full items-end justify-between gap-2'}>
        {list && <span className={`size-5 shrink-0 rounded-lg border-[1.2px] ${s.dotBg}`} />}
        <span className={`flex flex-col ${list ? 'min-w-0 flex-1 gap-1' : ''}`}>
          <h3 className="text-lg/[120%] font-medium">{exam.mapel || exam.judul}</h3>
          <p className="text-sm/[90%] text-th-grey">{meta}</p>
        </span>
        {list && <p className="absolute left-1/2 hidden flex-1 -translate-x-1/2 text-center text-sm text-th-offgrey xl:block">{label}</p>}
        {!list && s.showBtnInCard && (
          <Button className={`shrink-0 ${s.btnClass} ${actionClassName}`} onClick={act} disabled={actionDisabled}>{actionLabel ?? s.btnText}</Button>
        )}
      </div>
      {list && (
        <span className="flex shrink-0 items-center gap-2 self-stretch sm:self-auto">
          {extraAction}
          <Button className={`h-10 shrink-0 ${s.btnClass} ${actionClassName}`} onClick={act} disabled={actionDisabled}>{actionLabel ?? s.btnText}</Button>
        </span>
      )}
    </Card>
  );
}

const fmtCountdown = (sec) => {
  const t = Math.max(0, Math.ceil(sec));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const ms = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return h > 0 ? `${h}:${ms}` : ms;
};

/** Start button that re-checks the schedule from the server and counts down to the start time. */
function StartButton({ examId, onStart }) {
  const [win, setWin] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let alive = true;
    api('/exams/manage').then((res) => {
      if (!alive) return;
      const e = (res.data || []).find((x) => Number(x.id) === Number(examId));
      const t = Date.now();
      if (e?.session_status === 'in_progress') setWin({ free: true, resume: true });
      else if (e && e.detik_menuju_mulai !== null && e.detik_menuju_mulai !== undefined) {
        setWin({ start: t + e.detik_menuju_mulai * 1000, end: t + e.detik_menuju_selesai * 1000 });
      } else setWin({ free: true });
    }).catch(() => alive && setWin({ free: true }));
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => { alive = false; clearInterval(timer); };
  }, [examId]);

  const cls = 'col-span-2 h-11 bg-th-rose py-2 text-xs font-bold text-th-rose-darker transition-opacity hover:opacity-90';
  if (!win) return <Button disabled className={cls}>Memeriksa jadwal...</Button>;
  if (!win.free && now < win.start) return <Button disabled className={cls}>Dimulai dalam {fmtCountdown((win.start - now) / 1000)}</Button>;
  if (!win.free && now > win.end) return <Button disabled className={cls}>Waktu ujian sudah berakhir</Button>;
  return <Button onClick={onStart} className={cls}>{win.resume ? 'Lanjutkan Ujian' : 'Mulai Ujian'}</Button>;
}

/** "Start exam" dialog with the exam rules. */
export function StartExamPopup({ onStartExam }) {
  const exam = useStore((s) => s.activeExam);
  const open = useStore((s) => s.isPopupOpen);
  const close = useStore((s) => s.closeStartExamPopup);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);
  if (!open || !exam) return null;

  const pg = Number(exam.jumlah_pg || 0);
  const esai = Number(exam.jumlah_esai || 0);
  const total = Number(exam.total_soal ?? pg + esai);
  const minutes = examMinutes(exam) || 90;
  const hours = exam.jam_mulai && exam.jam_selesai ? `${String(exam.jam_mulai).slice(0, 5)} - ${String(exam.jam_selesai).slice(0, 5)}` : '—';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm animate-fade-in" onClick={(e) => e.target === e.currentTarget && close()}>
      <Card role="dialog" aria-modal="true" aria-labelledby="start-exam-title" className="h-max w-full max-w-md rounded-2xl bg-primary p-0 shadow-2xl">
        <div className="flex items-start justify-between gap-4 rounded-t-2xl bg-th-rose px-6 py-4">
          <div className="flex flex-col gap-1">
            <h1 id="start-exam-title" className="text-xl font-medium text-white">{exam.mapel || exam.judul}</h1>
            <p className="text-sm tracking-wide text-th-rose-dark uppercase">{examLabel(exam)}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <p className="text-xl font-medium whitespace-nowrap text-white">{hours}</p>
            <p className="text-sm text-th-rose-dark">{minutes} Menit</p>
          </div>
        </div>
        <div className="flex flex-col gap-2 p-6 text-ink">
          <p className="text-sm font-medium">Perhatikan hal berikut saat ujian berlangsung :</p>
          <ul className="mb-11 list-inside list-disc space-y-1 pl-2 text-xs leading-relaxed text-ink">
            <li>Doa dan baca bismillah</li>
            <li>Jujur dan tidak menyontek</li>
            <li>Baca soal perlahan dengan teliti</li>
            <li>Jawaban akan dikumpulkan bila waktu telah habis</li>
          </ul>
          <p className="text-sm font-medium">Total soal : <span className="font-normal">{total} ({pg} Pilihan Ganda, {esai} Essay)</span></p>
        </div>
        <div className="grid grid-cols-3 gap-3 border-t border-th-offgrey px-6 py-4">
          <Button onClick={close} className="h-11 border border-line bg-transparent py-2 text-xs text-th-grey transition-colors hover:bg-page">Batal</Button>
          <StartButton
            key={exam.id}
            examId={exam.id}
            onStart={() => {
              const el = document.documentElement;
              if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {});
              onStartExam?.(exam);
              close();
            }}
          />
        </div>
      </Card>
    </div>
  );
}
