import { useCallback, useEffect, useState } from 'react';
import { SearchInput } from '../../components/ui';
import { api } from '../../lib/api';
import { useStore } from '../../store/useStore';

const ACTIONS = [
  { value: '', label: 'Semua aktivitas' }, { value: 'login', label: 'Login' }, { value: 'user_', label: 'Perubahan user' },
  { value: 'role_', label: 'Ganti role aktif' }, { value: 'password', label: 'Password' }, { value: 'exam_', label: 'Ujian' },
  { value: 'question', label: 'Soal' }, { value: 'grade_', label: 'Koreksi nilai' }, { value: 'master_', label: 'Data master' },
];
const TONE = {
  login: 'bg-th-blue/30 text-th-blue-darker', role: 'bg-th-purple/30 text-ink', user: 'bg-th-purple/30 text-ink',
  password: 'bg-th-yellow/40 text-ink', exam: 'bg-th-green/30 text-ink', question: 'bg-th-green/30 text-ink', questions: 'bg-th-green/30 text-ink',
  grade: 'bg-th-rose/25 text-th-rose-darker', master: 'bg-th-offgrey/50 text-ink',
};
const LABEL = {
  login: 'Login', user_create: 'Tambah user', user_update: 'Ubah user', user_delete: 'Hapus user', user_bulk_delete: 'Hapus massal',
  user_bulk_status: 'Status massal', user_role_change: 'Ubah role', role_switch: 'Ganti role aktif', user_unsuspend: 'Aktifkan santri',
  user_import: 'Impor santri', user_require_password_change: 'Wajib ganti password', password_change: 'Ganti password', password_reset: 'Reset password',
  password_reset_request: 'Minta reset', password_reset_dismiss: 'Abaikan reset', exam_create: 'Buat ujian', exam_update: 'Ubah ujian',
  exam_delete: 'Hapus ujian', questions_save: 'Simpan soal', grade_update: 'Koreksi nilai', master_change: 'Data master',
};
const fmt = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

export default function AuditLog() {
  const allowed = useStore((s) => s.userData?.role === 'super_admin');
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ page: 1, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ q: '', action: '', from: '', to: '', page: 1 });

  const load = useCallback(async (f) => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v !== null));
      const r = await api(`/audit/list?${qs}`);
      setRows(r.data?.rows || []);
      setMeta({ page: r.data?.page || 1, total: r.data?.total || 0, total_pages: r.data?.total_pages || 1 });
    } catch (e) { setError(e.message || 'Gagal memuat log aktivitas.'); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    if (!allowed) return undefined;
    const t = setTimeout(() => load(filters), filters.q ? 350 : 0);
    return () => clearTimeout(t);
  }, [filters, load, allowed]);
  const set = (p) => setFilters((f) => ({ ...f, page: 1, ...p }));

  if (!allowed) return <p className="py-8 text-center text-sm text-th-grey">Halaman ini khusus Super Admin.</p>;
  const grid = 'grid grid-cols-[170px_140px_minmax(160px,1fr)_minmax(260px,2fr)] gap-4';
  return (
    <>
      <header className="flex flex-col gap-4">
        <div>
          <h1 className="font-title text-3xl font-bold md:text-4xl">Log Aktivitas</h1>
          <p className="text-sm text-th-grey">Catatan siapa melakukan apa: login admin/guru, perubahan user, ujian, soal, nilai, dan data master.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput placeholder="Cari deskripsi atau nama pelaku..." value={filters.q} onChange={(e) => set({ q: e.target.value })} className="h-10 w-full flex-1" />
          <select aria-label="Jenis aktivitas" value={filters.action} onChange={(e) => set({ action: e.target.value })} className="h-10 w-44 rounded-lg border border-line bg-primary px-3 text-sm text-th-grey outline-none">
            {ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
          <label className="flex items-center gap-1 text-xs text-th-grey">Dari<input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} className="h-10 rounded-lg border border-line bg-primary px-2 text-sm" /></label>
          <label className="flex items-center gap-1 text-xs text-th-grey">s.d.<input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} className="h-10 rounded-lg border border-line bg-primary px-2 text-sm" /></label>
        </div>
      </header>
      {error && <p role="alert" className="rounded-lg bg-th-rose/20 px-3 py-2 text-xs text-th-rose-darker">{error}</p>}
      <section aria-label="Daftar aktivitas" className="overflow-x-auto">
        <div className="min-w-[760px] overflow-hidden rounded-2xl">
          <div className={`${grid} bg-th-offgrey/20 p-4 text-sm text-th-grey`}><span>Waktu</span><span>Aktivitas</span><span>Pelaku</span><span>Keterangan</span></div>
          {loading ? <p className="bg-primary py-8 text-center text-sm text-th-grey">Memuat log...</p>
            : rows.length === 0 ? <p className="bg-primary py-8 text-center text-sm text-th-grey">Belum ada aktivitas yang cocok.</p>
              : rows.map((r) => (
                <div key={r.id} className={`${grid} items-center border-t border-line bg-primary p-4 text-sm`}>
                  <span className="text-xs text-th-grey">{fmt(r.created_at)}</span>
                  <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${TONE[r.action.split('_')[0]] || 'bg-page text-th-grey'}`}>{LABEL[r.action] || r.action}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.actor?.nama || 'Sistem / tamu'}</span>
                    {r.actor && <span className="block truncate text-xs text-th-grey">@{r.actor.username} · {r.ip || '-'}</span>}
                  </span>
                  <span className="text-xs text-ink">{r.description}</span>
                </div>
              ))}
        </div>
      </section>
      <nav aria-label="Halaman log" className="flex items-center justify-between pb-40 text-xs text-th-grey">
        <span>{meta.total} aktivitas</span>
        <div className="flex items-center gap-1">
          <button type="button" disabled={meta.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))} className="cursor-pointer rounded-lg border border-line bg-primary px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40">Sebelumnya</button>
          <span className="px-2">Hal. {meta.page} / {meta.total_pages}</span>
          <button type="button" disabled={meta.page >= meta.total_pages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))} className="cursor-pointer rounded-lg border border-line bg-primary px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40">Berikutnya</button>
        </div>
      </nav>
    </>
  );
}
