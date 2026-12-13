import { cn } from '../lib/cn';

const ROWS = [
  ['١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '٠'],
  ['ض', 'ص', 'ث', 'ق', 'ف', 'غ', 'ع', 'ه', 'خ', 'ح', 'ج', 'د'],
  ['ش', 'س', 'ي', 'ب', 'ل', 'ا', 'ت', 'ن', 'م', 'ك', 'ط', 'ذ'],
  ['ئ', 'ء', 'ؤ', 'ر', 'لا', 'ى', 'ة', 'و', 'ز', 'ظ', 'أ', 'إ', 'آ'],
];
const HARAKAT = [
  { ch: 'َ', label: 'Fathah' }, { ch: 'ً', label: 'Fathatain' }, { ch: 'ُ', label: 'Dhammah' },
  { ch: 'ٌ', label: 'Dhammatain' }, { ch: 'ِ', label: 'Kasrah' }, { ch: 'ٍ', label: 'Kasratain' },
  { ch: 'ْ', label: 'Sukun' }, { ch: 'ّ', label: 'Syaddah' }, { ch: 'ٰ', label: 'Alif khanjariyah' },
];
const PUNCT = ['،', '؛', '؟', '.', 'ـ'];
const KEY = 'flex h-11 min-w-0 flex-1 cursor-pointer select-none items-center justify-center rounded-lg border-[1.2px] border-line bg-primary text-xl text-ink transition-colors hover:bg-page active:bg-th-blue active:text-th-blue-darker';
const keepFocus = (e) => e.preventDefault();

function Key({ label, children, className = '', onPress }) {
  return <button type="button" onMouseDown={keepFocus} onClick={onPress} aria-label={label} title={label} className={cn(KEY, className)}>{children}</button>;
}

/** On-screen Arabic keyboard that edits the text at the caret of `inputRef`. */
export function ArabicKeyboard({ inputRef, value = '', onChange, multiline = true, className = '' }) {
  const caret = (pos) => requestAnimationFrame(() => {
    const el = inputRef.current;
    if (el) { el.focus(); el.setSelectionRange(pos, pos); }
  });
  const sel = () => {
    const el = inputRef.current;
    const v = String(value ?? '');
    return !el || el.selectionStart == null ? [v, v.length, v.length] : [v, el.selectionStart, el.selectionEnd];
  };
  const insert = (ch) => {
    const [v, a, b] = sel();
    onChange(v.slice(0, a) + ch + v.slice(b));
    caret(a + ch.length);
  };
  const backspace = () => {
    const [v, a, b] = sel();
    if (a === b) {
      if (a > 0) { onChange(v.slice(0, a - 1) + v.slice(a)); caret(a - 1); }
    } else { onChange(v.slice(0, a) + v.slice(b)); caret(a); }
  };

  return (
    <div dir="rtl" lang="ar" role="group" aria-label="Keyboard Arab" className={cn('flex w-full flex-col gap-1.5 overflow-x-auto rounded-2xl border-[1.2px] border-line bg-th-offwhite p-3', className)}>
      <div className="flex gap-1.5">
        {HARAKAT.map((h) => <Key key={h.ch} label={h.label} onPress={() => insert(h.ch)}><span className="text-3xl leading-none text-ink">{`◌${h.ch}`}</span></Key>)}
        {PUNCT.map((p) => <Key key={p} label={p} onPress={() => insert(p)}>{p}</Key>)}
      </div>
      {ROWS.map((row, i) => (
        <div key={i} className="flex gap-1.5">{row.map((ch) => <Key key={ch} label={ch} onPress={() => insert(ch)}>{ch}</Key>)}</div>
      ))}
      <div className="flex gap-1.5">
        <Key label="Hapus" onPress={backspace} className="flex-[1.5] text-sm text-th-grey"><i className="fi fi-rr-delete -mb-1" aria-hidden="true" /></Key>
        <Key label="Spasi" onPress={() => insert(' ')} className="flex-[5] text-sm text-th-grey">مسافة</Key>
        {multiline && <Key label="Baris baru" onPress={() => insert('\n')} className="flex-[1.5] text-sm text-th-grey"><i className="fi fi-rr-arrow-turn-down-left -mb-1" aria-hidden="true" /></Key>}
      </div>
    </div>
  );
}
