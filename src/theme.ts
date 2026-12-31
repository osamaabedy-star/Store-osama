export type ThemeMode = 'day' | 'night' | 'calm';

export const THEME_STORAGE_KEY = 'osama_theme_mode_v1';

export const THEME_ORDER: ThemeMode[] = ['day', 'night', 'calm'];

export const THEME_META: Record<ThemeMode, { label: string; hint: string }> = {
  day: { label: 'نهاري', hint: 'الوضع النهاري' },
  night: { label: 'ليلي', hint: 'الوضع الليلي' },
  calm: { label: 'هادئ', hint: 'الوضع الهادئ' },
};

export function loadThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'day';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'night' || raw === 'calm' || raw === 'day') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'day';
}

export function applyThemeMode(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'day') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', mode);
  }
  root.style.colorScheme = mode === 'night' ? 'dark' : 'light';
}

export function nextThemeMode(mode: ThemeMode): ThemeMode {
  const index = THEME_ORDER.indexOf(mode);
  return THEME_ORDER[(index + 1) % THEME_ORDER.length];
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors
  }
}
