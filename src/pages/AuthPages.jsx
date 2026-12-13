import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { useNav } from '../components/Shell';
import { Button, Copyright } from '../components/ui';
import { api } from '../lib/api';
import { homeFor } from '../lib/roles';
import { useStore } from '../store/useStore';

const inputCls = 'h-10 w-full rounded-lg border border-line bg-primary px-4 text-xs font-normal text-ink outline-none placeholder:text-th-offgrey focus:border-th-grey';
const footer = <footer className="absolute bottom-6 w-full text-center"><Copyright className="text-xs font-light text-th-grey" /></footer>;

function PasswordField({ label, value, onChange, autoComplete, show, onToggle, className = 'mb-4', right = null }) {
  return (
    <label className={`relative flex flex-col gap-2 font-medium ${className}`}>
      {right ? <span className="flex items-center justify-between">{label}{right}</span> : label}
      <input type={show ? 'text' : 'password'} autoComplete={autoComplete} placeholder="Password" value={value}
        onChange={(e) => onChange(e.target.value)} required maxLength={200} className={`${inputCls} pr-11`} />
      <button type="button" aria-label={show ? `Sembunyikan ${label.toLowerCase()}` : `Tampilkan ${label.toLowerCase()}`} onClick={onToggle}
        className="absolute right-4 bottom-1.5 cursor-pointer text-th-grey">
        <i className={`fi ${show ? 'fi-rr-eye' : 'fi-rr-eye-crossed'} text-base`} aria-hidden="true" />
      </button>
    </label>
  );
}

export function LoginPage() {
  const [show, setShow] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const login = useStore((s) => s.login);
  const isAuthenticated = useStore((s) => s.isAuthenticated);
  const user = useStore((s) => s.userData);
  const nav = useNav();
  const location = useLocation();

  if (isAuthenticated && user && !busy) return <Navigate to={user.mustChangePassword ? '/change-password' : homeFor(user.role)} replace />;

  const onSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const res = await login(identifier.trim(), password);
    setBusy(false);
    if (!res.success) {
      if (res.suspended) return nav('/suspended');
      return setError(res.message);
    }
    if (res.mustChangePassword) return nav('/change-password');
    const from = location.state?.from?.pathname;
    nav(from && from !== '/' && from.startsWith(homeFor(res.role)) ? from : homeFor(res.role));
  };

  return (
    <main className="relative flex min-h-screen w-full items-center justify-center bg-primary px-4">
      <form className="w-95 max-w-full" onSubmit={onSubmit}>
        <p className="text-center text-th-grey">Login to continue</p>
        <h1 className="mb-10 text-center text-4xl font-semibold">Welcome back!</h1>
        <label className="mb-4 flex flex-col gap-2 font-medium">
          Email / Username
          <input type="text" autoComplete="username" placeholder="email@sekolah.sch.id atau username" value={identifier}
            onChange={(e) => setIdentifier(e.target.value)} required maxLength={150} className={inputCls} />
        </label>
        <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" show={show}
          onToggle={() => setShow((v) => !v)} className="mb-10"
          right={<Link to="/lupa-password" className="text-th-grey underline">Lupa password?</Link>} />
        {error && <p role="alert" className="-mt-6 mb-4 text-center text-xs text-th-rose-darker">{error}</p>}
        <Button type="submit" disabled={busy} className="mx-auto h-12 w-83 max-w-full rounded-2xl bg-th-grey text-primary">
          {busy ? 'Signing in...' : 'Sign in with Email'}
        </Button>
      </form>
      {footer}
    </main>
  );
}

export function ChangePasswordPage() {
  const [show, setShow] = useState({ old: false, new: false, confirm: false });
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const user = useStore((s) => s.userData);
  const isAuthenticated = useStore((s) => s.isAuthenticated);
  const isAuthChecking = useStore((s) => s.isAuthChecking);
  const checkAuth = useStore((s) => s.checkAuth);
  const changePassword = useStore((s) => s.changePassword);
  const logout = useStore((s) => s.logout);
  const nav = useNav();
  const forced = !!user?.mustChangePassword;

  useEffect(() => { if (!isAuthenticated) checkAuth(); }, [isAuthenticated, checkAuth]);

  if (isAuthChecking && !isAuthenticated) {
    return <div className="flex min-h-screen w-full items-center justify-center bg-primary text-sm text-th-grey">Memverifikasi sesi...</div>;
  }
  if (!isAuthenticated) {
    return (
      <main className="flex min-h-screen w-full flex-col items-center justify-center gap-4 bg-primary px-4 text-center">
        <p className="text-th-grey">Silakan login terlebih dahulu untuk mengganti password.</p>
        <p className="text-sm text-th-grey">Lupa password? <Link to="/lupa-password" className="underline">Minta reset ke admin</Link></p>
        <Link to="/auth" className="rounded-2xl bg-th-grey px-6 py-3 text-sm font-medium text-primary">Ke halaman login</Link>
      </main>
    );
  }

  const onSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (newPw.length < 6) return setResult({ success: false, message: 'Password baru minimal 6 karakter.' });
    if (newPw !== confirm) return setResult({ success: false, message: 'Konfirmasi password tidak sama.' });
    setBusy(true);
    const res = await changePassword(oldPw, newPw);
    setBusy(false);
    setResult(res);
    if (res.success) {
      setOldPw(''); setNewPw(''); setConfirm('');
      setTimeout(() => nav(homeFor(res.role)), 1200);
    }
  };

  return (
    <main className="relative flex min-h-screen w-full items-center justify-center bg-primary px-4">
      <form className="w-95 max-w-full pb-16" onSubmit={onSubmit}>
        <p className="text-center text-th-grey">{forced ? 'Keamanan akun' : 'Masukkan password baru'}</p>
        <h1 className="mb-6 text-center text-4xl font-semibold">Ganti Password</h1>
        {forced && (
          <p role="status" className="mb-6 rounded-xl border border-th-yellow bg-th-yellow/30 px-4 py-3 text-xs text-ink">
            Password Anda masih sementara atau terlalu lemah. Ganti dulu dengan password baru (minimal 6 karakter) sebelum melanjutkan.
          </p>
        )}
        <PasswordField label="Password lama" value={oldPw} onChange={setOldPw} autoComplete="current-password" show={show.old} onToggle={() => setShow({ ...show, old: !show.old })} />
        <PasswordField label="Password baru" value={newPw} onChange={setNewPw} autoComplete="new-password" show={show.new} onToggle={() => setShow({ ...show, new: !show.new })} />
        <PasswordField label="Ulangi password baru" value={confirm} onChange={setConfirm} autoComplete="new-password" show={show.confirm} onToggle={() => setShow({ ...show, confirm: !show.confirm })} />
        {result && <p role={result.success ? 'status' : 'alert'} className={`mb-4 text-center text-xs ${result.success ? 'text-th-blue-darker' : 'text-th-rose-darker'}`}>{result.message}</p>}
        <span className="mt-6 flex justify-center gap-1">
          {forced ? (
            <button type="button" onClick={async () => { await logout(); nav('/auth'); }} className="flex h-12 w-32 cursor-pointer items-center justify-center rounded-2xl border border-line bg-primary font-medium text-th-grey">Logout</button>
          ) : (
            <Link to={homeFor(user?.role)} className="flex h-12 w-32 items-center justify-center rounded-2xl border border-line bg-primary font-medium text-th-grey">Batal</Link>
          )}
          <Button type="submit" disabled={busy} className="h-12 w-50 rounded-2xl bg-th-grey text-primary">{busy ? 'Menyimpan...' : 'Ubah Password'}</Button>
        </span>
      </form>
      {footer}
    </main>
  );
}

export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const onSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await api('/auth/forgot_password', { method: 'POST', body: { identifier: identifier.trim() } });
      setResult({ success: true, message: res.message });
      setIdentifier('');
    } catch (err) {
      setResult({ success: false, message: err.message || 'Gagal mengirim permintaan.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="relative flex min-h-screen w-full items-center justify-center bg-primary px-4">
      <form className="w-95 max-w-full pb-16" onSubmit={onSubmit}>
        <p className="text-center text-th-grey">Lupa password</p>
        <h1 className="mb-4 text-center text-4xl font-semibold">Minta Reset</h1>
        <p className="mb-8 text-center text-xs text-th-grey">
          Masukkan email atau username Anda. Permintaan akan diteruskan ke admin, lalu admin akan memberi password sementara. Setelah login, Anda akan diminta membuat password baru.
        </p>
        <label className="mb-6 flex flex-col gap-2 font-medium">
          Email / Username
          <input type="text" autoComplete="username" placeholder="email atau username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required maxLength={150} className={inputCls} />
        </label>
        {result && <p role={result.success ? 'status' : 'alert'} className={`mb-4 text-center text-xs ${result.success ? 'text-th-blue-darker' : 'text-th-rose-darker'}`}>{result.message}</p>}
        <span className="flex justify-center gap-1">
          <Link to="/auth" className="flex h-12 w-32 items-center justify-center rounded-2xl border border-line bg-primary font-medium text-th-grey">Kembali</Link>
          <Button type="submit" disabled={busy} className="h-12 w-50 rounded-2xl bg-th-grey text-primary">{busy ? 'Mengirim...' : 'Kirim Permintaan'}</Button>
        </span>
      </form>
      {footer}
    </main>
  );
}

const exitFullscreen = () => { if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };

export function SuspendedPage() {
  const nav = useNav();
  const logout = useStore((s) => s.logout);
  const isAuthenticated = useStore((s) => s.isAuthenticated);
  const [reason] = useState(() => {
    const r = sessionStorage.getItem('cbt_suspend_reason') || '';
    sessionStorage.removeItem('cbt_suspend_reason');
    return r;
  });
  useEffect(exitFullscreen, []);
  return (
    <div className="relative min-h-screen w-full bg-page">
      <main className="flex min-h-screen items-center justify-center px-6 pb-8">
        <div className="flex flex-col items-center text-center">
          <i className="fi fi-rr-cross text-6xl text-th-rose" aria-hidden="true" />
          <h1 className="mt-8 font-title text-5xl font-bold sm:text-6xl lg:text-8xl">You&apos;re suspended!</h1>
          <p className="mt-4 max-w-xl text-lg font-medium text-th-gray sm:text-2xl">
            Our system detects that you have violated our laws,<br className="hidden sm:block" /> please contact our admin immediately!
          </p>
          {reason && <p className="mt-4 max-w-xl rounded-xl border border-th-rose-dark bg-th-rose/20 px-4 py-2 text-sm text-th-rose-darker">Alasan: {reason}</p>}
          <div className="mt-9 flex flex-wrap items-center justify-center gap-2">
            <Button onClick={() => { exitFullscreen(); window.location.reload(); }} className="h-10 rounded-md px-6 text-xs font-semibold text-th-blue-darker">Refresh ujian</Button>
            {isAuthenticated ? (
              <button type="button" onClick={async () => { exitFullscreen(); await logout(); nav('/auth'); }} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md bg-primary px-6 text-xs font-semibold text-th-grey">
                Keluar <i className="fi fi-rr-undo-alt text-sm" aria-hidden="true" />
              </button>
            ) : (
              <button type="button" onClick={() => { exitFullscreen(); nav('/auth'); }} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md bg-primary px-6 text-xs font-semibold text-th-grey">
                Kembali ke Beranda <i className="fi fi-rr-undo-alt text-sm" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </main>
      <footer className="absolute right-0 bottom-6 left-0 text-center"><Copyright className="text-xs text-th-gray" /></footer>
    </div>
  );
}
