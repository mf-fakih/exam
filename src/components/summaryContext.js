import { createContext, useContext } from 'react';

/** Admin summary (badges + dashboard counters), provided by AdminLayout. */
export const SummaryContext = createContext(null);
export const useAdminSummary = () => useContext(SummaryContext);
