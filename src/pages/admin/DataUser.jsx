import { useEffect, useMemo, useState } from 'react';
import { ImportSantriDialog } from '../../components/ImportSantriDialog';
import { Button, SearchInput } from '../../components/ui';
import { api } from '../../lib/api';
import { DEFAULT_AVATAR, formatDateTime } from '../../lib/format';
import { ROLES, ROLE_DESC, ROLE_LABEL, isManager } from '../../lib/roles';
import { useStore } from '../../store/useStore';

const PER_PAGE = 20;
const ROLE_STYLE = {
  super_admin: { badge: 'bg-th-purple/30 text-ink', card: 'border-th-purple' },
  admin: { badge: 'bg-th-yellow/50 text-ink', card: 'border-th-yellow' },
  guru: { badge: 'bg-th-green/30 text-ink', card: 'border-th-green' },
  santri: { badge: 'bg-th-blue/30 text-th-blue-darker', card: 'border-th-blue' },
};
const PERMISSIONS = [
  { label: 'Mengerjakan ujian sesuai kelas & jadwal', roles: ['santri'] },
  { label: 'Melihat status ujian sendiri setelah ujian selesai', roles: ['santri'] },
  { label: 'Mengubah foto profil & password sendiri', roles: ROLES },
  { label: 'Membuat ujian baru & menyusun soalnya', roles: ['super_admin', 'admin', 'guru'] },
  { label: 'Mengubah, menghapus & mengoreksi ujian miliknya sendiri', roles: ['super_admin', 'admin', 'guru'] },
  { label: 'Mengubah, menghapus & mengoreksi ujian milik guru lain', roles: ['super_admin', 'admin'] },
  { label: 'Melihat daftar santri & catatan pelanggaran', roles: ['super_admin', 'admin', 'guru'] },
  { label: 'Menambah, mengubah, menghapus & mengimpor akun guru dan santri', roles: ['super_admin', 'admin'] },
  { label: 'Reset password & mengaktifkan kembali santri yang disuspend', roles: ['super_admin', 'admin'] },
  { label: 'Mengelola data master (mapel, kelas, tahun ajaran, semester)', roles: ['super_admin', 'admin'] },
  { label: 'Mengaktifkan ujian & mengatur jadwal', roles: ['super_admin'] },
  { label: 'Mengelola akun Admin & Super Admin, memberi role Admin/Super Admin', roles: ['super_admin'] },
  { label: 'Melihat log aktivitas', roles: ['super_admin'] },
];
const EMPTY = { id: null, nama_lengkap: '', nama_panggilan: '', email: '', username: '', password: '', roles: ['santri'], primary_role: 'santri', status: 'active', nis: '', nisn: '', class_id: '', nip: '', subject_ids: [] };
const inputCls = 'h-10 w-full rounded-lg border border-line bg-primary px-3 text-xs outline-none focus:border-th-grey disabled:opacity-60';
const sortRoles = (list) => ROLES.filter((r) => list.includes(r));
const randomPassword = () => Array.from(crypto.getRandomValues(new Uint32Array(8)), (n) => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 55]).join('');
const avatarFallback = (e) => { e.currentTarget.onerror = null; e.currentTarget.src = DEFAULT_AVATAR; };

function RoleBadge({ role, primary }) {
  return <span title={primary ? 'Role utama (dipakai saat login)' : undefined} className={`inline-flex w-fit items-center rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${ROLE_STYLE[role]?.badge || 'bg-page text-th-grey'} ${primary ? 'ring-1 ring-ink/30' : ''}`}>{ROLE_LABEL[role] || role}</span>;
}
function StatusBadge({ status, online }) {
  if (status === 'suspended') return <span className="inline-flex w-fit items-center rounded-full bg-th-rose/20 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-th-rose-darker">Suspended</span>;
  if (status === 'in_progress') return <span className="inline-flex w-fit items-center rounded-full bg-th-yellow/40 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink">Sedang ujian</span>;
  return <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-th-green/25 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink"><span className={`size-1.5 rounded-full ${online ? 'bg-th-green-dark' : 'bg-th-offgrey'}`} aria-hidden="true" />{online ? 'Online' : 'Aktif'}</span>;
}
function Dialog({ title, onClose, children, wide = false }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[90vh] w-full ${wide ? 'max-w-2xl' : 'max-w-md'} flex-col gap-3 overflow-y-auto rounded-2xl border border-line bg-primary p-5 animate-fade-in`}>
        <h2 className="text-lg font-bold">{title}</h2>{children}
      </section>
    </div>
  );
}
function Confirm({ title, message, confirmLabel, onCancel, onConfirm }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <section role="alertdialog" aria-modal="true" aria-label={title} className="w-full max-w-md overflow-hidden rounded-2xl bg-primary shadow-2xl animate-fade-in">
        <div className="space-y-2 px-6 py-5">
          <h2 className="text-lg font-semibold">{title}</h2>
          <div className="flex gap-3 rounded-xl border border-th-rose p-3 text-xs text-th-grey">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-th-rose/20 text-th-rose-darker"><i className="fi fi-rr-triangle-warning" aria-hidden="true" /></span><p>{message}</p>
          </div>
        </div>
        <div className="flex justify-end gap-3 border-t border-line px-6 py-4">
          <Button onClick={onCancel} className="border border-line bg-primary text-th-grey hover:bg-page">Batal</Button>
          <Button onClick={onConfirm} className="bg-th-rose text-th-rose-darker hover:opacity-80">{confirmLabel}</Button>
        </div>
      </section>
    </div>
  );
}

function UserForm({ value, onChange, master, superAdmin, isSelf, saving, error, onCancel, onSubmit }) {
  const editing = !!value.id;
  const set = (p) => onChange({ ...value, ...p });
  const grantable = superAdmin ? ROLES : ['guru', 'santri'];
  const lockedOwn = editing && isSelf ? (value.originalRoles || '').split(',').filter((r) => isManager(r)) : [];
  const toggleRole = (r) => {
    if (lockedOwn.includes(r)) return;
    const next = value.roles.includes(r) ? value.roles.filter((x) => x !== r) : sortRoles([...value.roles, r]);
    if (next.length) set({ roles: next, primary_role: next.includes(value.primary_role) ? value.primary_role : next[0] });
  };
  return (
    <Dialog title={editing ? 'Edit User' : 'Tambah User'} onClose={onCancel} wide>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-semibold text-th-grey">Role (boleh lebih dari satu)</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ROLES.map((r) => {
              const on = value.roles.includes(r);
              const enabled = grantable.includes(r) && !lockedOwn.includes(r);
              return (
                <button key={r} type="button" role="checkbox" aria-checked={on} disabled={!enabled} onClick={() => toggleRole(r)}
                  className={`relative cursor-pointer rounded-xl border p-3 text-left transition-all disabled:cursor-not-allowed disabled:opacity-40 ${on ? `${ROLE_STYLE[r].card} border-2 bg-page` : 'border-line hover:bg-page'}`}>
                  <span aria-hidden="true" className={`absolute top-2 right-2 flex size-4 items-center justify-center rounded border text-[9px] ${on ? 'border-ink bg-ink text-primary' : 'border-line'}`}>{on && <i className="fi fi-rr-check" />}</span>
                  <p className="pr-5 text-sm font-semibold">{ROLE_LABEL[r]}</p><p className="text-[11px] leading-tight text-th-grey">{ROLE_DESC[r]}</p>
                </button>
              );
            })}
          </div>
          {value.roles.length > 1 && (
            <label className="flex flex-wrap items-center gap-2 text-xs text-th-grey">Role utama (dipakai saat login):
              <select aria-label="Role utama" value={value.primary_role} onChange={(e) => set({ primary_role: e.target.value })} className="h-8 rounded-lg border border-line bg-primary px-2 text-xs text-ink outline-none">{sortRoles(value.roles).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
              <span>User bisa berganti role kapan saja dari menu profil.</span>
            </label>
          )}
          {lockedOwn.length > 0 && <p className="text-[11px] text-th-grey">Anda bisa menambah role lain ke akun sendiri. Role {lockedOwn.map((r) => ROLE_LABEL[r]).join(' & ')} milik Anda tetap terkunci agar tidak tercabut.</p>}
          {!superAdmin && <p className="text-[11px] text-th-grey">Admin hanya dapat memberikan role Guru dan Santri.</p>}
        </fieldset>
        <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <legend className="mb-2 text-xs font-semibold text-th-grey">Data akun</legend>
          <input type="text" aria-label="Nama lengkap" placeholder="Nama lengkap" required maxLength={120} value={value.nama_lengkap} onChange={(e) => set({ nama_lengkap: e.target.value })} className={inputCls} />
          <input type="text" aria-label="Nama panggilan" placeholder="Nama panggilan (opsional)" maxLength={60} value={value.nama_panggilan} onChange={(e) => set({ nama_panggilan: e.target.value })} className={inputCls} />
          <input type="email" aria-label="Email" placeholder="Email" required={!value.roles.includes('santri')} maxLength={150} value={value.email} onChange={(e) => set({ email: e.target.value })} className={inputCls} />
          {editing ? <input type="text" aria-label="Username" value={value.username} disabled className={inputCls} />
            : <input type="text" aria-label="Username" placeholder="Username (kosong = otomatis)" maxLength={60} pattern="[a-zA-Z0-9._@-]*" value={value.username} onChange={(e) => set({ username: e.target.value })} className={inputCls} />}
          <div className="flex gap-2 sm:col-span-2">
            <input type="text" aria-label="Password" placeholder={editing ? 'Password baru (kosong = tidak diubah)' : 'Password (kosong = otomatis)'} maxLength={200} value={value.password} onChange={(e) => set({ password: e.target.value })} className={inputCls} autoComplete="new-password" />
            <button type="button" onClick={() => set({ password: randomPassword() })} className="shrink-0 cursor-pointer rounded-lg border border-line px-3 text-xs text-th-grey hover:bg-page">Buat acak</button>
          </div>
          {!editing && !value.password && <p className="text-[11px] text-th-grey sm:col-span-2">Password otomatis: santri memakai password default santri (bisa diganti sendiri), lainnya memakai password default staf dan wajib diganti saat login pertama.</p>}
          {editing && (
            <select aria-label="Status" value={value.status} disabled={isSelf} onChange={(e) => set({ status: e.target.value })} className={`${inputCls} sm:col-span-2`}>
              <option value="active">Aktif</option><option value="suspended">Suspended</option>
            </select>
          )}
        </fieldset>
        {value.roles.includes('santri') && (
          <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <legend className="mb-2 text-xs font-semibold text-th-grey">Data santri</legend>
            <input type="text" aria-label="NIS" placeholder="NIS" maxLength={30} value={value.nis} onChange={(e) => set({ nis: e.target.value })} className={inputCls} />
            <input type="text" aria-label="NISN" placeholder="NISN (opsional)" maxLength={30} value={value.nisn} onChange={(e) => set({ nisn: e.target.value })} className={inputCls} />
            <select aria-label="Kelas" value={value.class_id} onChange={(e) => set({ class_id: e.target.value })} className={inputCls}><option value="">Tanpa kelas</option>{master.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </fieldset>
        )}
        {value.roles.includes('guru') && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-xs font-semibold text-th-grey">Data guru</legend>
            <input type="text" aria-label="NIP" placeholder="NIP (opsional)" maxLength={40} value={value.nip} onChange={(e) => set({ nip: e.target.value })} className={inputCls} />
            <p className="text-[11px] text-th-grey">Mata pelajaran yang diampu</p>
            <div className="flex flex-wrap gap-1.5">
              {master.subjects.length === 0 && <span className="text-xs text-th-grey">Belum ada mapel. Tambahkan di menu Data Master.</span>}
              {master.subjects.map((s) => {
                const on = value.subject_ids.includes(Number(s.id));
                return <button key={s.id} type="button" onClick={() => set({ subject_ids: on ? value.subject_ids.filter((x) => x !== Number(s.id)) : [...value.subject_ids, Number(s.id)] })} className={`cursor-pointer rounded-full border px-3 py-1 text-xs transition-all ${on ? 'border-th-green-dark bg-th-green/30 text-ink' : 'border-line text-th-grey hover:bg-page'}`}>{s.name}</button>;
              })}
            </div>
          </fieldset>
        )}
        {error && <p role="alert" className="rounded-lg bg-th-rose/20 px-3 py-2 text-xs text-th-rose-darker">{error}</p>}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="cursor-pointer rounded-lg border border-line px-4 py-2 text-xs">Batal</button>
          <Button type="submit" disabled={saving} className="rounded-lg bg-th-grey px-4 py-2 text-xs text-primary">{saving ? 'Menyimpan...' : 'Simpan'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function PermissionTable() {
  return (
    <section aria-label="Hak akses per role" className="overflow-x-auto rounded-2xl border border-line bg-primary">
      <table className="w-full min-w-[640px] text-sm">
        <thead><tr className="bg-th-offgrey/20 text-left text-xs text-th-grey"><th className="p-3 font-medium">Hak akses</th>{ROLES.map((r) => <th key={r} className="w-24 p-3 text-center font-medium">{ROLE_LABEL[r]}</th>)}</tr></thead>
        <tbody>{PERMISSIONS.map((p) => (
          <tr key={p.label} className="border-t border-line"><td className="p-3">{p.label}</td>
            {ROLES.map((r) => <td key={r} className="p-3 text-center">{p.roles.includes(r) ? <i className="fi fi-rr-check text-th-green-dark" aria-label="Boleh" /> : <span className="text-th-offgrey" aria-label="Tidak">—</span>}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

export default function DataUser() {
  const me = useStore((s) => s.userData);
  const checkAuth = useStore((s) => s.checkAuth);
  const superAdmin = me?.role === 'super_admin';
  const manager = isManager(me?.role);
  const [users, setUsers] = useState([]);
  const [master, setMaster] = useState({ classes: [], subjects: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [classFilter, setClassFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [showPerms, setShowPerms] = useState(false);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPw, setResetPw] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [picked, setPicked] = useState([]);
  const [importing, setImporting] = useState(false);

  const load = async () => {
    try { const r = await api('/users/manage'); setUsers(r.data || []); } catch (e) { setError(e.message || 'Gagal memuat data user.'); } finally { setLoading(false); }
  };
  useEffect(() => {
    load();
    api('/academic/master').then((r) => setMaster({ classes: r.data?.classes || [], subjects: r.data?.subjects || [] })).catch(() => {});
  }, []);

  const counts = useMemo(() => {
    const c = { all: users.length, super_admin: 0, admin: 0, guru: 0, santri: 0, online: 0, suspended: 0 };
    users.forEach((u) => { (u.roles || [u.role]).forEach((r) => { c[r] = (c[r] || 0) + 1; }); if (u.is_online) c.online += 1; if (u.status === 'suspended') c.suspended += 1; });
    return c;
  }, [users]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => (!q || [u.nama_lengkap, u.username, u.email, u.nis, u.nip, u.kelas].some((v) => String(v || '').toLowerCase().includes(q)))
      && (roleFilter === 'all' || (u.roles || [u.role]).includes(roleFilter))
      && (statusFilter === 'all' || (statusFilter === 'online' ? u.is_online : statusFilter === 'suspended' ? u.status === 'suspended' : u.status !== 'suspended'))
      && (classFilter === 'all' || String(u.class_id) === String(classFilter)));
  }, [users, search, roleFilter, statusFilter, classFilter]);
  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const curPage = Math.min(page, pages);
  const pageRows = filtered.slice((curPage - 1) * PER_PAGE, curPage * PER_PAGE);
  const subjectName = (id) => master.subjects.find((s) => Number(s.id) === Number(id))?.name;
  const canEdit = (u) => !!u.can_manage || u.id === me?.id;
  const selectable = (u) => manager && !!u.can_manage && u.id !== me?.id;
  const withReset = (fn) => (v) => { fn(v); setPage(1); setPicked([]); };
  const flash = (m) => { setNotice(m); setTimeout(() => setNotice((n) => (n === m ? '' : n)), 8000); };
  const pageIds = pageRows.filter(selectable).map((u) => u.id);
  const allPicked = pageIds.length > 0 && pageIds.every((id) => picked.includes(id));
  const resetRequests = users.filter((u) => u.reset_requested_at);

  const openNew = () => {
    setFormError('');
    const role = roleFilter !== 'all' && (superAdmin || ['guru', 'santri'].includes(roleFilter)) ? roleFilter : 'santri';
    setForm({ ...EMPTY, roles: [role], primary_role: role });
  };
  const openEdit = (u) => {
    setFormError('');
    const roles = sortRoles(u.roles || [u.role]);
    setForm({ ...EMPTY, id: u.id, nama_lengkap: u.nama_lengkap || '', nama_panggilan: u.nama_panggilan || '', email: u.email || '', username: u.username || '', roles, primary_role: u.role, originalRoles: roles.join(','), originalPrimary: u.role, status: u.status === 'suspended' ? 'suspended' : 'active', nis: u.nis || '', nisn: u.nisn || '', class_id: u.class_id ?? '', nip: u.nip || '', subject_ids: (u.subject_ids || []).map(Number) });
  };
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    const f = form;
    const profile = { ...(f.roles.includes('santri') ? { nis: f.nis, nisn: f.nisn, class_id: f.class_id || null } : {}), ...(f.roles.includes('guru') ? { nip: f.nip, subject_ids: f.subject_ids } : {}) };
    const rolesChanged = sortRoles(f.roles).join(',') !== f.originalRoles || f.primary_role !== f.originalPrimary;
    try {
      if (f.id) {
        await api('/users/manage', { method: 'PUT', body: { id: f.id, nama_lengkap: f.nama_lengkap, nama_panggilan: f.nama_panggilan, email: f.email, ...(f.id === me?.id ? {} : { status: f.status }), ...(rolesChanged ? { roles: f.roles, primary_role: f.primary_role } : {}), ...(f.password ? { password: f.password } : {}), ...profile } });
        flash(`Data ${f.nama_lengkap} diperbarui.${f.password ? ` Password baru: ${f.password}` : ''}${f.id === me?.id && rolesChanged ? ' Ganti role aktif lewat menu profil (klik nama di kiri atas).' : ''}`);
        if (f.id === me?.id) await checkAuth();
      } else {
        const r = await api('/users/manage', { method: 'POST', body: { roles: f.roles, primary_role: f.primary_role, nama_lengkap: f.nama_lengkap, nama_panggilan: f.nama_panggilan, email: f.email, username: f.username, password: f.password, ...profile } });
        flash(`${sortRoles(f.roles).map((x) => ROLE_LABEL[x]).join(' + ')} ${f.nama_lengkap} ditambahkan (username: ${r.data.username}).${f.password ? ` Password: ${f.password}` : ''}`);
      }
      setForm(null);
      await load();
    } catch (err) {
      setFormError(err.message || 'Gagal menyimpan user.');
    } finally { setSaving(false); }
  };
  const toggleStatus = async (u) => {
    setError('');
    try {
      if (u.status === 'suspended' && (u.roles || []).includes('santri')) await api('/users/manage', { method: 'PUT', body: { id: u.id, action: 'unsuspend_student' } });
      else await api('/users/manage', { method: 'PUT', body: { id: u.id, status: u.status === 'suspended' ? 'active' : 'suspended' } });
      await load();
    } catch (e) { setError(e.message || 'Gagal mengubah status.'); }
  };
  const doReset = async (e) => {
    e.preventDefault();
    if (!resetTarget || !resetPw) return;
    setSaving(true);
    try {
      await api('/users/manage', { method: 'PUT', body: { id: resetTarget.id, password: resetPw } });
      flash(`Password ${resetTarget.nama_lengkap} direset menjadi: ${resetPw}`);
      setResetTarget(null);
      await load();
    } catch (err) { setError(err.message || 'Gagal mereset password.'); } finally { setSaving(false); }
  };
  const runConfirm = async () => {
    const c = confirm;
    setConfirm(null);
    setError('');
    try {
      if (c.type === 'delete') { await api(`/users/manage?id=${c.user.id}`, { method: 'DELETE' }); flash(`${c.user.nama_lengkap} dihapus.`); }
      if (c.type === 'bulk-delete') { await api('/users/manage', { method: 'DELETE', body: { ids: picked } }); flash(`${picked.length} user dihapus.`); setPicked([]); }
      if (c.type === 'bulk-password') { await api('/users/manage', { method: 'PUT', body: { action: 'require_password_change', ids: picked } }); flash(`${picked.length} user wajib ganti password saat login berikutnya.`); setPicked([]); }
      if (c.type === 'bulk-status') { await api('/users/manage', { method: 'PUT', body: { action: 'bulk_status', status: c.status, ids: picked } }); flash(`${picked.length} user ${c.status === 'suspended' ? 'disuspend' : 'diaktifkan'}.`); setPicked([]); }
      await load();
    } catch (e) { setError(e.message || 'Aksi gagal.'); }
  };

  if (!manager) return <p className="py-8 text-center text-sm text-th-grey">Halaman ini khusus Super Admin dan Admin.</p>;
  const grid = `${manager ? '20px ' : ''}minmax(230px,2fr) 150px minmax(150px,1.4fr) 110px 120px 140px`;
  const cards = [{ key: 'all', label: 'Semua User', desc: `${counts.online} online · ${counts.suspended} suspended`, card: 'border-th-grey' }, ...ROLES.map((r) => ({ key: r, label: ROLE_LABEL[r], desc: ROLE_DESC[r], card: ROLE_STYLE[r].card }))];
  const filterSel = 'h-10 w-40 shrink-0 rounded-lg border border-line bg-primary px-3 text-sm text-th-grey outline-none focus:border-th-grey';

  return (
    <>
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="shrink-0 font-title text-3xl font-bold md:text-4xl">User &amp; Role</h1>
            <p className="text-sm text-th-grey">Kelola akun, role, dan hak akses. Satu orang bisa memiliki beberapa role.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setShowPerms((v) => !v)} className="h-10 rounded-lg border border-line bg-primary px-4 text-sm text-th-grey hover:bg-page"><i className="fi fi-rr-lock mr-2" aria-hidden="true" />{showPerms ? 'Tutup Hak Akses' : 'Hak Akses Role'}</Button>
            <Button onClick={() => setImporting(true)} className="h-10 rounded-lg border border-line bg-primary px-4 text-sm text-th-grey hover:bg-page"><i className="fi fi-rr-file-import mr-2" aria-hidden="true" />Import Santri</Button>
            <Button onClick={openNew} className="h-10 shrink-0 rounded-lg bg-th-grey px-4 text-sm text-primary">+ Tambah User</Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {cards.map((c) => (
            <button key={c.key} type="button" onClick={() => withReset(setRoleFilter)(c.key)} aria-pressed={roleFilter === c.key} className={`cursor-pointer rounded-2xl border bg-primary p-4 text-left transition-all hover:shadow-sm ${roleFilter === c.key ? `${c.card} border-2` : 'border-line'}`}>
              <p className="text-xs text-th-grey">{c.label}</p><p className="text-2xl font-bold">{counts[c.key] ?? 0}</p><p className="truncate text-[11px] text-th-grey">{c.desc}</p>
            </button>
          ))}
        </div>
        {showPerms && <PermissionTable />}
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
          <SearchInput placeholder="Cari nama, username, email, NIS, NIP, kelas..." value={search} onChange={(e) => withReset(setSearch)(e.target.value)} className="h-10 w-full flex-1" />
          <select aria-label="Filter status" value={statusFilter} onChange={(e) => withReset(setStatusFilter)(e.target.value)} className={filterSel}>
            <option value="all">Semua Status</option><option value="active">Aktif</option><option value="online">Sedang online</option><option value="suspended">Suspended</option>
          </select>
          {(roleFilter === 'santri' || roleFilter === 'all') && (
            <select aria-label="Filter kelas" value={classFilter} onChange={(e) => withReset(setClassFilter)(e.target.value)} className={filterSel}><option value="all">Semua Kelas</option>{master.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          )}
        </div>
      </header>
      {error && <p role="alert" className="rounded-lg bg-th-rose/20 px-3 py-2 text-xs text-th-rose-darker">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-th-green/25 px-3 py-2 text-xs text-ink">{notice}</p>}
      {resetRequests.length > 0 && (
        <section aria-label="Permintaan reset password" className="flex flex-col gap-2 rounded-2xl border border-th-yellow bg-th-yellow/20 p-4">
          <p className="text-sm font-semibold"><i className="fi fi-rr-key mr-2" aria-hidden="true" />{resetRequests.length} permintaan reset password</p>
          {resetRequests.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-primary px-3 py-2 text-sm">
              <span className="font-medium">{u.nama_lengkap}</span>
              <span className="text-xs text-th-grey">@{u.username}{u.kelas ? ` · Kelas ${u.kelas}` : ''} · diminta {formatDateTime(u.reset_requested_at)}</span>
              <span className="flex-1" />
              {canEdit(u) && <button type="button" onClick={() => { setResetTarget(u); setResetPw(randomPassword()); }} className="cursor-pointer rounded-lg bg-th-grey px-3 py-1.5 text-xs text-primary">Reset password</button>}
              {canEdit(u) && <button type="button" onClick={async () => { try { await api('/users/manage', { method: 'PUT', body: { id: u.id, action: 'dismiss_reset_request' } }); load(); } catch (e) { setError(e.message); } }} className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-xs text-th-grey hover:bg-page">Abaikan</button>}
            </div>
          ))}
        </section>
      )}
      {picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-primary px-4 py-2 text-sm">
          <span className="font-medium">{picked.length} user dipilih</span><span className="flex-1" />
          <button type="button" onClick={() => setConfirm({ type: 'bulk-status', status: 'active', title: 'Aktifkan user?', message: `${picked.length} user akan diaktifkan.`, label: 'Ya, Aktifkan' })} className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-page">Aktifkan</button>
          <button type="button" onClick={() => setConfirm({ type: 'bulk-status', status: 'suspended', title: 'Suspend user?', message: `${picked.length} user tidak akan bisa login sampai diaktifkan kembali.`, label: 'Ya, Suspend' })} className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-page">Suspend</button>
          <button type="button" onClick={() => setConfirm({ type: 'bulk-password', title: 'Wajibkan ganti password?', message: `${picked.length} user harus membuat password baru saat login berikutnya.`, label: 'Ya, Wajibkan' })} className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-page">Wajib ganti password</button>
          <button type="button" onClick={() => setConfirm({ type: 'bulk-delete', title: 'Hapus user?', message: `${picked.length} user akan dihapus dan tidak bisa dikembalikan.`, label: 'Ya, Hapus' })} className="cursor-pointer rounded-lg border border-th-rose px-3 py-1.5 text-xs text-th-rose-darker hover:bg-page">Hapus</button>
          <button type="button" onClick={() => setPicked([])} className="cursor-pointer px-2 text-xs text-th-grey">Batal</button>
        </div>
      )}
      <section aria-label="Daftar user" className="w-full min-w-0 overflow-x-auto">
        <div className="min-w-[900px]">
          <div className="grid items-center gap-4 rounded-t-2xl bg-th-offgrey/20 p-4 text-sm text-th-grey" style={{ gridTemplateColumns: grid }}>
            <input type="checkbox" aria-label="Pilih semua di halaman ini" checked={allPicked} onChange={() => setPicked(allPicked ? picked.filter((id) => !pageIds.includes(id)) : [...new Set([...picked, ...pageIds])])} />
            <span>Nama &amp; email</span><span>Role</span><span>Detail</span><span>Status</span><span>Login terakhir</span><span className="text-right">Aksi</span>
          </div>
          {loading ? <p className="rounded-b-2xl bg-primary py-8 text-center text-sm text-th-grey">Memuat data user...</p>
            : pageRows.length ? pageRows.map((u, i) => {
              const roles = sortRoles(u.roles || [u.role]);
              const detail = [
                roles.includes('santri') && [u.kelas ? `Kelas ${u.kelas}` : 'Tanpa kelas', u.nis && `NIS ${u.nis}`].filter(Boolean).join(' · '),
                roles.includes('guru') && [u.nip && `NIP ${u.nip}`, (u.subject_ids || []).map(subjectName).filter(Boolean).join(', ') || 'Belum ada mapel'].filter(Boolean).join(' · '),
                !roles.includes('santri') && !roles.includes('guru') && (roles.includes('super_admin') ? 'Akses penuh' : 'Pengelola guru & santri'),
              ].filter(Boolean).join(' | ');
              return (
                <div key={u.id} className={`grid items-center gap-4 border-t border-line bg-primary p-4 text-sm ${i === pageRows.length - 1 ? 'rounded-b-2xl' : ''}`} style={{ gridTemplateColumns: grid }}>
                  <input type="checkbox" aria-label={`Pilih ${u.nama_lengkap}`} disabled={!selectable(u)} checked={picked.includes(u.id)} onChange={() => setPicked(picked.includes(u.id) ? picked.filter((x) => x !== u.id) : [...picked, u.id])} />
                  <div className="flex min-w-0 items-center gap-3">
                    <img src={u.avatar || DEFAULT_AVATAR} alt="" onError={avatarFallback} className="size-9 shrink-0 rounded-lg object-cover" />
                    <div className="min-w-0">
                      <p className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-medium">{u.nama_lengkap || '-'}</span>
                        {u.id === me?.id && <span className="text-xs text-th-grey">(Anda)</span>}
                        {u.reset_requested_at && <span title="Meminta reset password" className="shrink-0 rounded-full bg-th-rose/25 px-1.5 text-[10px] text-th-rose-darker">minta reset</span>}
                        {u.must_change_password && <span title="Wajib ganti password saat login" className="shrink-0 rounded-full bg-th-yellow/50 px-1.5 text-[10px] text-ink">pw sementara</span>}
                      </p>
                      <p className="truncate text-xs text-th-grey" title={u.email || ''}>@{u.username}{u.email ? ` · ${u.email}` : ''}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">{roles.map((r) => <RoleBadge key={r} role={r} primary={roles.length > 1 && r === u.role} />)}</div>
                  <span className="truncate text-xs text-th-grey" title={detail}>{detail}</span>
                  <StatusBadge status={u.status} online={u.is_online} />
                  <span className="text-xs text-th-grey">{formatDateTime(u.last_login_at)}</span>
                  <div className="flex items-center justify-end gap-1">
                    {canEdit(u) ? (
                      <>
                        <button type="button" aria-label={`Edit ${u.nama_lengkap}`} title="Edit" onClick={() => openEdit(u)} className="cursor-pointer rounded-lg border border-line p-2 text-th-grey hover:bg-page"><i className="fi fi-rr-edit" aria-hidden="true" /></button>
                        <button type="button" aria-label={`Reset password ${u.nama_lengkap}`} title="Reset password" onClick={() => { setResetTarget(u); setResetPw(randomPassword()); }} className="cursor-pointer rounded-lg border border-line p-2 text-th-grey hover:bg-page"><i className="fi fi-rr-key" aria-hidden="true" /></button>
                        {u.id !== me?.id && <button type="button" aria-label={u.status === 'suspended' ? `Aktifkan ${u.nama_lengkap}` : `Suspend ${u.nama_lengkap}`} title={u.status === 'suspended' ? 'Aktifkan' : 'Suspend'} onClick={() => toggleStatus(u)} className="cursor-pointer rounded-lg border border-line p-2 text-th-grey hover:bg-page"><i className={`fi ${u.status === 'suspended' ? 'fi-rr-check-circle' : 'fi-rr-ban'}`} aria-hidden="true" /></button>}
                        {u.id !== me?.id && <button type="button" aria-label={`Hapus ${u.nama_lengkap}`} title="Hapus" onClick={() => setConfirm({ type: 'delete', user: u, title: 'Hapus user?', message: `${u.nama_lengkap} beserta data terkait tidak bisa dikembalikan.`, label: 'Ya, Hapus' })} className="cursor-pointer rounded-lg border border-line p-2 text-th-rose-darker hover:bg-page"><i className="fi fi-rr-trash" aria-hidden="true" /></button>}
                      </>
                    ) : <span className="text-xs text-th-grey">-</span>}
                  </div>
                </div>
              );
            }) : <p className="rounded-b-2xl bg-primary py-8 text-center text-sm text-th-grey">Tidak ada user yang cocok dengan filter.</p>}
        </div>
      </section>
      <nav aria-label="Halaman" className="flex flex-wrap items-center justify-between gap-2 pb-40 text-xs text-th-grey">
        <span>{filtered.length === 0 ? '0 user' : `${(curPage - 1) * PER_PAGE + 1}–${Math.min(curPage * PER_PAGE, filtered.length)} dari ${filtered.length} user`}</span>
        <div className="flex items-center gap-1">
          <button type="button" disabled={curPage <= 1} onClick={() => setPage(curPage - 1)} className="cursor-pointer rounded-lg border border-line bg-primary px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40">Sebelumnya</button>
          <span className="px-2">Hal. {curPage} / {pages}</span>
          <button type="button" disabled={curPage >= pages} onClick={() => setPage(curPage + 1)} className="cursor-pointer rounded-lg border border-line bg-primary px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40">Berikutnya</button>
        </div>
      </nav>
      {form && <UserForm value={form} onChange={setForm} master={master} superAdmin={superAdmin} isSelf={form.id === me?.id} saving={saving} error={formError} onCancel={() => setForm(null)} onSubmit={submit} />}
      {resetTarget && (
        <Dialog title={`Reset password ${resetTarget.nama_lengkap}`} onClose={() => setResetTarget(null)}>
          <form onSubmit={doReset} className="flex flex-col gap-3">
            <p className="text-xs text-th-grey">Berikan password ini kepada user. Guru/admin akan diminta membuat password baru saat login; santri bisa menggantinya sendiri lewat menu profil.</p>
            <div className="flex gap-2">
              <input type="text" aria-label="Password baru" required minLength={3} maxLength={200} value={resetPw} onChange={(e) => setResetPw(e.target.value)} className={inputCls} />
              <button type="button" onClick={() => setResetPw(randomPassword())} className="shrink-0 cursor-pointer rounded-lg border border-line px-3 text-xs text-th-grey hover:bg-page">Acak lagi</button>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResetTarget(null)} className="cursor-pointer rounded-lg border border-line px-4 py-2 text-xs">Batal</button>
              <Button type="submit" disabled={saving} className="rounded-lg bg-th-grey px-4 py-2 text-xs text-primary">{saving ? 'Menyimpan...' : 'Reset Password'}</Button>
            </div>
          </form>
        </Dialog>
      )}
      {importing && <ImportSantriDialog classes={master.classes} onClose={() => setImporting(false)} onImported={(m) => { flash(m); load(); }} />}
      {confirm && <Confirm title={confirm.title} message={confirm.message} confirmLabel={confirm.label} onCancel={() => setConfirm(null)} onConfirm={runConfirm} />}
    </>
  );
}
