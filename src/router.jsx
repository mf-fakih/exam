import { createBrowserRouter, Link, Navigate } from 'react-router';
import { AdminLayout, StudentLayout } from './components/AppLayout';
import { RequireAuth, RootShell } from './components/Shell';
import { ChangePasswordPage, ForgotPasswordPage, LoginPage, SuspendedPage } from './pages/AuthPages';
import ExamPage from './pages/ExamPage';
import HasilPage from './pages/HasilPage';
import StudentDashboard from './pages/student/Dashboard';
import SemuaUjian from './pages/student/SemuaUjian';

/** Admin pages are code-split (loaded on demand), like the reference. */
const lazy = (load, props = {}) => async () => {
  const { default: Page } = await load();
  return { Component: () => <Page {...props} /> };
};

function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-page px-4 text-center">
      <p className="font-title text-7xl font-bold text-th-offgrey">404</p>
      <p className="text-th-grey">Halaman tidak ditemukan.</p>
      <Link to="/" className="rounded-lg bg-th-blue px-4 py-2 text-sm font-medium text-th-blue-darker">Kembali ke Beranda</Link>
    </main>
  );
}

function RouteError() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-page px-4 text-center">
      <p className="text-lg font-medium">Terjadi kesalahan saat memuat halaman.</p>
      <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-th-blue px-4 py-2 text-sm font-medium text-th-blue-darker">Muat ulang</button>
    </main>
  );
}

export const router = createBrowserRouter([
  {
    element: <RootShell />,
    errorElement: <RouteError />,
    children: [
      {
        element: <RequireAuth />,
        children: [
          {
            path: '/',
            element: <StudentLayout />,
            children: [
              { index: true, element: <StudentDashboard /> },
              { path: 'semua-ujian', element: <SemuaUjian /> },
              { path: 'rekap-ujian', element: <Navigate to="/" replace /> },
            ],
          },
          {
            path: '/admin',
            element: <AdminLayout />,
            children: [
              { index: true, lazy: lazy(() => import('./pages/admin/Dashboard')) },
              { path: 'daftar-siswa', lazy: lazy(() => import('./pages/admin/DataSiswa'), { mode: 'overview' }) },
              { path: 'daftar-nilai', lazy: lazy(() => import('./pages/admin/DataSiswa'), { mode: 'nilai' }) },
              { path: 'daftar-ujian', lazy: lazy(() => import('./pages/admin/DaftarUjian')) },
              { path: 'daftar-ujian/:examId', lazy: lazy(() => import('./pages/admin/EditSoal')) },
              { path: 'daftar-ujian/:examId/koreksi', lazy: lazy(() => import('./pages/admin/KoreksiSoal')) },
              { path: 'pantau-ujian', lazy: lazy(() => import('./pages/admin/PantauUjian')) },
              { path: 'user', lazy: lazy(() => import('./pages/admin/DataUser')) },
              { path: 'data-master', lazy: lazy(() => import('./pages/admin/DataMaster')) },
              { path: 'log-aktivitas', lazy: lazy(() => import('./pages/admin/AuditLog')) },
            ],
          },
          { path: '/ujian/:id?', element: <ExamPage /> },
          { path: '/hasil', element: <HasilPage /> },
        ],
      },
      { path: '/suspended', element: <SuspendedPage /> },
      { path: '/auth', element: <LoginPage /> },
      { path: '/change-password', element: <ChangePasswordPage /> },
      { path: '/lupa-password', element: <ForgotPasswordPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
