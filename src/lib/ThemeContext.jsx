import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

// Mismo almacenamiento que lee el script de index.html antes del primer render,
// así el tema no parpadea al cargar.
const STORAGE_KEY = 'trucky-theme';

const ThemeContext = createContext({ theme: 'dark', setTheme: () => {} });

function readStoredTheme() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch (_) {
    return 'dark';
  }
}

function applyTheme(theme) {
  const root = document.documentElement;
  const isLight = theme === 'light';
  root.classList.toggle('light', isLight);
  root.classList.toggle('dark', !isLight);
  root.style.colorScheme = isLight ? 'light' : 'dark';
  root.setAttribute('data-theme', isLight ? 'light' : 'dark');

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isLight ? '#F6F5FA' : '#0E0A19');
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(readStoredTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // C1 (plan 3-dic): `origen` = punto de la pantalla desde donde se abre el nuevo
  // tema en círculo. Sin soporte del navegador o con "Reducir movimiento", el cambio
  // es inmediato, como antes.
  const setTheme = useCallback((next, origen) => {
    const value = next === 'light' ? 'light' : 'dark';
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch (_) {
      // Navegador sin almacenamiento: el tema vale solo para esta sesión.
    }
    const root = document.documentElement;
    const reducir = root.classList.contains('reduce-motion')
      || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!origen || reducir || typeof document.startViewTransition !== 'function') {
      setThemeState(value);
      return;
    }
    const { x, y } = origen;
    const radio = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const transicion = document.startViewTransition(() => applyTheme(value));
    setThemeState(value);
    transicion.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radio}px at ${x}px ${y}px)`] },
        { duration: 550, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => {});
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}