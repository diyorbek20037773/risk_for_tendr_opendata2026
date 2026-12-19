import type { SVGProps } from "react";
import { IconBuilding, IconCalendar, IconChart, IconCycle, IconDoc, IconLink, IconPin, IconSearch, IconShield, IconUser } from "../Icons";

/* Risks-page icons: the app's coded SVG set (Icons.tsx) plus a few extra drawn in the same 24px / 1.9 stroke style. */

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 16, rest: SVGProps<SVGSVGElement>) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  ...rest,
});

const IconPhone = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M5 4h3.2l1.6 4-2 1.3a11 11 0 0 0 5 5l1.3-2 4 1.6V17a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2Z" />
  </svg>
);
const IconMail = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
    <path d="m4 7 8 6 8-6" />
  </svg>
);
const IconBriefcase = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
    <path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 12.5h17" />
  </svg>
);
const IconSpark = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4M6 6l2.6 2.6M15.4 15.4 18 18M18 6l-2.6 2.6M8.6 15.4 6 18" />
  </svg>
);
const IconDatabase = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <ellipse cx="12" cy="6" rx="7" ry="2.6" />
    <path d="M5 6v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-6" />
  </svg>
);
const IconFolder = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7Z" />
  </svg>
);
const IconAlert = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M10.3 4.3 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z" />
    <path d="M12 9.5v4.5M12 17.2v.1" />
  </svg>
);
const IconMap = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="m3.5 6.5 5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2v-13ZM9 4.5v13M15 6.5v13" />
  </svg>
);
const IconGear = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18" />
  </svg>
);
const IconPulse = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M3 12h4l2-5 4 10 2-5h6" />
  </svg>
);
const IconTrophy = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M8 4.5h8v5a4 4 0 0 1-8 0v-5ZM8 6.5H5a3 3 0 0 0 3 4M16 6.5h3a3 3 0 0 1-3 4M12 13.5v3M8.5 20h7M9.5 20l.5-3.5h4l.5 3.5" />
  </svg>
);

export type RIconKey =
  | "address" | "user" | "director" | "roles" | "link" | "phone" | "mail" | "calendar" | "new" | "building" | "doc" | "search"
  | "shield" | "chart" | "pin" | "alert" | "map" | "database" | "folder" | "gear" | "pulse" | "trophy";

const MAP: Record<RIconKey, (p: P) => React.ReactElement> = {
  address: IconPin, user: IconUser, director: IconBriefcase, roles: IconCycle, link: IconLink, phone: IconPhone, mail: IconMail,
  calendar: IconCalendar, new: IconSpark, building: IconBuilding, doc: IconDoc, search: IconSearch, shield: IconShield,
  chart: IconChart, pin: IconPin, alert: IconAlert, map: IconMap, database: IconDatabase, folder: IconFolder, gear: IconGear,
  pulse: IconPulse, trophy: IconTrophy,
};

export function RIcon({ k, size = 15, ...r }: P & { k: RIconKey }) {
  const C = MAP[k];
  return <C size={size} {...r} />;
}
