import type { ReactNode } from 'react';

interface IconProps {
  className?: string;
}

function LineIcon({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="20"
      height="20"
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

export function SiteIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M4 20h16" />
      <path d="M6 20V8l6-3 6 3v12" />
      <path d="M9 11h1.8M13.2 11H15M9 14.4h1.8M13.2 14.4H15" />
      <path d="M11 20v-3h2v3" />
    </LineIcon>
  );
}

export function LicenseIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <circle cx="7.5" cy="12" r="3.2" />
      <path d="M10.7 12H20" />
      <path d="M16.5 12v3.2" />
      <path d="M19.6 12v2.4" />
    </LineIcon>
  );
}

export function SubscriptionIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <rect x="4" y="6" width="16" height="14" rx="2" />
      <path d="M4 10h16M8 4v4M16 4v4" />
      <path d="M8 14h2M12 14h2M16 14h1" />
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

export function TelemetryIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M4 19h16" />
      <path d="M5.5 19v-3M9.5 19v-6M13.5 19V9M17.5 19V5" />
    </LineIcon>
  );
}

export function RoomsIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M4 20h16" />
      <path d="M7 20V5.5A1.5 1.5 0 0 1 8.5 4h7A1.5 1.5 0 0 1 17 5.5V20" />
      <path d="M14 12h.01" />
    </LineIcon>
  );
}

export function SessionsIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <rect x="9" y="3" width="6" height="10" rx="3" />
      <path d="M6 11a6 6 0 0 0 12 0" />
      <path d="M12 17v4M9 21h6" />
    </LineIcon>
  );
}

export function ReportsIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M4 4v16h16" />
      <path d="M7 15l3.2-4.2 3 2.1L17 7" />
    </LineIcon>
  );
}

export function DevicesIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <rect x="6" y="3" width="12" height="18" rx="2" />
      <path d="M10.5 18h3" />
    </LineIcon>
  );
}

export function QueueIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M4 6h9M4 11h7M4 16h5" />
      <path d="M18 5v9.2" />
      <circle cx="16.1" cy="15.8" r="1.9" />
    </LineIcon>
  );
}

export function SearchIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="M14.7 14.7L20 20" />
    </LineIcon>
  );
}

export function PlaybackIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M7 5.5l7 6.5-7 6.5z" />
      <path d="M17 6v12M20 6v12" />
    </LineIcon>
  );
}

export function VolumeIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M4 10v4h3l4 3.5V6.5L7 10H4z" />
      <path d="M14.5 9.2a4 4 0 0 1 0 5.6" />
      <path d="M17.2 6.8a7.5 7.5 0 0 1 0 10.4" />
    </LineIcon>
  );
}

export function WaitressIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M6 16h12l-1.5-2.2a5.4 5.4 0 0 1-.9-3V9a3.6 3.6 0 0 0-7.2 0v1.8a5.4 5.4 0 0 1-.9 3L6 16z" />
      <path d="M10.2 19a2 2 0 0 0 3.6 0" />
    </LineIcon>
  );
}

export function KaraokeVignette() {
  return (
    <div className="kk-auth-vignette" aria-hidden="true">
      <svg
        viewBox="0 0 260 260"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <path d="M16 20C48 68 78 96 104 118" strokeWidth="1" opacity="0.4" />
        <path d="M244 20C212 68 182 96 156 118" strokeWidth="1" opacity="0.4" />
        <g strokeWidth="1.3" opacity="0.85">
          <ellipse cx="58" cy="132" rx="7" ry="5" transform="rotate(-18 58 132)" />
          <path d="M64.5 129V98" />
          <path d="M64.5 98c8 2.5 10 8.5 5.5 14" />
          <ellipse cx="202" cy="170" rx="6" ry="4.2" transform="rotate(-18 202 170)" />
          <path d="M207.5 167.5v-25" />
          <path d="M207.5 142.5c6.5 2 8 7 4.5 11.5" />
        </g>
        <rect
          className="kk-auth-vignette-cream"
          x="112"
          y="52"
          width="36"
          height="60"
          rx="18"
        />
        <path d="M119 70h22M119 84h22M119 98h22" strokeWidth="1.2" opacity="0.8" />
        <path d="M100 80c0 30 8 42 30 42s30-12 30-42" />
        <path d="M130 122v62" />
        <ellipse cx="130" cy="192" rx="26" ry="7" />
      </svg>
    </div>
  );
}
