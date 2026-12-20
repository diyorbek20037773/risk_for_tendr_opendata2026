import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from "react-router";
import { ROLE_HINT, ROLE_LABEL, ROLES, useRole } from "../context/RoleContext";
import type { Role } from "../types";
import { cx, DemoPill } from "./ui";
import { search, type SearchResult } from "../api";
import { clean } from "../lib/format";
import { IconBuilding, IconCheck, IconChevronDown, IconDoc, IconHome, IconList, IconNetwork, IconSearch, IconShield, IconUser, IconUsers } from "./Icons";
import { setLang, tr, useLang } from "../lib/i18n";
import { maskName, setMask, useMask } from "../lib/mask";

function Logo() {
  const gid = `logo${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <NavLink to="/" className="flex items-center gap-2 rounded-xl pr-1" aria-label={tr("Risk — bosh sahifa")}>
      <svg width="30" height="34" viewBox="0 0 34 38" aria-hidden>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2f5fe0" />
            <stop offset="1" stopColor="#0f1e45" />
          </linearGradient>
        </defs>
        <path d="M17 1.5 2.5 6.6v10.2c0 9.3 6.1 16.6 14.5 19.7 8.4-3.1 14.5-10.4 14.5-19.7V6.6L17 1.5Z" fill={`url(#${gid})`} />
        <path d="M17 5.6 6.3 9.4v7.5c0 7 4.4 12.6 10.7 15.2 6.3-2.6 10.7-8.2 10.7-15.2V9.4L17 5.6Z" fill="#fff" />
        <path d="m11 18.5 4.2 4.2 7.8-8.4" fill="none" stroke={`url(#${gid})`} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="font-display text-[25px] font-bold tracking-[-0.03em] text-ink">Risk</span>
    </NavLink>
  );
}

type NavItem = { to: string; label: string; icon: typeof IconHome; end?: boolean };

/**
 * Each role sees only its own items; "/" is the role cabinet (pages/RoleCabinet.tsx).
 * Agency: Kabinet · Tarmoq · Ochiq ma'lumot. Raqobat qo'mitasi: Kabinet · Reestr · Navbat · Tarmoq · Fuqarolar · Ochiq ma'lumot.
 * Commission: Kabinet · Lotlarim · Umumiy · Fuqarolar · Ochiq ma'lumot. Group detail pages belong to Tarmoq.
 */
function useNavItems() {
  const { role } = useRole();
  const loc = useLocation();
  const cabinet: NavItem = { to: "/", label: tr("Kabinet"), icon: IconBuilding, end: true };
  const open: NavItem = { to: "/ochiq-malumot", label: tr("Ochiq ma’lumot"), icon: IconDoc };
  const items: NavItem[] =
    role === "agency"
      ? [cabinet, { to: "/tarmoq", label: tr("Tarmoq"), icon: IconNetwork }, open]
      : role === "inspector"
        ? [
            cabinet,
            { to: "/reestr", label: tr("Reestr"), icon: IconHome },
            { to: "/navbat", label: tr("Navbat"), icon: IconList },
            { to: "/tarmoq", label: tr("Tarmoq"), icon: IconNetwork },
            { to: "/fuqaro", label: tr("Fuqarolar"), icon: IconUsers },
            open,
          ]
        : [
            cabinet,
            { to: "/navbat", label: tr("Lotlarim"), icon: IconList },
            { to: "/komissiya-umumiy", label: tr("Umumiy"), icon: IconHome },
            { to: "/fuqaro", label: tr("Fuqarolar"), icon: IconUsers },
            open,
          ];
  // group pages belong to Tarmoq; the Agent jurnali (no own tab) belongs to Navbat
  const on = (to: string, isActive: boolean) =>
    isActive || (to === "/tarmoq" && loc.pathname.startsWith("/guruh/")) || (to === "/navbat" && loc.pathname === "/agent");
  return { items, on };
}

function NavItems() {
  const { items, on } = useNavItems();
  return (
    <nav aria-label={tr("Asosiy menyu")} className="glass-pill flex items-center gap-0.5 p-1 2xl:gap-1">
      {items.map(({ to, label, icon: I, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            cx(
              "relative flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[14px] font-semibold transition-colors duration-200 2xl:gap-2 2xl:px-4 2xl:text-[14.5px]",
              on(to, isActive) ? "pill-active" : "text-ink-2 hover:bg-white/70 hover:text-ink",
            )
          }
        >
          <I size={18} />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

function SearchBox({ className }: { className?: string }) {
  const nav = useNavigate();
  const loc = useLocation();
  const { role } = useRole();
  const [params] = useSearchParams();
  const [q, setQ] = useState(() => (loc.pathname === "/navbat" ? params.get("q") ?? "" : ""));
  const [res, setRes] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLFormElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const inputId = `search${uid}`;
  const listId = `searchlist${uid}`;

  useEffect(() => {
    setQ(loc.pathname === "/navbat" ? params.get("q") ?? "" : "");
    setOpen(false);
  }, [loc.pathname, params]);

  // debounced live search
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setRes(null);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      setBusy(true);
      search(term, role, ctl.signal)
        .then((r) => {
          setRes(r);
          setActive(-1);
        })
        .catch(() => undefined)
        .finally(() => setBusy(false));
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, role]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const options: { key: string; to: string; title: string; sub: string; kind: "lot" | "firm" }[] = [
    ...(res?.lots ?? []).slice(0, 6).map((l) => ({
      key: `l${l.lot_id}`,
      to: `/lot/${encodeURIComponent(l.lot_id)}`,
      title: clean(l.title) || `Lot ${l.lot_id}`,
      sub: [`Lot ${l.lot_id}`, l.region_name, clean(l.customer)].filter(Boolean).join(" · "),
      kind: "lot" as const,
    })),
    ...(res?.firms ?? []).slice(0, 5).map((f, i) => {
      const g = f.group_id ?? f.groups?.[0];
      return {
        key: `f${f.id ?? i}`,
        to: g ? `/guruh/${encodeURIComponent(g)}` : `/navbat?customer=${encodeURIComponent(f.name)}`,
        title: maskName(clean(f.name)),
        sub: g ? `Guruh ${g}` : f.lots ? `${f.lots} ta lot` : "Navbatda qidirish",
        kind: "firm" as const,
      };
    }),
  ];

  const go = (to: string) => {
    setOpen(false);
    nav(to);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (active >= 0 && options[active]) return go(options[active].to);
    const v = q.trim();
    const next = new URLSearchParams(loc.pathname === "/navbat" ? params : undefined);
    if (v) next.set("q", v);
    else next.delete("q");
    go(`/navbat${next.toString() ? `?${next}` : ""}`);
  };

  const showList = open && q.trim().length >= 2;

  return (
    <form ref={boxRef} role="search" onSubmit={submit} className={cx("relative", className)}>
      <label htmlFor={inputId} className="sr-only">
        {tr("Lot, firma yoki STIR bo‘yicha qidirish")}
      </label>
      <IconSearch size={18} className="pointer-events-none absolute left-4 top-1/2 z-10 -translate-y-1/2 text-muted" />
      <input
        id={inputId}
        name="q"
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          else if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(options.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          }
        }}
        placeholder={tr("Lot, firma yoki STIR bo‘yicha qidirish")}
        className="glass-pill h-10 w-full pl-11 pr-4 text-[14.5px] text-ink placeholder:text-muted focus:bg-white/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        enterKeyHint="search"
      />
      {showList && (
        <div id={listId} role="listbox" aria-label={tr("Qidiruv natijalari")} className="glass-strong fade-up absolute inset-x-0 z-50 mt-2 max-h-[60vh] overflow-y-auto p-1.5">
          {busy && !res && <div className="px-3 py-3 text-[14px] text-muted">{tr("Qidirilmoqda…")}</div>}
          {res && options.length === 0 && <div className="px-3 py-3 text-[14px] text-muted">{tr("Hech narsa topilmadi. Enter — navbatda qidirish.")}</div>}
          {options.map((o, i) => (
            <button
              key={o.key}
              id={`${listId}-${i}`}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => go(o.to)}
              className={cx("flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left", i === active ? "bg-primary-soft" : "hover:bg-white")}
            >
              <span className={cx("grid size-8 shrink-0 place-items-center rounded-lg", o.kind === "lot" ? "bg-[#e7eeff] text-primary" : "bg-[#f0eaff] text-[#5b34c4]")}>
                {o.kind === "lot" ? <IconList size={16} /> : <IconUsers size={16} />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold text-ink">{o.title}</span>
                <span className="block truncate text-[12.5px] text-muted">{o.sub}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

function RoleSwitcher() {
  const { role, setRole } = useRole();
  const masked = useMask();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choose = (r: Role) => {
    setOpen(false);
    if (r === role) return;
    setRole(r);
    nav("/");
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Rol: ${ROLE_LABEL[role]}. Almashtirish`}
        onClick={() => setOpen((o) => !o)}
        className="glass-pill flex h-10 items-center gap-1.5 px-2.5 text-[14px] font-semibold text-ink hover:bg-white/90 sm:gap-2 sm:px-4"
      >
        <span className="text-primary">
          <IconUser size={19} />
        </span>
        <span className="hidden max-w-[9.5rem] truncate sm:inline">{ROLE_LABEL[role]}</span>
        <IconChevronDown size={16} className={cx("text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul role="listbox" aria-label={tr("Rolni tanlang")} className="glass-strong fade-up absolute right-0 z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] p-1.5">
          {ROLES.map((r) => (
            <li key={r}>
              <button
                type="button"
                role="option"
                aria-selected={role === r}
                onClick={() => choose(r)}
                className={cx(
                  "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-primary-soft/70",
                  role === r && "bg-primary-soft/60",
                )}
              >
                <span className="mt-0.5 w-4 text-primary">{role === r && <IconCheck size={16} />}</span>
                <span>
                  <span className="block text-[14px] font-semibold text-ink">{ROLE_LABEL[r]}</span>
                  <span className="block text-[12px] leading-snug text-muted">{ROLE_HINT[r]}</span>
                </span>
              </button>
            </li>
          ))}
          {role !== "commission" && (
            <li className="mt-1 border-t border-[#e6ebf5] pt-1">
              <button
                type="button"
                role="switch"
                aria-checked={masked}
                onClick={() => setMask(!masked)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-primary-soft/70"
              >
                <span className={cx("relative h-5 w-9 shrink-0 rounded-full transition-colors", masked ? "bg-primary" : "bg-[#cfd8ea]")} aria-hidden>
                  <span className={cx("absolute top-0.5 size-4 rounded-full bg-white shadow transition-[left]", masked ? "left-[18px]" : "left-0.5")} />
                </span>
                <span>
                  <span className="block text-[14px] font-semibold text-ink">{tr("Demo niqobi")}</span>
                  <span className="block text-[12px] leading-snug text-muted">{tr("Barcha firma nomlari “Firma A/B…” bo‘lib ko‘rinadi")}</span>
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function LangSwitch() {
  const lang = useLang();
  return (
    <div className="glass-pill inline-flex h-10 shrink-0 items-center gap-0.5 p-1 text-[12.5px] font-bold" role="group" aria-label="Til / Язык">
      {(["uz", "ru"] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => setLang(l)}
          className={cx("grid h-8 min-w-8 place-items-center rounded-full px-2 uppercase transition-colors", lang === l ? "pill-active" : "text-ink-2 hover:text-ink")}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState<"dark" | "light">(() => (document.documentElement.dataset.theme === "light" ? "light" : "dark"));
  const ref = useRef<HTMLButtonElement>(null);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    const apply = () => {
      document.documentElement.dataset.theme = next;
      setTheme(next);
      window.dispatchEvent(new Event("risk-theme-change"));
    };
    try { localStorage.setItem("risk.theme", next); } catch { /* storage may be disabled */ }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const api = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    const b = ref.current;
    if (!reduced && api.startViewTransition && b) {
      const r = b.getBoundingClientRect();
      document.documentElement.style.setProperty("--theme-x", `${r.left + r.width / 2}px`);
      document.documentElement.style.setProperty("--theme-y", `${r.top + r.height / 2}px`);
      api.startViewTransition(apply);
    } else apply();
  };
  const label = tr(theme === "dark" ? "Yorug‘ mavzuga o‘tish" : "Qorong‘i mavzuga o‘tish");
  return (
    <button ref={ref} type="button" onClick={toggle} aria-label={label} title={label}
      className="glass-pill grid size-10 shrink-0 place-items-center text-accent transition-colors hover:text-ink">
      <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        {theme === "dark"
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M20.2 15.1A8.3 8.3 0 0 1 8.9 3.8 8.5 8.5 0 1 0 20.2 15.1Z" />}
      </svg>
    </button>
  );
}

function TopBar() {
  return (
    <header className="relative z-40 mx-auto w-full max-w-[1480px] px-4 pt-4 sm:px-6 lg:px-8 lg:pt-5">
      {/* Desktop */}
      <div className="glass-shell hidden items-center gap-4 rounded-[28px] px-4 py-3 xl:flex 2xl:gap-6">
        <div className="flex items-center gap-3">
          <Logo />
          <DemoPill />
        </div>
        <div className="ml-1 2xl:ml-6">
          <NavItems />
        </div>
        <SearchBox className="ml-auto hidden w-full max-w-[230px] min-[1440px]:block min-[1680px]:max-w-[380px]" />
        <div className="ml-auto flex items-center gap-2 2xl:gap-3">
          <RoleSwitcher />
          <ThemeToggle />
          <LangSwitch />
        </div>
      </div>
      {/* Mobile / tablet */}
      <div className="glass-shell flex flex-col gap-3 rounded-[24px] p-3 xl:hidden">
        <div className="flex items-center gap-2">
          <Logo />
          <DemoPill />
          <div className="ml-auto flex min-w-0 items-center gap-1">
            <RoleSwitcher />
            <ThemeToggle />
            <LangSwitch />
          </div>
        </div>
        <SearchBox />
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mx-auto flex w-full max-w-[1480px] items-center justify-center gap-2 px-4 pb-6 pt-4 text-center text-[12.5px] text-muted sm:px-6">
      <IconShield size={16} className="shrink-0 text-primary" />
      <span>{tr("Natijalar xavf signali, ayblov emas. Yakuniy qarorni inson qabul qiladi.")}</span>
    </footer>
  );
}

/** Mobile / tablet bottom tab bar (screen10). Hidden on lot pages, which have their own sticky action bar. */
function TabBar() {
  const { items, on } = useNavItems();
  return (
    <nav aria-label={tr("Asosiy menyu (mobil)")} className="no-print glass-strong fixed inset-x-3 bottom-3 z-40 flex gap-1 !rounded-[26px] p-1.5 xl:hidden" style={{ paddingBottom: "max(0.375rem, env(safe-area-inset-bottom))" }}>
      {items.map(({ to, label, icon: I, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            cx(
              "flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[20px] text-center font-semibold leading-tight transition-colors duration-200",
              items.length > 5 ? "text-[11px]" : "text-[12px]",
              on(to, isActive) ? "pill-active" : "text-ink-2 hover:bg-white/70",
            )
          }
        >
          <I size={20} className="shrink-0" />
          <span className="line-clamp-2 max-w-full px-0.5 [overflow-wrap:anywhere]">{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function Layout() {
  const loc = useLocation();
  const lang = useLang(); // re-render the whole shell on language change
  const masked = useMask();
  const onLot = loc.pathname.startsWith("/lot/");
  useEffect(() => {
    if (!loc.hash) window.scrollTo(0, 0); // hash targets (e.g. /#malumot-oqimi) scroll themselves
  }, [loc.pathname, loc.hash]);
  return (
    <div className="dark-app relative isolate flex min-h-dvh flex-col">
      <div className="bg-blobs" aria-hidden />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
        {tr("Asosiy mazmunga o‘tish")}
      </a>
      <TopBar />
      <main id="main" className="mx-auto w-full max-w-[1480px] flex-1 px-4 pb-24 pt-5 xl:pb-4 sm:px-6 lg:px-8 lg:pt-6">
        <div key={`${lang}-${masked ? 1 : 0}`} className="contents">
          <Outlet />
        </div>
      </main>
      <Footer />
      <div className="h-24 xl:hidden" aria-hidden />
      {!onLot && <TabBar />}
    </div>
  );
}
