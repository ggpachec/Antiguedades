/**
 * Etiquetas (modo real, fase 9): generación e impresión desde fichas APROBADAS
 * del inventario (no hace falta publicarlas). Sin IA.
 *
 * - Mismo diseño que la demostración (componentes A–I del cliente, clases
 *   .hoja-etiquetas / .etiqueta de css/sala.css); hojas de 30.
 * - Selección individual o múltiple (búsqueda y páginas del inventario),
 *   cantidad de etiquetas por ficha y personalización de textos.
 * - Personalizar una etiqueta NO cambia la ficha: los ajustes viven solo en
 *   esta pantalla (memoria de la página) y se pierden al salir.
 * - Vista previa en pantalla; «Imprimir» abre el diálogo del navegador, que
 *   también permite guardar en PDF.
 * - Sin QR, códigos de barras ni medidas definitivas: pendientes del cliente.
 */
import * as api from '../servicios/api.js';
import * as R from '../dominio/reglas.js';
import { esc, $, $$, precio, toast, dialogo } from '../ui/componentes.js';
import { filaInventario, etiquetaDesdeFicha } from '../servicios/adaptadores.js';

export const POR_HOJA = 30;
export const MAX_POR_FICHA = 30;
export const MAX_FICHAS = 300;
const POR_PAGINA = 50;

/** Estado de la pantalla: se conserva al navegar entre páginas del listado, no entre visitas. */
const estado = { q: '', pagina: 1, seleccion: new Map() }; // id → { datos, cantidad, ajustes }

/** Campos personalizables (en el orden de la etiqueta). */
export const CAMPOS_ETIQUETA = [
  ['pais', 'País', 60], ['denominacion', 'Denominación', 80], ['anio', 'Año', 20], ['codigoCatalogo', 'Código de catálogo (KM / Pick)', 30],
  ['superior', 'Descripción superior', 60], ['calidad', 'Calidad', 40], ['material', 'Material', 40], ['inferior', 'Descripción inferior', 60],
  ['precio', 'Precio', 20],
];

/** Textos finales de una etiqueta: datos de la ficha + ajustes de esta impresión. */
export function textosEtiqueta(datos, ajustes = {}) {
  const base = etiquetaDesdeFicha(datos);
  const t = { ...base, precioTexto: base.precio === null ? '' : precio(base.precio) };
  for (const [k] of CAMPOS_ETIQUETA) {
    if (ajustes[k] === undefined) continue;
    if (k === 'precio') t.precioTexto = ajustes[k]; else t[k] = ajustes[k];
  }
  return t;
}

/** Misma estructura que etiquetaHTML() de la demostración (js/vistas/admin.js). */
export function etiquetaHTML(t, anioEtiqueta = R.anioEtiqueta()) {
  return `<div class="etiqueta"><span class="e-pais">${esc(R.capitalizar(t.pais) || '—')}</span>
    <span class="e-den">${esc(t.denominacion)}</span>
    <span class="e-fila"><span>${esc(t.anio || '')}</span><span>${esc(t.codigoCatalogo || '')}</span></span>
    ${t.superior ? `<span class="e-desc">${esc(t.superior)}</span>` : ''}
    <span class="e-fila"><span>${esc(t.calidad || '')}</span>${t.material ? `<span>${esc(t.material)}</span>` : ''}</span>
    ${t.inferior ? `<span class="e-desc">${esc(t.inferior)}</span>` : ''}
    <span class="e-fila"><span class="e-precio">${esc(t.precioTexto)}</span><span class="e-cod">${esc(t.codigo)} · ${esc(anioEtiqueta)}</span></span></div>`;
}

/** Lista plana de etiquetas (repetidas según la cantidad) y su reparto en hojas de 30. */
export function hojasEtiquetas(seleccion) {
  const etiquetas = [];
  for (const s of seleccion) for (let i = 0; i < s.cantidad; i += 1) etiquetas.push(textosEtiqueta(s.datos, s.ajustes));
  const hojas = [];
  for (let i = 0; i < etiquetas.length; i += POR_HOJA) hojas.push(etiquetas.slice(i, i + POR_HOJA));
  return { total: etiquetas.length, hojas };
}

export async function vistaEtiquetasReal(c, ctx, idInicial = null) {
  c.innerHTML = `<p class="eyebrow">Etiquetas</p><h1>Impresión de etiquetas</h1>
    <p class="tenue">Componentes del cliente: país, denominación, año, Pick/KM, calidad, descripción superior e inferior, año de etiqueta y precio (más material en monedas y medallas).
      Se generan con los datos actuales de las fichas <strong>aprobadas</strong> (publicadas o no) y se imprimen en hojas de ${POR_HOJA}. Personalizar una etiqueta no modifica la ficha.</p>
    <div class="etq-layout">
      <div class="panel"><div class="seccion-cab" style="margin-bottom:8px"><h3 style="margin:0" id="etq-titulo">Fichas aprobadas</h3>
          <button class="btn-txt" id="etq-pagina" style="border:0;cursor:pointer;font:600 13px var(--sans)">Toda la página</button></div>
        <input id="etq-q" type="search" maxlength="100" placeholder="Buscar por nombre, código, país o año" value="${esc(estado.q)}" aria-label="Buscar fichas aprobadas" style="margin-bottom:8px">
        <div class="lista" id="etq-lista" style="max-height:520px;overflow:auto"><p class="tenue cargando" role="status">Cargando…</p></div>
        <div class="fila-botones" id="etq-pag" style="margin-top:8px"></div></div>
      <div><div id="etq-seleccion"></div><div id="etq-previa"></div></div>
    </div>`;

  let filas = [];
  let consulta = 0;

  async function pintarLista() {
    const n = ++consulta;
    const filtros = { estado: 'APROBADO', pagina: estado.pagina, porPagina: POR_PAGINA, ...(estado.q ? { q: estado.q } : {}) };
    try {
      const r = await api.listarInventarioPagina(filtros);
      if (n !== consulta) return;
      filas = r.elementos.map(filaInventario);
      $('#etq-titulo', c).textContent = `Fichas aprobadas (${r.total})`;
      $('#etq-lista', c).innerHTML = filas.length ? filas.map((f) => `<label class="opcion"><input type="checkbox" data-etq="${esc(f.id)}" ${estado.seleccion.has(f.id) ? 'checked' : ''}>${esc(f.titulo)}${f.anio ? ' · ' + esc(f.anio) : ''}<span class="n">${esc(f.codigo)}</span></label>`).join('')
        : '<p class="tenue">No hay fichas aprobadas con estos criterios.</p>';
      $('#etq-pag', c).innerHTML = r.totalPaginas > 1 ? `<button class="btn btn-sec btn-sm" data-ir="${r.pagina - 1}" ${r.pagina <= 1 ? 'disabled' : ''}>Anterior</button>
        <span class="tenue" style="font-size:13px">Página ${r.pagina} de ${r.totalPaginas}</span>
        <button class="btn btn-sec btn-sm" data-ir="${r.pagina + 1}" ${r.pagina >= r.totalPaginas ? 'disabled' : ''}>Siguiente</button>` : '';
    } catch (err) {
      $('#etq-lista', c).innerHTML = `<div class="nota nota-error" role="alert">${esc(err.message)} <button class="btn btn-sec btn-sm" data-reintentar>Reintentar</button></div>`;
    }
  }

  /** Trae los datos de etiqueta de las fichas recién elegidas (una petición por lote). */
  async function cargarDatos(ids) {
    const faltan = ids.filter((id) => !estado.seleccion.get(id)?.datos);
    if (!faltan.length) return;
    const r = await api.datosEtiquetas(faltan);
    for (const d of r.elementos) {
      const s = estado.seleccion.get(d.id);
      if (s) s.datos = d;
    }
    for (const id of r.noDisponibles ?? []) estado.seleccion.delete(id);
    if (r.noDisponibles?.length) toast(`${r.noDisponibles.length} ${r.noDisponibles.length === 1 ? 'ficha ya no está aprobada' : 'fichas ya no están aprobadas'}: no se etiquetan.`, 'error');
  }

  async function elegir(ids, marcar) {
    if (marcar) {
      const nuevas = ids.filter((id) => !estado.seleccion.has(id));
      if (estado.seleccion.size + nuevas.length > MAX_FICHAS) { toast(`Máximo ${MAX_FICHAS} fichas por impresión.`, 'error'); return pintarLista(); }
      for (const id of nuevas) estado.seleccion.set(id, { datos: null, cantidad: 1, ajustes: {} });
      try { await cargarDatos(nuevas); } catch (err) { for (const id of nuevas) estado.seleccion.delete(id); toast(err.message, 'error'); }
    } else for (const id of ids) estado.seleccion.delete(id);
    pintarSeleccion();
    pintarLista();
  }

  function pintarSeleccion() {
    const lista = [...estado.seleccion.entries()].filter(([, s]) => s.datos).map(([id, s]) => ({ id, ...s }));
    const { total, hojas } = hojasEtiquetas(lista);
    $('#etq-seleccion', c).innerHTML = lista.length ? `<div class="panel" style="margin-bottom:12px"><div class="tabla-env"><table><thead><tr><th>Ficha</th><th class="num">Etiquetas</th><th></th></tr></thead><tbody>
      ${lista.map((s) => { const t = textosEtiqueta(s.datos, s.ajustes); return `<tr><td>${esc(t.denominacion || '—')}${t.anio ? ' · ' + esc(t.anio) : ''}${Object.keys(s.ajustes).length ? ' <span class="chip chip-privada" title="Solo en esta impresión">personalizada</span>' : ''}<br><small class="tenue">${esc(t.codigo)}</small></td>
        <td class="num"><input type="number" min="1" max="${MAX_POR_FICHA}" value="${s.cantidad}" data-cantidad="${esc(s.id)}" aria-label="Cantidad de etiquetas" style="width:72px;min-height:34px"></td>
        <td><div class="fila-botones"><button class="btn btn-sec btn-sm" data-personalizar="${esc(s.id)}">Personalizar</button><button class="btn-txt" data-quitar="${esc(s.id)}">Quitar</button></div></td></tr>`; }).join('')}
      </tbody></table></div></div>` : '';
    $('#etq-previa', c).innerHTML = `<div class="seccion-cab" style="margin-bottom:12px"><p style="margin:0"><strong>${total}</strong> ${total === 1 ? 'etiqueta' : 'etiquetas'} · ${hojas.length} ${hojas.length === 1 ? 'hoja' : 'hojas'} de ${POR_HOJA}</p>
        <div class="fila-botones">${lista.length ? '<button class="btn-txt" id="etq-limpiar">Quitar todas</button>' : ''}<button class="btn btn-pri" id="imprimir" ${total ? '' : 'disabled'} title="También permite guardar en PDF">Imprimir</button></div></div>
      ${total ? `<div class="hojas-impresion">${hojas.map((h, i) => `<p class="tenue hoja-num">Hoja ${i + 1} de ${hojas.length}</p><div class="hoja-etiquetas">${h.map((t) => etiquetaHTML(t)).join('')}</div>`).join('')}</div>`
        : '<div class="vacio"><p class="tenue">Selecciona fichas aprobadas a la izquierda.</p></div>'}`;
  }

  function dialogoPersonalizar(id) {
    const s = estado.seleccion.get(id);
    if (!s?.datos) return;
    const t = textosEtiqueta(s.datos, s.ajustes);
    const valor = (k) => (k === 'precio' ? t.precioTexto : t[k]) ?? '';
    const d = dialogo('Personalizar etiqueta', `<form class="lista" id="f-etq" novalidate>
      <p class="nota nota-info" style="margin:0">Solo cambia esta impresión: la ficha del inventario no se modifica. Deja un campo vacío para omitirlo.</p>
      <div class="form-rejilla" style="grid-template-columns:1fr 1fr">${CAMPOS_ETIQUETA.map(([k, nombre, max]) => `<label class="campo${k === 'superior' || k === 'inferior' ? ' ancho' : ''}">${esc(nombre)}<input name="${k}" maxlength="${max}" value="${esc(valor(k))}"></label>`).join('')}</div>
      <div class="fila-botones"><button class="btn btn-pri">Aplicar</button><button type="button" class="btn btn-sec" id="etq-restablecer">Usar los datos de la ficha</button><button type="button" class="btn btn-txt" data-cerrar>Cancelar</button></div></form>`, { ancho: 620 });
    const f = $('#f-etq', d);
    const original = textosEtiqueta(s.datos, {});
    f.onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const ajustes = {};
      for (const [k] of CAMPOS_ETIQUETA) {
        const v = String(fd.get(k) ?? '').trim();
        if (v !== String((k === 'precio' ? original.precioTexto : original[k]) ?? '')) ajustes[k] = v;
      }
      s.ajustes = ajustes;
      d.close(); pintarSeleccion();
    };
    $('#etq-restablecer', d).onclick = () => { s.ajustes = {}; d.close(); pintarSeleccion(); };
  }

  $('#etq-q', c).oninput = (() => { let t; return (e) => { clearTimeout(t); t = setTimeout(() => { estado.q = e.target.value.trim(); estado.pagina = 1; pintarLista(); }, 300); }; })();
  c.addEventListener('change', (e) => {
    const chk = e.target.closest('[data-etq]');
    if (chk) { elegir([chk.dataset.etq], chk.checked); return; }
    const cant = e.target.closest('[data-cantidad]');
    if (cant) {
      const s = estado.seleccion.get(cant.dataset.cantidad);
      const v = Math.trunc(Number(cant.value));
      s.cantidad = Number.isFinite(v) ? Math.min(MAX_POR_FICHA, Math.max(1, v)) : 1;
      pintarSeleccion();
    }
  });
  c.addEventListener('click', (e) => {
    const ir = e.target.closest('[data-ir]');
    if (ir && !ir.disabled) { estado.pagina = Number(ir.dataset.ir); pintarLista(); return; }
    if (e.target.closest('[data-reintentar]')) { pintarLista(); return; }
    if (e.target.id === 'etq-pagina') {
      const ids = filas.map((f) => f.id);
      elegir(ids, !ids.every((id) => estado.seleccion.has(id)));
      return;
    }
    const per = e.target.closest('[data-personalizar]');
    if (per) { dialogoPersonalizar(per.dataset.personalizar); return; }
    const quitar = e.target.closest('[data-quitar]');
    if (quitar) { elegir([quitar.dataset.quitar], false); return; }
    if (e.target.id === 'etq-limpiar') { estado.seleccion.clear(); pintarSeleccion(); pintarLista(); return; }
    if (e.target.id === 'imprimir') { try { window.print(); } catch { toast('La impresión no está disponible en esta vista.', 'error'); } }
  });

  if (idInicial && !estado.seleccion.has(idInicial)) await elegir([idInicial], true);
  pintarSeleccion();
  await pintarLista();
}
