/**
 * Corrección del tipo de pieza en el formulario real (backend:
 * POST /api/admin/piezas/:id/tipo, database/007_correccion_tipo.sql).
 *
 * El encargado tiene la decisión final: el tipo se puede corregir en un
 * borrador (también el creado por «Analizar con IA») y en una ficha aprobada
 * o publicada. Antes de aplicar se informa qué datos se retiran, si la ficha
 * vuelve a borrador y si su publicación se pausa. Nunca se consulta a la IA.
 *
 * Funciones puras (sin DOM): las prueba pruebas/cambio-tipo.test.mjs.
 */
import { esc } from '../ui/componentes.js';
import { CAMPOS_FICHA, aplica, fichaAValores } from '../servicios/adaptadores.js';

/** Etiquetas de respaldo para campos que el formulario del tipo nuevo no muestra. */
const ETIQUETAS = Object.freeze({
  denominacion: 'Denominación', codigoCatalogo: 'Código de catálogo', anioInicio: 'Año', anioFin: 'Año final', era: 'Era',
  tipoEmision: 'Tipo de emisión', idMaterial: 'Material', idGraduador: 'Graduador', pesoGramos: 'Peso (g)', fineza: 'Fineza',
  tipoEmisor: 'Tipo de emisor', tematicas: 'Temáticas', tipoMedalla: 'Tipo de medalla', paisesVarios: 'Países varios',
  contenidoOnzaTroy: 'Contenido (oz troy)', metalReferencia: 'Metal de referencia', factorIncremento: 'Factor de incremento',
  precioAutomatico: 'Precio automático',
});
export const etiquetaRespaldo = (campo) => ETIQUETAS[campo] ?? campo;

const tieneValor = (campo, v) => {
  if (campo === 'tematicas') return Array.isArray(v) && v.length > 0;
  if (campo === 'paisesVarios') return v === true;
  if (campo === 'era') return v === 'AC';
  return v !== null && v !== undefined && String(v).trim() !== '';
};
const VACIO = (campo) => (campo === 'tematicas' ? [] : campo === 'paisesVarios' ? false : campo === 'era' ? 'DC' : '');

/** Campos del formulario con valor que el tipo nuevo no admite (lo que se quitaría). */
export function camposIncompatibles(valores, tipoNuevo) {
  return CAMPOS_FICHA.filter((k) => tieneValor(k, valores?.[k]) && !aplica(k, tipoNuevo));
}

/** Valores con el tipo nuevo y sin los campos que ese tipo no admite (formulario sin guardar). */
export function limpiarIncompatibles(valores, tipoNuevo) {
  const v = { ...valores, tipo: tipoNuevo };
  for (const k of camposIncompatibles(valores, tipoNuevo)) v[k] = VACIO(k);
  return v;
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Tras corregir el tipo en el servidor: los valores guardados de la ficha
 * nueva mandan, y se conservan los cambios que el encargado había escrito sin
 * guardar si el tipo nuevo los admite (países y existencias incluidos).
 */
export function fusionarTrasCambio(valoresLocales, fichaAnterior, fichaNueva) {
  const guardados = fichaAValores(fichaAnterior);
  const base = fichaAValores(fichaNueva);
  for (const k of [...CAMPOS_FICHA, 'paises', 'existencias']) {
    if (igual(valoresLocales[k], guardados[k])) continue; // sin cambios locales
    if (k === 'paises' || k === 'existencias' || aplica(k, fichaNueva.tipo)) base[k] = valoresLocales[k];
  }
  return base;
}

/**
 * Contenido del diálogo de confirmación a partir de la vista previa del backend.
 * @param vista    respuesta de corregirTipoPieza(…, { confirmar: false })
 * @param opciones { nombreTipo(t), etiqueta(campo, tipo), texto(campo, valor, tipo), locales: [campo] sin guardar que se quitan }
 */
export function resumenCambioHTML(vista, { nombreTipo = (t) => t, etiqueta = etiquetaRespaldo, texto = (c, v) => String(v), locales = [] } = {}) {
  const de = nombreTipo(vista.tipoAnterior);
  const a = nombreTipo(vista.tipoNuevo);
  const c = vista.conserva ?? {};
  const partes = [`<p>La ficha pasará de <strong>${esc(de)}</strong> a <strong>${esc(a)}</strong>. Se conserva la misma pieza:
    identificador, fotografías, existencias${c.existencias !== undefined ? ` (${esc(c.existencias)} en ${esc(c.ubicaciones)} ${c.ubicaciones === 1 ? 'ubicación' : 'ubicaciones'})` : ''},
    país, precio, historial de precios, favoritos y solicitudes.</p>`];
  const retirar = Object.entries(vista.retirar ?? {});
  if (retirar.length) {
    const nombre = (k) => { const e = etiqueta(k, vista.tipoAnterior); return e && e !== k ? e : etiquetaRespaldo(k); };
    partes.push(`<p>Se retirarán estos datos, que ${esc(a.toLowerCase())} no admite:</p>
      <ul class="lista-cambio-tipo">${retirar.map(([k, v]) => `<li><strong>${esc(nombre(k))}</strong>: ${esc(texto(k, v, vista.tipoAnterior))}</li>`).join('')}</ul>`);
  } else {
    partes.push('<p class="tenue">No hay datos guardados que retirar: todos son compatibles con el tipo nuevo.</p>');
  }
  if (locales.length) {
    partes.push(`<p class="tenue">También se quitarán del formulario valores que escribiste sin guardar: ${esc(locales.map(etiquetaRespaldo).join(', '))}.</p>`);
  }
  if (vista.volveraABorrador) {
    partes.push(`<p class="nota">La ficha está aprobada${vista.codigoAnterior ? ` (código ${esc(vista.codigoAnterior)})` : ''}: volverá a <strong>borrador</strong> y tendrás que revisarla y aprobarla otra vez.
      Al aprobarla se asignará un código nuevo de ${esc(a.toLowerCase())}; el anterior queda en el historial (reimprime sus etiquetas).</p>`);
  }
  if (vista.publicacionPausada) {
    const promos = vista.promocionesVigentes ? ` Sus promociones (${esc(vista.promocionesVigentes)} vigente${vista.promocionesVigentes === 1 ? '' : 's'}) se conservan.` : '';
    partes.push(`<p class="nota">Está publicada: la publicación se <strong>pausará</strong> hasta que la apruebes y la reactives en Publicaciones.${promos}</p>`);
  }
  const ia = vista.sugerenciasIA ?? {};
  if (ia.sinEfecto) {
    partes.push(`<p class="tenue">${esc(ia.sinEfecto)} ${ia.sinEfecto === 1 ? 'sugerencia' : 'sugerencias'} de la IA${ia.confirmacionesSinEfecto ? ` (${esc(ia.confirmacionesSinEfecto)} ya ${ia.confirmacionesSinEfecto === 1 ? 'confirmada' : 'confirmadas'})` : ''}
      dejarán de aplicarse porque no corresponden a ${esc(a.toLowerCase())}; quedan en el historial.</p>`);
  }
  partes.push('<p class="tenue">No se hará ninguna consulta nueva a la IA.</p>');
  return partes.join('\n');
}

/** Aviso tras aplicar la corrección. */
export function textoResultadoCambio(r, { nombreTipo = (t) => t, etiqueta = etiquetaRespaldo } = {}) {
  const a = nombreTipo(r.tipoNuevo);
  const retirados = Object.keys(r.retirar ?? {}).map((k) => { const e = etiqueta(k, r.tipoAnterior); return e && e !== k ? e : etiquetaRespaldo(k); });
  const partes = [`Tipo corregido a ${a}.`];
  if (retirados.length) partes.push(`Se retiraron: ${retirados.join(', ')}.`);
  if (r.volveraABorrador) partes.push('La ficha volvió a borrador: revísala y apruébala de nuevo (recibirá un código nuevo).');
  if (r.publicacionPausada) partes.push('Su publicación quedó pausada: reactívala en Publicaciones después de aprobarla.');
  return partes.join(' ');
}
