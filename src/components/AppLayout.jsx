import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { api } from '../lib/api';
import { cn } from '../lib/cn';
import { APP_NAME } from '../lib/format';
import { ROLE_LABEL, homeFor } from '../lib/roles';
import { useStore } from '../store/useStore';
import { useDismiss, useNav } from './Shell';
import { SummaryContext } from './summaryContext';
import { Copyright, Modal } from './ui';

const EDIT_ICON = "data:image/svg+xml,%3csvg width='19' height='19' viewBox='0 0 19 19' fill='none' xmlns='http://www.w3.org/2000/svg'%3e%3cpath d='M16.66 4.92c-.02-.12-.21-1.18-.98-1.95-.77-.76-1.83-.94-1.95-.96a.67.67 0 0 0-.46.09c-.08.05-1.97 1.23-5.8 5.04-4.05 4.02-5.11 5.62-5.15 5.69a.66.66 0 0 0-.1.31l-.22 2.71a.67.67 0 0 0 .72.72l2.73-.21a.66.66 0 0 0 .31-.1c.07-.04 1.68-1.1 5.72-5.11 3.84-3.81 5.03-5.69 5.08-5.77a.67.67 0 0 0 .1-.46Z' fill='%23A0CBDF' stroke='white' stroke-width='1.4'/%3e%3c/svg%3e";

export const studentLinks = [
  { title: 'Dashboard', icon: 'fi-rr-house-blank', activeIcon: 'fi-sr-house-blank', to: '/', end: true },
  { title: 'Semua Ujian', icon: 'fi-rr-clipboard', activeIcon: 'fi-sr-clipboard', to: '/semua-ujian' },
];

const adminLinks = [
  { title: 'Dashboard', icon: 'fi-rr-house-blank', activeIcon: 'fi-sr-house-blank', to: '/admin', end: true },
  { title: 'Daftar Ujian', icon: 'fi-rr-clipboard', activeIcon: 'fi-sr-clipboard', to: '/admin/daftar-ujian', badgeKey: 'ujian' },
  { title: 'Pantau Ujian', icon: 'fi-rr-screen', activeIcon: 'fi-sr-screen', to: '/admin/pantau-ujian', badgeKey: 'pantau' },
  { title: 'Daftar Nilai', icon: 'fi-rr-assept-document', activeIcon: 'fi-sr-assept-document', to: '/admin/daftar-nilai' },
  { title: 'Santri & Guru', icon: 'fi-rr-user', activeIcon: 'fi-sr-user', to: '/admin/daftar-siswa', badgeKey: 'santri' },
  { title: 'Akun & Role', icon: 'fi-rr-users', activeIcon: 'fi-sr-users', to: '/admin/user', roles: ['super_admin', 'admin'], badgeKey: 'akun' },
  { title: 'Data Master', icon: 'fi-rr-database', activeIcon: 'fi-sr-database', to: '/admin/data-master', roles: ['super_admin', 'admin'] },
  { title: 'Log Aktivitas', icon: 'fi-rr-time-past', activeIcon: 'fi-sr-time-past', to: '/admin/log-aktivitas', roles: ['super_admin'] },
];

function badgeFor(key, s) {
  if (!s) return null;
  const map = {
    ujian: { value: s.perlu_koreksi, label: 'jawaban perlu dikoreksi' },
    pantau: { value: s.ujian_berlangsung, label: 'ujian sedang berlangsung', tone: 'info' },
    santri: { value: s.santri_suspend, label: 'santri tersuspend' },
    akun: { value: s.reset_password, label: 'permintaan reset password' },
  };
  const b = map[key];
  return b && b.value > 0 ? b : null;
}


function SideLink({ to, end, collapsed, link }) {
  const nav = useNav();
  return (
    <NavLink
      to={to}
      end={end}
      onClick={(e) => { e.preventDefault(); nav(to); }}
      className={({ isActive }) => cn(
        'relative flex h-11 w-full items-center justify-between self-stretch rounded-xl px-4 py-3 text-th-grey transition-colors duration-200',
        isActive && 'text-th-blue',
        collapsed && 'justify-center px-0',
      )}
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <>
              <motion.span layoutId="nav-active-bg" transition={{ type: 'tween' }} className="absolute inset-0 rounded-xl bg-th-blue/20" />
              <motion.span layoutId="nav-active-indicator" transition={{ type: 'tween' }} className="absolute top-3 left-0 h-5 w-1 rounded-r-full bg-th-blue" />
            </>
          )}
          <p className={cn('relative overflow-hidden whitespace-nowrap', collapsed && 'sr-only')}>{link.title}</p>
          <span className="relative flex items-center gap-2">
            {link.badge && !collapsed && (
              <span
                title={`${link.badge.value} ${link.badge.label}`}
                className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold', link.badge.tone === 'info' ? 'bg-th-blue text-ink' : 'bg-th-rose-dark text-white')}
              >
                {link.badge.value > 99 ? '99+' : link.badge.value}
                <span className="sr-only"> {link.badge.label}</span>
              </span>
            )}
            <i className={`fi ${isActive ? link.activeIcon : link.icon} text-base`} aria-hidden="true" />
            {link.badge && collapsed && (
              <span className={cn('absolute -top-1 -right-1.5 size-2.5 rounded-full', link.badge.tone === 'info' ? 'bg-th-blue-dark' : 'bg-th-rose-dark')} aria-label={`${link.badge.value} ${link.badge.label}`} />
            )}
          </span>
        </>
      )}
    </NavLink>
  );
}

function ProfileMenu({ collapsed }) {
  const user = useStore((s) => s.userData);
  const setUserData = useStore((s) => s.setUserData);
  const logout = useStore((s) => s.logout);
  const switchRole = useStore((s) => s.switchRole);
  const nav = useNav();
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const ref = useDismiss(open, setOpen);

  const name = user?.nama?.lengkap || user?.nama?.panggilan || '';
  const roleLabel = user?.role === 'santri' ? null : ROLE_LABEL[user?.role];
  const sub = roleLabel || (user?.kelas ? `Kelas ${user.kelas}` : 'Santri');
  const roles = user?.roles || [];

  const onAvatar = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const res = await api('/users/upload_avatar', { method: 'POST', body: fd });
      if (res.data?.avatar) setUserData({ ...user, avatar: res.data.avatar });
    } catch (err) {
      setError(err.message || 'Gagal mengganti foto profil.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const onSwitch = async (role) => {
    if (role === user?.role || switching) return;
    setSwitching(true);
    const res = await switchRole(role);
    setSwitching(false);
    if (res.success) {
      setOpen(false);
      nav(homeFor(res.role));
    } else setError(res.message);
  };

  return (
    <div ref={ref} className="relative z-30">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="profile-popup"
        onClick={() => setOpen((o) => !o)}
        className={cn('flex w-full cursor-pointer items-center rounded-r-2xl bg-primary py-3 text-left', collapsed ? 'justify-end px-4' : 'gap-4 px-6')}
      >
        <img src={user?.avatar} alt="" className="aspect-square size-8 shrink-0 rounded-full border-2 border-th-blue object-cover" />
        {!collapsed && (
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium" title={name}>{name}</span>
            <span className="flex items-center gap-1 overflow-hidden text-xs whitespace-nowrap text-th-grey">
              {sub}
              {roles.length > 1 && (
                <span className="ml-1 inline-flex items-center gap-1 rounded-full border border-line px-1.5 text-[10px] text-th-grey">
                  <i className="fi fi-rr-exchange text-[9px]" aria-hidden="true" />ganti role
                </span>
              )}
            </span>
          </span>
        )}
      </button>

      {open && (
        <div id="profile-popup" role="dialog" aria-label="Profil pengguna" className="absolute top-full left-4 mt-2 w-xs max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl bg-primary shadow-[0_20px_50px_rgba(0,0,0,0.16)] animate-fade-in">
          <div className="flex flex-col gap-8 p-6">
            <div className="relative w-fit">
              <img src={user?.avatar} alt={name} className={cn('size-22 rounded-xl object-cover', uploading && 'opacity-50')} />
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={onAvatar} />
              <button type="button" disabled={uploading} aria-label="Ubah foto profil" title="Ubah foto profil" onClick={() => fileRef.current?.click()} className="absolute -right-1 -bottom-1 cursor-pointer transition-transform hover:scale-110">
                <img src={EDIT_ICON} alt="" />
              </button>
            </div>
            <div>
              <p className="text-xs text-th-grey">
                {user?.nis && <><span className="font-semibold">{user.nis}</span><span> • </span></>}
                <span>{sub}</span>
              </p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-lg leading-5 font-medium">{name}</p>
                <span className="size-3 shrink-0 rounded-full border border-th-blue-dark bg-th-blue" aria-label="Akun aktif" />
              </div>
              <p className="mt-1 text-sm break-all text-th-grey">{user?.email || `@${user?.username}`}</p>
              {error && <p role="alert" className="mt-2 text-xs text-th-rose-darker">{error}</p>}
            </div>
          </div>
          {roles.length > 1 && (
            <div className="border-t border-th-offgrey px-6 py-4">
              <p className="mb-2 text-xs text-th-grey">Masuk sebagai</p>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Pilih role aktif">
                {roles.map((r) => {
                  const active = r === user?.role;
                  return (
                    <button
                      key={r}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={switching}
                      onClick={() => onSwitch(r)}
                      className={cn('cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors disabled:cursor-wait', active ? 'border-th-blue-dark bg-th-blue/30 font-medium text-ink' : 'border-line text-th-grey hover:bg-page')}
                    >
                      {active && <i className="fi fi-rr-check mr-1 text-[10px]" aria-hidden="true" />}
                      {ROLE_LABEL[r]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div>
            <Link to="/change-password" className="flex w-full cursor-pointer items-center gap-4 border-t border-th-offgrey px-6 py-4 text-xs text-th-grey hover:bg-page">
              <i className="fi fi-rr-settings text-base" aria-hidden="true" /><span>Ubah Password</span>
            </Link>
            <button
              type="button"
              onClick={async () => { setOpen(false); await logout(); nav('/auth'); }}
              className="flex w-full cursor-pointer items-center gap-4 border-t border-th-offgrey px-6 py-4 text-xs text-th-grey hover:bg-page"
            >
              <i className="fi fi-rr-leave text-base" aria-hidden="true" /><span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AppLayout({ links }) {
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 900);
  const [about, setAbout] = useState(false);
  const dragX = useRef(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 899px)');
    const onChange = (e) => setCollapsed(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return (
    <div className="flex min-h-screen w-full">
      <div className="relative mr-2 h-screen shrink-0 py-4 sm:mr-4 sticky top-0">
        <aside className={cn('flex h-full flex-col gap-2 transition-[width] duration-300', collapsed ? 'w-19' : 'w-64')}>
          <ProfileMenu collapsed={collapsed} />
          <nav aria-label="Menu utama" className="flex h-full flex-col justify-between overflow-hidden rounded-r-2xl bg-primary">
            <ul className="flex w-full flex-col gap-2 overflow-y-auto py-3 pr-3 pl-4">
              {links.map((link) => (
                <li key={link.to}><SideLink to={link.to} end={link.end} collapsed={collapsed} link={link} /></li>
              ))}
            </ul>
            <ul className="flex flex-col">
              <li>
                <button
                  type="button"
                  onClick={() => setAbout(true)}
                  className={cn('flex h-16 w-full cursor-pointer items-center gap-4 border-t-[1.2px] border-page py-3 text-th-grey', collapsed ? 'justify-center' : 'justify-between pr-7 pl-8')}
                >
                  {!collapsed && 'About '}<i className="fi fi-rr-info" aria-hidden="true" /><span className="sr-only">Tentang aplikasi</span>
                </button>
              </li>
            </ul>
          </nav>
        </aside>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Ubah lebar sidebar"
          aria-valuemin={64}
          aria-valuemax={256}
          aria-valuenow={collapsed ? 64 : 256}
          tabIndex={0}
          className="absolute top-4 -right-2 bottom-4 z-10 flex w-4 cursor-col-resize touch-none items-center justify-center"
          onPointerDown={(e) => { dragX.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerUp={(e) => {
            if (dragX.current === null) return;
            const dx = e.clientX - dragX.current;
            dragX.current = null;
            if (dx < -8) setCollapsed(true);
            else if (dx > 8) setCollapsed(false);
            else setCollapsed((c) => !c);
          }}
          onPointerCancel={() => { dragX.current = null; }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setCollapsed(true);
            if (e.key === 'ArrowRight') setCollapsed(false);
          }}
        />
      </div>
      <main className="mx-auto flex min-w-0 w-full flex-col justify-between">
        <div className="relative flex w-full flex-col py-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.3, ease: 'easeInOut' } }}
              exit={{ opacity: 0, transition: { duration: 0.3, ease: 'easeInOut' } }}
              className="mx-auto flex w-[94%] flex-col gap-13 md:w-[90%]"
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </div>
        <footer className="mx-auto flex w-[94%] py-8 md:w-[90%]"><Copyright /></footer>
      </main>
      {about && (
        <Modal onClose={() => setAbout(false)} labelledBy="about-title" className="w-full max-w-sm rounded-2xl bg-primary p-6">
          <h2 id="about-title" className="text-lg font-semibold">{APP_NAME}</h2>
          <p className="mt-2 text-sm text-th-grey">Aplikasi Computer Based Test untuk pelaksanaan ujian STS, SAS, dan ulangan harian secara daring: pembuatan soal, jadwal ujian, pemantauan, koreksi, dan rekap nilai.</p>
          <p className="mt-4 text-xs text-th-offgrey">Versi 1.0.0</p>
          <button type="button" onClick={() => setAbout(false)} className="mt-5 h-10 w-full cursor-pointer rounded-lg border border-line text-sm text-th-grey hover:bg-page">Tutup</button>
        </Modal>
      )}
    </div>
  );
}

export function StudentLayout() {
  return <AppLayout links={studentLinks} />;
}

export function AdminLayout() {
  const role = useStore((s) => s.userData?.role);
  const location = useLocation();
  const [summary, setSummary] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => api('/admin/summary').then((r) => alive && setSummary(r.data || null)).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => { alive = false; clearInterval(t); };
  }, [location.pathname]);
  const links = adminLinks.filter((l) => !l.roles || l.roles.includes(role)).map((l) => ({ ...l, badge: l.badgeKey ? badgeFor(l.badgeKey, summary) : null }));
  return (
    <SummaryContext.Provider value={summary}>
      <AppLayout links={links} />
    </SummaryContext.Provider>
  );
}
