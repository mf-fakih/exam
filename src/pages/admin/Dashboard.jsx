import { useEffect, useState } from 'react';
import { useAdminSummary } from '../../components/summaryContext';
import { ExamCard } from '../../components/ExamCard';
import { useNav } from '../../components/Shell';
import { api } from '../../lib/api';
import { greeting, pad2 } from '../../lib/format';
import { useStore } from '../../store/useStore';

const localDate = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export const examFinished = (e) => e.status === 'selesai' || (e.status === 'aktif' && Number(e.detik_menuju_selesai) < 0);

function StatCard({ label, value, hint, icon, onClick }) {
  return (
    <button type="button" onClick={onClick}
      className="group flex h-36 cursor-pointer flex-col justify-between rounded-2xl border border-line bg-primary p-5 text-left transition-colors hover:border-th-blue-dark hover:bg-th-blue/10 focus-visible:outline-2 focus-visible:outline-th-blue-dark">
      <span className="flex w-full items-center justify-between text-sm font-medium text-th-grey">
        {label}<i className={`fi ${icon} text-base text-th-offgrey group-hover:text-th-blue-dark`} aria-hidden="true" />
      </span>
      <span className="flex items-end justify-between gap-2">
        <span className="text-5xl leading-none font-semibold text-ink">{value ?? '–'}</span>
        <span className="flex items-center gap-1 text-xs text-th-grey opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          {hint} <i className="fi fi-rr-arrow-right text-[10px]" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}

const TONES = {
  danger: 'bg-th-rose/25 text-th-rose-darker',
  warning: 'bg-th-yellow/40 text-ink',
  info: 'bg-th-blue/30 text-th-blue-darker',
  neutral: 'bg-page text-th-grey',
};

export default function AdminDashboard() {
  const [now, setNow] = useState(new Date());
  const [exams, setExams] = useState([]);
  const user = useStore((s) => s.userData);
  const summary = useAdminSummary();
  const nav = useNav();
  const superAdmin = user?.role === 'super_admin';

  useEffect(() => { api('/exams/manage').then((r) => setExams(r.data || [])).catch(() => {}); }, []);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);

  const s = summary || {};
  const actions = [
    s.ujian_berlangsung > 0 && { key: 'pantau', tone: 'info', icon: 'fi-rr-screen', count: s.ujian_berlangsung, text: 'ujian sedang berlangsung', action: 'Pantau', to: '/admin/pantau-ujian' },
    s.santri_suspend > 0 && { key: 'suspend', tone: 'danger', icon: 'fi-rr-lock', count: s.santri_suspend, text: 'santri tersuspend dan menunggu diaktifkan', action: 'Tinjau', to: '/admin/daftar-siswa?status=suspended' },
    s.reset_password > 0 && { key: 'reset', tone: 'danger', icon: 'fi-rr-key', count: s.reset_password, text: 'permintaan reset password', action: 'Proses', to: '/admin/user' },
    s.perlu_koreksi > 0 && { key: 'koreksi', tone: 'warning', icon: 'fi-rr-pen-clip', count: s.perlu_koreksi, text: 'jawaban esai/isian perlu dikoreksi', action: 'Koreksi', to: '/admin/daftar-ujian?status=koreksi' },
    s.draft_siap_aktivasi > 0 && { key: 'aktivasi', tone: 'warning', icon: 'fi-rr-calendar-clock', count: s.draft_siap_aktivasi, text: superAdmin ? 'ujian sudah ada soalnya, siap diaktivasi' : 'ujian menunggu aktivasi Super Admin', action: superAdmin ? 'Aktivasi' : 'Lihat', to: '/admin/daftar-ujian?status=draft' },
    s.draft_tanpa_soal > 0 && { key: 'soal', tone: 'neutral', icon: 'fi-rr-document', count: s.draft_tanpa_soal, text: 'ujian belum memiliki soal', action: 'Isi Soal', to: '/admin/daftar-ujian?status=draft' },
  ].filter(Boolean);

  const quick = [
    { label: 'Buat Ujian', icon: 'fi-rr-plus', to: '/admin/daftar-ujian?buat=1' },
    { label: 'Impor Soal', icon: 'fi-rr-file-import', to: '/admin/daftar-ujian?impor=1' },
    { label: 'Tambah Santri', icon: 'fi-rr-user-add', to: '/admin/daftar-siswa?tambah=1', manager: true },
    { label: 'Pantau Ujian', icon: 'fi-rr-screen', to: '/admin/pantau-ujian' },
  ].filter((q) => !q.manager || s.bisa_kelola_akun);

  const today = localDate(now);
  const todays = exams
    .filter((e) => String(e.tanggal).slice(0, 10) === today || (e.status === 'aktif' && !examFinished(e)))
    .map((e) => ({
      ...e,
      mapel: [e.mapel || e.judul, e.tipe, e.kelas && `Kelas ${e.kelas}`].filter(Boolean).join(' · '),
      actionLabel: e.status === 'aktif' && !examFinished(e) ? 'Pantau' : examFinished(e) ? (Number(e.perlu_koreksi) > 0 ? `Koreksi (${e.perlu_koreksi})` : 'Lihat Hasil') : 'Kelola Soal',
    }));
  const onExam = (e) => {
    if (e.status === 'aktif' && !examFinished(e)) return nav(`/admin/pantau-ujian?exam=${e.id}`);
    if (examFinished(e) && Number(e.perlu_koreksi) > 0) return nav(`/admin/daftar-ujian/${e.id}/koreksi`);
    return nav(`/admin/daftar-ujian/${e.id}?tab=${e.status === 'draft' ? 'pertanyaan' : 'jawaban'}`);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <span className="flex flex-col">
          <p className="text-lg font-medium text-th-gray">{now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
          <h1 className="font-title text-3xl font-bold md:text-4xl">{greeting(now)}, {user?.nama?.lengkap || 'Administrator'}</h1>
        </span>
        <span className="text-4xl font-light text-th-grey md:text-5xl" aria-label={`Pukul ${pad2(now.getHours())}.${pad2(now.getMinutes())}`}>
          {pad2(now.getHours())} : {pad2(now.getMinutes())}
        </span>
      </div>

      <div className="flex flex-col gap-11">
        <nav aria-label="Aksi cepat" className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {quick.map((q) => (
            <button key={q.label} type="button" onClick={() => nav(q.to)}
              className="flex h-14 cursor-pointer items-center gap-3 rounded-2xl border border-line bg-primary px-5 text-sm font-medium text-ink transition-colors hover:border-th-blue-dark hover:bg-th-blue/10">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-th-blue/30 text-th-blue-darker"><i className={`fi ${q.icon} text-sm`} aria-hidden="true" /></span>
              {q.label}
            </button>
          ))}
        </nav>

        <section aria-labelledby="judul-tindakan" className="flex flex-col gap-4">
          <h2 id="judul-tindakan" className="text-2xl font-medium">Perlu Tindakan</h2>
          {!summary ? <p className="text-sm text-th-grey">Memuat...</p>
            : actions.length === 0 ? (
              <div className="flex items-center gap-3 rounded-2xl border border-dashed border-line px-5 py-6 text-th-grey">
                <i className="fi fi-rr-check-circle text-xl text-th-green-dark" aria-hidden="true" />Semua beres. Tidak ada yang menunggu tindakan.
              </div>
            ) : (
              <ul className="flex flex-col overflow-hidden rounded-2xl border border-line bg-primary">
                {actions.map((a) => (
                  <li key={a.key} className="border-b border-line last:border-b-0">
                    <button type="button" onClick={() => nav(a.to)} className="flex w-full cursor-pointer items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-page">
                      <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${TONES[a.tone]}`}><i className={`fi ${a.icon}`} aria-hidden="true" /></span>
                      <span className="flex-1 text-sm"><b className="text-base">{a.count}</b> {a.text}</span>
                      <span className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-th-grey">{a.action} <i className="fi fi-rr-arrow-right text-[10px]" aria-hidden="true" /></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section aria-label="Statistik" className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <StatCard label="Total ujian" value={summary?.total_ujian} icon="fi-rr-clipboard" hint="Daftar ujian" onClick={() => nav('/admin/daftar-ujian')} />
          <StatCard label="Sedang berlangsung" value={summary?.ujian_berlangsung} icon="fi-rr-screen" hint="Pantau" onClick={() => nav('/admin/pantau-ujian')} />
          <StatCard label="Perlu koreksi" value={summary?.perlu_koreksi} icon="fi-rr-pen-clip" hint="Koreksi" onClick={() => nav('/admin/daftar-ujian?status=koreksi')} />
          <StatCard label="Pelanggaran hari ini" value={summary?.pelanggaran_hari_ini} icon="fi-rr-shield-exclamation" hint="Pantau" onClick={() => nav('/admin/pantau-ujian')} />
        </section>

        <section className="flex flex-col gap-6">
          <h2 className="text-2xl font-medium">Ujian Hari ini</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {todays.length > 0 ? todays.map((e) => <ExamCard key={e.id} examData={e} cardStyle="card" actionLabel={e.actionLabel} onAction={onExam} />)
              : <div className="col-span-full flex h-48 items-center justify-center rounded-2xl border border-dashed border-line text-xl font-medium text-th-offgrey">Tidak ada ujian hari ini</div>}
          </div>
        </section>
      </div>
    </>
  );
}
