import { create } from 'zustand';
import { api } from '../lib/api';
import { DEFAULT_AVATAR, examLabel } from '../lib/format';

/** Normalise the /auth/me payload into the shape the UI uses. */
export function toUserData(user, profile = null) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    roles: user.roles?.length ? user.roles : [user.role],
    primaryRole: user.primary_role || user.role,
    status: user.status,
    nama: { lengkap: user.nama_lengkap, panggilan: user.nama_panggilan || user.nama_lengkap },
    avatar: user.avatar || DEFAULT_AVATAR,
    nis: profile?.nis || null,
    nisn: profile?.nisn || null,
    nip: profile?.nip || null,
    kelas: profile?.kelas || null,
    class_id: profile?.class_id || null,
    student_id: profile?.student_id || null,
    teacher_id: profile?.teacher_id || null,
    total_violations: Number(profile?.total_violations || 0),
    mustChangePassword: !!user.must_change_password,
  };
}

export const useStore = create((set) => ({
  userData: null,
  isAuthenticated: false,
  isAuthChecking: true,
  activeExam: null,
  isPopupOpen: false,
  previewExam: null,

  labelUjian: examLabel,
  setUserData: (userData) => set({ userData }),

  checkAuth: async () => {
    try {
      const res = await api('/auth/me');
      const userData = toUserData(res.data?.user, res.data?.profile);
      set({ userData, isAuthenticated: true, isAuthChecking: false });
      return userData;
    } catch {
      set({ userData: null, isAuthenticated: false, isAuthChecking: false });
      return null;
    }
  },

  login: async (identifier, password) => {
    try {
      const res = await api('/auth/login', { method: 'POST', body: { identifier, password } });
      const userData = toUserData(res.data?.user, res.data?.profile);
      set({ userData, isAuthenticated: true, isAuthChecking: false });
      return { success: true, role: userData.role, mustChangePassword: userData.mustChangePassword };
    } catch (e) {
      return { success: false, suspended: !!e.data?.suspended, message: e.message || 'Email atau password salah.' };
    }
  },

  logout: async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      set({ userData: null, isAuthenticated: false, activeExam: null, isPopupOpen: false });
    }
  },

  changePassword: async (oldPassword, newPassword) => {
    try {
      const res = await api('/auth/change_password', { method: 'POST', body: { old_password: oldPassword, new_password: newPassword } });
      const me = await api('/auth/me');
      const userData = toUserData(me.data?.user, me.data?.profile);
      set({ userData, isAuthenticated: true, isAuthChecking: false });
      return { success: true, role: userData.role, message: res.message || 'Password berhasil diubah.' };
    } catch (e) {
      return { success: false, message: e.message || 'Gagal mengubah password.' };
    }
  },

  switchRole: async (role) => {
    try {
      const res = await api('/auth/switch_role', { method: 'POST', body: { role } });
      const userData = toUserData(res.data?.user, res.data?.profile);
      set({ userData, isAuthenticated: true });
      return { success: true, role: userData.role, message: res.message };
    } catch (e) {
      return { success: false, message: e.message || 'Gagal mengganti role.' };
    }
  },

  openStartExamPopup: (exam) => set({ activeExam: exam, isPopupOpen: true }),
  closeStartExamPopup: () => set({ activeExam: null, isPopupOpen: false }),
  setPreviewExam: (exam) => set({ previewExam: exam }),
  clearPreviewExam: () => set({ previewExam: null }),
}));
