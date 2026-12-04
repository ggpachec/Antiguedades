/**
 * Espacio para el logo oficial, a la izquierda del nombre en la cabecera.
 * El archivo se comprueba una sola vez por carga de página: si existe, se muestra;
 * si no, el espacio queda oculto (sin imagen rota ni hueco).
 */
import { LOGO } from '../config/marca.js';
import { esc } from './componentes.js';

let estado = null;   // null: sin comprobar · 'ok': existe · 'falta': no existe

/** HTML del enlace de marca. Conserva el texto, su tipografía y el enlace al inicio. */
export function enlaceMarca() {
  const img = estado === 'ok' ? `<img src="${esc(LOGO.src)}" alt="" decoding="async">` : '';
  return `<a class="logo" href="#inicio"><span class="logo-marca" data-logo-marca ${estado === 'ok' ? '' : 'hidden'}>${img}</span><span class="logo-texto">De Colección</span></a>`;
}

/** Comprueba el archivo del logo y, si existe, lo muestra en todos los espacios de marca. */
export function activarLogo() {
  if (!LOGO.src || estado !== null) return;
  estado = 'cargando';
  const prueba = new Image();
  prueba.onload = () => {
    estado = 'ok';
    document.querySelectorAll('[data-logo-marca]').forEach(caja => {
      caja.innerHTML = `<img src="${esc(LOGO.src)}" alt="" decoding="async">`;
      caja.hidden = false;
    });
  };
  prueba.onerror = () => { estado = 'falta'; };
  prueba.src = LOGO.src;
}
