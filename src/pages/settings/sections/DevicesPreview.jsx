// C8 (plan 3-dic): Mis dispositivos en vista previa. Solo muestra el equipo actual
// (leído del navegador); no se inventan otros equipos.
import React from 'react';
import { Monitor, Smartphone, LogOut } from 'lucide-react';
import { Card } from './PreferenceControls';
import { PreviewBanner, useProximamente, describirEquipo, tx } from './PreviewControls';

export default function DevicesPreview({ locale }) {
  const proximamente = useProximamente(locale);
  const equipo = describirEquipo(undefined, locale);
  const Icon = equipo.movil ? Smartphone : Monitor;
  return (
    <div className="space-y-5">
      <PreviewBanner locale={locale} />
      <Card
        title={tx(locale, 'Sesiones abiertas', 'Active sessions')}
        desc={tx(locale, 'Equipos donde tienes la sesión iniciada.', 'Devices where you are signed in.')}
      >
        <div className="flex items-center gap-3 rounded-lg border border-border px-4 py-3">
          <Icon className="w-5 h-5 text-t-text-accent flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-foreground truncate">{equipo.texto}</div>
            <div className="text-xs text-muted-foreground">{tx(locale, 'Activo ahora', 'Active now')}</div>
          </div>
          <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-primary/15 text-t-text-accent">
            {tx(locale, 'Sesión actual', 'Current session')}
          </span>
        </div>
        <button type="button" onClick={proximamente}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-full border border-border text-sm text-foreground hover:bg-muted transition-colors">
          <LogOut className="w-4 h-4" />
          {tx(locale, 'Cerrar sesión en los demás dispositivos', 'Sign out of other devices')}
        </button>
      </Card>
    </div>
  );
}
