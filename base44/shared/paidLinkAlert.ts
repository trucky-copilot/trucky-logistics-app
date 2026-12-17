// Plan B, capa 3 (17-dic-2026): un cliente que PAGÓ nunca debe ver "no tienes una demo
// activa". Si su cuenta no se pudo unir sola a la empresa pagada, getMyPlan responde
// "Estamos activando tu cuenta" y aquí se avisa a los administradores (una vez al día
// por cuenta) con una notificación en la app, para resolverlo sin que el cliente reclame.
import { companiesForEmail, livePaid } from './duplicateAccounts.ts';
import { ADMIN_EMAILS } from './adminAccess.ts';
type Redis = (c: unknown[]) => Promise<any>;

/** ¿Este correo tiene alguna empresa con pago real vigente? */
export async function paidCompanyForEmail(email: string, d: { members: (q: any) => Promise<any[]>; orgs: (q: any) => Promise<any[]> }) {
  const { orgs } = await companiesForEmail(email, d);
  return orgs.some(livePaid);
}

async function hash(v: string) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  return Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

export async function alertAdmins(redis: Redis, db: any, email: string, code: string): Promise<number> {
  const correo = String(email || '').toLowerCase().trim();
  if (!correo) return 0;
  // Un aviso por cuenta cada 24 h (la app consulta cada pocos segundos).
  if (await redis(['SET', `trucky:billing:link-alert:v1:${await hash(correo)}`, '1', 'NX', 'EX', '86400']) !== 'OK') return 0;
  let enviados = 0;
  for (const admin of ADMIN_EMAILS) {
    const rows = (await db.OrganizationMember.filter({ user_email: admin, active: true })) || [];
    const orgId = rows[0]?.organization_id;
    if (!orgId) continue;
    await db.Notification.create({
      organization_id: String(orgId), destinatario: admin, tipo: 'general', prioridad: 'alta', leido: false,
      titulo: 'Cliente con pago que no puede entrar',
      mensaje: `${correo} tiene su plan pagado, pero su cuenta no se pudo unir sola a su empresa (${code}). Revisa sus empresas y membresías en Base44 (Organization / OrganizationMember).`,
    });
    enviados++;
  }
  return enviados;
}
