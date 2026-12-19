import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Role } from "../types";
import { tr } from "../lib/i18n";

const KEY = "risk.role";

function readRole(): Role {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "commission" ? "commission" : "inspector";
  } catch {
    return "inspector";
  }
}

interface RoleCtx {
  role: Role;
  setRole: (r: Role) => void;
}

const Ctx = createContext<RoleCtx | null>(null);

export function RoleProvider({ children }: { children: ReactNode }) {
  const [role, setRoleState] = useState<Role>(readRole);
  const setRole = useCallback((r: Role) => {
    setRoleState(r);
    try {
      window.localStorage.setItem(KEY, r);
    } catch {
      /* storage unavailable (private mode): role still switches for this session */
    }
  }, []);
  const value = useMemo(() => ({ role, setRole }), [role, setRole]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRole(): RoleCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useRole must be used inside RoleProvider");
  return c;
}

export const ROLE_LABEL: Record<Role, string> = {
  get inspector() {
    return tr("Qo‘mita inspektori");
  },
  get commission() {
    return tr("Komissiya a’zosi");
  },
};
