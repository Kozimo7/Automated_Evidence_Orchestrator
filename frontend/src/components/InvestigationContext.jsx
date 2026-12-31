import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  listInvestigations,
  createInvestigation as apiCreateInvestigation,
  updateInvestigation as apiUpdateInvestigation,
  deleteInvestigation as apiDeleteInvestigation,
} from '../api/client';

const STORAGE_KEY = 'eo_active_investigation';

const InvestigationContext = createContext({
  investigations: [],
  activeInvestigationId: 'all',
  activeInvestigation: null,
  loading: false,
  setActiveInvestigationId: () => {},
  refreshInvestigations: async () => {},
  createInvestigation: async () => {},
  updateInvestigation: async () => {},
  deleteInvestigation: async () => {},
});

export function InvestigationProvider({ children }) {
  const [investigations, setInvestigations] = useState([]);
  const [activeInvestigationId, setActiveIdState] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || 'all';
    } catch {
      return 'all';
    }
  });
  const [loading, setLoading] = useState(true);

  const setActiveInvestigationId = useCallback((id) => {
    const next = id || 'all';
    setActiveIdState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const refreshInvestigations = useCallback(async () => {
    try {
      const data = await listInvestigations();
      const list = Array.isArray(data) ? data : [];
      setInvestigations(list);
      setActiveIdState((curr) => {
        if (curr === 'all' || curr === 'unassigned') return curr;
        if (list.some((inv) => inv.id === curr)) return curr;
        return 'all';
      });
    } catch (err) {
      console.error('Failed to load investigations:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshInvestigations();
  }, [refreshInvestigations]);

  const createInvestigation = useCallback(
    async (payload) => {
      const created = await apiCreateInvestigation(payload);
      await refreshInvestigations();
      setActiveInvestigationId(created.id);
      return created;
    },
    [refreshInvestigations, setActiveInvestigationId]
  );

  const updateInvestigation = useCallback(
    async (id, payload) => {
      const updated = await apiUpdateInvestigation(id, payload);
      await refreshInvestigations();
      return updated;
    },
    [refreshInvestigations]
  );

  const deleteInvestigation = useCallback(
    async (id, deleteFiles = false) => {
      await apiDeleteInvestigation(id, deleteFiles);
      if (activeInvestigationId === id) {
        setActiveInvestigationId('all');
      }
      await refreshInvestigations();
    },
    [activeInvestigationId, setActiveInvestigationId, refreshInvestigations]
  );

  const activeInvestigation =
    activeInvestigationId === 'all' || activeInvestigationId === 'unassigned'
      ? null
      : investigations.find((inv) => inv.id === activeInvestigationId) || null;

  return (
    <InvestigationContext.Provider
      value={{
        investigations,
        activeInvestigationId,
        activeInvestigation,
        loading,
        setActiveInvestigationId,
        refreshInvestigations,
        createInvestigation,
        updateInvestigation,
        deleteInvestigation,
      }}
    >
      {children}
    </InvestigationContext.Provider>
  );
}

export function useInvestigation() {
  return useContext(InvestigationContext);
}
