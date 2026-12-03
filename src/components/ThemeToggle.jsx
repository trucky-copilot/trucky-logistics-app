// C1 (plan 3-dic, ajuste 3-dic): botón de luna/sol en la esquina superior. El
// nuevo tema se abre en círculo desde el botón (ThemeContext).
import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/ThemeContext';
import { useLanguage } from '@/lib/LanguageContext';

export default function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const { locale } = useLanguage();
  const oscuro = theme !== 'light';
  const etiqueta = oscuro
    ? (locale === 'en' ? 'Switch to light mode' : 'Cambiar a modo claro')
    : (locale === 'en' ? 'Switch to dark mode' : 'Cambiar a modo oscuro');
  const cambiar = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTheme(oscuro ? 'light' : 'dark', { x: r.left + r.width / 2, y: r.top + r.height / 2 });
  };
  return (
    <button type="button" onClick={cambiar} title={etiqueta} aria-label={etiqueta}
      className="w-10 h-10 rounded-full bg-t-action-secondary hover:bg-t-action-secondary-hover text-t-text-primary flex items-center justify-center transition-colors flex-shrink-0">
      {oscuro ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
    </button>
  );
}
