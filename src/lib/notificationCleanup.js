// QA 7-dic: al borrar una carga, camión, conductor o broker, se borran también los
// avisos guardados que apuntan a ese registro y se avisa a la campana y a la página
// de Notificaciones para que se actualicen al instante.
import { base44 } from '@/api/base44Client';

export async function limpiarAvisosDe(tipo, id) {
  if (id) {
    try {
      const avisos = await base44.entities.Notification.filter({ referencia_id: id });
      await Promise.all((avisos || [])
        .filter((n) => !tipo || !n.referencia_tipo || n.referencia_tipo === tipo)
        .map((n) => base44.entities.Notification.delete(n.id).catch(() => {})));
    } catch (_) { /* si falla, la alerta igual se oculta porque el registro ya no existe */ }
  }
  window.dispatchEvent(new CustomEvent('notifications-updated'));
}
