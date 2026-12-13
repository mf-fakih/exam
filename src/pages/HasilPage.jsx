import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { useNav } from '../components/Shell';
import { AnswerInput, BackIcon, Badge, Button, Card, Copyright, OptionItem } from '../components/ui';
import { api } from '../lib/api';
import { cn } from '../lib/cn';
import { isStaff } from '../lib/roles';
import { useStore } from '../store/useStore';

const TYPE_LABEL = { pg: 'Pilihan Ganda', 'pg-kompleks': 'Pilihan Ganda Kompleks', isian: 'Isian Singkat', esai: 'Esai' };
const STEP_TEXT = { 5: 'Menyimpan Lembar Jawaban...', 4: 'Mengaktifkan Koneksi WiFi...', 3: 'Mengirim Jawaban ke Server...', 2: 'Memverifikasi Jawaban...', 1: 'Menyelesaikan Ujian...', 0: 'Selesai!' };
const SHIFT = '24vw';

export default function HasilPage() {
  const nav = useNav();
  const [params] = useSearchParams();
  const sessionId = params.get('session_id');
  const animate = params.get('animate') === '1';
  const user = useStore((s) => s.userData);
  const staff = isStaff(user?.role);
  const [result, setResult] = useState({ judul: 'Memuat Hasil...', label: '', namaSiswa: '', totalSoal: 0, benar: 0, salah: 0, soalList: [] });
  const [error, setError] = useState('');
  const [phase, setPhase] = useState(() => (animate ? 'enter' : 'done'));
  const [count, setCount] = useState(5);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    if (!staff || !sessionId) return;
    api(`/sessions/results?session_id=${sessionId}`).then((res) => {
      const s = res.data?.summary || {};
      const soalList = (res.data?.answers || []).map((a, i) => {
        const opts = a.options || [];
        const choice = a.tipe === 'pg' || a.tipe === 'pg-kompleks';
        const chosen = (a.selected_option_ids || []).map(Number);
        const userIdx = choice ? opts.findIndex((o) => chosen.includes(Number(o.id))) : null;
        return {
          id: a.question_id,
          nomor: i + 1,
          tipe: TYPE_LABEL[a.tipe] || a.tipe,
          poin: Number(a.max_poin) || 0,
          pertanyaan: a.pertanyaan,
          status: Number(a.is_correct) === 1 ? 'benar' : a.is_correct === null ? 'neutral' : 'salah',
          opsi: choice ? opts.map((o) => o.teks_opsi) : undefined,
          kunciIndex: choice ? opts.findIndex((o) => Number(o.is_correct) === 1) : null,
          jawabanUserIndex: userIdx !== null && userIdx >= 0 ? userIdx : null,
          jawabanUser: a.answer_text || '',
        };
      });
      setResult({
        judul: s.judul || s.mapel || 'Hasil Ujian',
        label: `${s.tipe || 'STS'}-${s.kelas || ''}/${String(s.tanggal || new Date().getFullYear()).slice(0, 4)}`,
        namaSiswa: s.nama_santri || '',
        totalSoal: soalList.length,
        benar: Number(s.jumlah_benar) || 0,
        salah: Number(s.jumlah_salah) || 0,
        soalList,
      });
    }).catch((e) => setError(e.message || 'Gagal memuat hasil.'));
  }, [sessionId, staff]);

  useEffect(() => {
    if (phase === 'done' && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }, [phase]);

  useEffect(() => {
    if (phase === 'enter') { const t = setTimeout(() => setPhase('count'), 1000); return () => clearTimeout(t); }
    if (phase === 'count') {
      if (count === 0) { const t = setTimeout(() => setPhase('exit'), 800); return () => clearTimeout(t); }
      const t = setTimeout(() => setCount((c) => c - 1), 1000);
      return () => clearTimeout(t);
    }
    if (phase === 'exit') { const t = setTimeout(() => setPhase('done'), 1200); return () => clearTimeout(t); }
    return undefined;
  }, [phase, count]);

  const tens = Math.floor(count / 10);
  const ones = count % 10;
  const counting = phase === 'count';
  const side = (dir) => (phase === 'exit'
    ? { x: [null, 0, 0], y: dir === 'left' ? [null, 0, '-120vh'] : [null, 0, '120vh'] }
    : { x: counting ? (dir === 'left' ? `-${SHIFT}` : SHIFT) : 0, y: 0 });
  const sideT = phase === 'exit' ? { duration: 1, times: [0, 0.4, 1], ease: 'easeInOut' } : { type: 'spring', stiffness: 75, damping: 14 };
  const q = selected === null ? null : result.soalList[selected];
  const backBtn = (
    <Button onClick={() => nav(staff ? -1 : '/semua-ujian')} className="gap-2 bg-primary px-8 py-4 text-sm font-bold">
      {staff ? 'Kembali' : 'Kembali ke Semua Ujian'} <BackIcon className="-my-1 size-6" />
    </Button>
  );

  return (
    <div className="relative min-h-screen w-full">
      {(phase === 'exit' || phase === 'done') && !staff && (
        <div className="mx-auto flex min-h-screen w-full max-w-xl flex-col items-center justify-between bg-page px-4 py-6 font-sans text-ink select-none md:p-6">
          <main className="mx-auto my-auto flex w-full flex-col items-center justify-center gap-6 py-6 text-center">
            <div className="flex size-20 items-center justify-center rounded-full border-[1.2px] border-th-blue-dark bg-th-blue">
              <i className="fi fi-sr-check -mb-1 text-3xl text-th-blue-darker" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h1 className="font-title text-2xl font-bold">Ujian Selesai</h1>
              <p className="text-base text-th-grey">Jazakumullahu khairan{user?.nama?.panggilan ? `, ${user.nama.panggilan}` : ''}. Jawaban Antum sudah terkirim dan tersimpan.</p>
            </div>
            {backBtn}
          </main>
          <Copyright />
        </div>
      )}

      {(phase === 'exit' || phase === 'done') && staff && (
        <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col items-center justify-between bg-page px-4 py-6 font-sans text-ink select-none md:p-6">
          <main className="mx-auto my-auto flex w-full flex-col items-center justify-center gap-6 py-6">
            <div className="space-y-1 text-center">
              <p className="text-sm text-th-grey">{result.label}</p>
              <h1 className="text-lg font-medium text-ink">{error || result.judul}</h1>
            </div>
            <div className="grid w-full grid-cols-3 overflow-hidden rounded-2xl sm:flex sm:h-48">
              <Card className="col-span-3 h-28 items-start justify-between rounded-none pr-16 pl-4 sm:h-full sm:flex-2">
                <Badge className="border-page bg-transparent text-th-grey">Hasil Ujian</Badge>
                <p className="w-full text-xl font-medium">{result.namaSiswa}</p>
              </Card>
              {[
                { label: 'Total Soal', value: result.totalSoal, cls: 'text-th-grey', grad: '' },
                { label: 'Benar', value: result.benar, cls: 'text-transparent', grad: 'bg-linear-180 from-th-blue to-th-blue-dark bg-clip-text' },
                { label: 'Salah', value: result.salah, cls: 'text-transparent', grad: 'bg-linear-180 from-th-rose to-th-rose-dark bg-clip-text' },
              ].map((s) => (
                <Card key={s.label} className="h-36 flex-1 justify-between rounded-none border-l-[1.2px] border-line px-6 sm:h-full">
                  <p className="text-lg font-medium text-th-grey">{s.label}</p>
                  <span className={cn('flex', s.grad)}><p className={cn('text-6xl leading-[90%] font-semibold sm:text-[80px]', s.cls)}>{s.value}</p></span>
                </Card>
              ))}
            </div>
            <div className={cn('w-full rounded-2xl bg-primary p-6 shadow-xs', q && 'min-h-100')}>
              {q === null || q === undefined ? (
                <div className="grid grid-cols-6 gap-1 sm:grid-cols-9">
                  {result.soalList.map((s, i) => (
                    <button key={s.id} type="button" onClick={() => setSelected(i)}
                      className={cn('flex aspect-square w-full cursor-pointer items-center justify-center rounded-lg border text-base font-semibold transition-all',
                        s.status === 'benar' ? 'border-th-blue-dark bg-th-blue text-th-blue-darker' : s.status === 'salah' ? 'border-th-rose-dark bg-th-rose text-th-rose-darker' : 'border-line bg-primary text-th-grey')}>
                      {s.nomor}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex h-full flex-col gap-6">
                  <div className="flex items-center justify-between">
                    <div className={cn('flex size-12 items-center justify-center rounded-lg border-[1.2px] text-sm',
                      q.status === 'benar' ? 'border-th-blue-dark bg-th-blue text-th-blue-darker' : q.status === 'salah' ? 'border-th-rose-dark bg-th-rose text-th-rose-darker' : 'border-th-offgrey text-th-grey')}>{q.nomor}</div>
                    <button type="button" onClick={() => setSelected(null)} title="Kembali ke Grid Soal" aria-label="Kembali ke grid soal"
                      className="flex size-12 cursor-pointer items-center justify-center rounded-lg border-[1.2px] border-th-offgrey text-th-grey">
                      <i className="fi fi-rr-angle-left -mb-1 text-sm" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex h-full flex-col gap-12">
                    <div className="flex flex-col gap-4">
                      <p className="text-xs font-medium tracking-wide text-th-grey">{q.tipe} • {q.poin} Poin</p>
                      <h2 className="text-lg leading-relaxed font-medium whitespace-pre-wrap text-ink">{q.pertanyaan}</h2>
                    </div>
                    {q.opsi ? (
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {q.opsi.map((o, i) => {
                          const mine = q.jawabanUserIndex === i;
                          const key = q.kunciIndex === i;
                          let status;
                          if (q.status === 'benar' && mine) status = 'correct';
                          else if (q.status === 'salah') status = mine ? 'wrong' : key ? 'correct' : undefined;
                          return <OptionItem key={i} label={String.fromCharCode(65 + i)} status={status} disabled>{o}</OptionItem>;
                        })}
                      </div>
                    ) : (
                      <AnswerInput value={q.jawabanUser || ''} placeholder="Santri tidak menjawab soal ini" className="h-full min-h-0" readOnly />
                    )}
                  </div>
                </div>
              )}
            </div>
            {backBtn}
          </main>
          <Copyright />
        </div>
      )}

      {phase !== 'done' && (
        <>
          <motion.div className="fixed inset-0 z-40 bg-primary" initial={{ opacity: 1 }} animate={{ opacity: phase === 'exit' ? 0 : 1 }}
            transition={phase === 'exit' ? { delay: 0.35, duration: 0.8, ease: 'easeInOut' } : { duration: 0 }} />
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden select-none">
            <div className="relative flex items-center justify-center">
              <motion.div initial={{ y: '-120vh', x: 0 }} animate={side('left')} transition={sideT} className="flex w-28 justify-center overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span key={tens} initial={{ y: 120, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -120, opacity: 0 }} transition={{ duration: 1, ease: 'backInOut' }}
                    className="flex bg-linear-180 from-th-blue to-th-blue-dark bg-clip-text text-[130px] leading-none font-bold">
                    <span className="text-transparent">{tens}</span>
                  </motion.span>
                </AnimatePresence>
              </motion.div>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: counting ? 1 : 0, scale: counting ? 1 : 0.85 }} transition={{ duration: 0.4, ease: 'easeOut', delay: counting ? 0.15 : 0 }}
                className="pointer-events-none absolute flex w-90 flex-col items-center justify-center gap-4">
                <div className="relative flex items-center justify-center">
                  <div className="size-16 animate-spin rounded-full border-4 border-th-blue/20 border-t-th-blue" />
                  <i className="fi fi-rr-cloud-upload absolute text-xl text-th-blue" aria-hidden="true" />
                </div>
                <AnimatePresence mode="wait">
                  <motion.p key={count} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }} className="text-center text-lg font-medium text-th-grey">
                    {STEP_TEXT[count]}
                  </motion.p>
                </AnimatePresence>
              </motion.div>
              <motion.div initial={{ y: '120vh', x: 0 }} animate={side('right')} transition={sideT} className="flex w-28 justify-center overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span key={ones} initial={{ y: 120, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -120, opacity: 0 }} transition={{ duration: 1, ease: 'backInOut' }}
                    className="flex bg-linear-180 from-th-blue to-th-blue-dark bg-clip-text text-[130px] leading-none font-black">
                    <span className="text-transparent">{ones}</span>
                  </motion.span>
                </AnimatePresence>
              </motion.div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
