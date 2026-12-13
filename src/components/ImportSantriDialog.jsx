import { useState } from 'react';
import { api } from '../lib/api';
import { loadXlsx } from '../lib/format';
import { Button } from './ui';

const COLUMNS = ['nama_lengkap', 'nama_panggilan', 'email', 'nis', 'nisn', 'kelas', 'password'];
const TONE = { ok: 'bg-th-green/25 text-ink', created: 'bg-th-green/25 text-ink', error: 'bg-th-rose/20 text-th-rose-darker' };
const normKey = (k) => String(k).trim().toLowerCase().replace(/\s+/g, '_');

async function downloadTemplate(classes = []) {
  const XLSX = await loadXlsx();
  const example = classes[0]?.name || 'X A';
  const ws = XLSX.utils.json_to_sheet([{ nama_lengkap: 'Ahmad Fauzan', nama_panggilan: 'Fauzan', email: 'fauzan@sekolah.sch.id', nis: '2026001', nisn: '0012345678', kelas: example, password: '' }], { header: COLUMNS });
  ws['!cols'] = [{ wch: 28 }, { wch: 16 }, { wch: 32 }, { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 14 }];
  const help = XLSX.utils.aoa_to_sheet([
    ['Petunjuk pengisian'],
    ['nama_lengkap dan nis wajib diisi.'],
    ['email boleh kosong. Jika diisi, username = bagian sebelum @; jika kosong, username = NIS.'],
    [`kelas harus sama dengan nama kelas di menu Data Master (contoh: ${example}). Kosongkan jika belum ada kelas.`],
    ['password boleh kosong: password awal mengikuti pengaturan sekolah. Santri bisa menggantinya sendiri setelah login.'],
    ['Hapus baris contoh sebelum mengimpor.'], [''], ['Daftar kelas yang tersedia:'], ...classes.map((c) => [c.name]),
  ]);
  help['!cols'] = [{ wch: 100 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Santri');
  XLSX.utils.book_append_sheet(wb, help, 'Petunjuk');
  XLSX.writeFile(wb, 'template-import-santri.xlsx');
}

/** Two-step import: the server validates (dry run) before anything is written. */
export function ImportSantriDialog({ classes, onClose, onImported }) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState([]);
  const [report, setReport] = useState(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(''); setReport(null); setDone(false); setFileName(file.name); setBusy(true);
    try {
      const XLSX = await loadXlsx();
      const wb = XLSX.read(await file.arrayBuffer());
      const data = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false })
        .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [normKey(k), String(v).trim()])))
        .filter((r) => Object.values(r).some((v) => v !== ''));
      if (data.length === 0) { setError('File tidak berisi data. Pastikan baris pertama adalah judul kolom sesuai template.'); setRows([]); return; }
      setRows(data);
      const res = await api('/users/import', { method: 'POST', body: { rows: data, dry_run: true }, timeoutMs: 0 });
      setReport(res.data);
    } catch (err) {
      setError(err.message || 'File tidak dapat dibaca.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };
  const doImport = async () => {
    setBusy(true); setError('');
    try {
      const res = await api('/users/import', { method: 'POST', body: { rows }, timeoutMs: 0 });
      setReport(res.data); setDone(true); onImported(res.message);
    } catch (err) {
      setError(err.message || 'Impor gagal.');
      if (err.data) setReport(err.data);
    } finally { setBusy(false); }
  };
  const summary = report?.summary;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="Import santri dari Excel" className="flex max-h-[90vh] w-full max-w-3xl flex-col gap-4 overflow-hidden rounded-2xl border border-line bg-primary p-5 animate-fade-in">
        <div><h2 className="text-lg font-bold">Import Santri dari Excel</h2><p className="text-xs text-th-grey">Data dicek dulu sebelum disimpan. Baris yang bermasalah tidak ikut diimpor.</p></div>
        <ol className="flex flex-col gap-3 text-sm">
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3">
            <span><b>1.</b> Unduh template, lalu isi data santri.</span>
            <button type="button" onClick={() => downloadTemplate(classes)} className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-page"><i className="fi fi-rr-download mr-1.5" aria-hidden="true" />Unduh template</button>
          </li>
          <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3">
            <span><b>2.</b> Pilih file yang sudah diisi {fileName && <span className="text-th-grey">({fileName})</span>}</span>
            <label className={`cursor-pointer rounded-lg bg-th-grey px-3 py-1.5 text-xs text-primary ${busy ? 'pointer-events-none opacity-50' : ''}`}>
              <i className="fi fi-rr-upload mr-1.5" aria-hidden="true" />Pilih file .xlsx
              <input type="file" accept=".xlsx,.xls,.csv" onChange={onFile} className="sr-only" />
            </label>
          </li>
        </ol>
        {error && <p role="alert" className="rounded-lg bg-th-rose/20 px-3 py-2 text-xs text-th-rose-darker">{error}</p>}
        {busy && <p className="text-center text-xs text-th-grey">Memproses...</p>}
        {summary && (
          <>
            <p className="text-sm"><b>{summary.total}</b> baris · <span className="text-th-green-dark"><b>{summary.valid}</b> {done ? 'berhasil diimpor' : 'siap diimpor'}</span>
              {summary.error > 0 && <> · <span className="text-th-rose-darker"><b>{summary.error}</b> bermasalah</span></>}</p>
            <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-line">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-page text-left text-th-grey"><tr><th className="p-2">Baris</th><th className="p-2">Nama</th><th className="p-2">Status</th><th className="p-2">Keterangan</th></tr></thead>
                <tbody>{report.results.map((r) => (
                  <tr key={r.baris} className="border-t border-line">
                    <td className="p-2">{r.baris}</td><td className="p-2">{r.nama || '-'}</td>
                    <td className="p-2"><span className={`rounded-full px-2 py-0.5 ${TONE[r.status]}`}>{r.status === 'error' ? 'Error' : r.status === 'created' ? 'Dibuat' : 'OK'}</span></td>
                    <td className="p-2 text-th-grey">{r.pesan}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="cursor-pointer rounded-lg border border-line px-4 py-2 text-xs disabled:opacity-40">{done ? 'Tutup' : 'Batal'}</button>
          {!done && <Button disabled={busy || !summary || summary.valid === 0} onClick={doImport} className="rounded-lg bg-th-grey px-4 py-2 text-xs text-primary">{summary?.valid ? `Impor ${summary.valid} santri` : 'Impor'}</Button>}
        </div>
      </section>
    </div>
  );
}
