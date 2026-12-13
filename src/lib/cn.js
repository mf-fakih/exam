import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Merge Tailwind class lists, letting later classes override earlier ones (like the reference). */
export const cn = (...inputs) => twMerge(clsx(inputs));
