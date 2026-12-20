// Jamoa a'zolari (NeoTech) va xakaton haqida qisqa ma'lumot. Bosh sahifaning oxirida, ikkala rolda ham ko'rinadi.
import { tr } from "../lib/i18n";
import { cx, GlassCard } from "./ui";
import { IconCalendar, IconExternal, IconPin, IconShield, IconUsers } from "./Icons";

type Member = {
  name: string;
  role: string;
  badge?: string;
  /** logo: rasm; label: logoda nom yozilmagan bo'lsa yonida ko'rsatiladigan matn */
  orgs?: { name: string; logo: string; label?: boolean }[];
  photo?: string;
  initials: string;
  linkedin: string;
  tint: string;
};

const MEMBERS: Member[] = [
  {
    name: "Shermamatova Maftuna",
    role: "Loyiha menejeri (PM)",
    badge: "PhD",
    orgs: [{ name: "Uzbekistan Lawyers Association", logo: "/team/ula.png", label: true }],
    photo: "/team/maftuna.jpg",
    initials: "MS",
    linkedin: "https://www.linkedin.com/in/maftuna-shermamatova-664579286/",
    tint: "#9a6cf5",
  },
  {
    name: "Ibragimov Diyorbek",
    role: "AI muhandis",
    orgs: [
      { name: "Bojxona qo‘mitasi", logo: "/team/bojxona.png", label: true },
      { name: "LexLab", logo: "/team/lexlab.png" },
    ],
    photo: "/team/diyorbek.jpg",
    initials: "DI",
    linkedin: "https://www.linkedin.com/in/diyorbek-ibragimov-757830338/",
    tint: "#0b4aa8",
  },
  {
    name: "Musayev Eldor",
    role: "Full-stack dasturchi",
    orgs: [{ name: "Kiberxavfsizlik DM", logo: "/team/kiberxavfsizlik.png", label: true }],
    photo: "/team/eldor.jpg",
    initials: "EM",
    linkedin: "https://www.linkedin.com/in/eldor-musayev-366884331/",
    tint: "var(--risk-low)",
  },
];

function LinkedInGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM3 9.75h4v11H3v-11Zm6.5 0h3.8v1.5h.06c.53-1 1.83-2.05 3.77-2.05 4.03 0 4.77 2.65 4.77 6.1v6.45h-4v-5.72c0-1.37-.03-3.12-1.9-3.12-1.9 0-2.2 1.48-2.2 3.02v5.82h-4v-11Z" />
    </svg>
  );
}

function Avatar({ m }: { m: Member }) {
  if (m.photo)
    return (
      <img
        src={m.photo}
        alt={m.name}
        width={88}
        height={88}
        loading="lazy"
        className="size-[88px] shrink-0 rounded-2xl border-2 border-white object-cover shadow-[0_10px_22px_-12px_rgba(25,45,110,0.55)]"
      />
    );
  return (
    <span
      role="img"
      aria-label={m.name}
      className="grid size-[88px] shrink-0 place-items-center rounded-2xl border-2 border-white font-display text-[28px] font-extrabold text-white shadow-[0_10px_22px_-12px_rgba(25,45,110,0.55)]"
      style={{ background: `linear-gradient(150deg, ${m.tint}cc 0%, ${m.tint} 100%)` }}
    >
      {m.initials}
    </span>
  );
}

function MemberCard({ m }: { m: Member }) {
  return (
    <li className="flex min-w-0 items-center gap-4 rounded-2xl border border-white bg-white/70 p-4">
      <Avatar m={m} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="font-display text-[17px] font-bold leading-snug text-ink">{m.name}</h3>
          {m.badge && <span className="rounded-full bg-[#f0eaff] px-2 py-0.5 text-[11.5px] font-bold text-[#5b34c4]">{m.badge}</span>}
        </div>
        <p className="mt-0.5 text-[14px] font-semibold" style={{ color: m.tint }}>
          {tr(m.role)}
        </p>
        {m.orgs && (
          <ul className="mt-1.5 flex flex-wrap items-center gap-1.5" aria-label={tr("Tashkilotlar")}>
            {m.orgs.map((o) => (
              <li key={o.name} title={tr(o.name)} className="flex h-8 items-center gap-1.5 rounded-lg border border-[#e6ebf5] bg-white px-1.5">
                <img src={o.logo} alt={o.label ? "" : tr(o.name)} height={22} loading="lazy" className="h-[22px] w-auto max-w-[96px] object-contain" />
                {o.label && <span className="whitespace-nowrap pr-0.5 text-[12px] font-semibold text-ink-2">{tr(o.name)}</span>}
              </li>
            ))}
          </ul>
        )}
        <a
          href={m.linkedin}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${m.name} — LinkedIn`}
          className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0a66c2] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#0858a8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <LinkedInGlyph size={15} />
          LinkedIn
          <IconExternal size={13} className="opacity-80" />
        </a>
      </div>
    </li>
  );
}

function Fact({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-1.5 rounded-full border border-white bg-white/70 px-3 py-1.5 text-[13px] text-ink-2">
      <span className="shrink-0 text-primary">{icon}</span>
      <span>{children}</span>
    </li>
  );
}

export function TeamSection({ className }: { className?: string }) {
  return (
    <GlassCard id="jamoa" role="region" className={cx("scroll-mt-6 p-5 sm:p-6", className)} aria-labelledby="team-title">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h2 id="team-title" className="flex items-center gap-2.5 font-display text-[20px] font-bold tracking-[-0.01em] text-ink">
            <span className="text-primary">
              <IconUsers size={24} />
            </span>
            {tr("Jamoa: NeoTech")}
          </h2>
          <p className="mt-1 max-w-[62ch] text-[14px] leading-snug text-ink-2">
            {tr("“Open Data Challenge 2026” xakatoni, “Korrupsiyaga qarshi yechimlar” yo‘nalishi. Ochiq ma’lumotlar asosida davlat xaridlaridagi xavf signallarini aniqlaymiz.")}
          </p>
        </div>
        <ul className="flex flex-wrap gap-2 lg:max-w-[680px] lg:justify-end">
          <Fact icon={<IconCalendar size={15} />}>{tr("18–20 dekabr 2026")}</Fact>
          <Fact icon={<IconPin size={15} />}>{tr("IT Park Toshkent, Maxtumquli ko‘chasi, 114A")}</Fact>
          <Fact icon={<IconShield size={15} />}>{tr("Korrupsiyaga qarshi yechimlar")}</Fact>
        </ul>
      </div>
      <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {MEMBERS.map((m) => (
          <MemberCard key={m.name} m={m} />
        ))}
      </ul>
    </GlassCard>
  );
}
