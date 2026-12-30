import { MoonIcon, SunIcon } from './KaraokeIcons';
import { useTheme } from './theme';

export interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const label = isDark ? 'Ganti ke mode terang' : 'Ganti ke mode gelap';

  return (
    <button
      type="button"
      className={`kk-theme-toggle${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={label}
      onClick={() => toggleTheme()}
    >
      {isDark ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}
