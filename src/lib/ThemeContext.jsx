import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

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
    const reducir = root.classList.contains('reduce-motion');
    if (!origen || reducir || typeof document.startViewTransition !== 'function') {
      setThemeState(value);
      return;
    }
    const { x, y } = origen;
    const radio = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    // Ajuste 3-dic (fluidez): sin transiciones de color durante el cambio y con React
    // ya actualizado dentro de la captura, para que el círculo muestre el tema completo.
    root.classList.add('cambiando-tema');
    const transicion = document.startViewTransition(() => {
      flushSync(() => setThemeState(value));
      applyTheme(value);
    });
    transicion.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radio}px at ${x}px ${y}px)`] },
        { duration: 700, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => {});
    transicion.finished.finally(() => root.classList.remove('cambiando-tema'));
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