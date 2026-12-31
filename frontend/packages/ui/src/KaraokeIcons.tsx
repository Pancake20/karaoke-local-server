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

function NavIcon({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function DashboardIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </NavIcon>
  );
}

export function PlayCircleIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M10.2 8.9l5 3.1-5 3.1z" />
    </NavIcon>
  );
}

export function RoomTypesIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <path d="M12 3.8l8 4-8 4-8-4 8-4z" />
      <path d="M4 11.8l8 4 8-4" />
      <path d="M4 15.8l8 4 8-4" />
    </NavIcon>
  );
}

export function TransactionsIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <rect x="3.5" y="6" width="17" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M7 9.6h.01M17 14.4h.01" />
    </NavIcon>
  );
}

export function UsersIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <circle cx="9" cy="8.3" r="3.2" />
      <path d="M3.8 19c.6-3 2.6-4.6 5.2-4.6s4.6 1.6 5.2 4.6" />
      <path d="M15.4 5.5a3.2 3.2 0 0 1 0 5.7" />
      <path d="M17.2 14.6c1.7.6 2.7 2.1 3 4.4" />
    </NavIcon>
  );
}

export function BrandingIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-.9 2-1.8 0-.8-.5-1.2-.5-2 0-1 .8-1.7 1.9-1.7h1.8a3.3 3.3 0 0 0 3.3-3.3c0-4.5-3.8-8.2-8.5-8.2z" />
      <circle cx="8" cy="10" r="0.9" />
      <circle cx="12" cy="7.4" r="0.9" />
      <circle cx="16" cy="10" r="0.9" />
    </NavIcon>
  );
}

export function TenantsIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <rect x="4" y="8" width="16" height="11" rx="2" />
      <path d="M9 8V6.5A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5V8" />
      <path d="M4 12.5h16" />
    </NavIcon>
  );
}

export function PlansIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <path d="M12 3.5l7.5 4v9L12 20.5l-7.5-4v-9l7.5-4z" />
      <path d="M4.5 7.5L12 11.5l7.5-4" />
      <path d="M12 11.5v9" />
    </NavIcon>
  );
}

export function AuditLogIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <rect x="5" y="5" width="14" height="15.5" rx="2" />
      <path d="M9 3.5h6v3H9z" />
      <path d="M8.5 11h7M8.5 14.5h7M8.5 18h4" />
    </NavIcon>
  );
}

export function LogoutIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3" />
      <path d="M14 8l4 4-4 4" />
      <path d="M18 12H9" />
    </NavIcon>
  );
}

export function SidebarToggleIcon({ collapsed, className }: IconProps & { collapsed: boolean }) {
  return (
    <NavIcon className={className}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M9.5 4.5v15" />
      {collapsed ? <path d="M14 9.5l2.5 2.5-2.5 2.5" /> : <path d="M16.5 9.5L14 12l2.5 2.5" />}
    </NavIcon>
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

export function FnbIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <path d="M5 10h10v4a5 5 0 0 1-10 0v-4z" />
      <path d="M15 11h2.2a2.2 2.2 0 0 1 0 4.4H15" />
      <path d="M7 6.5c0-1 .8-1.5.8-2.5M11 6.5c0-1 .8-1.5.8-2.5" />
      <path d="M4.5 19.5h11" />
    </NavIcon>
  );
}

export function BillIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <path d="M6 3.5h12v17l-2.5-1.4-2.5 1.4-2.5-1.4-2.5 1.4-2-1.4V3.5z" />
      <path d="M9 8.5h6M9 12h6M9 15.5h3.5" />
    </NavIcon>
  );
}

export function ClockIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </NavIcon>
  );
}

export function ClockPlusIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <circle cx="11" cy="12" r="7.5" />
      <path d="M11 8v4l2.5 1.5" />
      <path d="M18.5 15.5v5M16 18h5" />
    </NavIcon>
  );
}

export function BellIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <path d="M6 16.5h12l-1.4-2.3a5.5 5.5 0 0 1-.8-2.9V9.8a3.8 3.8 0 0 0-7.6 0v1.5a5.5 5.5 0 0 1-.8 2.9L6 16.5z" />
      <path d="M10.2 19.5a2 2 0 0 0 3.6 0" />
    </NavIcon>
  );
}

export function VolumeMuteIcon({ className }: IconProps) {
  return (
    <LineIcon className={className}>
      <path d="M4 10v4h3l4 3.5V6.5L7 10H4z" />
      <path d="M15.5 9.5l4.5 5M20 9.5l-4.5 5" />
    </LineIcon>
  );
}

export function MusicCatalogIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <path d="M9 17.5a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0z" />
      <path d="M19 15.5a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0z" />
      <path d="M9 17.5V6.2l10-1.7v11" />
    </NavIcon>
  );
}

export function SunIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </NavIcon>
  );
}

export function MoonIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <path d="M20 14.5A7.5 7.5 0 0 1 9.5 4a7.5 7.5 0 1 0 10.5 10.5z" />
    </NavIcon>
  );
}

export function WalletIcon({ className }: IconProps) {
  return (
    <NavIcon className={className}>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18" />
      <path d="M16 14.5h2" />
    </NavIcon>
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
