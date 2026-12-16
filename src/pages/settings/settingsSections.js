// F3-15 · Perfil de configuración — las secciones del menú, en el orden del ticket.
//
// status:
//   'ready'    → funciona.
//   'building' → se habilita en una fase siguiente de F3-15 (se ve, pero sin contenido aún).
//   'preview'  → se ve como será, pero los botones aún no hacen nada (C8, plan 3-dic).
//   'disabled' → depende de algo externo (limitación de Base44, mockup, textos
//                legales o comercial): se muestra inhabilitada con "Próximamente".
import {
  User, Building2, CreditCard, Languages, Accessibility, Bell, Mail,
  FileText, Gift, MonitorSmartphone, ShieldCheck, KeyRound, LifeBuoy,
} from 'lucide-react';

export const SETTINGS_SECTIONS = [
  { id: 'perfil', group: 'cuenta', desc: { es: 'Tu nombre y teléfono (y MC/DOT si eres carrier).', en: 'Your name and phone (and MC/DOT if you are a carrier).' }, icon: User, status: 'ready', es: 'Perfil personal', en: 'Personal profile' },
  { id: 'empresa', group: 'cuenta', desc: { es: 'Nombre de la empresa, tipos de camión y la empresa de cada perfil.', en: 'Company name, truck types and each profile\'s company.' }, icon: Building2, status: 'ready', es: 'Empresa y equipos', en: 'Company & equipment' },
  { id: 'plan', group: 'cuenta', desc: { es: 'Tu suscripción, período gratis y cobros.', en: 'Your subscription, free period and charges.' }, icon: CreditCard, status: 'ready', es: 'Mi plan', en: 'My plan' },
  { id: 'idioma', group: 'preferencias', desc: { es: 'Preferencia de idioma de tu cuenta.', en: 'Your account language preference.' }, icon: Languages, status: 'ready', es: 'Idioma', en: 'Language' },
  { id: 'accesibilidad', group: 'preferencias', desc: { es: 'Opciones para facilitar el uso.', en: 'Options that make the app easier to use.' }, icon: Accessibility, status: 'ready', es: 'Accesibilidad', en: 'Accessibility' },
  { id: 'notificaciones', group: 'preferencias', desc: { es: 'Qué avisos quieres recibir.', en: 'Which alerts you want to receive.' }, icon: Bell, status: 'ready', es: 'Notificaciones', en: 'Notifications' },
  { id: 'correos', group: 'herramientas', desc: { es: 'Tus cuentas de Google para enviar y sincronizar correos.', en: 'Your Google accounts to send and sync email.' }, icon: Mail, status: 'ready', es: 'Correos conectados', en: 'Connected email' },
  { id: 'plantillas', group: 'herramientas', desc: { es: 'Tus propias plantillas para los correos del chat.', en: 'Your own templates for chat emails.' }, icon: FileText, status: 'ready', es: 'Plantillas de correo', en: 'Email templates' },
  { id: 'invita', group: 'herramientas', desc: { es: 'Gana 1 mes gratis por cada dispatcher que pague con tu enlace.', en: 'Earn 1 free month for every dispatcher who pays with your link.' }, icon: Gift, status: 'ready', es: 'Invita y gana', en: 'Invite & earn' },
  { id: 'dispositivos', group: 'seguridad', desc: { es: 'Equipos donde tienes la sesión abierta.', en: 'Devices where you are signed in.' }, icon: MonitorSmartphone, status: 'preview', es: 'Mis dispositivos', en: 'My devices',
    reason: { es: 'En evaluación por limitaciones de la plataforma.', en: 'Under review due to platform limitations.' } },
  { id: 'seguridad', group: 'seguridad', desc: { es: 'Verificación en dos pasos.', en: 'Two-step verification.' }, icon: KeyRound, status: 'preview', es: 'Seguridad', en: 'Security',
    reason: { es: 'Verificación en dos pasos: en evaluación por limitaciones de la plataforma.', en: 'Two-step verification: under review due to platform limitations.' } },
  { id: 'privacidad', group: 'seguridad', desc: { es: 'Términos, privacidad y tus datos.', en: 'Terms, privacy and your data.' }, icon: ShieldCheck, status: 'ready', es: 'Privacidad y datos', en: 'Privacy & data' },
  { id: 'ayuda', group: 'soporte', desc: { es: 'Contacto con soporte y preguntas frecuentes.', en: 'Contact support and frequently asked questions.' }, icon: LifeBuoy, status: 'ready', es: 'Ayuda y soporte', en: 'Help & support' },
];

export const SETTINGS_GROUPS = [
  { id: 'cuenta', es: 'Cuenta', en: 'Account' },
  { id: 'preferencias', es: 'Preferencias', en: 'Preferences' },
  { id: 'herramientas', es: 'Herramientas', en: 'Tools' },
  { id: 'seguridad', es: 'Seguridad y privacidad', en: 'Security & privacy' },
  { id: 'soporte', es: 'Soporte', en: 'Support' },
];

export const sectionLabel = (s, locale) => (locale === 'en' ? s.en : s.es);
export const findSection = (id) => SETTINGS_SECTIONS.find((s) => s.id === id);
