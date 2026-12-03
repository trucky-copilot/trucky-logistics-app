// C8 (plan 3-dic): Seguridad en vista previa. Los controles se ven como serán,
// pero solo avisan "Próximamente".
import React from 'react';
import { ShieldCheck, Smartphone, Mail, LogOut, History } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Card } from './PreferenceControls';
import { PreviewBanner, useProximamente, tx } from './PreviewControls';

export default function SecurityPreview({ locale }) {
  const proximamente = useProximamente(locale);
  const metodos = [
    { id: 'app', icon: Smartphone, title: tx(locale, 'App de autenticación', 'Authenticator app'), desc: tx(locale, 'Google Authenticator, Microsoft Authenticator u otra.', 'Google Authenticator, Microsoft Authenticator or similar.') },
    { id: 'correo', icon: Mail, title: tx(locale, 'Código por correo', 'Email code'), desc: tx(locale, 'Te enviamos un código cada vez que inicias sesión.', 'We email you a code every time you sign in.') },
  ];
  return (
    <div className="space-y-5">
      <PreviewBanner locale={locale} />
      <Card>
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-t-text-accent mt-0.5 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-foreground">{tx(locale, 'Verificación en dos pasos', 'Two-step verification')}</div>
            <div className="text-xs text-muted-foreground">{tx(locale, 'Pide un segundo código al iniciar sesión.', 'Asks for a second code when you sign in.')}</div>
          </div>
          <Switch checked={false} onCheckedChange={proximamente} className="mt-0.5" aria-label={tx(locale, 'Verificación en dos pasos', 'Two-step verification')} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {metodos.map(({ id, icon: Icon, title, desc }) => (
            <button key={id} type="button" onClick={proximamente}
              className="flex items-start gap-3 rounded-lg border border-border px-4 py-3 text-left hover:bg-muted transition-colors">
              <Icon className="w-4 h-4 text-t-text-accent mt-0.5 flex-shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{title}</span>
                <span className="block text-xs text-muted-foreground">{desc}</span>
              </span>
            </button>
          ))}
        </div>
      </Card>
      <Card title={tx(locale, 'Sesiones', 'Sessions')} desc={tx(locale, 'Si perdiste un equipo, cierra la sesión en todos.', 'If you lost a device, sign out everywhere.')}>
        <button type="button" onClick={proximamente}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-full border border-border text-sm text-foreground hover:bg-muted transition-colors">
          <LogOut className="w-4 h-4" />
          {tx(locale, 'Cerrar sesión en todos los dispositivos', 'Sign out of all devices')}
        </button>
      </Card>
      <Card title={tx(locale, 'Actividad de inicio de sesión', 'Sign-in activity')}>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <History className="w-4 h-4 flex-shrink-0" />
          {tx(locale, 'Aquí verás tus últimos ingresos: fecha, equipo y lugar.', 'Your latest sign-ins will show here: date, device and place.')}
        </div>
      </Card>
    </div>
  );
}
