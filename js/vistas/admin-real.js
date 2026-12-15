/**
 * Administración en MODO REAL (fase 6B): inventario paginado en el servidor,
 * formulario de ficha conectado al backend (borradores, aprobación, fotos y
 * existencias por ubicación) y publicaciones con búsqueda, selección múltiple
 * y pausa en lote.
 *
 * Reutiliza el marcado y las clases del panel del prototipo (sin rediseño).
 * Las vistas del modo de demostración siguen en js/vistas/admin.js.
 *
 * Seguridad: todo dato del backend entra al HTML con esc(); las URLs de
 * imágenes pasan por urlImagenSegura(). Los permisos los decide el backend
 * (cada petición se valida allí); los controles visuales no los sustituyen.
 */
import * as api from '../servicios/api.js';
import { esc, $, $$, precio, fecha, toast, dialogo } from '../ui/componentes.js';
import { TIPOS, LIMITES } from '../config/catalogos.js';
import {
  TIPOS_REALES, esIndividual, fichaAValores, valoresAPayload, validarAprobacion, validarFormato, validarExistencias,
  totalExistencias, periodoSugerido, erroresPorCampo, filaInventario, estadoVisible, filaPublicacion, urlImagenSegura, ecuadorPrimero,
  normalizarDecimal,
} from '../servicios/adaptadores.js';
import { crearUltimaPeticion, unaALaVez } from '../servicios/http.js';
import { CAMPOS_REALES, opcionesCatalogo, filtroMaterial, etiquetaCalidad, onzasPropuestas } from '../admin/campos-reales.js';
import { fusionarSugerencias, descartarSugerencia } from '../admin/sugerencias.js';
import { crearSeleccion, pausarEnLote } from '../admin/seleccion.js';
import { enviarAPapelera, contarPapelera, textoBotonPapelera } from './papelera.js';

export const MENU_ADMIN_REAL = [['admin', 'Inventario'], ['admin-nueva', 'Nueva ficha'], ['admin-publicaciones', 'Publicaciones'],
  ['admin-inicio', 'Página de inicio'], ['admin-importar', 'Cargar desde Excel'], ['admin-etiquetas', 'Etiquetas'], ['admin-solicitudes', 'Solicitudes'], ['admin-exhibicion', 'Exhibición virtual']];

const POR_PAGINA = 25;
const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const nombreTipo = (t) => TIPOS[t]?.nombre ?? t;
const fotoMini = (url) => { const u = urlImagenSegura(url); return u ? `<img class="mini" src="${esc(u)}" alt="">` : '<span class="mini mini-vacia" aria-hidden="true"></span>'; };
const textoError = (err) => err?.message ?? 'Error desconocido.';
const cargando = (texto = 'Cargando…') => `<p class="tenue cargando" role="status">${esc(texto)}</p>`;

/** Barra de paginación (servidor). */
function paginacion(pagina, totalPaginas, total) {
  if (!total) return '';
  return `<nav class="paginacion" aria-label="Páginas"><button type="button" class="btn btn-sec btn-sm" data-pagina="${pagina - 1}" ${pagina <= 1 ? 'disabled' : ''}>‹ Anterior</button>
    <span class="tenue">Página ${pagina} de ${Math.max(totalPaginas, 1)} · ${total} ${total === 1 ? 'registro' : 'registros'}</span>
    <button type="button" class="btn btn-sec btn-sm" data-pagina="${pagina + 1}" ${pagina >= totalPaginas ? 'disabled' : ''}>Siguiente ›</button></nav>`;
}

/* ============================== INVENTARIO ============================== */
let filtroInv = { q: '', tipo: '', estado: '', disponibilidad: '', idUbicacion: '', orden: 'recientes', pagina: 1 };

export async function vistaInventarioReal(c) {
  const catalogos = await api.catalogosAdmin();
  const ubicaciones = (catalogos.ubicaciones ?? []).filter((u) => u.activo);
  c.innerHTML = `<p class="eyebrow">Gestión de la colección</p><h1>Inventario</h1>
    <p class="tenue">Las fichas nuevas nacen como borrador. Aprobar asigna el código de inventario; publicar es un paso aparte.</p>
    <div class="fila-botones"><a class="btn btn-pri" href="#admin-nueva">Nueva ficha</a><a class="btn btn-sec" href="#admin-publicaciones">Publicaciones</a><a class="btn btn-sec" href="#admin-papelera" id="btn-papelera">Papelera</a></div>
    <div class="indicadores" id="indicadores">${['Fichas registradas', 'Borradores', 'Aprobadas', 'Agotadas', 'Publicadas activas'].map((t) => `<div class="indicador"><strong>…</strong><span>${t}</span></div>`).join('')}</div>
    <div class="barra-herr">
      <input id="inv-q" type="search" placeholder="Buscar por código, nombre, denominación, país, año o ubicación" value="${esc(filtroInv.q)}" maxlength="100" aria-label="Buscar en el inventario">
      <select id="inv-tipo" aria-label="Tipo"><option value="">Todos los tipos</option>${TIPOS_REALES.map((t) => `<option value="${t}" ${filtroInv.tipo === t ? 'selected' : ''}>${esc(nombreTipo(t))}</option>`).join('')}</select>
      <select id="inv-estado" aria-label="Estado"><option value="">Todos los estados</option>${[['BORRADOR', 'Borrador'], ['APROBADO', 'Aprobada']].map(([v, t]) => `<option value="${v}" ${filtroInv.estado === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select id="inv-disp" aria-label="Disponibilidad"><option value="">Con y sin existencias</option>${[['disponible', 'Disponibles'], ['agotado', 'Agotadas']].map(([v, t]) => `<option value="${v}" ${filtroInv.disponibilidad === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select id="inv-ubic" aria-label="Ubicación"><option value="">Todas las ubicaciones</option>${ubicaciones.map((u) => `<option value="${u.id}" ${String(filtroInv.idUbicacion) === String(u.id) ? 'selected' : ''}>${esc(u.codigo)}</option>`).join('')}</select>
      <select id="inv-orden" aria-label="Orden">${[['recientes', 'Actualizadas recientemente'], ['creacion', 'Creadas recientemente'], ['codigo', 'Código'], ['precioAsc', 'Precio ↑'], ['precioDesc', 'Precio ↓']].map(([v, t]) => `<option value="${v}" ${filtroInv.orden === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
    </div>
    <div id="inv-error"></div>
    <div class="tabla-env"><table><thead><tr><th>Pieza / código</th><th>Tipo</th><th>Existencias</th><th class="num">Total</th><th class="num">Precio</th><th>Estado</th><th>Acciones</th></tr></thead>
      <tbody id="inv-filas"><tr><td colspan="7">${cargando()}</td></tr></tbody></table></div>
    <div id="inv-pag"></div>`;

  const ultima = crearUltimaPeticion();
  let filas = [];
  async function pintar() {
    const consulta = { pagina: filtroInv.pagina, porPagina: POR_PAGINA, orden: filtroInv.orden };
    for (const k of ['q', 'tipo', 'estado', 'disponibilidad', 'idUbicacion']) if (filtroInv[k]) consulta[k] = filtroInv[k];
    $('#inv-error', c).innerHTML = '';
    try {
      const { vigente, valor: r } = await ultima.ejecutar((senal) => api.listarInventarioPagina(consulta, { senal }));
      if (!vigente) return; // respuesta de una búsqueda anterior: se descarta
      if (r.totalPaginas && filtroInv.pagina > r.totalPaginas) { filtroInv.pagina = r.totalPaginas; return pintar(); }
      filas = r.elementos.map(filaInventario);
      $('#inv-filas', c).innerHTML = filas.length ? filas.map((f) => {
        const e = estadoVisible(f);
        return `<tr><td><div class="celda-pieza">${fotoMini(f.foto)}<div><strong>${esc(f.titulo)}</strong><small>${esc(f.codigo || 'Sin código (borrador)')}${f.paises ? ' · ' + esc(f.paises) : ''}${f.anio ? ' · ' + esc(f.anio) : ''}</small></div></div></td>
          <td>${esc(f.tipoNombre)}</td>
          <td>${f.existencias.length ? f.existencias.map((x) => `<span class="chip">${esc(x.codigo)} × ${esc(x.cantidad)}</span>`).join(' ') : '<span class="tenue">—</span>'}</td>
          <td class="num">${esc(f.cantidadTotal)}</td><td class="num">${f.precio === null ? '—' : precio(f.precio)}</td>
          <td><span class="chip ${e.clase}">${esc(e.texto)}</span></td>
          <td><div class="fila-botones"><a class="btn btn-sec btn-sm" href="#admin-editar-${esc(f.id)}">Editar</a>
            <button type="button" class="btn btn-sec btn-sm" data-existencias="${esc(f.id)}">Existencias</button>
            <button type="button" class="btn btn-sec btn-sm" data-precios="${esc(f.id)}">Precios</button>
            <button type="button" class="btn btn-peligro btn-sm" data-eliminar="${esc(f.id)}">Eliminar</button></div></td></tr>`;
      }).join('') : '<tr><td colspan="7" class="tenue" style="text-align:center;padding:30px">No hay fichas con estos criterios.</td></tr>';
      $('#inv-pag', c).innerHTML = paginacion(r.pagina, r.totalPaginas, r.total);
    } catch (err) {
      $('#inv-filas', c).innerHTML = '';
      $('#inv-error', c).innerHTML = `<div class="nota nota-error" role="alert">${esc(textoError(err))} <button type="button" class="btn btn-sec btn-sm" data-reintentar>Reintentar</button></div>`;
    }
  }

  async function indicadores() {
    const contar = (f) => api.listarInventarioPagina({ porPagina: 1, ...f }).then((r) => r.total);
    const resultados = await Promise.allSettled([contar({}), contar({ estado: 'BORRADOR' }), contar({ estado: 'APROBADO' }), contar({ disponibilidad: 'agotado' }),
      api.listarPublicacionesPagina({ filtro: 'activas', porPagina: 1 }).then((r) => r.total)]);
    $$('#indicadores strong', c).forEach((s, i) => { s.textContent = resultados[i].status === 'fulfilled' ? resultados[i].value : '—'; });
    const enPapelera = await contarPapelera();
    const b = $('#btn-papelera', c);
    if (b) b.textContent = textoBotonPapelera(enPapelera);
  }

  const buscar = debounce(() => { filtroInv.pagina = 1; pintar(); });
  $('#inv-q', c).oninput = (e) => { filtroInv.q = e.target.value.trim(); buscar(); };
  for (const [sel, k] of [['#inv-tipo', 'tipo'], ['#inv-estado', 'estado'], ['#inv-disp', 'disponibilidad'], ['#inv-ubic', 'idUbicacion'], ['#inv-orden', 'orden']]) {
    $(sel, c).onchange = (e) => { filtroInv[k] = e.target.value; filtroInv.pagina = 1; pintar(); };
  }
  c.addEventListener('click', (e) => {
    const pag = e.target.closest('[data-pagina]');
    if (pag && !pag.disabled) { filtroInv.pagina = Number(pag.dataset.pagina); pintar(); return; }
    if (e.target.closest('[data-reintentar]')) { pintar(); return; }
    const ex = e.target.closest('[data-existencias]');
    if (ex) { dialogoExistencias(ex.dataset.existencias, catalogos, () => { pintar(); indicadores(); }); return; }
    const pr = e.target.closest('[data-precios]');
    if (pr) { dialogoPrecios(pr.dataset.precios); return; }
    const el = e.target.closest('[data-eliminar]');
    if (el && !el.disabled) {
      const f = filas.find((x) => x.id === el.dataset.eliminar);
      if (!f) return;
      el.disabled = true; // evita una segunda solicitud mientras el diálogo o la petición siguen abiertos
      enviarAPapelera(f).then((cambio) => { if (cambio) { pintar(); indicadores(); } else el.disabled = false; });
    }
  });
  await pintar();
  indicadores();
  return () => ultima.cancelar();
}

/* ---------- Tabla de existencias por ubicación (crear, editar y edición rápida) ---------- */
/**
 * Componente: filas Ubicación / Cantidad, agregar y quitar filas, total.
 * Solo ubicaciones activas para filas nuevas; una ubicación ya asignada que
 * esté inactiva se muestra marcada para no perderla.
 */
function crearTablaExistencias(contenedor, { lista, ubicaciones, maximo, alCambiar = () => {} }) {
  let filas = lista.map((e) => ({ ...e }));
  const opcionesUbic = (actual) => opcionesCatalogo(ubicaciones, actual, { etiqueta: (u) => `${u.codigo}${u.descripcion ? ' · ' + u.descripcion : ''}` });
  function pintar(error = null) {
    contenedor.innerHTML = `<table class="tabla-existencias"><thead><tr><th>Ubicación</th><th class="num">Cantidad</th><th><span class="sr">Quitar</span></th></tr></thead><tbody>
      ${filas.map((f, i) => `<tr><td><select data-fila="${i}" data-k="idUbicacion" aria-label="Ubicación de la fila ${i + 1}"><option value="">Elige…</option>${opcionesUbic(f.idUbicacion).map((o) => `<option value="${o.id}" ${Number(f.idUbicacion) === o.id ? 'selected' : ''}>${esc(o.texto)}</option>`).join('')}</select></td>
        <td class="num"><input type="number" min="0" step="1" inputmode="numeric" data-fila="${i}" data-k="cantidad" value="${esc(f.cantidad)}" aria-label="Cantidad de la fila ${i + 1}"></td>
        <td><button type="button" class="btn-icono" data-quitar-fila="${i}" aria-label="Quitar ubicación">✕</button></td></tr>`).join('')}
      ${filas.length ? '' : '<tr><td colspan="3" class="tenue">Sin ubicaciones registradas.</td></tr>'}</tbody>
      <tfoot><tr><td><button type="button" class="btn btn-sec btn-sm" data-agregar-fila ${filas.length >= maximo ? 'disabled' : ''}>+ Agregar ubicación</button></td><td class="num"><strong>Total: ${totalExistencias(filas)}</strong></td><td></td></tr></tfoot></table>
      ${maximo === 2 ? '<p class="ayuda">Pieza individual: hasta 2 ubicaciones. Es un solo artículo aunque esté en varias ubicaciones.</p>' : ''}
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}`;
  }
  contenedor.addEventListener('change', (e) => {
    const t = e.target; if (!t.dataset.fila) return;
    const f = filas[Number(t.dataset.fila)];
    f[t.dataset.k] = t.dataset.k === 'cantidad' ? t.value : (t.value ? Number(t.value) : '');
    pintar(validarExistencias(filas.filter((x) => x.idUbicacion !== '' || x.cantidad !== ''), { maximo })); alCambiar();
  });
  contenedor.addEventListener('click', (e) => {
    if (e.target.closest('[data-agregar-fila]')) { filas.push({ idUbicacion: '', cantidad: '0' }); pintar(); alCambiar(); }
    const q = e.target.closest('[data-quitar-fila]');
    if (q) { filas.splice(Number(q.dataset.quitarFila), 1); pintar(); alCambiar(); }
  });
  pintar();
  return {
    /** Lista para el contrato; las filas totalmente vacías se ignoran. */
    valor: () => filas.filter((f) => !(f.idUbicacion === '' && String(f.cantidad).trim() === '0'))
      .map((f) => ({ idUbicacion: f.idUbicacion === '' ? '' : Number(f.idUbicacion), cantidad: String(f.cantidad).trim() === '' ? '' : Number(f.cantidad) })),
    error: (msg) => pintar(msg),
  };
}

/** Edición rápida de existencias desde el inventario (PUT /existencias con la versión vigente). */
async function dialogoExistencias(id, catalogos, alGuardar) {
  let ficha;
  try { ficha = await api.obtenerPieza(id); } catch (err) { toast(textoError(err), 'error'); return; }
  const d = dialogo('Existencias por ubicación', `<p><strong>${esc(ficha.codigoInventario || 'Borrador sin código')}</strong> · ${esc(ficha.nombre || ficha.denominacion || '')}</p>
    <div id="dlg-exist"></div><p class="tenue" style="font-size:13px">Se reemplaza la lista completa de ubicaciones de esta pieza (las que quites se eliminan solo de esta pieza).</p>
    <div class="fila-botones"><button type="button" class="btn btn-pri" id="dlg-guardar">Guardar existencias</button><button type="button" class="btn btn-sec" data-cerrar>Cancelar</button></div>`, { ancho: 560 });
  const tabla = crearTablaExistencias($('#dlg-exist', d), {
    lista: (ficha.existencias ?? []).map((e) => ({ idUbicacion: e.idUbicacion, cantidad: String(e.cantidad) })),
    ubicaciones: catalogos.ubicaciones, maximo: esIndividual(ficha.tipo) ? 2 : 50,
  });
  const guardar = unaALaVez(async () => {
    const lista = tabla.valor();
    const error = validarExistencias(lista, { maximo: esIndividual(ficha.tipo) ? 2 : 50 });
    if (error) return tabla.error(error);
    if (ficha.estado === 'APROBADO' && !lista.length) return tabla.error('Una ficha aprobada necesita al menos una ubicación (0 si está agotada).');
    const b = $('#dlg-guardar', d); b.disabled = true; b.textContent = 'Guardando…';
    try {
      await api.actualizarExistencias(id, ficha.version, lista);
      d.close(); toast('Existencias actualizadas'); alGuardar();
    } catch (err) {
      tabla.error(err.esConflicto ? `${err.message} Cierra y vuelve a abrir esta ventana.` : (err.detalle?.existencias ?? textoError(err)));
    } finally { b.disabled = false; b.textContent = 'Guardar existencias'; }
  });
  $('#dlg-guardar', d).onclick = guardar;
}

/** Historial de precios (GET /precios). */
async function dialogoPrecios(id) {
  const d = dialogo('Historial de precios', cargando(), { ancho: 620 });
  try {
    const h = await api.historialPrecios(id);
    const lista = Array.isArray(h) ? h : (h?.elementos ?? []);
    $('.dialogo-cuerpo', d).innerHTML = lista.length ? `<div class="tabla-env"><table><thead><tr><th>Fecha</th><th>Usuario</th><th>Origen</th><th class="num">Antes</th><th class="num">Nuevo</th></tr></thead><tbody>
      ${lista.map((x) => `<tr><td>${esc(fecha(x.fecha))}</td><td>${esc(x.usuario ?? '—')}</td><td>${esc(x.origen ?? '')}</td><td class="num">${x.precioAnterior == null ? '—' : precio(x.precioAnterior)}</td><td class="num">${x.precioNuevo == null ? '—' : precio(x.precioNuevo)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="tenue">Sin cambios de precio registrados.</p>';
  } catch (err) { $('.dialogo-cuerpo', d).innerHTML = `<p class="nota nota-error">${esc(textoError(err))}</p>`; }
}

/* ============================== FORMULARIO ============================== */
const ACEPTA_FOTO = ['image/jpeg', 'image/png', 'image/webp'];
const NOMBRE_POS = { 1: 'Anverso (presentación)', 2: 'Reverso', 3: 'Detalle' };

/**
 * Crear o editar una ficha. Conserva id + versión en todo el flujo
 * (crear → fotos → aprobar); si algo falla a mitad, la ficha queda como
 * borrador recuperable y lo escrito no se pierde.
 */
export async function vistaFormularioReal(c, ctx, id) {
  const catalogos = await api.catalogosAdmin();
  let ficha = id ? await api.obtenerPieza(id) : null;
  let valores = ficha ? fichaAValores(ficha) : { tipo: 'moneda', era: 'DC', paisesVarios: false, tematicas: [], paises: [], existencias: [], fechaIngreso: hoyISO() };
  let errores = {};
  let aviso = null;              // { tipo: 'error'|'ok'|'conflicto', texto }
  let sugeridos = {};            // preparación para Gemini: { campo: { anterior, sugerido } }
  const fotosNuevas = {};        // pos → File (aún no subido)
  const vistas = {};             // pos → object URL de la vista previa (se revoca)
  const retirar = new Set();     // ids de imagen a retirar al guardar
  let periodoManual = Boolean(valores.periodo) && valores.periodo !== periodoSugerido(valores.anioInicio, valores.era);
  let tablaExist = null;
  let renovandoUrls = false;

  const paisesOrdenados = ecuadorPrimero(catalogos.paises ?? [], (p) => p.codigo === 'ECU');

  function leerFormulario() {
    const f = $('#f-real', c); if (!f) return;
    const fd = new FormData(f);
    for (const def of CAMPOS_REALES[valores.tipo]) {
      if (def.t === 'casillas') valores[def.k] = fd.getAll(def.k);
      else valores[def.k] = fd.get(def.k) ?? '';
    }
    if (!esIndividual(valores.tipo)) valores.paisesVarios = fd.has('paisesVarios');
    if (esIndividual(valores.tipo)) valores.paises = fd.get('pais') ? [Number(fd.get('pais'))] : [];
    if (tablaExist) valores.existencias = tablaExist.valor();
  }

  function campoHTML(def) {
    const v = valores[def.k] ?? '';
    const idc = `r-${def.k}`;
    const err = errores[def.k];
    let control;
    if (def.t === 'select') control = `<select id="${idc}" name="${def.k}">${def.opciones.map(([o, t]) => `<option value="${esc(o)}" ${String(v) === String(o) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    else if (def.t === 'catalogo') {
      const ops = opcionesCatalogo(catalogos[def.catalogo], v, {
        filtro: def.catalogo === 'materiales' ? filtroMaterial(valores.tipo) : undefined,
        etiqueta: def.catalogo === 'calidades' ? etiquetaCalidad : undefined,
      });
      control = `<select id="${idc}" name="${def.k}"><option value="">—</option>${ops.map((o) => `<option value="${o.id}" ${String(v) === String(o.id) ? 'selected' : ''}>${esc(o.texto)}</option>`).join('')}</select>`;
    } else if (def.t === 'area') control = `<textarea id="${idc}" name="${def.k}" ${def.max ? `maxlength="${def.max}"` : ''}>${esc(v)}</textarea>`;
    else if (def.t === 'casillas') control = `<span class="casillas">${def.opciones.map(([o, t]) => `<label><input type="checkbox" name="${def.k}" value="${esc(o)}" ${(v || []).includes(o) ? 'checked' : ''}>${esc(t)}</label>`).join('')}</span>`;
    else {
      const tipo = def.t === 'entero' ? 'number' : def.t === 'fecha' ? 'date' : 'text';
      const extra = def.t === 'entero' ? `min="${def.min}" max="${def.max}" step="1"` : def.t === 'decimal' ? 'inputmode="decimal"' : def.max ? `maxlength="${def.max}"` : '';
      control = `<input id="${idc}" name="${def.k}" type="${tipo}" ${extra} value="${esc(v)}" autocomplete="off">`;
    }
    const sug = sugeridos[def.k];
    return `<label class="campo ${def.ancho ?? ''} ${err ? 'con-error' : ''} ${sug ? 'sugerido-ia' : ''}" for="${idc}" data-campo="${def.k}">${esc(def.etq)}${def.req ? ' *' : ''}${control}
      ${sug ? `<span class="sugerencia">Valor sugerido por IA · <button type="button" data-ia-aceptar="${def.k}">Aceptar</button><button type="button" data-ia-descartar="${def.k}">Descartar</button></span>` : ''}
      ${err ? `<span class="error">${esc(err)}</span>` : def.ayuda ? `<span class="ayuda">${esc(def.ayuda)}</span>` : ''}</label>`;
  }

  function paisesHTML() {
    const err = errores.paises;
    const opts = (actual) => opcionesCatalogo(paisesOrdenados, actual);
    if (esIndividual(valores.tipo)) {
      const actual = valores.paises[0] ?? '';
      return `<label class="campo ${err ? 'con-error' : ''} ${sugeridos.paises ? 'sugerido-ia' : ''}" data-campo="paises">País *<select name="pais" id="r-pais"><option value="">Elige el país…</option>
        ${opts(actual).map((o) => `<option value="${o.id}" ${Number(actual) === o.id ? 'selected' : ''}>${esc(o.texto)}</option>`).join('')}</select>
        ${err ? `<span class="error">${esc(err)}</span>` : '<span class="ayuda">Un solo país: forma parte del código de inventario.</span>'}</label>`;
    }
    const elegidos = valores.paises.map((pid) => (catalogos.paises ?? []).find((p) => p.id === Number(pid))).filter(Boolean);
    return `<div class="campo ancho ${err ? 'con-error' : ''}" data-campo="paises">Países *
      <div class="chips">${elegidos.map((p) => `<button type="button" class="chip" data-quitar-pais="${p.id}" aria-label="Quitar ${esc(p.nombre)}">${esc(p.nombre)}${p.activo ? '' : ' (inactivo)'}</button>`).join('') || '<span class="tenue">Sin países.</span>'}</div>
      <div class="fila-botones"><select id="r-agregar-pais" aria-label="Agregar país"><option value="">Agregar país…</option>${opts(null).filter((o) => !valores.paises.includes(o.id)).map((o) => `<option value="${o.id}">${esc(o.texto)}</option>`).join('')}</select>
      <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" name="paisesVarios" ${valores.paisesVarios ? 'checked' : ''} style="width:18px;height:18px;min-height:0">Países varios</label></div>
      ${err ? `<span class="error">${esc(err)}</span>` : '<span class="ayuda">Un set puede tener varios países o marcarse como «países varios».</span>'}</div>`;
  }

  function fotosHTML() {
    const actuales = Object.fromEntries((ficha?.fotos ?? []).map((f) => [f.orden, f]));
    return [1, 2, 3].map((pos) => {
      const nueva = vistas[pos];
      const actual = actuales[pos];
      const quitar = actual && retirar.has(actual.id);
      const src = nueva ?? (actual && !quitar ? urlImagenSegura(actual.url) : null);
      const err = errores[`foto${pos}`];
      return `<div class="foto-real"><div class="foto-slot ${err ? 'con-error' : ''}" data-pos="${pos}" tabindex="0" role="button" aria-label="Elegir foto: ${esc(NOMBRE_POS[pos])}">
        ${src ? `<img src="${esc(src)}" alt="" data-foto-img="${pos}">` : `Foto ${pos}<br>${esc(NOMBRE_POS[pos].split(' ')[0].toLowerCase())}`}</div>
        <small>${esc(NOMBRE_POS[pos])}${nueva ? ' · nueva, se subirá al guardar' : ''}${quitar ? ' · se quitará al guardar' : ''}</small>
        ${nueva ? `<button type="button" class="btn-txt" data-descartar-foto="${pos}">Descartar nueva</button>` : ''}
        ${actual && !nueva ? (quitar ? `<button type="button" class="btn-txt" data-deshacer-quitar="${esc(actual.id)}">Deshacer</button>` : `<button type="button" class="btn-txt" data-quitar-foto="${esc(actual.id)}">Quitar</button>`) : ''}
        ${err ? `<span class="error">${esc(err)}</span>` : ''}</div>`;
    }).join('');
  }

  function pintar() {
    const nueva = !ficha;
    const e = ficha ? estadoVisible(ficha) : null;
    c.innerHTML = `<p class="eyebrow">${nueva ? 'Nueva ficha' : 'Editar ficha'}</p>
    <div class="seccion-cab" style="margin-bottom:12px"><h1 style="margin:0">${nueva ? 'Registrar pieza' : esc(ficha.nombre || ficha.denominacion || 'Ficha sin nombre')}</h1>${e ? `<span class="chip ${e.clase}">${esc(e.texto)}</span>` : ''}</div>
    <div id="aviso">${aviso ? `<div class="nota ${aviso.tipo === 'ok' ? 'nota-ok' : 'nota-error'}" role="${aviso.tipo === 'ok' ? 'status' : 'alert'}">${esc(aviso.texto)}
      ${aviso.tipo === 'conflicto' ? '<button type="button" class="btn btn-sec btn-sm" data-recargar-ficha>Recargar la ficha vigente</button>' : ''}</div>` : ''}</div>
    <form id="f-real" novalidate><div class="ficha-form-layout">
      <div class="panel">
        <div class="form-rejilla" style="margin-bottom:16px">
          <label class="campo">Tipo de pieza<select name="tipo" id="r-tipo" ${nueva ? '' : 'disabled'}>${TIPOS_REALES.map((t) => `<option value="${t}" ${valores.tipo === t ? 'selected' : ''}>${esc(nombreTipo(t))}</option>`).join('')}</select></label>
          <label class="campo doble">Código de inventario<input value="${esc(ficha?.codigoInventario ?? '')}" placeholder="Se asigna al aprobar" disabled><span class="ayuda">${ficha?.codigoInventario ? 'Generado por PostgreSQL al aprobar.' : 'Lo genera la base de datos al aprobar la ficha (no el navegador).'}</span></label>
        </div>
        <div class="form-rejilla">${paisesHTML()}${CAMPOS_REALES[valores.tipo].map(campoHTML).join('')}</div>
        <h3 style="margin-top:18px">Existencias por ubicación ${valores.tipo ? '*' : ''}</h3>
        <div id="r-existencias" class="${errores.existencias ? 'con-error' : ''}"></div>
        ${errores.existencias ? `<p class="error" role="alert" id="r-existencias-error">${esc(errores.existencias)}</p>` : ''}
      </div>
      <div class="lista">
        <div class="panel"><h3>Fotografías</h3><p class="tenue" style="font-size:13px">JPG, PNG o WebP, máx. 8 MB cada una. La foto 1 es la de presentación y es necesaria para publicar.</p>
          <div class="fotos-ficha" id="r-fotos">${fotosHTML()}</div>
          <input type="file" id="r-archivo" accept="${ACEPTA_FOTO.join(',')}" hidden></div>
        <div class="panel" style="background:var(--oro-claro)"><h3>Catalogación asistida</h3>
          <p style="font-size:13.5px">En la próxima fase, la IA propondrá atributos a partir de las fotos. Los valores sugeridos se marcarán en este mismo formulario para aceptarlos, corregirlos o descartarlos; calidad, precio y existencias siempre los defines tú.</p>
          <button type="button" class="btn btn-sec" disabled>Sugerir atributos con IA (próximamente)</button></div>
        ${ficha ? `<div class="panel"><h3>Estado</h3><p>${e ? `<span class="chip ${e.clase}">${esc(e.texto)}</span>` : ''} · versión ${esc(ficha.version)}</p>
          <p class="tenue" style="font-size:13px">Aprobar no publica la pieza. Publícala desde <a href="#admin-publicaciones">Publicaciones</a>.</p>
          <div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" data-precios-ficha>Historial de precios</button></div></div>` : ''}
      </div></div>
      <div class="fila-botones" style="margin-top:18px"><a class="btn btn-sec" href="#admin">Volver al inventario</a>
        <button class="btn btn-pri" type="submit" data-accion="guardar">${!ficha || ficha.estado === 'BORRADOR' ? 'Guardar borrador' : 'Guardar cambios'}</button>
        ${!ficha || ficha.estado === 'BORRADOR' ? '<button class="btn btn-oro" type="submit" data-accion="aprobar">Guardar y aprobar</button>' : ''}</div>
    </form>`;
    tablaExist = crearTablaExistencias($('#r-existencias', c), {
      lista: valores.existencias.map((x) => ({ idUbicacion: x.idUbicacion, cantidad: String(x.cantidad) })),
      ubicaciones: catalogos.ubicaciones, maximo: esIndividual(valores.tipo) ? 2 : 50,
      alCambiar: () => { if (!errores.existencias) return; delete errores.existencias; $('#r-existencias', c)?.classList.remove('con-error'); $('#r-existencias-error', c)?.remove(); },
    });
  }

  /** Recarga la ficha desde el servidor (URLs firmadas nuevas, versión vigente). */
  function aplicarFicha(nuevaFicha) {
    ficha = nuevaFicha;
    valores = fichaAValores(ficha);
    retirar.clear();
  }

  /** El resultado se muestra arriba del formulario; los botones están abajo: se lleva la vista al aviso. */
  const verAviso = () => $('#aviso', c)?.firstElementChild?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  function marcarErrores(e) { errores = e; aviso = { tipo: 'error', texto: 'Revisa los campos marcados.' }; pintar(); $('.con-error input, .con-error select, .con-error textarea', c)?.focus(); }

  const guardar = unaALaVez(async (aprobar) => {
    leerFormulario();
    // Precio y decimales con coma → punto (sin convertir a número).
    for (const k of ['precio', 'pesoGramos', 'fineza', 'contenidoOnzaTroy']) if (valores[k]) valores[k] = normalizarDecimal(valores[k]);
    const debeAprobar = aprobar || ficha?.estado === 'APROBADO';
    const previos = debeAprobar ? validarAprobacion(valores) : validarFormato(valores);
    if (Object.keys(previos).length) return marcarErrores(previos);
    errores = {}; aviso = null;
    $$('button[type="submit"]', c).forEach((b) => { b.disabled = true; });
    const pasos = [];
    try {
      // 1) Ficha: crear (borrador) o actualizar solo lo que cambió.
      if (!ficha) {
        aplicarFicha(await api.crearPieza(valoresAPayload(valores)));
        history.replaceState(null, '', `#admin-editar-${encodeURIComponent(ficha.id)}`); // misma vista; recargar la página no pierde el borrador
        pasos.push('ficha creada como borrador');
      } else {
        const cuerpo = valoresAPayload(valores, { original: ficha });
        if (Object.keys(cuerpo).some((k) => k !== 'version')) { aplicarFicha(await api.actualizarPieza(ficha.id, cuerpo)); pasos.push('ficha guardada'); }
      }
      // 2) Fotos nuevas (multipart con la versión vigente) y fotos a retirar.
      if (Object.keys(fotosNuevas).length) {
        try {
          aplicarFicha(await api.subirFotos(ficha.id, ficha.version, fotosNuevas));
          for (const pos of Object.keys(fotosNuevas)) { URL.revokeObjectURL(vistas[pos]); delete vistas[pos]; delete fotosNuevas[pos]; }
          pasos.push('fotos subidas');
        } catch (err) { err.paso = 'fotos'; throw err; }
      }
      for (const idImagen of [...retirar]) {
        try { aplicarFicha(await api.retirarFoto(ficha.id, idImagen, ficha.version)); pasos.push('foto retirada'); }
        catch (err) { err.paso = 'fotos'; throw err; }
      }
      // 3) Aprobar (PostgreSQL asigna el código). No publica.
      if (aprobar && ficha.estado === 'BORRADOR') {
        aplicarFicha(await api.aprobarPieza(ficha.id, ficha.version));
        aviso = { tipo: 'ok', texto: `Ficha aprobada. Código de inventario: ${ficha.codigoInventario}. La pieza sigue sin publicar.` };
        pintar();
        dialogo('Ficha aprobada', `<p>Código de inventario asignado por la base de datos:</p><p class="precio-grande">${esc(ficha.codigoInventario)}</p>
          <p class="tenue">La pieza no se publicó. Puedes publicarla desde Publicaciones cuando tenga su foto de presentación.</p>
          <div class="fila-botones"><a class="btn btn-pri" href="#admin-publicaciones" data-cerrar>Ir a Publicaciones</a><button class="btn btn-sec" data-cerrar>Seguir editando</button></div>`, { ancho: 480 });
        return;
      }
      aviso = { tipo: 'ok', texto: pasos.length ? `Guardado: ${pasos.join(', ')}.` : 'No había cambios por guardar.' };
      pintar(); verAviso();
    } catch (err) {
      const guardada = ficha ? ` La ficha ${ficha.codigoInventario || 'en borrador'} ya está guardada; lo que escribiste se conserva para reintentar.` : '';
      if (err.esConflicto) aviso = { tipo: 'conflicto', texto: `${err.message} Tus cambios no se aplicaron sobre la versión de otra persona.` };
      else if (err.esValidacion || err.tipo === 'tamano') { errores = erroresPorCampo(err.detalle); aviso = { tipo: 'error', texto: `${err.message}${guardada}` }; }
      else if (err.esSesion) aviso = { tipo: 'error', texto: `${err.message} Lo que escribiste se conserva.` };
      else aviso = { tipo: 'error', texto: `${err.paso === 'fotos' ? 'Las fotos no se pudieron guardar: ' : ''}${textoError(err)}${guardada}` };
      if (err.tipo === 'tamano') for (const pos of Object.keys(fotosNuevas)) errores[`foto${pos}`] ??= 'Revisa el tamaño de esta foto (máx. 8 MB).';
      pintar(); verAviso();
    }
  });

  pintar();

  c.addEventListener('submit', (e) => { e.preventDefault(); guardar(e.submitter?.dataset.accion === 'aprobar'); });
  /** Al corregir un campo marcado, su aviso desaparece (el resto se conserva hasta el próximo guardado). */
  c.addEventListener('input', (e) => {
    const caja = e.target.closest?.('[data-campo]');
    const campo = caja?.dataset.campo;
    if (!campo || !errores[campo]) return;
    delete errores[campo];
    caja.classList.remove('con-error');
    caja.querySelector(':scope > .error')?.remove();
  });
  c.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'r-tipo') { leerFormulario(); valores.tipo = t.value; errores = {}; sugeridos = {}; pintar(); return; }
    if (t.id === 'r-agregar-pais' && t.value) { leerFormulario(); valores.paises = [...valores.paises, Number(t.value)]; pintar(); return; }
    if (t.id === 'r-archivo') { elegirFoto(t.files?.[0]); return; }
    if (t.name && sugeridos[t.name]) { const { [t.name]: _, ...resto } = sugeridos; sugeridos = resto; t.closest('.campo')?.classList.remove('sugerido-ia'); t.closest('.campo')?.querySelector('.sugerencia')?.remove(); }
    if ((t.name === 'anioInicio' || t.name === 'era') && !periodoManual && $('#r-periodo', c)) { $('#r-periodo', c).value = periodoSugerido($('#r-anioInicio', c)?.value, $('#r-era', c)?.value) ?? ''; }
    if (t.name === 'periodo') periodoManual = Boolean(t.value);
    if ((t.name === 'pesoGramos' || t.name === 'fineza') && $('#r-contenidoOnzaTroy', c) && !$('#r-contenidoOnzaTroy', c).value) {
      $('#r-contenidoOnzaTroy', c).value = onzasPropuestas($('#r-pesoGramos', c)?.value, $('#r-fineza', c)?.value);
    }
  });
  let posDestino = 1;
  function elegirFoto(archivo) {
    if (!archivo) return;
    if (!ACEPTA_FOTO.includes(archivo.type)) { toast('Formato no permitido: usa JPG, PNG o WebP.', 'error'); return; }
    if (archivo.size > LIMITES.bytesFoto) { toast('La foto supera 8 MB.', 'error'); return; }
    leerFormulario();
    if (vistas[posDestino]) URL.revokeObjectURL(vistas[posDestino]);
    fotosNuevas[posDestino] = archivo;
    vistas[posDestino] = URL.createObjectURL(archivo); // vista previa local: nunca se guarda en localStorage
    delete errores[`foto${posDestino}`];
    $('#r-fotos', c).innerHTML = fotosHTML();
  }
  c.addEventListener('click', async (e) => {
    const slot = e.target.closest('.foto-slot[data-pos]');
    if (slot) { posDestino = Number(slot.dataset.pos); const a = $('#r-archivo', c); a.value = ''; a.click(); return; }
    const desc = e.target.closest('[data-descartar-foto]');
    if (desc) { const pos = desc.dataset.descartarFoto; URL.revokeObjectURL(vistas[pos]); delete vistas[pos]; delete fotosNuevas[pos]; $('#r-fotos', c).innerHTML = fotosHTML(); return; }
    const quitar = e.target.closest('[data-quitar-foto]');
    if (quitar) { retirar.add(quitar.dataset.quitarFoto); $('#r-fotos', c).innerHTML = fotosHTML(); return; }
    const deshacer = e.target.closest('[data-deshacer-quitar]');
    if (deshacer) { retirar.delete(deshacer.dataset.deshacerQuitar); $('#r-fotos', c).innerHTML = fotosHTML(); return; }
    const qp = e.target.closest('[data-quitar-pais]');
    if (qp) { leerFormulario(); valores.paises = valores.paises.filter((x) => x !== Number(qp.dataset.quitarPais)); pintar(); return; }
    if (e.target.closest('[data-precios-ficha]') && ficha) { dialogoPrecios(ficha.id); return; }
    if (e.target.closest('[data-recargar-ficha]') && ficha) {
      if (!confirm('Se descartarán los cambios que no se guardaron y se mostrará la versión vigente. ¿Continuar?')) return;
      try { aplicarFicha(await api.obtenerPieza(ficha.id)); aviso = { tipo: 'ok', texto: 'Ficha recargada con la versión vigente.' }; errores = {}; pintar(); }
      catch (err) { toast(textoError(err), 'error'); }
      return;
    }
    const ac = e.target.closest('[data-ia-aceptar]'), de = e.target.closest('[data-ia-descartar]');
    if (ac) { const k = ac.dataset.iaAceptar; const { [k]: _, ...resto } = sugeridos; sugeridos = resto; leerFormulario(); pintar(); }
    if (de) { leerFormulario(); ({ valores, sugeridos } = descartarSugerencia(valores, sugeridos, de.dataset.iaDescartar)); pintar(); }
  });
  // Las URLs firmadas vencen: si una foto deja de cargar, se pide la ficha otra vez (una vez cada 30 s).
  c.addEventListener('error', async (e) => {
    if (!e.target?.matches?.('[data-foto-img]') || !ficha || renovandoUrls) return;
    renovandoUrls = true;
    try { const f = await api.obtenerPieza(ficha.id); ficha = { ...ficha, fotos: f.fotos }; $('#r-fotos', c).innerHTML = fotosHTML(); } catch { /* se queda sin vista */ }
    setTimeout(() => { renovandoUrls = false; }, 30000);
  }, true);

  /**
   * Punto de integración para la catalogación asistida (fase siguiente):
   * aplica sugerencias estructuradas al MISMO formulario, marcándolas para
   * aceptarlas o descartarlas, y se guardan por el flujo manual de siempre.
   */
  ctx.aplicarSugerenciasFicha = (sugerencias) => {
    leerFormulario();
    const r = fusionarSugerencias(valores, sugerencias, catalogos);
    valores = r.valores; sugeridos = { ...sugeridos, ...r.sugeridos };
    pintar();
    return r;
  };
  return () => { for (const u of Object.values(vistas)) URL.revokeObjectURL(u); delete ctx.aplicarSugerenciasFicha; };
}

function hoyISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

/* ============================== PUBLICACIONES ============================== */
const FILTROS_PUB = [['todas', 'Todas'], ['publicables', 'Listas para publicar'], ['activas', 'Publicadas'], ['inactivas', 'Pausadas'], ['noPublicados', 'Aprobadas sin publicar'], ['recientes', 'Publicadas este mes'], ['lotes', 'Sets y lotes']];
let estadoPub = { filtro: 'todas', q: '', pagina: 1 };
const seleccion = crearSeleccion(); // sobrevive al cambio de página y de filtro

export async function vistaPublicacionesReal(c) {
  c.innerHTML = `<p class="eyebrow">Catálogo público</p><h1>Publicaciones</h1>
    <p class="tenue">Publicar muestra una pieza aprobada en el catálogo. Pausar la retira sin borrar su ficha ni su inventario.</p>
    <div class="tabs-pub" role="tablist">${FILTROS_PUB.map(([k, t]) => `<button type="button" role="tab" data-filtro="${k}" aria-selected="${estadoPub.filtro === k}">${esc(t)}</button>`).join('')}</div>
    <div class="barra-herr"><input id="pub-q" type="search" maxlength="100" placeholder="Buscar por nombre, código de inventario, denominación, país o año" value="${esc(estadoPub.q)}" aria-label="Buscar publicaciones"></div>
    <div class="barra-seleccion" id="pub-sel" aria-live="polite"></div>
    <div id="pub-error"></div>
    <div class="tabla-env"><table><thead><tr><th><input type="checkbox" id="pub-todas" aria-label="Seleccionar todas las de esta página"></th><th>Pieza / código</th><th class="num">Precio</th><th>Disponibilidad</th><th>Estado</th><th>Acciones</th></tr></thead>
      <tbody id="pub-filas"><tr><td colspan="6">${cargando()}</td></tr></tbody></table></div>
    <div id="pub-pag"></div>`;

  const ultima = crearUltimaPeticion();
  let filas = [];

  function pintarSeleccion() {
    const n = seleccion.tamano;
    $('#pub-sel', c).innerHTML = n ? `<strong>${n} ${n === 1 ? 'seleccionada' : 'seleccionadas'}</strong>
      <button type="button" class="btn btn-sec btn-sm" data-pausar-lote>Pausar seleccionadas</button>
      <button type="button" class="btn btn-sec btn-sm" disabled title="Las promociones se habilitarán en una fase posterior">Configurar promoción (próximamente)</button>
      <button type="button" class="btn-txt" data-limpiar-sel>Quitar selección</button>` : '';
    const todas = $('#pub-todas', c);
    if (todas) { todas.checked = seleccion.paginaCompleta(filas); todas.indeterminate = !todas.checked && filas.some((f) => seleccion.tiene(f.id)); }
  }

  function estadoHTML(f) {
    if (f.activa) return `<span class="chip chip-publicada">Publicada</span>${f.fechaPublicacion ? `<br><small class="tenue">desde ${esc(fecha(f.fechaPublicacion))}</small>` : ''}`;
    if (f.pausada) return `<span class="chip chip-vencida">Pausada</span>${f.fechaPausa ? `<br><small class="tenue">el ${esc(fecha(f.fechaPausa))}</small>` : ''}`;
    if (f.publicable) return '<span class="chip chip-privada">Lista para publicar</span>';
    return `<span class="chip chip-borrador">No publicable</span>${f.motivos.length ? `<br><small class="tenue">${esc(f.motivos.join(' '))}</small>` : ''}`;
  }

  async function pintar() {
    const consulta = { filtro: estadoPub.filtro, pagina: estadoPub.pagina, porPagina: POR_PAGINA };
    if (estadoPub.q) consulta.q = estadoPub.q;
    $('#pub-error', c).innerHTML = '';
    try {
      const { vigente, valor: r } = await ultima.ejecutar((senal) => api.listarPublicacionesPagina(consulta, { senal }));
      if (!vigente) return;
      if (r.totalPaginas && estadoPub.pagina > r.totalPaginas) { estadoPub.pagina = r.totalPaginas; return pintar(); }
      filas = r.elementos.map(filaPublicacion);
      $('#pub-filas', c).innerHTML = filas.length ? filas.map((f) => `<tr>
        <td><input type="checkbox" data-sel="${esc(f.id)}" ${seleccion.tiene(f.id) ? 'checked' : ''} aria-label="Seleccionar ${esc(f.titulo)}"></td>
        <td><div class="celda-pieza">${fotoMini(f.foto)}<div><strong>${esc(f.titulo)}</strong><small>${esc(f.codigo || 'Sin código')} · ${esc(f.tipoNombre)}</small></div></div></td>
        <td class="num">${f.precio === null ? '—' : precio(f.precio)}</td>
        <td>${f.disponible ? 'Disponible' : '<span class="tenue">Agotada</span>'}</td>
        <td>${estadoHTML(f)}</td>
        <td><div class="fila-botones">
          ${f.activa ? `<button type="button" class="btn btn-sec btn-sm" data-pausar="${esc(f.id)}">Pausar</button><a class="btn btn-sec btn-sm" href="#pieza-${esc(f.id)}">Ver en el catálogo</a>` : ''}
          ${f.pausada && f.publicable ? `<button type="button" class="btn btn-pri btn-sm" data-reactivar="${esc(f.id)}">Reactivar</button>` : ''}
          ${!f.activa && !f.pausada && f.publicable ? `<button type="button" class="btn btn-pri btn-sm" data-publicar="${esc(f.id)}">Publicar</button>` : ''}
          <a class="btn btn-sec btn-sm" href="#admin-editar-${esc(f.id)}">Ficha</a></div></td></tr>`).join('')
        : '<tr><td colspan="6" class="tenue" style="text-align:center;padding:30px">No hay piezas con estos criterios.</td></tr>';
      $('#pub-pag', c).innerHTML = paginacion(r.pagina, r.totalPaginas, r.total);
      pintarSeleccion();
    } catch (err) {
      $('#pub-filas', c).innerHTML = '';
      $('#pub-error', c).innerHTML = `<div class="nota nota-error" role="alert">${esc(textoError(err))} <button type="button" class="btn btn-sec btn-sm" data-reintentar>Reintentar</button></div>`;
    }
  }

  /** Acción individual con el botón bloqueado mientras responde el servidor. */
  async function accion(boton, fn, exito) {
    boton.disabled = true;
    try { const r = await fn(); toast(exito(r)); await pintar(); }
    catch (err) { toast(err.detalle ? `${err.message} ${Object.values(err.detalle).join(' ')}` : textoError(err), 'error'); boton.disabled = false; }
  }

  async function pausarSeleccionadas(boton) {
    const elegidas = seleccion.elementos();
    if (!confirm(`Se pausarán ${elegidas.filter((f) => f.activa).length} publicaciones activas de ${elegidas.length} seleccionadas. ¿Continuar?`)) return;
    boton.disabled = true; boton.textContent = 'Pausando…';
    const r = await pausarEnLote(elegidas, (pid) => api.pausarPublicacion(pid), { concurrencia: 3 });
    for (const f of r.completadas) seleccion.fijar(f.id, null, false);
    dialogo('Resultado de la pausa', `<p><strong>${r.completadas.length}</strong> pausadas correctamente · <strong>${r.fallidas.length}</strong> con error · <strong>${r.omitidas.length}</strong> omitidas.</p>
      ${r.fallidas.length ? `<h3>Con error (siguen seleccionadas)</h3><ul>${r.fallidas.map((x) => `<li>${esc(x.fila.codigo || x.fila.titulo)}: ${esc(x.mensaje)}</li>`).join('')}</ul>` : ''}
      ${r.omitidas.length ? `<h3>Omitidas</h3><ul>${r.omitidas.map((x) => `<li>${esc(x.fila.codigo || x.fila.titulo)}: ${esc(x.motivo)}</li>`).join('')}</ul>` : ''}
      <div class="fila-botones"><button class="btn btn-pri" data-cerrar>Cerrar</button></div>`, { ancho: 560 });
    await pintar();
  }

  const buscar = debounce(() => { estadoPub.pagina = 1; pintar(); });
  $('#pub-q', c).oninput = (e) => { estadoPub.q = e.target.value.trim(); buscar(); };
  c.addEventListener('change', (e) => {
    const s = e.target.closest('[data-sel]');
    if (s) { seleccion.fijar(s.dataset.sel, filas.find((f) => f.id === s.dataset.sel), s.checked); pintarSeleccion(); return; }
    if (e.target.id === 'pub-todas') { seleccion.marcarPagina(filas, e.target.checked); $$('[data-sel]', c).forEach((x) => { x.checked = e.target.checked; }); pintarSeleccion(); }
  });
  c.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-filtro]');
    if (tab) { estadoPub.filtro = tab.dataset.filtro; estadoPub.pagina = 1; $$('[data-filtro]', c).forEach((b) => b.setAttribute('aria-selected', String(b === tab))); pintar(); return; }
    const pag = e.target.closest('[data-pagina]');
    if (pag && !pag.disabled) { estadoPub.pagina = Number(pag.dataset.pagina); pintar(); return; }
    if (e.target.closest('[data-reintentar]')) { pintar(); return; }
    if (e.target.closest('[data-limpiar-sel]')) { seleccion.limpiar(); $$('[data-sel]', c).forEach((x) => { x.checked = false; }); pintarSeleccion(); return; }
    const lote = e.target.closest('[data-pausar-lote]');
    if (lote) { pausarSeleccionadas(lote); return; }
    const b = e.target.closest('[data-publicar],[data-pausar],[data-reactivar]');
    if (!b) return;
    if (b.dataset.publicar) accion(b, () => api.publicar(b.dataset.publicar), (r) => (r?.resultado === 'sinCambios' ? 'La pieza ya estaba publicada' : 'Pieza publicada en el catálogo'));
    if (b.dataset.pausar) accion(b, () => api.pausarPublicacion(b.dataset.pausar), () => 'Publicación pausada: ya no aparece en el catálogo');
    if (b.dataset.reactivar) accion(b, () => api.reactivarPublicacion(b.dataset.reactivar), () => 'Publicación reactivada');
  });
  await pintar();
  return () => ultima.cancelar();
}
