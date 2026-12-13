import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { useNav } from '../../components/Shell';
import { api } from '../../lib/api';

const fmt = (v) => String(Math.round(Number(v) * 100) / 100);
const PRAKTEK = 'praktek';

export default function KoreksiSoal() {
  const { examId } = useParams();
  const nav = useNav();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState({});
  const [onlyPending, setOnlyPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [praktek, setPraktek] = useState(null);
  const [praktekMax, setPraktekMax] = useState(null);

  const load = useCallback(() => api(`/sessions/grading?exam_id=${examId}`).then(async (res) => {
    if (res.data?.exam?.praktek) {
      const p = await api(`/sessions/praktek?exam_id=${examId}`).catch(() => null);
      setPraktek(p?.data || null);
    } else setPraktek(null);
    setData(res.data);
    setError('');
    return res.data;
  }).catch((e) => setError(e.message || 'Gagal memuat jawaban.')), [examId]);
  useEffect(() => { load(); }, [load]);

  const items = useMemo(() => {
    const soal = data?.soal || [];
    if (!praktek) return soal;
    const ungraded = praktek.peserta.filter((p) => p.poin_praktek === null).length;
    return [...soal, {
      id: PRAKTEK, isPraktek: true, max_poin: Number(praktek.poin_praktek_maks) || 0,
      belum_dinilai: Number(praktek.poin_praktek_maks) > 0 ? ungraded : praktek.peserta.length,
      jawaban: praktek.peserta.map((p) => ({
        session_id: p.session_id, nama: p.nama_santri, kelas: p.kelas, nis: p.nis, dinilai: p.poin_praktek !== null, terjawab: true, poin: p.poin_praktek,
        rincian: `Pilgan ${fmt(p.poin_pilgan)} · Essai ${fmt(p.poin_essai)} · Total ${fmt(p.total_poin)} / ${fmt(p.max_poin)}`,
      })),
    }];
  }, [data, praktek]);

  const current = items.find((x) => x.id === selectedId) || items.find((x) => x.belum_dinilai > 0) || items[0] || null;
  const isPraktek = current?.id === PRAKTEK;
  const maxDirty = isPraktek && praktekMax !== null;
  const max = isPraktek && praktekMax !== null ? Number(praktekMax) || 0 : Number(current?.max_poin) || 0;
  const pending = Object.keys(draft).length + (maxDirty ? 1 : 0);

  const pick = (id) => {
    if (pending > 0 && !window.confirm('Ada nilai yang belum disimpan. Pindah soal tanpa menyimpan?')) return;
    setDraft({});
    setPraktekMax(null);
    setSelectedId(id);
  };
  const goNext = (list = items) => {
    const i = list.findIndex((x) => x.id === current?.id);
    const next = list.slice(i + 1).find((x) => x.belum_dinilai > 0) || list[i + 1];
    if (next) { setDraft({}); setPraktekMax(null); setSelectedId(next.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  };
  const save = async (andNext = false) => {
    if (!current || pending === 0) { if (andNext) goNext(); return; }
    setSaving(true);
    try {
      if (isPraktek) {
        if (max < 0 || max > 1000) throw new Error('Poin maksimal praktek harus antara 0 dan 1000.');
        const nilai = Object.entries(draft).map(([sid, v]) => ({ session_id: Number(sid), poin_praktek: v === '' ? null : Number(v) }));
        if (nilai.some((n) => n.poin_praktek !== null && (!Number.isFinite(n.poin_praktek) || n.poin_praktek < 0 || n.poin_praktek > max))) {
          throw new Error(max > 0 ? `Nilai praktek harus antara 0 dan ${fmt(max)}.` : 'Isi dulu poin maksimal praktek.');
        }
        await api('/sessions/praktek', { method: 'PUT', body: { exam_id: Number(examId), poin_praktek_maks: max, nilai } });
        setDraft({}); setPraktekMax(null);
        setNotice(`Nilai praktek tersimpan untuk ${nilai.length} santri.`);
        await load();
      } else {
        const grades = Object.entries(draft).filter(([, v]) => v !== '' && Number.isFinite(Number(v))).map(([sid, v]) => ({ session_id: Number(sid), poin: Number(v) }));
        await api('/sessions/grading', { method: 'POST', body: { exam_id: Number(examId), question_id: current.id, grades } });
        setDraft({});
        setNotice(`Nilai Soal ${current.urutan} tersimpan untuk ${grades.length} santri.`);
        const fresh = await load();
        if (andNext && fresh) goNext(fresh.soal);
      }
      setTimeout(() => setNotice(''), 4000);
    } catch (e) {
      setNotice(e.message || 'Gagal menyimpan nilai.');
    } finally {
      setSaving(false);
    }
  };

  const rows = (current?.jawaban || []).filter((j) => !onlyPending || !j.dinilai);
  const totalPending = items.reduce((a, x) => a + x.belum_dinilai, 0);
  const title = data?.exam ? [data.exam.mapel || data.exam.judul, data.exam.tipe].filter(Boolean).join(' · ') : '';

  return (
    <>
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <button type="button" onClick={() => nav('/admin/daftar-ujian')} className="flex w-fit cursor-pointer items-center gap-2 text-sm text-th-grey hover:text-ink"><i className="fi fi-rr-arrow-left text-xs" aria-hidden="true" /> Daftar Ujian</button>
          <h1 className="font-title text-3xl font-bold md:text-4xl">Koreksi per Soal</h1>
          <p className="text-sm text-th-grey">{title}{data && ` · ${totalPending > 0 ? `${totalPending} jawaban belum dinilai` : 'semua jawaban sudah dinilai'}`}</p>
        </div>
        <button type="button" onClick={() => nav(`/admin/daftar-ujian/${examId}?tab=jawaban`)} className="flex h-10 w-fit cursor-pointer items-center gap-2 rounded-xl border border-line bg-primary px-4 text-sm text-th-grey hover:bg-page"><i className="fi fi-rr-users" aria-hidden="true" /> Lihat per santri</button>
      </header>
      {error && <p role="alert" className="rounded-lg bg-th-rose/20 px-3 py-2 text-sm text-th-rose-darker">{error}</p>}
      {!data ? (!error && <p className="text-sm text-th-grey">Memuat...</p>) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line px-6 py-12 text-center text-th-grey">
          <i className="fi fi-rr-list-check text-3xl text-th-offgrey" aria-hidden="true" />
          <p className="text-lg font-medium">Tidak ada soal esai atau isian</p>
          <p className="text-sm">Soal pilihan ganda sudah dinilai otomatis.</p>
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[240px_1fr]">
          <nav aria-label="Daftar soal" className="flex flex-col gap-1 rounded-2xl border border-line bg-primary p-2 lg:sticky lg:top-4">
            {items.map((x) => {
              const active = x.id === current?.id;
              return (
                <button key={x.id} type="button" aria-current={active ? 'true' : undefined} onClick={() => pick(x.id)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm ${active ? 'bg-th-blue/40 font-semibold text-th-blue-darker' : 'text-th-grey hover:bg-page'}`}>
                  {x.isPraktek ? <span>Nilai Praktek<span className="ml-2 text-xs font-normal">IT</span></span> : <span>Soal {x.urutan}<span className="ml-2 text-xs font-normal capitalize">{x.tipe}</span></span>}
                  {x.belum_dinilai > 0 ? <span className="rounded-full bg-th-yellow/60 px-2 py-0.5 text-xs font-semibold text-ink">{x.belum_dinilai}</span> : <i className="fi fi-rr-check text-xs text-th-green-dark" aria-label="Sudah dinilai" />}
                </button>
              );
            })}
          </nav>
          {current && (
            <section aria-labelledby="judul-soal" className="flex min-w-0 flex-col gap-4">
              {isPraktek ? (
                <div className="flex flex-col gap-3 rounded-2xl border border-line bg-primary p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 id="judul-soal" className="text-lg font-semibold">Nilai Praktek</h2>
                    <label className="flex items-center gap-2 text-sm text-th-grey">Poin maksimal
                      <input type="number" inputMode="decimal" min={0} max={1000} aria-label="Poin maksimal praktek" value={praktekMax === null ? (current.max_poin > 0 ? fmt(current.max_poin) : '') : praktekMax}
                        onChange={(e) => setPraktekMax(e.target.value)} className="h-9 w-20 rounded-lg border border-line bg-primary px-2 text-right text-sm font-semibold tabular-nums outline-none focus:border-th-blue-dark" />
                    </label>
                  </div>
                  <p className="text-base">Isi nilai praktek tiap santri. Nilai akhir = Pilgan + Essai + Praktek.</p>
                  {max <= 0 && <p className="rounded-lg bg-th-yellow/40 px-3 py-2 text-sm">Isi dulu poin maksimal praktek, misalnya 30.</p>}
                </div>
              ) : (
                <div className="flex flex-col gap-3 rounded-2xl border border-line bg-primary p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 id="judul-soal" className="text-lg font-semibold">Soal {current.urutan}</h2>
                    <span className="text-sm text-th-grey">Poin maksimal <b className="text-ink">{fmt(current.max_poin)}</b>{!current.manual && ' · dinilai otomatis, bisa diubah'}</span>
                  </div>
                  <p className="text-base whitespace-pre-wrap">{current.pertanyaan}</p>
                  {current.gambar && <img src={current.gambar} alt="Gambar soal" className="max-h-56 w-fit rounded-xl object-contain" />}
                  {current.kunci && <p className="rounded-lg bg-th-green/20 px-3 py-2 text-sm"><span className="text-th-grey">Kunci / pedoman: </span>{current.kunci}</p>}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-th-grey">
                  <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} className="size-4 accent-th-blue-dark" />Hanya yang belum dinilai ({current.belum_dinilai})
                </label>
                <span className="text-xs text-th-grey">Tekan Enter untuk pindah ke santri berikutnya</span>
              </div>
              {notice && <p role="status" className="rounded-lg bg-th-green/25 px-3 py-2 text-sm text-ink">{notice}</p>}
              {rows.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-line px-5 py-8 text-center text-sm text-th-grey">{current.jawaban.length === 0 ? 'Belum ada santri yang mengumpulkan ujian ini.' : 'Semua jawaban untuk soal ini sudah dinilai.'}</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {rows.map((j, i) => {
                    const changed = draft[j.session_id] !== undefined;
                    const value = changed ? draft[j.session_id] : j.dinilai || !j.terjawab ? fmt(j.poin ?? 0) : '';
                    const half = Math.round((max / 2) * 100) / 100;
                    return (
                      <li key={j.session_id} className={`flex flex-col gap-3 rounded-2xl border bg-primary p-4 md:flex-row md:items-start ${changed ? 'border-th-blue-dark' : 'border-line'}`}>
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <p className="flex flex-wrap items-center gap-x-2 text-sm">
                            <span className="font-medium">{j.nama}</span>
                            <span className="text-xs text-th-grey">{[j.kelas && `Kelas ${j.kelas}`, j.nis && `NIS ${j.nis}`].filter(Boolean).join(' · ')}</span>
                            {!j.dinilai && !changed && <span className="rounded-full bg-th-yellow/50 px-2 py-0.5 text-xs text-ink">Belum dinilai</span>}
                          </p>
                          {isPraktek ? <p className="text-xs text-th-grey">{j.rincian}</p>
                            : j.terjawab ? <p dir="auto" className="rounded-lg bg-page px-3 py-2 text-sm whitespace-pre-wrap">{j.jawaban}</p>
                              : <p className="text-sm text-th-offgrey italic">Tidak dijawab</p>}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {[{ l: '0', v: 0 }, { l: '½', v: half }, { l: 'Penuh', v: max }].map((b) => (
                            <button key={b.l} type="button" onClick={() => setDraft((d) => ({ ...d, [j.session_id]: fmt(b.v) }))}
                              className={`h-9 cursor-pointer rounded-lg border px-2.5 text-xs font-medium ${value !== '' && Number(value) === Number(b.v) ? 'border-th-blue-dark bg-th-blue/40 text-th-blue-darker' : 'border-line text-th-grey hover:bg-page'}`}>{b.l}</button>
                          ))}
                          <input type="number" inputMode="decimal" min={0} max={max} step="0.5" aria-label={`Poin ${j.nama}`} data-grade-index={i} value={value}
                            onChange={(e) => setDraft((d) => ({ ...d, [j.session_id]: e.target.value }))}
                            onBlur={(e) => {
                              const v = e.target.value;
                              if (v !== '' && Number(v) > max) setDraft((d) => ({ ...d, [j.session_id]: fmt(max) }));
                              if (v !== '' && Number(v) < 0) setDraft((d) => ({ ...d, [j.session_id]: '0' }));
                            }}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); document.querySelector(`[data-grade-index="${i + 1}"]`)?.focus(); } }}
                            className="h-9 w-16 rounded-lg border border-line bg-primary px-2 text-right text-sm tabular-nums outline-none focus:border-th-blue-dark" />
                          <span className="text-xs text-th-grey">/ {fmt(max)}</span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
              <div className="sticky bottom-4 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-line bg-primary/95 p-3 shadow-sm backdrop-blur">
                <span className="mr-auto px-2 text-sm text-th-grey">{pending > 0 ? `${pending} nilai belum disimpan` : 'Tidak ada perubahan'}</span>
                <button type="button" disabled={saving || pending === 0} onClick={() => save(false)} className="h-10 cursor-pointer rounded-xl border border-line px-4 text-sm text-th-grey hover:bg-page disabled:cursor-default disabled:opacity-50">Simpan</button>
                <button type="button" disabled={saving} onClick={() => save(true)} className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-th-blue-dark bg-th-blue px-4 text-sm font-semibold text-th-blue-darker hover:brightness-95 disabled:cursor-wait disabled:opacity-50">
                  {saving ? 'Menyimpan...' : isPraktek ? 'Simpan nilai praktek' : pending > 0 ? 'Simpan & soal berikutnya' : 'Soal berikutnya'}<i className="fi fi-rr-arrow-right text-xs" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
