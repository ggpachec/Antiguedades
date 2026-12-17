/**
 * Promociones individuales de una publicación (modo real, fase 9).
 * Diálogo para aplicar, editar y retirar el descuento de UNA pieza publicada.
 * No hay promociones masivas. El precio de la ficha nunca cambia: el catálogo
 * público calcula el precio promocional mientras la promoción está vigente.
 */
import * as api from '../servicios/api.js';
import { esc, $, precio, fecha, toast, dialogo } from '../ui/componentes.js';

export const ESTADOS_PROMOCION = {
  VIGENTE: ['Vigente', 'chip-publicada'],
  PROGRAMADA: ['Programada', 'chip-privada'],
  FINALIZADA: ['Finalizada', 'chip-vencida'],
  RETIRADA: ['Retirada', 'chip-borrador'],
};

/** Fecha local AAAA-MM-DD. */
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Precio con descuento para la vista previa (mismo redondeo a centavos que el servidor). */
export function precioConDescuento(base, descuento) {
  const b = Math.round(Number(base) * 100);
  const d = Math.round(Number(descuento) * 100);
  if (!Number.isFinite(b) || !Number.isFinite(d) || b <= 0 || d <= 0 || d > 9000) return null;
  return (Math.round((b * (10000 - d)) / 10000) / 100).toFixed(2);
}

/** Resumen corto para el listado: «−15 % hasta el 31/12» o «Programada: −10 % desde el 20/12». */
export function textoPromocion(p) {
  if (!p) return '';
  const d = `−${Number(p.descuentoPorcentaje)} %`;
  return p.estado === 'PROGRAMADA' ? `Programada: ${d} desde el ${fecha(p.inicio)}` : `${d} hasta el ${fecha(p.fin)}`;
}

/** Abre el diálogo de promociones de la pieza. `alCambiar` se llama tras crear, editar o retirar. */
export async function dialogoPromociones(idPieza, { alCambiar } = {}) {
  const d = dialogo('Promoción de la pieza', '<p class="tenue cargando" role="status">Cargando…</p>', { ancho: 640 });
  let datos;
  let editando = null;

  const cuerpo = d.querySelector('.dialogo-cuerpo');
  async function cargar() {
    try { datos = await api.listarPromociones(idPieza); pintar(); }
    catch (err) { cuerpo.innerHTML = `<p class="nota nota-error" role="alert">${esc(err.message)}</p><div class="fila-botones"><button class="btn btn-pri" data-cerrar>Cerrar</button></div>`; }
  }

  function pintar() {
    const activas = datos.promociones.filter((p) => p.estado === 'VIGENTE' || p.estado === 'PROGRAMADA');
    const historial = datos.promociones.filter((p) => p.estado === 'FINALIZADA' || p.estado === 'RETIRADA').slice(0, 5);
    const sinPrecio = !(Number(datos.precio) > 0);
    const p = editando;
    const fila = (x) => {
      const [nombre, clase] = ESTADOS_PROMOCION[x.estado];
      const acciones = x.estado === 'VIGENTE' || x.estado === 'PROGRAMADA'
        ? `<button type="button" class="btn btn-sec btn-sm" data-editar="${esc(x.id)}">Editar</button> <button type="button" class="btn btn-peligro btn-sm" data-retirar="${esc(x.id)}">Retirar</button>` : '';
      return `<tr><td><strong>${esc(x.nombre)}</strong><br><small class="tenue">${esc(fecha(x.inicio))} – ${esc(fecha(x.fin))}</small></td>
        <td class="num">−${esc(String(x.descuentoPorcentaje))} %</td><td class="num">${x.precioPromocional ? precio(x.precioPromocional) : '—'}</td>
        <td><span class="chip ${clase}">${nombre}</span></td><td>${acciones}</td></tr>`;
    };
    cuerpo.innerHTML = `<div data-promos class="lista">
      <p style="margin:0"><strong>${esc(datos.nombre ?? '')}</strong> <span class="tenue">${esc(datos.codigoInventario ?? '')}</span><br>
        Precio de la ficha: <strong>${datos.precio === null ? '—' : precio(datos.precio)}</strong> <span class="tenue" style="font-size:13px">(no cambia: el catálogo muestra el precio original tachado y el promocional mientras la promoción esté vigente)</span></p>
      ${datos.publicacion && !datos.publicacion.activo ? '<p class="nota nota-info" style="margin:0">La publicación está pausada: la promoción solo se verá en el catálogo cuando la reactives.</p>' : ''}
      ${activas.length || historial.length ? `<div class="tabla-env"><table><thead><tr><th>Promoción</th><th class="num">Descuento</th><th class="num">Precio</th><th>Estado</th><th></th></tr></thead>
        <tbody>${[...activas, ...historial].map(fila).join('')}</tbody></table></div>` : '<p class="tenue" style="margin:0">Esta pieza no tiene promociones.</p>'}
      ${sinPrecio ? '<p class="nota nota-error" style="margin:0">La ficha no tiene precio: asígnale uno antes de aplicar un descuento.</p>' : `
      <form id="f-promo" class="lista" novalidate style="border-top:1px solid var(--linea);padding-top:12px">
        <h3 style="margin:0">${p ? 'Editar promoción' : 'Nueva promoción'}</h3>
        <div class="form-rejilla" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
          <label class="campo">Descuento %<input name="descuento" type="number" min="0.01" max="${datos.limites?.descuentoMaximo ?? 90}" step="0.01" required value="${esc(p ? String(p.descuentoPorcentaje) : '')}"></label>
          <label class="campo">Nombre de la promoción<input name="nombre" maxlength="${datos.limites?.nombre ?? 150}" value="${esc(p?.nombre ?? '')}" placeholder="Opcional (p. ej., Navidad)"></label>
          <label class="campo">Desde<input name="inicio" type="date" value="${esc(p?.inicio ?? hoy())}"></label>
          <label class="campo">Hasta (incluido)<input name="fin" type="date" required value="${esc(p?.fin ?? '')}"></label>
        </div>
        <p class="tenue" id="promo-previa" style="margin:0;font-size:13.5px"></p>
        <p class="tenue" style="margin:0;font-size:12.5px">Máximo ${datos.limites?.descuentoMaximo ?? 90} %. No puede coincidir en fechas con otra promoción activa de la misma pieza.</p>
        <div class="fila-botones"><button class="btn btn-pri">${p ? 'Guardar cambios' : 'Aplicar promoción'}</button>
          ${p ? '<button type="button" class="btn btn-sec" data-cancelar-edicion>Cancelar edición</button>' : ''}<button type="button" class="btn btn-txt" data-cerrar>Cerrar</button></div>
      </form>`}</div>`;
    const f = $('#f-promo', d);
    if (!f) return;
    const previa = () => {
      const v = precioConDescuento(datos.precio, f.elements.descuento.value);
      $('#promo-previa', d).innerHTML = v ? `Precio con descuento: <strong>${precio(v)}</strong> (antes ${precio(datos.precio)})` : '';
    };
    f.elements.descuento.oninput = previa;
    previa();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const cuerpoPeticion = { descuento: String(fd.get('descuento') ?? '').trim(), nombre: String(fd.get('nombre') ?? '').trim() || null, inicio: fd.get('inicio') || null, fin: fd.get('fin') || null };
      const boton = f.querySelector('button');
      boton.disabled = true;
      try {
        datos = p ? await api.editarPromocion(idPieza, p.id, cuerpoPeticion) : await api.crearPromocion(idPieza, cuerpoPeticion);
        toast(p ? 'Promoción actualizada' : 'Promoción aplicada');
        editando = null; pintar(); alCambiar?.();
      } catch (err) {
        boton.disabled = false;
        toast(err.detalle ? `${err.message} ${Object.values(err.detalle).join(' ')}` : err.message, 'error');
      }
    };
  }

  d.addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-editar]');
    if (ed) { editando = datos.promociones.find((x) => x.id === ed.dataset.editar) ?? null; pintar(); return; }
    if (e.target.closest('[data-cancelar-edicion]')) { editando = null; pintar(); return; }
    const ret = e.target.closest('[data-retirar]');
    if (ret) {
      if (!confirm('¿Retirar esta promoción? El catálogo volverá a mostrar el precio original. Queda en el historial.')) return;
      ret.disabled = true;
      try { datos = await api.retirarPromocion(idPieza, ret.dataset.retirar); toast('Promoción retirada'); editando = null; pintar(); alCambiar?.(); }
      catch (err) { ret.disabled = false; toast(err.message, 'error'); }
    }
  });
  await cargar();
  return d;
}
