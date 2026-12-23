import { createContext, useContext, useLayoutEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from './ui/admin-registry/button.jsx';

const AdminThemeContext = createContext(null);
// The prepaint check in index.html uses this same local-only preference.
export const ADMIN_THEME_KEY = 'jiwalu_admin_theme';

function readAdminTheme() {
  try {
    return window.localStorage.getItem(ADMIN_THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function AdminTheme({ children }) {
  const [theme, setTheme] = useState(readAdminTheme);
  const [container, setContainer] = useState(null);
  const isDark = theme === 'dark';
  const toggle = () => {
    const next = isDark ? 'light' : 'dark';
    setTheme(next);
    try { window.localStorage.setItem(ADMIN_THEME_KEY, next); } catch { /* Keep this view usable without storage. */ }
  };

  useLayoutEffect(() => {
    // The scoped React surface now owns paint, including on in-app navigation.
    document.getElementById('root')?.removeAttribute('data-admin-prepaint');
  }, []);

  return <AdminThemeContext.Provider value={{ isDark, toggle, container }}>
    <div className="admin-theme" data-admin-theme={theme} ref={setContainer}>{children}</div>
  </AdminThemeContext.Provider>;
}

export function useAdminThemeContainer() {
  return useContext(AdminThemeContext)?.container;
}

export function AdminThemeToggle({ className }) {
  const theme = useContext(AdminThemeContext);
  if (!theme) return null;
  return <Button type="button" variant="ghost" size="icon" className={className}
    data-admin-theme-toggle aria-label="Mode gelap" aria-pressed={theme.isDark}
    title={theme.isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'} onClick={theme.toggle}>
    {theme.isDark ? <Sun className="size-[18px]" aria-hidden="true" /> : <Moon className="size-[18px]" aria-hidden="true" />}
  </Button>;
}
