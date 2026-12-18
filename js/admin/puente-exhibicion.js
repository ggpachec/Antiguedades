/**
 * Puente entre el INVENTARIO (catálogo de la tienda) y la EXHIBICIÓN educativa.
 *
 *  Inventario → exhibición: al guardar una ficha, el encargado puede agregarla a una época de la
 *    exhibición. Se abre «Nueva pieza educativa» con los datos y las fotos de la ficha, vinculada
 *    a ella (relación INVENTARIO).
 *  Exhibición → inventario: en la pieza educativa, la casilla «Crear su ficha en el inventario»
 *    abre «Nueva ficha» con los datos y las fotos; al guardarla, la pieza educativa queda vinculada.
 *
 * Los datos viajan en sessionStorage (solo la pestaña actual, se borran al usarlos). Las fotos
 * viajan como data URL comprimidas para no depender de URLs firmadas que vencen.
 */
import * as api from '../servicios/api.js';
import { esc, $, dialogo, toast } from '../ui/componentes.js';

const A_EXHIBICION = 'decoleccion.puente.exhibicion';
const A_INVENTARIO = 'decoleccion.puente.inventario';
const SALA_DE_TIPO = { moneda: 'monedas', loteMoneda: 'monedas', billete: 'billetes', loteBillete: 'billetes', medalla: 'medallas', loteMedalla: 'medallas' };
const TIPO_DE_SALA = { monedas: 'moneda', billetes: 'billete', medallas: 'medalla' };

const guardar = (clave, v) => { try { sessionStorage.setItem(clave, JSON.stringify(v)); return true; } catch { toast('No hay espacio para pasar las fotos; se pasarán solo los datos.', 'error'); return false; } };
function tomar(clave) {
  try { const v = JSON.parse(sessionStorage.getItem(clave) ?? 'null'); sessionStorage.removeItem(clave); return v; } catch { return null; }
}

/** Convierte una URL de imagen (asset, blob, data o firmada) en data URL JPEG reducida; null si no se puede leer. */
export async function aDataUrl(src, lado = 1200) {
  if (!src) return null;
  if (String(src).startsWith('data:image/')) return src;
  try {
    const r = await fetch(src);
    if (!r.ok) return null;
    const bmp = await createImageBitmap(await r.blob());
    const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.85);
  } catch { return null; }
}
export async function dataUrlAArchivo(dataUrl, nombre = 'foto.jpg') {
  const b = await (await fetch(dataUrl)).blob();
  return new File([b], nombre, { type: b.type || 'image/jpeg' });
}

/* ------------------------- Inventario → exhibición ------------------------- */
/**
 * Pregunta si la ficha recién guardada se agrega a la exhibición.
 * @param ficha { id, tipo, nombre?, denominacion?, pais?, anio?, material?, descripcion? }
 * @param fotos URLs de las fotos en orden (anverso, reverso, detalle)
 */
export async function ofrecerExhibicion(ficha, fotos = [], { titulo = 'Ficha guardada' } = {}) {
  let epocas = [];
  try { epocas = (await api.listarEpocasExhibicion()).filter(e => e.activo); } catch { return; }
  const sala = SALA_DE_TIPO[ficha.tipo] ?? '';
  const opciones = epocas.filter(e => !sala || e.sala === sala);
  if (!opciones.length) return;
  const d = dialogo(titulo, `<p>¿Quieres agregar esta pieza también a la <strong>exhibición virtual educativa</strong>?</p>
    <p class="tenue" style="font-size:13.5px">Se abrirá una pieza educativa con sus datos y fotos, vinculada a esta ficha. Ahí completas la descripción para los visitantes y la publicas cuando quieras.</p>
    <label class="campo">Sección de la exhibición<select id="pe-epoca">${opciones.map(e => `<option value="${esc(e.id)}">${esc(e.nombre.es)} (${esc(e.periodo.es)})</option>`).join('')}</select></label>
    <div class="fila-botones" style="margin-top:14px"><button class="btn btn-pri" id="pe-si">Agregar a la exhibición</button><button class="btn btn-sec" data-cerrar>Ahora no</button></div>`, { ancho: 520 });
  $('#pe-si', d).onclick = async (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Preparando…';
    const datos = {
      epocaId: $('#pe-epoca', d).value, relacion: 'INVENTARIO', piezaCatalogoId: String(ficha.id),
      titulo: { es: ficha.nombre || ficha.denominacion || '', en: '' }, pais: ficha.pais ?? '', anio: ficha.anio ? String(ficha.anio) : '',
      denominacion: ficha.denominacion ?? '', material: ficha.material ?? '', descripcion: { es: ficha.descripcion ?? '', en: '' },
      fotos: (await Promise.all(fotos.slice(0, 3).map(u => aDataUrl(u)))).filter(Boolean),
    };
    if (!guardar(A_EXHIBICION, datos)) guardar(A_EXHIBICION, { ...datos, fotos: [] });
    d.close();
    location.hash = 'admin-exhibicion-nueva';
  };
}
export const tomarPrellenadoExhibicion = () => tomar(A_EXHIBICION);

/* ------------------------- Exhibición → inventario ------------------------- */
/** Prepara «Nueva ficha» con los datos de una pieza educativa ya guardada y abre el formulario. */
export async function crearFichaDesdeExhibicion(pieza, sala, fotos = []) {
  const datos = {
    piezaEducativaId: pieza.id, tipo: TIPO_DE_SALA[sala] ?? 'moneda',
    titulo: pieza.titulo.es, pais: pieza.pais, anio: pieza.anio, denominacion: pieza.denominacion, material: pieza.material, descripcion: pieza.descripcion.es,
    fotos: (await Promise.all(fotos.slice(0, 3).map(u => aDataUrl(u, 1600)))).filter(Boolean),
  };
  if (!guardar(A_INVENTARIO, datos)) guardar(A_INVENTARIO, { ...datos, fotos: [] });
  location.hash = 'admin-nueva';
}
export const tomarPrellenadoInventario = () => tomar(A_INVENTARIO);

/** Tras guardar la ficha creada desde la exhibición, vincula la pieza educativa con ella. */
export async function vincularPiezaEducativa(piezaEducativaId, fichaId) {
  if (!piezaEducativaId || !fichaId) return;
  try {
    await api.actualizarPiezaEducativa(piezaEducativaId, { relacion: 'INVENTARIO', piezaCatalogoId: String(fichaId) });
    toast('La pieza educativa quedó vinculada con esta ficha');
  } catch (err) { toast(`La ficha se guardó, pero no se pudo vincular con la exhibición: ${err.message}`, 'error'); }
}

/** Primer número de un texto de año («1809», «c. 1920-1930» → 1809 / 1920); null si no hay. */
export const anioNumero = (t) => { const m = /\d{1,4}/.exec(String(t ?? '')); return m ? Number(m[0]) : null; };
