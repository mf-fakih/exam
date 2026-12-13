export const APP_NAME = import.meta.env.VITE_APP_NAME || 'CBT PTP ABU DZAR';
export const COPYRIGHT = `${APP_NAME} ${new Date().getFullYear()} © | Rights are reserved.`;

const ROMAN = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V', 6: 'VI', 7: 'VII', 8: 'VIII', 9: 'IX', 10: 'X', 11: 'XI', 12: 'XII' };
/** "STS-X/2026" style label used on exam cards. */
export function examLabel(exam) {
  if (!exam) return '';
  const tingkat = String(exam.kelas || '').trim().split(/\s+/)[0];
  const roman = ROMAN[parseInt(tingkat, 10)] ?? (tingkat || 'XII');
  const year = exam.tanggal ? String(exam.tanggal).slice(0, 4) : String(new Date().getFullYear());
  return `${exam.tipe || 'STS'}-${roman}/${year}`;
}

export function formatDate(date, opts = {}) {
  if (!date) return '';
  return new Date(`${String(date).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', ...opts });
}

export function examMinutes(exam) {
  if (exam?.jam_mulai && exam?.jam_selesai) {
    const [h1, m1] = String(exam.jam_mulai).split(':').map(Number);
    const [h2, m2] = String(exam.jam_selesai).split(':').map(Number);
    const diff = h2 * 60 + m2 - (h1 * 60 + m1);
    if (diff > 0) return Math.min(diff, Number(exam.durasi) || diff);
  }
  return Number(exam?.durasi) || 0;
}

export const greeting = (d = new Date()) => {
  const h = d.getHours();
  return h < 11 ? 'Selamat Pagi' : h < 15 ? 'Selamat Siang' : h < 19 ? 'Selamat Sore' : 'Selamat Malam';
};

export const pad2 = (n) => String(n).padStart(2, '0');

export function formatDateTime(iso, opts) {
  if (!iso) return 'Belum pernah';
  const d = new Date(String(iso).includes('T') ? iso : `${String(iso).replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('id-ID', opts || { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const DEFAULT_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' fill='%23e5e7eb'/%3E%3Ccircle cx='32' cy='24' r='12' fill='%239ca3af'/%3E%3Cellipse cx='32' cy='56' rx='20' ry='14' fill='%239ca3af'/%3E%3C/svg%3E";

/** Lazy-load SheetJS only on pages that import/export Excel. */
export const loadXlsx = () => import('xlsx');
