import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { motion } from 'motion/react';
import { api } from '../lib/api';
import { isStaff } from '../lib/roles';
import { useStore } from '../store/useStore';

const COVER_MS = 400;
const NavContext = createContext(null);
const isExamPath = (p) => typeof p === 'string' && (p.startsWith('/ujian') || p.startsWith('/hasil'));

/** Navigation that fades through a white cover when entering/leaving the exam screens. */
export function useNav() {
  const ctx = useContext(NavContext);
  const navigate = useNavigate();
  return ctx || navigate;
}

/** Root element: page-cover transitions and right-click blocking for students / exam pages. */
export function RootShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const [phase, setPhase] = useState(null);
  const [target, setTarget] = useState(null);
  const role = useStore((s) => s.userData?.role);
  const lockContext = role === 'santri' || isExamPath(location.pathname) || location.pathname.startsWith('/suspended');

  useEffect(() => {
    if (!lockContext) return undefined;
    const block = (e) => e.preventDefault();
    document.addEventListener('contextmenu', block, { capture: true });
    return () => document.removeEventListener('contextmenu', block, { capture: true });
  }, [lockContext]);

  useEffect(() => {
    if (phase !== 'cover') return undefined;
    const t = setTimeout(() => {
      navigate(target.to, target.opts);
      setPhase('reveal');
    }, COVER_MS);
    return () => clearTimeout(t);
  }, [phase, target, navigate]);

  const nav = (to, opts) => {
    if (phase) return;
    if (typeof to === 'number' || (!isExamPath(to) && !isExamPath(location.pathname))) {
      navigate(to, opts);
      return;
    }
    setTarget({ to, opts });
    setPhase('cover');
  };

  return (
    <NavContext.Provider value={nav}>
      <Outlet />
      {phase && (
        <motion.div
          className="fixed inset-0 z-60 bg-primary"
          initial={{ opacity: 0 }}
          animate={{ opacity: phase === 'reveal' ? 0 : 1 }}
          transition={{ duration: COVER_MS / 1000, ease: 'easeInOut' }}
          onAnimationComplete={() => phase === 'reveal' && setPhase(null)}
        />
      )}
    </NavContext.Provider>
  );
}

/** Auth gate: verifies the session, keeps presence alive, and routes by role/status. */
export function RequireAuth() {
  const isAuthenticated = useStore((s) => s.isAuthenticated);
  const isAuthChecking = useStore((s) => s.isAuthChecking);
  const user = useStore((s) => s.userData);
  const checkAuth = useStore((s) => s.checkAuth);
  const location = useLocation();

  useEffect(() => {
    const ping = () => { api('/auth/me').catch(() => {}); };
    const onVisible = () => { if (document.visibilityState === 'visible') ping(); };
    const offline = () => { navigator.sendBeacon?.('/cbt-api/auth/offline'); };
    const timer = setInterval(ping, 30000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pagehide', offline);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pagehide', offline);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) checkAuth();
  }, [isAuthenticated, checkAuth]);

  if (isAuthChecking && !isAuthenticated) {
    return <div className="flex min-h-screen w-full items-center justify-center bg-primary text-sm text-th-grey">Memverifikasi sesi...</div>;
  }
  if (!isAuthenticated) return <Navigate to="/auth" replace state={{ from: location }} />;
  if (user?.mustChangePassword) return <Navigate to="/change-password" replace />;
  if (user?.status === 'suspended' && location.pathname !== '/suspended') return <Navigate to="/suspended" replace />;
  if (location.pathname.startsWith('/admin') && !isStaff(user?.role)) return <Navigate to="/" replace />;
  if (!location.pathname.startsWith('/admin') && isStaff(user?.role) && ['/', '/semua-ujian'].includes(location.pathname)) {
    return <Navigate to="/admin" replace />;
  }
  return <Outlet />;
}

/** Track a "click outside / Escape" to close popovers. */
export function useDismiss(open, setOpen) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setOpen]);
  return ref;
}
