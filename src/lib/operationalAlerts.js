/**
 * Motor centralizado de Alertas Operacionales para Trucky.
 * Filtra y recopila exclusivamente alertas de nivel ROJO (críticas) y AMARILLO (advertencias)
 * para los 4 módulos operativos: Flotas, Conductores, Brokers y Cargas (+ notificaciones del sistema).
 * 
 * Regla de negocio estricta: "Las notificaciones deben mostrar de todos los módulos que estén
 * en rojo o amarillo en brokers, en flotas, en conductores, en cargas; las verdes no".
 */
import { readPrefs, applyAlertPrefs } from './userPreferences.js';

/**
 * Textos de notificaciones que genera la propia app (no el usuario).
 * Se guardan en la base de datos en el idioma activo en ese momento, así que
 * se traducen al mostrarlos. Para agregar uno nuevo: añade { es, en }.
 */
const SYSTEM_NOTIFICATION_TEXTS = [
  { es: 'Automatización completada', en: 'Automation completed' },
  { es: 'Ya se terminó el proceso, revisa las cargas.', en: 'The process has finished, check your loads.' },
];

function localizeSystemText(text, isEn) {
  if (!text) return text;
  const clean = text.trim().replace(/\.$/, '');
  const match = SYSTEM_NOTIFICATION_TEXTS.find(
    (t) => t.es.replace(/\.$/, '') === clean || t.en.replace(/\.$/, '') === clean
  );
  return match ? (isEn ? match.en : match.es) : text;
}

export function getOperationalAlerts({
  trucks = [],
  drivers = [],
  brokers = [],
  loads = [],
  notifications = [],
  locale = 'es',
  // F3-15 fase 7: preferencias de Configuración → Notificaciones (módulos y días de anticipación).
  prefs = readPrefs().notificaciones,
}) {
  const isEn = locale === 'en';
  const alerts = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // ==========================================
  // 1. FLOTAS (TRUCKS)
  // ==========================================
  trucks.forEach(truck => {
    // 1. ROJO: En mantenimiento
    if (truck.estado === 'mantenimiento') {
      alerts.push({
        id: `truck-maint-${truck.id}`,
        modulo: 'flota',
        moduloLabel: isEn ? 'Fleet' : 'Flota',
        nivel: 'rojo',
        titulo: `${isEn ? 'Truck' : 'Camión'} ${truck.placa}`,
        mensaje: isEn
          ? `In maintenance${truck.conductor_nombre ? ` — Driver: ${truck.conductor_nombre}` : ''}`
          : `En mantenimiento${truck.conductor_nombre ? ` — Conductor: ${truck.conductor_nombre}` : ''}`,
        icon: 'Truck',
        link: '/flota',
        urgent: true,
      });
      return;
    }

    // 2. AMARILLO: En yarda (esperando asignación o ruta)
    if (truck.estado === 'en_yarda') {
      alerts.push({
        id: `truck-yard-${truck.id}`,
        modulo: 'flota',
        moduloLabel: isEn ? 'Fleet' : 'Flota',
        nivel: 'amarillo',
        titulo: `${isEn ? 'Truck' : 'Camión'} ${truck.placa}`,
        mensaje: isEn
          ? `In yard (unassigned/waiting)${truck.conductor_nombre ? ` — Driver: ${truck.conductor_nombre}` : ''}`
          : `En yarda (sin ruta activa)${truck.conductor_nombre ? ` — Conductor: ${truck.conductor_nombre}` : ''}`,
        icon: 'Truck',
        link: '/flota',
        urgent: false,
      });
      return;
    }

    // 3. AMARILLO: Chasis no disponible
    if (truck.chasis_disponible === false) {
      alerts.push({
        id: `truck-chassis-${truck.id}`,
        modulo: 'flota',
        moduloLabel: isEn ? 'Fleet' : 'Flota',
        nivel: 'amarillo',
        titulo: `${isEn ? 'Truck' : 'Camión'} ${truck.placa}`,
        mensaje: isEn
          ? `Chassis unavailable (${truck.chasis_numero || 'N/A'})`
          : `Chasis no disponible (${truck.chasis_numero || 'N/A'})`,
        icon: 'Truck',
        link: '/flota',
        urgent: false,
      });
      return;
    }

    // VERDES: disponible, en_ruta -> Excluidas
  });

  // ==========================================
  // 2. CONDUCTORES (DRIVERS)
  // ==========================================
  drivers.forEach(driver => {
    const driverName = `${driver.nombre || ''} ${driver.apellido || ''}`.trim() || (isEn ? 'Driver' : 'Conductor');

    // 1. ROJO: Conductor en suspensión
    if (driver.estado === 'suspension' || driver.estado === 'suspendido') {
      alerts.push({
        id: `driver-susp-${driver.id}`,
        modulo: 'conductores',
        moduloLabel: isEn ? 'Drivers' : 'Conductores',
        nivel: 'rojo',
        titulo: driverName,
        mensaje: isEn ? 'Driver is suspended' : 'Conductor suspendido',
        icon: 'AlertTriangle',
        link: '/conductores',
        urgent: true,
      });
      return;
    }

    // Documentos (Licencia, Médico, TWIC, HazMat)
    const docFields = [
      { key: 'licencia_vencimiento', label: isEn ? 'License' : 'Licencia' },
      { key: 'medico_vencimiento', label: isEn ? 'Medical' : 'Médico' },
      { key: 'twic_vencimiento', label: 'TWIC' },
      { key: 'hazmat_vencimiento', label: 'HazMat' },
    ];

    // 2. Documentos: UNA alerta por cada documento (QA 3-nov-2026). Antes se
    //    cortaba en el primer vencido, así que con licencia y TWIC vencidos solo
    //    salía la licencia, y los "por vencer" nunca se revisaban si había uno
    //    vencido. Ahora cada documento se evalúa por separado:
    //      ROJO     → vencido
    //      AMARILLO → vence en 60 días o menos
    //    El id incluye el documento, así que no se duplica al recargar y al
    //    actualizar un documento solo desaparece su propia alerta.
    for (const { key, label } of docFields) {
      const dateStr = driver[key];
      if (!dateStr) continue;
      // Fecha local (igual que la tarjeta del conductor): "2026-11-10" no se corre un día por zona horaria.
      const exp = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
      if (Number.isNaN(exp.getTime())) continue;
      exp.setHours(0, 0, 0, 0);
      const diff = Math.round((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      if (diff < 0) {
        alerts.push({
          id: `driver-doc-exp-${driver.id}-${key}`,
          modulo: 'conductores',
          moduloLabel: isEn ? 'Drivers' : 'Conductores',
          nivel: 'rojo',
          titulo: driverName,
          mensaje: isEn
            ? `${label}: EXPIRED ${Math.abs(diff)}d ago (${dateStr})`
            : `${label}: VENCIDO hace ${Math.abs(diff)}d (${dateStr})`,
          icon: 'FileWarning',
          link: '/conductores',
          urgent: true,
        });
      } else if (diff <= 60) {
        alerts.push({
          id: `driver-doc-soon-${driver.id}-${key}`,
          modulo: 'conductores',
          moduloLabel: isEn ? 'Drivers' : 'Conductores',
          nivel: 'amarillo',
          titulo: driverName,
          mensaje: isEn
            ? `${label}: expires in ${diff}d (${dateStr})`
            : `${label}: vence en ${diff}d (${dateStr})`,
          icon: 'FileWarning',
          link: '/conductores',
          urgent: false,
          diasParaVencer: diff,
        });
      }
    }

    // 3. AMARILLO: Conductor de vacaciones (ya no oculta los avisos de documentos)
    if (driver.estado === 'vacaciones') {
      alerts.push({
        id: `driver-vac-${driver.id}`,
        modulo: 'conductores',
        moduloLabel: isEn ? 'Drivers' : 'Conductores',
        nivel: 'amarillo',
        titulo: driverName,
        mensaje: isEn ? 'Driver on vacation' : 'Conductor en vacaciones',
        icon: 'AlertTriangle',
        link: '/conductores',
        urgent: false,
      });
    }

    // VERDES: estado activo y documentos al día -> Excluidas
  });

  // ==========================================
  // 3. BROKERS
  // ==========================================
  brokers.forEach(broker => {
    const brokerName = broker.nombre || (isEn ? 'Broker' : 'Broker');

    // 1. ROJO: Broker Bloqueado
    if (broker.estado === 'bloqueado') {
      alerts.push({
        id: `broker-block-${broker.id}`,
        modulo: 'brokers',
        moduloLabel: 'Brokers',
        nivel: 'rojo',
        titulo: `Broker ${brokerName}`,
        mensaje: isEn
          ? 'Broker is blocked (operational/payment risk)'
          : 'Broker bloqueado (riesgo operativo o de pago)',
        icon: 'Building2',
        link: '/brokers',
        urgent: true,
      });
      return;
    }

    // 2. ROJO: Puntaje de confiabilidad crítico (< 5) cuando no esté ya bloqueado
    if (broker.puntaje_confiabilidad !== undefined && Number(broker.puntaje_confiabilidad) < 5) {
      alerts.push({
        id: `broker-score-crit-${broker.id}`,
        modulo: 'brokers',
        moduloLabel: 'Brokers',
        nivel: 'rojo',
        titulo: `Broker ${brokerName}`,
        mensaje: isEn
          ? `Critical reliability rating: ${broker.puntaje_confiabilidad}/10`
          : `Calificación crítica de confiabilidad: ${broker.puntaje_confiabilidad}/10`,
        icon: 'Building2',
        link: '/brokers',
        urgent: true,
      });
      return;
    }

    // 3. AMARILLO: Estado Precaución
    if (broker.estado === 'precaucion') {
      alerts.push({
        id: `broker-warn-${broker.id}`,
        modulo: 'brokers',
        moduloLabel: 'Brokers',
        nivel: 'amarillo',
        titulo: `Broker ${brokerName}`,
        mensaje: isEn
          ? 'Broker under caution / observation'
          : 'Broker en observación / precaución',
        icon: 'Building2',
        link: '/brokers',
        urgent: false,
      });
      return;
    }

    // 4. AMARILLO: Confiabilidad regular (entre 5 y 6.9)
    if (
      broker.puntaje_confiabilidad !== undefined &&
      Number(broker.puntaje_confiabilidad) >= 5 &&
      Number(broker.puntaje_confiabilidad) < 7
    ) {
      alerts.push({
        id: `broker-score-mod-${broker.id}`,
        modulo: 'brokers',
        moduloLabel: 'Brokers',
        nivel: 'amarillo',
        titulo: `Broker ${brokerName}`,
        mensaje: isEn
          ? `Moderate reliability rating: ${broker.puntaje_confiabilidad}/10`
          : `Confiabilidad moderada: ${broker.puntaje_confiabilidad}/10`,
        icon: 'Building2',
        link: '/brokers',
        urgent: false,
      });
      return;
    }

    // 5. AMARILLO: Términos de pago extendidos (> 45 días)
    if (broker.dias_pago && Number(broker.dias_pago) > 45) {
      alerts.push({
        id: `broker-paydays-${broker.id}`,
        modulo: 'brokers',
        moduloLabel: 'Brokers',
        nivel: 'amarillo',
        titulo: `Broker ${brokerName}`,
        mensaje: isEn
          ? `Extended payment terms: ${broker.dias_pago} days`
          : `Plazo de pago extendido: ${broker.dias_pago} días`,
        icon: 'Building2',
        link: '/brokers',
        urgent: false,
      });
      return;
    }

    // VERDES: activo con puntaje >= 7 y días de pago <= 45 -> Excluidas
  });

  // ==========================================
  // 4. CARGAS (LOADS)
  // Regla estricta: Cada carga emite como máximo 1 sola alerta (la más crítica)
  // ==========================================
  loads.forEach(load => {
    const loadRef = load.numero_referencia
      ? `#${load.numero_referencia}`
      : (load.origen && load.destino ? `${load.origen} → ${load.destino}` : `#${load.id?.slice?.(-4) || 'Carga'}`);
    const loadTitle = `${isEn ? 'Load' : 'Carga'} ${loadRef}`;

    // 1. ROJO: Carga cancelada
    if (load.estado === 'cancelado') {
      alerts.push({
        id: `load-cancel-${load.id}`,
        modulo: 'cargas',
        moduloLabel: isEn ? 'Loads' : 'Cargas',
        nivel: 'rojo',
        titulo: loadTitle,
        mensaje: isEn ? 'Load was cancelled' : 'Carga cancelada',
        icon: 'Package',
        link: '/cargas',
        urgent: true,
      });
      return;
    }

    // 2. ROJO: Entrega retrasada (fecha de entrega pasada y aún no entregada)
    if (load.fecha_entrega && load.estado !== 'entregado') {
      const delivDate = new Date(load.fecha_entrega);
      delivDate.setHours(0, 0, 0, 0);
      if (delivDate < today) {
        alerts.push({
          id: `load-delayed-${load.id}`,
          modulo: 'cargas',
          moduloLabel: isEn ? 'Loads' : 'Cargas',
          nivel: 'rojo',
          titulo: loadTitle,
          mensaje: isEn
            ? `Delivery delayed (scheduled: ${load.fecha_entrega})`
            : `Entrega retrasada (programada: ${load.fecha_entrega})`,
          icon: 'Package',
          link: '/cargas',
          urgent: true,
        });
        return;
      }
    }

    // 3. ROJO: Pérdida financiera proyectada
    if (load.resultado === 'perdida' || (load.ganancia_estimada !== undefined && Number(load.ganancia_estimada) < -50)) {
      alerts.push({
        id: `load-loss-${load.id}`,
        modulo: 'cargas',
        moduloLabel: isEn ? 'Loads' : 'Cargas',
        nivel: 'rojo',
        titulo: loadTitle,
        mensaje: isEn
          ? `Projected financial loss: -$${Math.abs(Math.round(load.ganancia_estimada || 0))}`
          : `Pérdida financiera proyectada: -$${Math.abs(Math.round(load.ganancia_estimada || 0))}`,
        icon: 'Package',
        link: '/cargas',
        urgent: true,
      });
      return;
    }

    // 4. AMARILLO: Carga pendiente de asignación / despacho
    if (load.estado === 'pendiente') {
      alerts.push({
        id: `load-pending-${load.id}`,
        modulo: 'cargas',
        moduloLabel: isEn ? 'Loads' : 'Cargas',
        nivel: 'amarillo',
        titulo: loadTitle,
        mensaje: isEn
          ? `Pending dispatch / assignment (${load.origen || ''} → ${load.destino || ''})`
          : `Pendiente de asignación / despacho (${load.origen || ''} → ${load.destino || ''})`,
        icon: 'Package',
        link: '/cargas',
        urgent: false,
      });
      return;
    }

    // 5. AMARILLO: Margen en break-even
    if (load.resultado === 'break_even') {
      alerts.push({
        id: `load-breakeven-${load.id}`,
        modulo: 'cargas',
        moduloLabel: isEn ? 'Loads' : 'Cargas',
        nivel: 'amarillo',
        titulo: loadTitle,
        mensaje: isEn
          ? `Break-even operating margin (~$${Math.round(load.ganancia_estimada || 0)})`
          : `Margen en break-even (~$${Math.round(load.ganancia_estimada || 0)})`,
        icon: 'Package',
        link: '/cargas',
        urgent: false,
      });
      return;
    }

    // VERDES: entregado, ganancia, en tránsito a tiempo -> Excluidas
  });

  // ==========================================
  // 5. NOTIFICACIONES DEL SISTEMA (BD)
  // ==========================================
  // Prevenir duplicaciones de notificaciones generadas para camiones o conductores
  // que ya cuentan con alerta operativa nativa en este motor.
  const trackedTruckPlates = trucks.map(t => (t.placa || '').toLowerCase().trim()).filter(Boolean);
  const trackedDriverNames = drivers.map(d => `${d.nombre || ''} ${d.apellido || ''}`.toLowerCase().trim()).filter(Boolean);

  notifications.forEach(notif => {
    // Si tiene referencia de entidad directa a Truck o Driver, se omite porque la alerta nativa ya lo cubre
    if (notif.referencia_tipo === 'Truck' || notif.referencia_tipo === 'Driver') {
      return;
    }
    // QA 7-dic: un aviso de una carga o un broker que ya se borró no se muestra.
    if (notif.referencia_id && notif.referencia_tipo === 'Load' && !loads.some((l) => l.id === notif.referencia_id)) return;
    if (notif.referencia_id && notif.referencia_tipo === 'Broker' && !brokers.some((b) => b.id === notif.referencia_id)) return;

    const titleLower = (notif.titulo || '').toLowerCase();
    const msgLower = (notif.mensaje || '').toLowerCase();

    // Omitir si menciona mantenimiento de un camión ya conocido
    const mentionsTruck = trackedTruckPlates.some(placa => placa && (titleLower.includes(placa) || msgLower.includes(placa)));
    if (mentionsTruck && (titleLower.includes('mantenimiento') || titleLower.includes('camion') || titleLower.includes('camión'))) {
      return;
    }

    // Omitir si menciona suspensión o documentos de un conductor ya conocido
    const mentionsDriver = trackedDriverNames.some(name => name && (titleLower.includes(name) || msgLower.includes(name)));
    if (mentionsDriver && (titleLower.includes('suspensi') || titleLower.includes('vencid') || titleLower.includes('conductor'))) {
      return;
    }

    const isError =
      notif.prioridad === 'alta' ||
      notif.prioridad === 'Alta' ||
      notif.tipo === 'documento_vencido' ||
      notif.tipo === 'alerta_tarifa';

    const isWarning =
      notif.prioridad === 'media' ||
      notif.prioridad === 'Media' ||
      notif.tipo === 'retraso_ruta';

    if (isError) {
      alerts.push({
        id: `sys-notif-${notif.id}`,
        modulo: 'sistema',
        moduloLabel: isEn ? 'Notification' : 'Notificación',
        nivel: 'rojo',
        titulo: localizeSystemText(notif.titulo, isEn),
        mensaje: localizeSystemText(notif.mensaje, isEn),
        icon: notif.tipo || 'Bell',
        link: '/notificaciones',
        urgent: true,
        leido: notif.leido,
      });
    } else if (isWarning) {
      alerts.push({
        id: `sys-notif-${notif.id}`,
        modulo: 'sistema',
        moduloLabel: isEn ? 'Notification' : 'Notificación',
        nivel: 'amarillo',
        titulo: localizeSystemText(notif.titulo, isEn),
        mensaje: localizeSystemText(notif.mensaje, isEn),
        icon: notif.tipo || 'Bell',
        link: '/notificaciones',
        urgent: false,
        leido: notif.leido,
      });
    }
    // Prioridad baja o verde -> Excluida
  });

  // ==========================================
  // ORDENAMIENTO: Primero Rojas (críticas), luego Amarillas
  // ==========================================
  return applyAlertPrefs(alerts, prefs).sort((a, b) => {
    if (a.nivel === 'rojo' && b.nivel !== 'rojo') return -1;
    if (a.nivel !== 'rojo' && b.nivel === 'rojo') return 1;
    return 0;
  });
}
