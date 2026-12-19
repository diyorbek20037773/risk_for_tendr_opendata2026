import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

const base = (size = 20, rest: SVGProps<SVGSVGElement>) => ({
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

export const IconHome = ({ size, ...r }: P) => (
  <svg {...base(size, r)} fill="currentColor" stroke="none">
    <path d="M11.3 3.3a1 1 0 0 1 1.4 0l8 7.6a1 1 0 0 1-.7 1.7H18v7a1.4 1.4 0 0 1-1.4 1.4h-3.2v-5.3h-2.8V21H7.4A1.4 1.4 0 0 1 6 19.6v-7H4a1 1 0 0 1-.7-1.7l8-7.6Z" />
  </svg>
);
export const IconList = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <rect x="3.2" y="4.6" width="2.8" height="2.8" rx=".6" fill="currentColor" stroke="none" />
    <rect x="3.2" y="10.6" width="2.8" height="2.8" rx=".6" fill="currentColor" stroke="none" />
    <rect x="3.2" y="16.6" width="2.8" height="2.8" rx=".6" fill="currentColor" stroke="none" />
  </svg>
);
export const IconUsers = ({ size, ...r }: P) => (
  <svg {...base(size, r)} fill="currentColor" stroke="none">
    <circle cx="12" cy="7.5" r="3.3" />
    <circle cx="5.6" cy="9" r="2.4" opacity=".75" />
    <circle cx="18.4" cy="9" r="2.4" opacity=".75" />
    <path d="M5.8 19.5c0-3.5 2.8-6 6.2-6s6.2 2.5 6.2 6v.5H5.8v-.5Z" />
    <path d="M1.5 18.8c0-2.6 1.9-4.4 4.3-4.4.5 0 1 .1 1.4.2A7.6 7.6 0 0 0 4.7 20H1.5v-1.2ZM22.5 18.8c0-2.6-1.9-4.4-4.3-4.4-.5 0-1 .1-1.4.2a7.6 7.6 0 0 1 2.5 5.4h3.2v-1.2Z" opacity=".75" />
  </svg>
);
export const IconSearch = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.2-4.2" />
  </svg>
);
export const IconUser = ({ size, ...r }: P) => (
  <svg {...base(size, r)} fill="currentColor" stroke="none">
    <circle cx="12" cy="8" r="4" />
    <path d="M4 20.2C4 16.5 7.6 14 12 14s8 2.5 8 6.2V21H4v-.8Z" />
  </svg>
);
export const IconChevronDown = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);
export const IconArrowRight = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
export const IconArrowLeft = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </svg>
);
export const IconShield = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M12 2.8 4.5 5.6v6c0 4.8 3.2 8.6 7.5 9.8 4.3-1.2 7.5-5 7.5-9.8v-6L12 2.8Z" />
    <path d="m8.8 12 2.3 2.3 4.4-4.6" />
  </svg>
);
export const IconChart = ({ size, ...r }: P) => (
  <svg {...base(size, r)} fill="currentColor" stroke="none">
    <rect x="3" y="11" width="4" height="9" rx="1.2" />
    <rect x="10" y="5" width="4" height="15" rx="1.2" />
    <rect x="17" y="8" width="4" height="12" rx="1.2" />
  </svg>
);
export const IconClock = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
export const IconCoins = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <ellipse cx="12" cy="6" rx="7" ry="2.8" />
    <path d="M5 6v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6" />
    <path d="M5 10v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-4" />
    <path d="M5 14v4c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-4" />
  </svg>
);
export const IconCycle = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5" />
    <path d="M4 4v4.5h4.5" />
    <path d="M4 13a8 8 0 0 0 14.3 4.3L20 15.5" />
    <path d="M20 20v-4.5h-4.5" />
  </svg>
);
export const IconLink = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2" />
    <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" />
  </svg>
);
export const IconDoc = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M7 3h7l5 5v11.5A1.5 1.5 0 0 1 17.5 21h-10A1.5 1.5 0 0 1 6 19.5v-15A1.5 1.5 0 0 1 7.5 3Z" />
    <path d="M14 3v5h5M9 13h6M9 17h4" />
  </svg>
);
export const IconBell = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" />
    <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
  </svg>
);
export const IconInfo = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);
export const IconFlag = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
  </svg>
);
export const IconRefresh = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5" />
    <path d="M20 4v4.5h-4.5" />
  </svg>
);
export const IconX = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const IconCheck = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const IconBuilding = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M4 21V5.5A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5V21M15 10h3.5A1.5 1.5 0 0 1 20 11.5V21M2.5 21h19" />
    <path d="M8 8h3M8 12h3M8 16h3" />
  </svg>
);
export const IconPin = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
    <circle cx="12" cy="10" r="2.4" />
  </svg>
);
export const IconCalendar = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </svg>
);
export const IconPlay = ({ size, ...r }: P) => (
  <svg {...base(size, r)} fill="currentColor" stroke="none">
    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
  </svg>
);
export const IconSend = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z" />
  </svg>
);
export const IconPrint = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M7 9V3.5h10V9M7 17.5H5A1.5 1.5 0 0 1 3.5 16v-5.5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 1-1.5 1.5h-2" />
    <rect x="7" y="14" width="10" height="7" rx="1" />
  </svg>
);
export const IconExternal = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
  </svg>
);
export const IconNetwork = ({ size, ...r }: P) => (
  <svg {...base(size, r)}>
    <circle cx="12" cy="5" r="2.2" />
    <circle cx="5" cy="18" r="2.2" />
    <circle cx="19" cy="18" r="2.2" />
    <circle cx="12" cy="12.5" r="1.6" />
    <path d="M12 7.2v3.7M10.7 13.6 6.6 16.6M13.3 13.6l4.1 3M7.2 18h9.6" />
  </svg>
);
