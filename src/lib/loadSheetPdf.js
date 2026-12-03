// Ficha en PDF de una carga entregada.
import { effectiveRate, effectiveRpm, effectiveProfit } from './loadRate.js';

const money = (n) => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const puedeGenerarFicha = (load) => load?.estado === 'entregado';

export async function downloadLoadSheetPdf(load, { isEs = true } = {}) {
  if (!puedeGenerarFicha(load)) throw new Error(isEs ? 'Solo para cargas entregadas.' : 'Only for delivered loads.');
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const x = 48; let y = 60;
  const fila = (k, v) => {
    doc.setFont('helvetica', 'bold'); doc.text(k, x, y);
    doc.setFont('helvetica', 'normal');
    const lineas = doc.splitTextToSize(String(v || '--'), 360);
    doc.text(lineas, x + 150, y);
    y += 22 + (lineas.length - 1) * 12;
  };
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
  doc.text(`Trucky · ${isEs ? 'Ficha de carga' : 'Load sheet'}`, x, y); y += 34;
  doc.setFontSize(10);
  fila(isEs ? 'Origen' : 'Origin', load.origen);
  fila(isEs ? 'Destino' : 'Destination', load.destino);
  fila('Broker', load.broker_nombre);
  fila(isEs ? 'Recogida' : 'Pickup', [load.fecha_carga, load.hora_recogida].filter(Boolean).join(' '));
  fila(isEs ? 'Entrega' : 'Delivery', [load.fecha_entrega, load.hora_entrega].filter(Boolean).join(' '));
  fila(isEs ? 'Conductor' : 'Driver', load.conductor_nombre);
  fila(isEs ? 'Millas' : 'Miles', load.millas);
  fila('$/mi', effectiveRpm(load) > 0 ? `$${effectiveRpm(load).toFixed(2)}` : '--');
  fila('Total', money(effectiveRate(load)));
  fila(isEs ? 'Ganancia estimada' : 'Est. profit', money(effectiveProfit(load)));
  fila(isEs ? 'Estado' : 'Status', isEs ? 'Entregado' : 'Delivered');
  doc.setFontSize(8);
  doc.text(`${isEs ? 'Generado' : 'Generated'}: ${new Date().toLocaleString(isEs ? 'es-CO' : 'en-US')}`, x, 750);
  const ruta = `${load.origen || ''}-${load.destino || ''}`.replace(/[^\w]+/g, '_').slice(0, 40);
  doc.save(`Trucky_Carga_${ruta || load.id}.pdf`);
}
