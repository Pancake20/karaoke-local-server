import type { ReactNode } from 'react';

interface IconProps {
  className?: string;
}

function LineIcon({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function CloudIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M7 18a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17.2 9.2 3.8 3.8 0 0 1 17 18H7z" />
      <path d="M9 14h6M12 11v6" />
    </LineIcon>
  );
}

export function ServerIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <rect x="4" y="4" width="16" height="6" rx="1.5" />
      <rect x="4" y="14" width="16" height="6" rx="1.5" />
      <path d="M7 7h.01M7 17h.01M11 7h4M11 17h4" />
    </LineIcon>
  );
}

export function ReceiptIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M6 3h12v18l-3-1.3-3 1.3-3-1.3-3 1.3V3z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </LineIcon>
  );
}

export function TabletIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M10.5 18h3" />
      <path d="M9 8h6M9 11h4" />
    </LineIcon>
  );
}

export function KioskIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <rect x="3" y="4" width="18" height="12" rx="1.5" />
      <path d="M8 20h8M12 16v4" />
      <path d="M8 8l3 2.5L8 13z" />
    </LineIcon>
  );
}

export function PaletteIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M12 3a9 9 0 1 0 0 18h1.2a1.8 1.8 0 0 0 1.3-3.05 1.8 1.8 0 0 1 1.3-3.05H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3z" />
      <path d="M7.5 9h.01M10 6.5h.01M14 6.5h.01M16.5 9h.01" />
    </LineIcon>
  );
}

export function KeyIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <circle cx="7.5" cy="12" r="3.2" />
      <path d="M10.7 12H20" />
      <path d="M16.5 12v3.2M19.6 12v2.4" />
    </LineIcon>
  );
}

export function CheckIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M5 12.5l4.2 4.2L19 7" />
    </LineIcon>
  );
}

export function MenuIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </LineIcon>
  );
}

export function CloseIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M6 6l12 12M18 6L6 18" />
    </LineIcon>
  );
}

export function StageVignette({ className }: IconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 320 240"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M18 12c28 38 52 66 78 88" strokeWidth="1" opacity="0.45" />
      <path d="M302 12c-28 38-52 66-78 88" strokeWidth="1" opacity="0.45" />
      <path d="M26 12c18 48 38 82 62 108" strokeWidth="1" opacity="0.25" />
      <path d="M294 12c-18 48-38 82-62 108" strokeWidth="1" opacity="0.25" />
      <rect x="145" y="52" width="30" height="54" rx="15" />
      <path d="M151 68h18M151 80h18M151 92h18" strokeWidth="1.1" opacity="0.8" />
      <path d="M132 82c0 27 8 38 28 38s28-11 28-38" />
      <path d="M160 120v50" />
      <ellipse cx="160" cy="178" rx="24" ry="6" />
      <ellipse cx="86" cy="126" rx="6" ry="4.2" transform="rotate(-18 86 126)" />
      <path d="M91.5 123.5v-24M91.5 99.5c6 2 7.5 6.5 4 10.5" strokeWidth="1.2" opacity="0.85" />
      <ellipse cx="238" cy="146" rx="5" ry="3.5" transform="rotate(-18 238 146)" />
      <path d="M242.5 144v-20M242.5 124c5 1.7 6.3 5.5 3.4 8.8" strokeWidth="1.2" opacity="0.85" />
    </svg>
  );
}
