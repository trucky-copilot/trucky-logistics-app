// F1/F4 (pruebas de seguridad 30-nov): los camiones, conductores, brokers, cargas y
// perfiles se crean SOLO aquí. El servidor identifica al usuario y su empresa, revisa
// su plan (una demo vencida no crea nada) y el tope de la tabla PlanLimit, y crea el
// registro con la sesión de servicio. Antes la app los creaba directo y el límite
// solo lo contaba la pantalla.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { authorizePlanAccess } from '../../shared/entitlements.ts';
import { loadPlanLimits, limitFor } from '../../shared/planLimits.ts';
import { safeProfileKey } from '../../shared/profileCarrier.ts';
import { ENTIDADES, limpiarDatos, empresaPermitida, dentroDelLimite } from '../../shared/recordLimits.ts';

const json = (body: unknown, status = 200) => Response.json(body, { status });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ code: 'METHOD_NOT_ALLOWED' }, 405);
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user?.email) return json({ code: 'UNAUTHORIZED', error: 'No autorizado' }, 401);
    const email = String(user.email).trim().toLowerCase();

    const body = await req.json().catch(() => null);
    const entidad = String(body?.entidad || '');
    const recurso = ENTIDADES[entidad];
    if (!recurso) return json({ code: 'ENTITY_NOT_ALLOWED' }, 400);
    const datos = limpiarDatos(body?.datos);
    if (!datos) return json({ code: 'INVALID_DATA' }, 400);

    // Plan de la cuenta: demo vencida o sin pago verificado = no crea nada (F4).
    const acceso = await authorizePlanAccess(base44, user);
    if (!acceso.allowed) return json({ code: acceso.code, error: acceso.error }, 403);

    const db = base44.asServiceRole.entities;
    const limite = limitFor(await loadPlanLimits(db), acceso.plan, recurso as any);

    if (entidad === 'Profile') {
      const clave = safeProfileKey(body?.datos?.profile_key);
      const nombre = String(datos.name || '').replace(/\s+/g, ' ').trim();
      if (!clave || !nombre || nombre.length > 80) return json({ code: 'INVALID_DATA' }, 400);
      const mios = await db.Profile.filter({ usuario: email });
      if (mios.some((p: any) => String(p.profile_key) === clave)) return json({ code: 'PROFILE_EXISTS' }, 409);
      if (!dentroDelLimite(mios.length, limite)) return json({ code: 'PLAN_LIMIT_REACHED', recurso, limite, error: `Tu plan permite hasta ${limite} perfiles.` }, 403);
      const miembros = await db.OrganizationMember.filter({ user_email: email, active: true });
      const orgId = empresaPermitida(miembros, body?.organization_id);
      if (!orgId) return json({ code: 'ORGANIZATION_REQUIRED' }, 403);
      const record = await db.Profile.create({ name: nombre, color: typeof datos.color === 'string' ? datos.color : 'blue', is_default: clave === '1', usuario: email, profile_key: clave, organization_id: orgId });
      return json({ record });
    }

    const miembros = await db.OrganizationMember.filter({ user_email: email, active: true });
    const orgId = empresaPermitida(miembros, body?.organization_id);
    if (!orgId) return json({ code: 'ORGANIZATION_REQUIRED', error: 'No perteneces a esa empresa.' }, 403);
    const perfil = safeProfileKey(body?.profile_id) || '1';

    // Tope por perfil, igual que lo contaba la pantalla.
    const existentes = await db[entidad].filter({ organization_id: orgId, profile_id: perfil });
    if (!dentroDelLimite(existentes.length, limite)) {
      return json({ code: 'PLAN_LIMIT_REACHED', recurso, limite, error: `Llegaste al límite de tu plan (${limite}).` }, 403);
    }
    const record = await db[entidad].create({ ...datos, organization_id: orgId, profile_id: perfil, owner_email: email });
    return json({ record });
  } catch (error) {
    console.error('[crearRegistro]', error instanceof Error ? error.message : 'error');
    return json({ code: 'CREATE_FAILED', error: 'No se pudo guardar. Intenta de nuevo.' }, 500);
  }
});
