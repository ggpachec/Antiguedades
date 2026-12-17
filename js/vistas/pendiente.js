/**
 * Avisos de funciones sin backend todavía (modo real, fase 6B). Se muestran
 * en lugar de la función: no hay datos simulados ni éxitos fingidos.
 * Fase 9: registro, «Mi cuenta», etiquetas, solicitudes y página de inicio ya
 * usan el backend; quedan la sala virtual y la recuperación por correo.
 */
import { esc, dialogo } from '../ui/componentes.js';
import { cambiarModo } from '../config/entorno.js';

export const PENDIENTES = {
  sala: ['Sala virtual', 'La sala virtual todavía usa las piezas de la demostración. Se conectará al catálogo real en una fase posterior; mientras tanto puedes recorrerla en el modo de demostración.'],
  recuperar: ['Recuperar contraseña', 'La recuperación de contraseña por correo se habilitará cuando el negocio contrate un servicio de envío de correos. Si ya ingresaste, puedes cambiarla desde «Mi cuenta» › «Perfil y preferencias». Si la olvidaste, escribe al local por los medios de contacto del pie de página.'],
};

/** Panel «pendiente de integración». `demo`: ofrece abrir la misma ruta en el modo de demostración. */
export function vistaPendiente(c, clave, { volver = '#inicio', demo = true } = {}) {
  const [titulo, texto] = PENDIENTES[clave] ?? ['Función pendiente', 'Esta función se habilitará en una fase posterior.'];
  c.innerHTML = `<div class="envoltura seccion"><div class="vacio pendiente">
    <p class="eyebrow">Pendiente de integración</p><h2>${esc(titulo)}</h2><p class="tenue">${esc(texto)}</p>
    <div class="fila-botones" style="justify-content:center"><a class="btn btn-pri" href="${esc(volver)}">Volver</a>
    ${demo ? '<button class="btn btn-sec" data-ver-demo>Ver en la demostración</button>' : ''}</div></div></div>`;
  c.querySelector('[data-ver-demo]')?.addEventListener('click', () => cambiarModo('simulado'));
}

/** Diálogo breve para acciones sin backend (favoritos, solicitudes). */
export function avisoPendiente(titulo, texto) {
  dialogo(titulo, `<p class="tenue">${esc(texto)}</p><p class="nota nota-info">Mientras tanto, puedes escribir al local por los medios de contacto del pie de página.</p>
    <div class="fila-botones"><button class="btn btn-pri" data-cerrar>Entendido</button></div>`, { ancho: 460 });
}
