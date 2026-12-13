import { Children, cloneElement, isValidElement, useState } from 'react';
import { cn } from '../lib/cn';
import { COPYRIGHT } from '../lib/format';

export function Card({ children, className = '', ...props }) {
  return (
    <div {...props} className={cn('flex h-38 flex-col rounded-2xl border-0 bg-primary p-4', className)}>
      {children}
    </div>
  );
}

export function Badge({ children, className = '' }) {
  return (
    <span className={cn('inline-flex items-center justify-center gap-1.5 rounded-lg border-[1.2px] bg-th-blue px-3 py-1.5 text-xs font-medium whitespace-nowrap text-th-blue-darker', className)}>
      {children}
    </span>
  );
}

export function Button({ children, className = '', type = 'button', ...props }) {
  return (
    <button
      type={type}
      {...props}
      className={cn(
        'flex cursor-pointer items-center justify-center rounded-lg bg-th-blue px-4 py-2 text-sm leading-[100%] font-medium text-th-blue-darker transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function SearchInput({ className = '', placeholder = 'Cari Mapel...', ...props }) {
  return (
    <div className={cn('flex h-full w-70 items-center gap-2.5 rounded-lg border border-line bg-white px-4', className)}>
      <i className="fi fi-br-search -mb-1.5 text-lg text-th-offgrey" aria-hidden="true" />
      <input
        type="text"
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full border-none bg-transparent text-sm text-slate-900 outline-none placeholder:text-th-offgrey"
        {...props}
      />
    </div>
  );
}

/** Segmented control; children are <SegmentedItem value=...>. */
export function Segmented({ children, value, onChange, className = '' }) {
  const first = Children.toArray(children).find(isValidElement)?.props.value ?? 0;
  const [inner, setInner] = useState(first);
  const controlled = value !== undefined;
  const current = controlled ? value : inner;
  return (
    <div role="tablist" className={cn('flex w-55.25 items-center justify-between rounded-lg border border-line bg-white p-1', className)}>
      {Children.map(children, (child, i) => {
        if (!isValidElement(child)) return child;
        const v = child.props.value ?? i;
        return cloneElement(child, {
          isActive: current === v,
          onClick: () => {
            if (!controlled) setInner(v);
            onChange?.(v);
          },
        });
      })}
    </div>
  );
}

export function SegmentedItem({ children, isActive, onClick, className = '' }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={!!isActive}
      onClick={onClick}
      className={cn(
        'flex h-7.5 cursor-pointer items-center justify-center rounded-md px-4 text-sm font-medium text-th-blue-darker transition-colors duration-200 ease-in-out',
        isActive ? 'bg-th-blue' : 'bg-transparent',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Checkbox({ label, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm select-none">
      <span className="relative flex size-5">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="peer size-5 cursor-pointer appearance-none rounded-sm border-2 border-line bg-primary transition-all duration-200 checked:border-th-blue checked:bg-th-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-th-blue-dark"
        />
        <i className="fi fi-rr-check pointer-events-none absolute inset-0 flex size-5 scale-0 items-center justify-center text-th-blue-darker transition-transform duration-200 peer-checked:scale-100" />
      </span>
      {label}
    </label>
  );
}

/** One answer option (A/B/C/... or 1/2/3 for multi-select). */
export function OptionItem({ label, children, isSelected = false, status, disabled = false, onClick, className = '' }) {
  const correct = status === 'correct' || (isSelected && !status);
  const wrong = status === 'wrong';
  return (
    <div
      role={disabled ? undefined : 'button'}
      aria-pressed={disabled ? undefined : isSelected}
      tabIndex={disabled ? -1 : 0}
      onClick={disabled ? undefined : onClick}
      onKeyDown={(e) => {
        if (disabled || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        onClick?.();
      }}
      className={cn(
        'flex w-full flex-row items-center gap-3 rounded-2xl bg-primary px-4 py-3 text-left transition-all duration-200 ease-in-out',
        disabled ? 'cursor-default' : 'cursor-pointer',
        correct ? 'border-[1.2px] border-th-blue-dark bg-th-blue' : wrong ? 'border-[1.2px] border-th-rose' : 'border-[1.2px] border-line',
        className,
      )}
    >
      <div
        className={cn(
          'flex size-13 shrink-0 items-center justify-center rounded-md text-base font-medium transition-all duration-200 ease-in-out',
          correct ? 'border-[1.2px] border-th-blue-dark bg-primary text-th-blue'
            : wrong ? 'border-[1.2px] border-th-rose-dark bg-th-rose text-th-rose-darker'
              : 'border-[1.2px] border-line bg-page text-th-grey',
        )}
      >
        {label}
      </div>
      <span className={cn('text-base break-words transition-colors duration-200 ease-in-out', correct ? 'text-primary' : 'text-ink')}>{children}</span>
    </div>
  );
}

export function OptionGroup({ children, className = '', value, onChange, multiple = false, numbered = false }) {
  const items = Children.toArray(children);
  const labels = numbered ? items.map((_, i) => String(i + 1)) : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const isSel = (i) => (multiple ? Array.isArray(value) && value.includes(i) : value === i);
  const toggle = (i) => {
    if (!multiple) return onChange?.(i);
    const cur = Array.isArray(value) ? value : [];
    onChange?.(cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]);
  };
  return (
    <div className={className} role={multiple ? 'group' : 'radiogroup'}>
      {items.map((child, i) => (isValidElement(child)
        ? cloneElement(child, { label: child.props.label ?? labels[i], isSelected: isSel(i), onClick: () => toggle(i) })
        : child))}
    </div>
  );
}

export function AnswerInput({ value, onChange, placeholder = 'Ketik Jawabanmu disini ...', multiline = true, rows = 3, className = '', inputRef, ...props }) {
  const [focused, setFocused] = useState(false);
  const Tag = multiline ? 'textarea' : 'input';
  return (
    <div
      className={cn(
        'flex min-h-19 w-full items-center rounded-2xl border-[1.2px] border-line bg-th-offwhite px-8 transition-colors duration-200 ease-in-out',
        props.readOnly ? 'py-6' : multiline ? 'py-8' : 'py-4',
        focused && !props.readOnly && 'bg-primary',
        className,
      )}
    >
      <Tag
        ref={inputRef}
        dir="auto"
        {...props}
        {...(value === undefined ? {} : { value })}
        {...(multiline ? { rows } : { type: 'text' })}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder={placeholder}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className={cn('h-full w-full border-0 bg-transparent p-0 [text-align:inherit] outline-none focus:outline-none focus-visible:outline-none', props.readOnly && multiline && 'resize-none')}
      />
    </div>
  );
}

/** Small square radio used in the question editor / answer review. */
export function OptionDot({ isSelected = false, isWrong = false, as: Tag = 'span', className = '', ...props }) {
  const on = isWrong ? 'border-th-rose bg-th-rose' : 'border-th-blue-dark bg-th-blue';
  const dot = isWrong ? 'bg-th-rose-darker' : 'bg-th-blue-dark';
  return (
    <Tag className={cn('flex size-5 shrink-0 items-center justify-center rounded-lg border-[1.2px]', isSelected ? on : 'border-line bg-primary', className)} {...props}>
      {isSelected && <span className={cn('size-2 rounded-sm', dot)} aria-hidden="true" />}
    </Tag>
  );
}

export function BackIcon({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 27 27" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M8 8H16.2333C18.8659 8 21 10.1341 21 12.7667C21 15.3992 18.8659 17.5333 16.2333 17.5333H8M11.2684 21L8 17.5333L11.2684 14.0667" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </svg>
  );
}

export function Copyright({ className = 'text-sm font-light text-th-grey' }) {
  return <p className={className}>{COPYRIGHT}</p>;
}

/** Overlay wrapper for dialogs: closes on backdrop click / Escape. */
export function Modal({ children, onClose, className = '', labelledBy, role = 'dialog', backdrop = 'bg-black/25 backdrop-blur-sm' }) {
  return (
    <div
      className={cn('fixed inset-0 z-50 flex items-center justify-center p-4', backdrop)}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose?.(); }}
    >
      <div role={role} aria-modal="true" aria-labelledby={labelledBy} className={cn('animate-fade-in', className)}>
        {children}
      </div>
    </div>
  );
}

export function Notice({ tone = 'success', children, onClose, className = '' }) {
  const tones = {
    success: 'bg-th-green/25 text-ink',
    error: 'bg-th-rose/20 text-th-rose-darker',
    info: 'bg-th-blue/20 text-th-blue-darker',
    warning: 'bg-th-yellow/30 text-ink',
  };
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm', tones[tone], className)}>
      <span>{children}</span>
      {onClose && (
        <button type="button" aria-label="Tutup pemberitahuan" onClick={onClose} className="cursor-pointer text-th-grey hover:text-ink">
          <i className="fi fi-rr-cross-small" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
