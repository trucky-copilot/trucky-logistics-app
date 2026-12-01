// Pantalla de suscripción bloqueada (cuenta con plan real verificado en Stripe):
// cancelada o con pago pendiente, contracargo abierto, o no se pudo confirmar.
// Solo informa: el servidor sigue rechazando toda operación protegida.
import { CreditCard, ShieldAlert, HelpCircle, Mail, ExternalLink, LogOut } from 'lucide-react';
import { TruckyWordmark } from '@/components/TruckyLogo';
import { supportMailto } from '@/lib/support';

const TEXTOS = {
  LIVE_PAYMENT_REQUIRED: {
    icon: CreditCard,
    es: ['Tu suscripción no está activa', 'La suscripción de esta cuenta fue cancelada o tiene un pago pendiente. Tus datos siguen guardados.', 'Para volver a usar Trucky, escríbenos y te ayudamos a reactivarla. No crees otra suscripción.'],
    en: ['Your subscription is not active', 'This account\'s subscription was cancelled or has a pending payment. Your data is still saved.', 'To use Trucky again, write to us and we will help you reactivate it. Do not create another subscription.'],
  },
  LIVE_PAYMENT_DISPUTED: {
    icon: ShieldAlert,
    es: ['Acceso suspendido', 'Hay un reclamo (contracargo) abierto sobre el pago de esta cuenta.', 'El acceso vuelve cuando el reclamo se resuelva. Si tienes dudas, escríbenos.'],
    en: ['Access suspended', 'There is an open dispute (chargeback) on this account\'s payment.', 'Access returns once the dispute is resolved. If you have questions, write to us.'],
  },
  DEFAULT: {
    icon: HelpCircle,
    es: ['Verifica tu suscripción', 'No pudimos confirmar una suscripción vigente para esta cuenta y empresa.', 'Si ya pagaste, no crees otra suscripción: escríbenos y lo revisamos.'],
    en: ['Check your subscription', 'We could not confirm an active subscription for this account and company.', 'If you already paid, do not create another subscription: write to us and we will check it.'],
  },
};

export default function SubscriptionBlockedScreen({ code, locale = 'en', email = '', onLogout }) {
  const en = locale === 'en';
  const t = TEXTOS[code] || TEXTOS.DEFAULT;
  const [titulo, texto, ayuda] = en ? t.en : t.es;
  const Icono = t.icon;
  const soporte = supportMailto({ locale, email, asunto: en ? `Trucky subscription (${code || 'check'})` : `Suscripción Trucky (${code || 'revisión'})` });

  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-t-bg-deep">
      <section className="max-w-md w-full rounded-2xl border border-border bg-t-bg-surface p-6 sm:p-8 text-center shadow-popover space-y-5">
        <TruckyWordmark imgClass="h-7" className="mx-auto" />
        <div className="w-14 h-14 rounded-2xl bg-t-action-primary/15 border border-t-action-primary/30 text-t-text-accent flex items-center justify-center mx-auto">
          <Icono className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-foreground">{titulo}</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">{texto}</p>
          <p className="text-sm text-muted-foreground leading-relaxed">{ayuda}</p>
        </div>
        <div className="space-y-2.5">
          <a href={soporte}
            className="w-full h-11 rounded-full bg-t-action-primary hover:bg-t-action-primary-hover text-sm font-semibold text-white inline-flex items-center justify-center gap-2">
            <Mail className="w-4 h-4" /> {en ? 'Write to support' : 'Escribir a soporte'}
          </a>
          <a href="https://www.trucky-ai.com" target="_blank" rel="noopener noreferrer"
            className="w-full h-11 rounded-full border border-border bg-t-action-secondary hover:bg-t-action-secondary-hover text-sm font-semibold text-foreground inline-flex items-center justify-center gap-2">
            {en ? 'Go to trucky-ai.com' : 'Ir a trucky-ai.com'} <ExternalLink className="w-4 h-4" />
          </a>
          {onLogout && (
            <button type="button" onClick={onLogout}
              className="w-full h-10 rounded-full text-xs font-semibold text-muted-foreground hover:text-foreground inline-flex items-center justify-center gap-2">
              <LogOut className="w-3.5 h-3.5" /> {en ? 'Sign out' : 'Cerrar sesión'}
            </button>
          )}
        </div>
        {code && <p className="text-[11px] text-muted-foreground/70">{en ? 'Reference' : 'Referencia'}: {code}</p>}
      </section>
    </main>
  );
}
