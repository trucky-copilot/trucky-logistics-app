// C3 (ajuste 3-dic): animación de las tarjetas y de cada módulo.
//  - Tarjetas (bg-card, bg-t-bg-surface, paneles t-surface): aparecen deslizándose al
//    entrar en pantalla y se levantan un poco al pasar el mouse.
//  - Filas dentro de los paneles (camiones, alertas, brokers): entran desde la izquierda.
//  - Bloques de cada módulo (hijos directos de la página, marcada con data-pagina):
//    entran uno tras otro al abrir el módulo (Emails, Brokers, Calculadora,
//    Notificaciones, secciones de Configuración…).
// Nada se anima dentro de [data-sin-animacion] (el chat se queda quieto). Con
// "Quitar animaciones" todo se muestra sin movimiento (CSS).
import { useEffect } from 'react';

export const SELECTOR_TARJETA = ':is(div, section, article, li):is(.bg-card, .bg-card\\/60, .bg-t-bg-surface, .t-surface, .t-surface-card):is(.rounded-xl, .rounded-2xl, .rounded-3xl)';
export const SELECTOR_FILA = ':is(.t-surface, .t-surface-card) :is(div, li).rounded-xl.border';
export const SELECTOR_BLOQUE = '[data-pagina] > * > *';

export function useCardReveal(contenedorRef) {
  useEffect(() => {
    const raiz = contenedorRef.current;
    if (!raiz || typeof IntersectionObserver === 'undefined') return undefined;

    const visor = new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        const el = e.target;
        el.classList.add('tarjeta-visible');
        visor.unobserve(el);
        // Después de aparecer, el levantarse con el mouse no debe esperar el retraso.
        setTimeout(() => el.style.setProperty('--retraso', '0ms'), 900);
      }
    }, { root: null, threshold: 0.05 });

    const marcar = (el, tipo) => {
      if (el.dataset.revelada || el.closest('[data-sin-animacion]')) return;
      // Las ventanas emergentes no se animan. Se reconocen por su clase, sin pedirle el
      // estilo al navegador: pedirlo antes de animar hacía que la tarjeta apareciera de golpe.
      if (el.closest('.fixed')) return;
      el.dataset.revelada = '1';
      if (tipo !== 'tarjeta') el.classList.add(tipo === 'fila' ? 'tarjeta-fila' : 'tarjeta-bloque');
      // Retraso según su posición entre hermanos (máximo 6 escalones).
      const hermanos = el.parentElement ? Array.from(el.parentElement.children) : [el];
      const i = Math.min(Math.max(hermanos.indexOf(el), 0), 6);
      el.style.setProperty('--retraso', `${i * 80}ms`);
      el.classList.add('tarjeta-revelar');
      visor.observe(el);
    };
    const tipoDe = (el) => (el.matches(SELECTOR_TARJETA) ? 'tarjeta' : el.matches(SELECTOR_FILA) ? 'fila' : el.matches(SELECTOR_BLOQUE) ? 'bloque' : null);
    const revisar = (nodo) => {
      if (!(nodo instanceof Element)) return;
      const t = tipoDe(nodo);
      if (t) marcar(nodo, t);
      nodo.querySelectorAll(`${SELECTOR_TARJETA}, ${SELECTOR_FILA}, ${SELECTOR_BLOQUE}`).forEach((el) => {
        const te = tipoDe(el);
        if (te) marcar(el, te);
      });
    };

    revisar(raiz);
    const mutaciones = new MutationObserver((lista) => {
      for (const m of lista) {
        if (m.type === 'childList') m.addedNodes.forEach(revisar);
        // Un bloque que se vuelve tarjeta al cambiar de clase (ej. al terminar de cargar).
        else if (m.target instanceof Element && m.target.matches(SELECTOR_TARJETA)) marcar(m.target, 'tarjeta');
      }
    });
    mutaciones.observe(raiz, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    return () => { mutaciones.disconnect(); visor.disconnect(); };
  }, [contenedorRef]);
}
