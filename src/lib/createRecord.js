// F1/F4 (pruebas de seguridad 30-nov): camiones, conductores, brokers, cargas y
// perfiles se crean por la función crearRegistro, que hace cumplir el tope del plan
// en el servidor. Si se llega al límite, el error trae code = 'PLAN_LIMIT_REACHED'.
import { base44 } from '@/api/base44Client';

export const esLimiteDelPlan = (err) => err?.code === 'PLAN_LIMIT_REACHED';

export async function crearRegistro(entidad, datos, { orgId, profileId } = {}) {
  try {
    const res = await base44.functions.invoke('crearRegistro', {
      entidad,
      datos,
      organization_id: orgId || undefined,
      profile_id: profileId != null ? String(profileId) : undefined,
    });
    if (!res?.data?.record) throw Object.assign(new Error('No se pudo guardar.'), { code: res?.data?.code });
    return res.data.record;
  } catch (err) {
    const data = err?.response?.data;
    if (data?.code) throw Object.assign(new Error(data.error || data.code), { code: data.code, limite: data.limite });
    throw err;
  }
}
