export const ROLES = ['super_admin', 'admin', 'guru', 'santri'];
export const ROLE_LABEL = { super_admin: 'Super Admin', admin: 'Admin', guru: 'Guru', santri: 'Santri' };
export const ROLE_DESC = {
  super_admin: 'Mengelola seluruh aplikasi tanpa batas',
  admin: 'Mengelola guru, santri, ujian & data master',
  guru: 'Mengelola ujian & nilai miliknya',
  santri: 'Mengerjakan ujian',
};
export const isStaff = (r) => ['super_admin', 'admin', 'guru'].includes(r);
export const isManager = (r) => ['super_admin', 'admin'].includes(r);
export const homeFor = (r) => (isStaff(r) ? '/admin' : '/');
