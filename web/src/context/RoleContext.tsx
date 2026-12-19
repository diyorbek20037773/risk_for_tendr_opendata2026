import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { ApiRole, Role } from "../types";
import { tr } from "../lib/i18n";
import { apiRole } from "../api";

const KEY = "risk.role";

export const ROLES: Role[] = ["agency", "inspector", "commission"];

function readRole(): Role {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "commission" || v === "agency" ? v : "inspector";
  } catch {
    return "inspector";
  }
}

interface RoleCtx {
  role: Role;
  /** role the existing backend endpoints / shared pages understand (agency -> inspector) */
  apiRole: ApiRole;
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
  const value = useMemo(() => ({ role, apiRole: apiRole(role), setRole }), [role, setRole]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRole(): RoleCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useRole must be used inside RoleProvider");
  return c;
}

export const ROLE_LABEL: Record<Role, string> = {
  get agency() {
    return tr("Korrupsiyaga qarshi kurashish agentligi");
  },
  get inspector() {
    return tr("Raqobat qo‘mitasi xodimi");
  },
  get commission() {
    return tr("Xarid komissiyasi a’zosi");
  },
};

/** Short label for narrow screens (role switcher button on mobile). */
export const ROLE_SHORT: Record<Role, string> = {
  get agency() {
    return tr("Agentlik");
  },
  get inspector() {
    return tr("Qo‘mita");
  },
  get commission() {
    return tr("Komissiya");
  },
};

/** One-line description shown in the role switcher. */
export const ROLE_HINT: Record<Role, string> = {
  get agency() {
    return tr("Manfaatlar to‘qnashuvi, affillanganlik va korrupsiya xavfi");
  },
  get inspector() {
    return tr("VM-653: raqobatni cheklashning 25 indikatori");
  },
  get commission() {
    return tr("O‘z tashkilotingiz lotlari: talablar, affillanganlik, tanish-bilishchilik");
  },
};
