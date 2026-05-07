import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { listAnthropicModels } from "../api";
import { FALLBACK_MODELS, type AnthropicModel } from "../types";

interface Ctx {
  models: AnthropicModel[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const ModelsContext = createContext<Ctx | null>(null);

export function ModelsProvider({ children }: { children: ReactNode }) {
  const [models, setModels] = useState<AnthropicModel[]>(FALLBACK_MODELS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const live = await listAnthropicModels();
      if (live.length > 0) {
        setModels(sortByCreatedDesc(live));
      }
    } catch (e: unknown) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <ModelsContext.Provider value={{ models, loading, error, refresh }}>
      {children}
    </ModelsContext.Provider>
  );
}

export function useModels() {
  const ctx = useContext(ModelsContext);
  if (!ctx) throw new Error("useModels requires ModelsProvider");
  return ctx;
}

function sortByCreatedDesc(list: AnthropicModel[]): AnthropicModel[] {
  return [...list].sort((a, b) => {
    const aT = a.created_at ? Date.parse(a.created_at) : 0;
    const bT = b.created_at ? Date.parse(b.created_at) : 0;
    return bT - aT;
  });
}
