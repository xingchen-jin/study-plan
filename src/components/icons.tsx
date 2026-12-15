import React from 'react';

type P = { size?: number; className?: string; strokeWidth?: number };

const base = (size = 18, sw = 1.7) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: sw,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const
});

export const IconToday = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);

export const IconLayers = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M12 3l9 5-9 5-9-5 9-5z" />
    <path d="M3 13l9 5 9-5" />
    <path d="M3 17.5l9 5 9-5" opacity=".5" />
  </svg>
);

export const IconChart = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
);

export const IconGear = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-1.8-.3 1.6 1.6 0 00-1 1.5V21a2 2 0 11-4 0v-.1A1.6 1.6 0 008 19.4a1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00.3-1.8 1.6 1.6 0 00-1.5-1H2a2 2 0 110-4h.1A1.6 1.6 0 004.6 8a1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 001.8.3H9a1.6 1.6 0 001-1.5V2a2 2 0 114 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8V9a1.6 1.6 0 001.5 1H22a2 2 0 110 4h-.1a1.6 1.6 0 00-1.5 1z" />
  </svg>
);

export const IconPlus = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconMore = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <circle cx="12" cy="5" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="19" r="1.4" fill="currentColor" stroke="none" />
  </svg>
);

export const IconCheck = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth ?? 2.6)}>
    <path d="M4 12.5l5 5L20 6.5" />
  </svg>
);

export const IconLeft = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

export const IconRight = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M9 5l7 7-7 7" />
  </svg>
);

export const IconDown = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M5 9l7 7 7-7" />
  </svg>
);

export const IconClock = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);

export const IconList = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M9 6h12M9 12h12M9 18h12" />
    <path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth="2.6" />
  </svg>
);

export const IconX = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export const IconCopy = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <rect x="9" y="9" width="12" height="12" rx="2.5" />
    <path d="M15 5.5A2.5 2.5 0 0012.5 3H5.5A2.5 2.5 0 003 5.5v7A2.5 2.5 0 005.5 15" />
  </svg>
);

export const IconEdit = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M4 20h4l10.5-10.5a2.5 2.5 0 10-3.5-3.5L4.5 16.5 4 20z" />
  </svg>
);

export const IconTrash = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13" />
  </svg>
);

export const IconCalendar = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <rect x="3.5" y="5" width="17" height="16" rx="3" />
    <path d="M8 3v4M16 3v4M3.5 10h17" />
  </svg>
);

export const IconPlay = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)} fill="currentColor" stroke="none">
    <path d="M8 5.5v13l11-6.5z" />
  </svg>
);

export const IconPause = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)} fill="currentColor" stroke="none">
    <rect x="7" y="5" width="3.6" height="14" rx="1.2" />
    <rect x="13.4" y="5" width="3.6" height="14" rx="1.2" />
  </svg>
);

export const IconStop = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)} fill="currentColor" stroke="none">
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
);

export const IconBell = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M18 9a6 6 0 10-12 0c0 5-2 6-2 6h16s-2-1-2-6" />
    <path d="M10.5 20a2 2 0 003 0" />
  </svg>
);

export const IconDownload = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M12 3v12M7.5 10.5L12 15l4.5-4.5M4 20h16" />
  </svg>
);

export const IconUpload = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M12 16V4M7.5 8.5L12 4l4.5 4.5M4 20h16" />
  </svg>
);

export const IconFolder = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M3.5 7.5A2.5 2.5 0 016 5h3.6l2 2.5H18a2.5 2.5 0 012.5 2.5v7A2.5 2.5 0 0118 19.5H6A2.5 2.5 0 013.5 17z" />
  </svg>
);

export const IconTarget = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4.5" />
    <circle cx="12" cy="12" r="1" fill="currentColor" />
  </svg>
);

export const IconFlame = ({ size, strokeWidth }: P) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M12 3s5 4.5 5 9a5 5 0 01-10 0c0-1.6.6-2.9 1.4-4 .6 1.2 1.6 1.8 1.6 1.8S11 7 12 3z" />
  </svg>
);
