/**
 * Administración en MODO REAL (fase 6B): inventario paginado en el servidor,
 * formulario de ficha conectado al backend (borradores, aprobación, fotos y
 * existencias por ubicación) y publicaciones con búsqueda, selección múltiple
 * y pausa en lote. Fase 7C: catalogación asistida con IA dentro del mismo
 * formulario (js/admin/catalogacion-ia.js y js/admin/flujo-ia.js).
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
import * as IA from '../admin/catalogacion-ia.js';
import { crearFlujoIA, textoGuardadoParcial } from '../admin/flujo-ia.js';
import { crearSeleccion, pausarEnLote } from '../admin/seleccion.js';
import { dialogoPromociones, textoPromocion } from '../admin/promociones-real.js';
import { camposIncompatibles, limpiarIncompatibles, fusionarTrasCambio, resumenCambioHTML, textoResultadoCambio, etiquetaRespaldo } from '../admin/cambio-tipo.js';
import { enviarAPapelera, contarPapelera, textoBotonPapelera } from './papelera.js';
import { ofrecerExhibicion, tomarPrellenadoInventario, vincularPiezaEducativa, anioNumero, dataUrlAArchivo } from '../admin/puente-exhibicion.js';
import { normalizar as normalizarTexto } from '../dominio/reglas.js';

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

/** Pregunta con botones en el diálogo del diseño; resuelve el valor elegido o null (cerrar / Esc). */
function preguntar(titulo, html, opciones, { ancho = 520 } = {}) {
  return new Promise((resolver) => {
    let elegido = null;
    const d = dialogo(titulo, `${html}<div class="fila-botones" style="margin-top:14px">${opciones.map(([v, t, clase]) => `<button type="button" class="btn ${clase}" data-opcion="${esc(v)}">${esc(t)}</button>`).join('')}</div>`, { ancho });
    d.addEventListener('click', (e) => { const b = e.target.closest('[data-opcion]'); if (b) { elegido = b.dataset.opcion; d.close(); } });
    d.addEventListener('close', () => resolver(elegido));
  });
}

/**
 * Crear o editar una ficha. Conserva id + versión en todo el flujo
 * (crear → decisiones de la IA → fotos → aprobar); si algo falla a mitad, la
 * ficha queda como borrador recuperable y lo escrito no se pierde.
 *
 * Catalogación asistida (fase 7C): «Analizar con IA» comprueba fotos y
 * servicio, crea el borrador UNA vez si hace falta y muestra las sugerencias
 * en este mismo formulario. Nada de la IA se guarda sin confirmación: las
 * decisiones (círculo, ✕) se envían al guardar, en una sola petición.
 */
export async function vistaFormularioReal(c, ctx, id) {
  const catalogos = await api.catalogosAdmin();
  let ficha = id ? await api.obtenerPieza(id) : null;
  let valores = ficha ? fichaAValores(ficha) : { tipo: 'moneda', era: 'DC', paisesVarios: false, tematicas: [], paises: [], existencias: [], fechaIngreso: hoyISO() };
  let errores = {};
  let aviso = null;              // { tipo: 'error'|'ok'|'conflicto', texto }
  const fotosNuevas = {};        // pos → File (aún no subido)
  const vistas = {};             // pos → object URL de la vista previa (se revoca)
  const retirar = new Set();     // ids de imagen a retirar al guardar
  let periodoManual = Boolean(valores.periodo) && valores.periodo !== periodoSugerido(valores.anioInicio, valores.era);
  let tablaExist = null;
  let renovandoUrls = false;

  // Catalogación asistida
  const flujo = crearFlujoIA({ api });
  let ia = IA.estadoInicialIA();
  let servicioIA = { estado: 'cargando', datos: null };
  let analizando = false;
  let guardando = false;
  let errorIA = null;            // { texto, reintentar }
  let fotosCambiadas = false;
  let controlAnalisis = null;
  let fotosAnalisis = [];        // archivos elegidos SOLO para analizar (no se suben a Storage)
  let borradorAutomatico = false; // borrador creado por «Analizar con IA» en esta visita
  let salidaDecidida = false;
  let vigente = true;
  let cambiandoTipo = false;      // corrección del tipo en curso (vista previa o aplicación)

  // Ficha creada desde una pieza de la exhibición educativa: datos y fotos como punto de partida.
  // Los catálogos se eligen por nombre exacto (sin tildes); si no coinciden, el encargado los elige.
  let desdeExhibicion = id ? null : tomarPrellenadoInventario();
  if (desdeExhibicion) {
    const x = desdeExhibicion;
    const porNombre = (lista, nombre) => (lista ?? []).find((o) => o.activo !== false && normalizarTexto(o.nombre) === normalizarTexto(nombre));
    const pais = porNombre(catalogos.paises, x.pais);
    const material = porNombre(catalogos.materiales, x.material);
    Object.assign(valores, { tipo: TIPOS_REALES.includes(x.tipo) ? x.tipo : 'moneda',
      denominacion: x.denominacion || '', nombre: x.titulo || '', descripcion: x.descripcion || '', anioInicio: anioNumero(x.anio) ?? '',
      paises: pais ? [pais.id] : [], ...(material ? { idMaterial: material.id } : {}) });
    for (const [i, url] of (x.fotos ?? []).slice(0, 3).entries()) {
      const archivo = await dataUrlAArchivo(url, `exhibicion-${i + 1}.jpg`);
      fotosNuevas[i + 1] = archivo; vistas[i + 1] = URL.createObjectURL(archivo);
    }
    aviso = { tipo: 'ok', texto: 'Datos y fotos traídos de la exhibición. Completa precio, calidad y existencias; al guardar, la pieza educativa queda vinculada a esta ficha.' };
  }
  /** Datos de la ficha guardada para ofrecerla a la exhibición. */
  const fichaParaExhibicion = () => ({ id: ficha.id, tipo: valores.tipo, nombre: valores.nombre, denominacion: valores.denominacion, descripcion: valores.descripcion,
    anio: valores.anioInicio, pais: (catalogos.paises ?? []).find((o) => o.id === valores.paises?.[0])?.nombre ?? '',
    material: (catalogos.materiales ?? []).find((o) => o.id === Number(valores.idMaterial))?.nombre ?? '' });

  const paisesOrdenados = ecuadorPrimero(catalogos.paises ?? [], (p) => p.codigo === 'ECU');
  const usaIA = () => !ficha || ficha.estado === 'BORRADOR';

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

  const sugerenciasIA = () => IA.sugerenciasDelFormulario(ia.detalle, valores.tipo);
  /** Indicador de la IA de un campo ('' si no tiene sugerencia). */
  function marcaIA(campo) {
    const s = sugerenciasIA().get(campo);
    return s ? IA.marcaCampoHTML(campo, s, ia, valores, { tipo: valores.tipo, catalogos }) : '';
  }
  const ranuraIA = (campo) => `<span class="ia-ranura" data-ia-slot="${esc(campo)}">${marcaIA(campo)}</span>`;
  const claseIA = (campo) => (ia.rellenos[campo] ? 'sugerido-ia' : '');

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
    return `<label class="campo ${def.ancho ?? ''} ${err ? 'con-error' : ''} ${claseIA(def.k)}" for="${idc}" data-campo="${def.k}">${esc(def.etq)}${def.req ? ' *' : ''}${control}
      ${ranuraIA(def.k)}
      ${err ? `<span class="error">${esc(err)}</span>` : def.ayuda ? `<span class="ayuda">${esc(def.ayuda)}</span>` : ''}</label>`;
  }

  function paisesHTML() {
    const err = errores.paises;
    const opts = (actual) => opcionesCatalogo(paisesOrdenados, actual);
    if (esIndividual(valores.tipo)) {
      const actual = valores.paises[0] ?? '';
      return `<label class="campo ${err ? 'con-error' : ''} ${claseIA('paises')}" data-campo="paises">País *<select name="pais" id="r-pais"><option value="">Elige el país…</option>
        ${opts(actual).map((o) => `<option value="${o.id}" ${Number(actual) === o.id ? 'selected' : ''}>${esc(o.texto)}</option>`).join('')}</select>
        ${ranuraIA('paises')}
        ${err ? `<span class="error">${esc(err)}</span>` : '<span class="ayuda">Un solo país: forma parte del código de inventario.</span>'}</label>`;
    }
    const elegidos = valores.paises.map((pid) => (catalogos.paises ?? []).find((p) => p.id === Number(pid))).filter(Boolean);
    return `<div class="campo ancho ${err ? 'con-error' : ''} ${claseIA('paises')}" data-campo="paises">Países *
      <div class="chips">${elegidos.map((p) => `<button type="button" class="chip" data-quitar-pais="${p.id}" aria-label="Quitar ${esc(p.nombre)}">${esc(p.nombre)}${p.activo ? '' : ' (inactivo)'}</button>`).join('') || '<span class="tenue">Sin países.</span>'}</div>
      <div class="fila-botones"><select id="r-agregar-pais" aria-label="Agregar país"><option value="">Agregar país…</option>${opts(null).filter((o) => !valores.paises.includes(o.id)).map((o) => `<option value="${o.id}">${esc(o.texto)}</option>`).join('')}</select>
      <label style="display:flex;gap:8px;align-items:center;font-weight:500"><input type="checkbox" name="paisesVarios" ${valores.paisesVarios ? 'checked' : ''} style="width:18px;height:18px;min-height:0">Países varios</label></div>
      ${ranuraIA('paises')}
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
      return `<div class="foto-real"><div class="foto-slot ${err ? 'con-error' : ''}" data-pos="${pos}" tabindex="0" role="button" aria-label="Elegir foto: ${esc(NOMBRE_POS[pos])}" ${analizando ? 'aria-disabled="true"' : ''}>
        ${src ? `<img src="${esc(src)}" alt="" data-foto-img="${pos}">` : `Foto ${pos}<br>${esc(NOMBRE_POS[pos].split(' ')[0].toLowerCase())}`}</div>
        <small>${esc(NOMBRE_POS[pos])}${nueva ? ' · nueva, se subirá al guardar' : ''}${quitar ? ' · se quitará al guardar' : ''}</small>
        ${nueva ? `<button type="button" class="btn-txt" data-descartar-foto="${pos}" ${analizando ? 'disabled' : ''}>Descartar nueva</button>` : ''}
        ${actual && !nueva ? (quitar ? `<button type="button" class="btn-txt" data-deshacer-quitar="${esc(actual.id)}">Deshacer</button>` : `<button type="button" class="btn-txt" data-quitar-foto="${esc(actual.id)}">Quitar</button>`) : ''}
        ${err ? `<span class="error">${esc(err)}</span>` : ''}</div>`;
    }).join('');
  }

  /** Fotos que se enviarían a la IA: las nuevas de este equipo o, si no hay, las elegidas solo para el análisis. */
  function fuenteFotos() {
    const posiciones = [1, 2, 3].filter((p) => fotosNuevas[p]);
    if (posiciones.length) return { cantidad: posiciones.length, origen: 'nuevas', archivos: posiciones.map((p) => fotosNuevas[p]), posiciones };
    if (fotosAnalisis.length) return { cantidad: fotosAnalisis.length, origen: 'analisis', archivos: [...fotosAnalisis], posiciones: [] };
    return { cantidad: 0, origen: null, archivos: [], posiciones: [], guardadas: (ficha?.fotos ?? []).length > 0 };
  }

  const panelIA = () => IA.panelIAHTML({
    servicio: servicioIA, ficha, analizando, ocupado: guardando, error: errorIA, ia, valores, tipo: valores.tipo,
    fotos: fuenteFotos(), fotosCambiadas, catalogos,
  });

  function pintar() {
    const nueva = !ficha;
    const e = ficha ? estadoVisible(ficha) : null;
    const bloqueado = analizando || guardando ? 'disabled' : '';
    c.innerHTML = `<p class="eyebrow">${nueva ? 'Nueva ficha' : 'Editar ficha'}</p>
    <div class="seccion-cab" style="margin-bottom:12px"><h1 style="margin:0">${nueva ? 'Registrar pieza' : esc(ficha.nombre || ficha.denominacion || 'Ficha sin nombre')}</h1>${e ? `<span class="chip ${e.clase}">${esc(e.texto)}</span>` : ''}</div>
    <div id="aviso">${aviso ? `<div class="nota ${aviso.tipo === 'ok' ? 'nota-ok' : 'nota-error'}" role="${aviso.tipo === 'ok' ? 'status' : 'alert'}">${esc(aviso.texto)}
      ${aviso.tipo === 'conflicto' ? '<button type="button" class="btn btn-sec btn-sm" data-recargar-ficha>Recargar la ficha vigente</button>' : ''}</div>` : ''}</div>
    <form id="f-real" novalidate><div class="ficha-form-layout">
      <div class="panel">
        <div class="form-rejilla" style="margin-bottom:16px">
          <label class="campo">Tipo de pieza<select name="tipo" id="r-tipo" ${analizando || guardando || cambiandoTipo ? 'disabled' : ''}>${TIPOS_REALES.map((t) => `<option value="${t}" ${valores.tipo === t ? 'selected' : ''}>${esc(nombreTipo(t))}</option>`).join('')}</select>${nueva ? '' : '<span class="ayuda">Si no es correcto, corrígelo aquí: antes de aplicarlo verás qué cambia.</span>'}</label>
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
          <input type="file" id="r-archivo" accept="${ACEPTA_FOTO.join(',')}" hidden>
          <input type="file" id="r-archivo-ia" accept="${ACEPTA_FOTO.join(',')}" multiple hidden></div>
        <div class="panel panel-ia" id="r-ia" style="background:var(--oro-claro)" aria-live="polite">${usaIA() ? panelIA() : IA.panelIAHTML({ servicio: servicioIA, ficha })}</div>
        ${ficha ? `<div class="panel"><h3>Estado</h3><p>${e ? `<span class="chip ${e.clase}">${esc(e.texto)}</span>` : ''} · versión ${esc(ficha.version)}</p>
          <p class="tenue" style="font-size:13px">Aprobar no publica la pieza. Publícala desde <a href="#admin-publicaciones">Publicaciones</a>.</p>
          <div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" data-precios-ficha>Historial de precios</button></div></div>` : ''}
      </div></div>
      <div class="fila-botones" style="margin-top:18px"><a class="btn btn-sec" href="#admin" data-volver>Volver al inventario</a>
        <button class="btn btn-pri" type="submit" data-accion="guardar" ${bloqueado}>${!ficha || ficha.estado === 'BORRADOR' ? 'Guardar borrador' : 'Guardar cambios'}</button>
        ${!ficha || ficha.estado === 'BORRADOR' ? `<button class="btn btn-oro" type="submit" data-accion="aprobar" ${bloqueado}>Guardar y aprobar</button>` : ''}</div>
    </form>`;
    tablaExist = crearTablaExistencias($('#r-existencias', c), {
      lista: valores.existencias.map((x) => ({ idUbicacion: x.idUbicacion, cantidad: String(x.cantidad) })),
      ubicaciones: catalogos.ubicaciones, maximo: esIndividual(valores.tipo) ? 2 : 50,
      alCambiar: () => { if (!errores.existencias) return; delete errores.existencias; $('#r-existencias', c)?.classList.remove('con-error'); $('#r-existencias-error', c)?.remove(); },
    });
  }

  /** Repinta conservando el campo con el foco (el encargado puede estar escribiendo mientras la IA responde). */
  function pintarConservandoFoco() {
    const activo = document.activeElement;
    const idActivo = activo && c.contains(activo) && activo.id ? activo.id : null;
    const seleccion = idActivo && typeof activo.selectionStart === 'number' ? [activo.selectionStart, activo.selectionEnd] : null;
    pintar();
    if (!idActivo) return;
    const n = c.querySelector(`#${CSS.escape(idActivo)}`);
    if (!n) return;
    n.focus({ preventScroll: true });
    if (seleccion) { try { n.setSelectionRange(...seleccion); } catch { /* campos sin selección (number, date) */ } }
  }

  /** Repinta solo los indicadores, el panel de la IA y los botones (sin tocar lo que se está escribiendo). */
  function refrescarIA() {
    if (!vigente) return;
    const panel = $('#r-ia', c);
    if (panel) panel.innerHTML = usaIA() ? panelIA() : IA.panelIAHTML({ servicio: servicioIA, ficha });
    for (const ranura of $$('[data-ia-slot]', c)) {
      const campo = ranura.dataset.iaSlot;
      ranura.innerHTML = marcaIA(campo);
      ranura.closest('[data-campo]')?.classList.toggle('sugerido-ia', Boolean(ia.rellenos[campo]));
    }
    const bloqueado = analizando || guardando;
    $$('button[type="submit"]', c).forEach((b) => { b.disabled = bloqueado; });
    const tipo = $('#r-tipo', c); if (tipo) tipo.disabled = analizando || guardando || cambiandoTipo;
    $$('.foto-slot', c).forEach((s) => { if (analizando) s.setAttribute('aria-disabled', 'true'); else s.removeAttribute('aria-disabled'); });
    $$('[data-descartar-foto]', c).forEach((b) => { b.disabled = analizando; });
  }

  /** Recarga la ficha desde el servidor (URLs firmadas nuevas, versión vigente) y vuelve a mostrar lo preparado de la IA. */
  function aplicarFicha(nuevaFicha) {
    ficha = nuevaFicha;
    valores = fichaAValores(ficha);
    retirar.clear();
    ({ valores, ia } = IA.reaplicar(valores, ia));
  }

  /** El resultado se muestra arriba del formulario; los botones están abajo: se lleva la vista al aviso. */
  const verAviso = () => $('#aviso', c)?.firstElementChild?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  function marcarErrores(e) { errores = e; aviso = { tipo: 'error', texto: 'Revisa los campos marcados.' }; pintar(); $('.con-error input, .con-error select, .con-error textarea', c)?.focus(); }

  /* ---------------------- Catalogación asistida ---------------------- */
  async function comprobarServicio() {
    try {
      const e = await api.estadoCatalogacionIA();
      servicioIA = { estado: e?.disponible === true ? 'disponible' : 'no', datos: e ?? null };
    } catch {
      servicioIA = { estado: 'no', datos: null }; // sin detalles técnicos: el registro manual sigue igual
    }
    return servicioIA;
  }

  /** Antes de reemplazar un valor que la ficha ya tiene, el encargado lo autoriza expresamente. */
  async function autorizarReemplazo(campos) {
    const guardados = ficha ? fichaAValores(ficha) : {};
    const filas = campos.map((campo) => {
      const s = sugerenciasIA().get(campo);
      const local = s ? ia.locales[s.id] : null;
      const nuevo = local?.decision === 'CORREGIDA' ? local.valor : s?.valorSugerido;
      return `<li><strong>${esc(IA.etiquetaCampo(campo, valores.tipo))}</strong>: ${esc(IA.textoValor(campo, guardados[campo], { catalogos, tipo: valores.tipo }))} → ${esc(IA.textoValor(campo, nuevo, { catalogos, tipo: valores.tipo }))}</li>`;
    }).join('');
    const op = await preguntar('Reemplazar valores guardados', `<p>Estos campos ya tenían un valor guardado en la ficha:</p><ul>${filas}</ul><p class="tenue">Solo se reemplazan si lo autorizas.</p>`,
      [['si', 'Reemplazar', 'btn-pri'], ['no', 'Mantener los guardados', 'btn-sec']]);
    return op === 'si';
  }

  const analizar = unaALaVez(async (forzar = false) => {
    if (analizando || guardando || !usaIA()) return;
    leerFormulario();
    errorIA = null;
    const fuente = fuenteFotos();
    if (!fuente.cantidad) { errorIA = { texto: 'Elige al menos una foto para analizar.', reintentar: false }; refrescarIA(); return; }
    if (Object.keys(ia.locales).length && !confirm('Tienes decisiones sobre las sugerencias que aún no se guardaron. Si vuelves a analizar, se descartarán. ¿Continuar?')) return;
    analizando = true;
    refrescarIA();
    let paso = 'servicio';
    try {
      // 1) Servicio disponible: si no, no se crea ningún borrador.
      if ((await comprobarServicio()).estado !== 'disponible') return;
      const maximo = servicioIA.datos?.fotos?.maximas ?? 3;
      const archivos = fuente.archivos.slice(0, maximo);
      // 2) Datos válidos para el borrador (los rellenos sin confirmar nunca se envían).
      const efectivos = IA.valoresSinRellenos(valores, ia);
      const previos = validarFormato(efectivos);
      if (Object.keys(previos).length) { analizando = false; marcarErrores(previos); return; }
      // 3) Borrador: se reutiliza el existente o se crea una sola vez (con reconciliación si la respuesta se perdió).
      if (!ficha) {
        paso = 'borrador';
        const r = await flujo.asegurarBorrador(valoresAPayload(efectivos));
        if (!vigente) return;
        aplicarFicha(r.ficha);
        borradorAutomatico = true;
        history.replaceState(null, '', `#admin-editar-${encodeURIComponent(ficha.id)}`);
        aviso = { tipo: 'ok', texto: r.recuperada ? 'Se recuperó el borrador que ya se había creado; no se creó otro.' : 'Se creó un borrador para analizar las fotos. Lo que escribiste se guardó en él.' };
        pintar();
      }
      // 4) Análisis (sin bloqueos en el servidor; puede tardar).
      paso = 'analisis';
      controlAnalisis = new AbortController();
      const detalle = await api.analizarFotosIA(ficha.id, ficha.version, archivos, { forzar, senal: controlAnalisis.signal });
      if (!vigente) return;
      leerFormulario(); // lo escrito durante el análisis se respeta: solo se completan campos vacíos
      ({ ia, valores } = IA.aplicarAnalisis(ia, valores, detalle, {
        tipo: valores.tipo, catalogos, firma: IA.firmaFotos(archivos), reutilizada: detalle?.reutilizada === true,
      }));
      fotosCambiadas = false;
      for (const pos of [1, 2, 3]) delete errores[`foto${pos}`];
      analizando = false;
      pintarConservandoFoco();
    } catch (err) {
      if (!vigente) return;
      if (paso === 'borrador') {
        if (err.esValidacion) { errores = erroresPorCampo(err.detalle); }
        errorIA = { texto: `No se pudo crear el borrador para analizar: ${textoError(err)} No se consultó a la IA; lo que escribiste se conserva.`, reintentar: err.tipo === 'conexion' };
      } else {
        const m = IA.mensajeErrorIA(err);
        errorIA = m;
        if (m.fotos && fuente.origen === 'nuevas') fuente.posiciones.forEach((pos, i) => { if (m.fotos[`foto${i + 1}`]) errores[`foto${pos}`] = m.fotos[`foto${i + 1}`]; });
        if (m.conflicto) aviso = { tipo: 'conflicto', texto: m.texto };
      }
    } finally {
      analizando = false;
      controlAnalisis = null;
      if (vigente) {
        if ($('#r-fotos', c)) $('#r-fotos', c).innerHTML = fotosHTML();
        refrescarIA();
      }
    }
  });

  /** Reapertura de un borrador: se recupera el último análisis sin consultar a Gemini ni tocar los valores actuales. */
  async function cargarAnalisisAnterior() {
    if (!ficha || ficha.estado !== 'BORRADOR') return;
    try {
      const detalle = await flujo.cargarAnterior(ficha.id);
      if (!detalle || !vigente || ia.detalle) return;
      leerFormulario();
      ({ ia, valores } = IA.aplicarAnalisis(ia, valores, detalle, { tipo: valores.tipo, catalogos, historial: true, rellenar: false }));
      refrescarIA();
    } catch { /* sin historial (o sin 004): el formulario manual sigue igual */ }
  }

  /* ---------------------- Corrección del tipo de pieza ---------------------- */
  const etiquetaCambio = (campo, tipo) => { const e = IA.etiquetaCampo(campo, tipo); return e && e !== campo ? e : etiquetaRespaldo(campo); };
  const textoCambio = (campo, valor, tipo) => IA.textoValor(campo, valor, { catalogos, tipo });

  /**
   * El encargado decide el tipo. Ficha nueva: los campos se adaptan al tipo
   * (avisando antes de quitar lo escrito). Ficha guardada (borrador, aprobada o
   * publicada): vista previa del backend, confirmación y corrección
   * transaccional (database/007). Nunca consulta a la IA.
   */
  async function cambiarTipo(nuevo) {
    leerFormulario();
    const anterior = valores.tipo;
    if (!nuevo || nuevo === anterior || cambiandoTipo) return;
    const locales = camposIncompatibles(valores, nuevo);
    if (!ficha) {
      if (locales.length && !confirm(`Un ${nombreTipo(nuevo).toLowerCase()} no tiene: ${locales.map((k) => etiquetaCambio(k, anterior)).join(', ')}. Esos valores se quitarán del formulario. ¿Continuar?`)) { pintar(); return; }
      valores = limpiarIncompatibles(valores, nuevo);
      ia = IA.alCambiarTipo(ia, nuevo);
      errores = {};
      pintar();
      return;
    }
    cambiandoTipo = true;
    refrescarIA();
    try {
      let vista;
      try {
        vista = await api.corregirTipoPieza(ficha.id, { tipo: nuevo, version: ficha.version });
      } catch (err) {
        if (!vigente) return;
        if (err.esConflicto) aviso = { tipo: 'conflicto', texto: `${textoError(err)} El tipo no se cambió.` };
        else if (err.esValidacion && err.detalle) {
          const motivos = Object.values(err.detalle).map(String);
          aviso = { tipo: 'error', texto: `No se puede cambiar a ${nombreTipo(nuevo).toLowerCase()} todavía: ${motivos.join(' ')}` };
        } else aviso = { tipo: 'error', texto: `${textoError(err)} El tipo no se cambió.` };
        pintar(); verAviso();
        return;
      }
      if (!vigente) return;
      const localesSinGuardar = locales.filter((k) => !Object.hasOwn(vista.retirar ?? {}, k));
      const op = await preguntar(`¿Cambiar el tipo a ${nombreTipo(nuevo).toLowerCase()}?`,
        resumenCambioHTML(vista, { nombreTipo, etiqueta: etiquetaCambio, texto: textoCambio, locales: localesSinGuardar }),
        [['aplicar', `Cambiar a ${nombreTipo(nuevo).toLowerCase()}`, 'btn-pri'], ['cancelar', 'Cancelar', 'btn-sec']], { ancho: 580 });
      if (op !== 'aplicar' || !vigente) { pintar(); return; } // el selector vuelve al tipo vigente
      let r;
      try {
        r = await api.corregirTipoPieza(ficha.id, { tipo: nuevo, version: ficha.version, confirmar: true });
      } catch (err) {
        if (!vigente) return;
        aviso = err.esConflicto ? { tipo: 'conflicto', texto: `${textoError(err)} El tipo no se cambió.` } : { tipo: 'error', texto: `${textoError(err)} El tipo no se cambió.` };
        pintar(); verAviso();
        return;
      }
      if (!vigente) return;
      const anteriorFicha = ficha;
      ficha = r.ficha;
      valores = fusionarTrasCambio(valores, anteriorFicha, ficha);
      periodoManual = Boolean(valores.periodo) && valores.periodo !== periodoSugerido(valores.anioInicio, valores.era);
      ia = IA.alCambiarTipo(ia, ficha.tipo);
      if (ia.detalle?.solicitud?.id) {
        // Mismo análisis, releído: el servidor marca lo que ya no corresponde al tipo (sin consultar a Gemini).
        try { ia = { ...ia, detalle: await api.obtenerAnalisisIA(ficha.id, ia.detalle.solicitud.id) }; } catch { /* se conserva el detalle anterior */ }
      }
      errores = {};
      aviso = { tipo: 'ok', texto: textoResultadoCambio(r, { nombreTipo, etiqueta: etiquetaCambio }) };
      pintar(); verAviso();
      if (usaIA() && !ia.detalle) cargarAnalisisAnterior();
    } finally {
      cambiandoTipo = false;
      if (vigente) refrescarIA();
    }
  }

  /** Antes de aprobar: sugerencias que se ven en el formulario pero nadie confirmó. */
  async function resolverPendientesAntesDeAprobar() {
    const pendientes = IA.rellenosPendientes(ia, valores);
    if (!pendientes.length) return true;
    const lista = pendientes.map((p) => `<li>${esc(IA.etiquetaCampo(p.campo, valores.tipo))}: ${esc(IA.textoValor(p.campo, p.sugerido, { catalogos, tipo: valores.tipo }))}</li>`).join('');
    const op = await preguntar('Sugerencias sin confirmar', `<p>Estos valores los propuso la IA y todavía no los confirmaste:</p><ul>${lista}</ul>
      <p class="tenue">Si apruebas sin ellos, esos campos quedan como estaban (las sugerencias siguen registradas como pendientes).</p>`,
    [['revisar', 'Revisarlas', 'btn-pri'], ['descartar', 'Descartarlas y aprobar', 'btn-sec'], ['sin', 'Aprobar sin ellas', 'btn-sec']], { ancho: 560 });
    if (op === 'descartar') {
      for (const p of pendientes) ({ ia, valores } = IA.descartar(ia, p.idSugerencia, valores));
      pintar();
      return true;
    }
    if (op === 'sin') {
      valores = IA.valoresSinRellenos(valores, ia);
      ia = { ...ia, rellenos: {} };
      pintar();
      return true;
    }
    if (op === 'revisar') $(`[data-campo="${CSS.escape(pendientes[0].campo)}"] .ia-circulo`, c)?.focus();
    return false;
  }

  const guardar = unaALaVez(async (aprobar) => {
    if (analizando) return;
    leerFormulario();
    // Precio y decimales con coma → punto (sin convertir a número).
    for (const k of ['precio', 'pesoGramos', 'fineza', 'contenidoOnzaTroy']) if (valores[k]) valores[k] = normalizarDecimal(valores[k]);
    ia = IA.depurarLocales(ia, valores);
    const debeAprobar = aprobar || ficha?.estado === 'APROBADO';
    if (aprobar && usaIA() && !(await resolverPendientesAntesDeAprobar())) return;
    const efectivos = IA.valoresSinRellenos(valores, ia);
    const previos = debeAprobar ? validarAprobacion(efectivos) : validarFormato(efectivos);
    if (Object.keys(previos).length) return marcarErrores(previos);
    errores = {}; aviso = null;
    guardando = true;
    refrescarIA();
    const antes = ficha;
    const r = await flujo.guardarFicha({ ficha, valores: efectivos, ia, fotosNuevas, retirar: [...retirar], aprobar, autorizar: autorizarReemplazo });
    guardando = false;
    if (!vigente) return;
    ia = r.ia;
    if (r.fotosSubidas) for (const pos of Object.keys(fotosNuevas)) { URL.revokeObjectURL(vistas[pos]); delete vistas[pos]; delete fotosNuevas[pos]; }
    for (const idImagen of r.retiradas) retirar.delete(idImagen);
    if (r.ficha && r.ficha !== antes) {
      const pendientesRetirar = [...retirar];
      aplicarFicha(r.ficha); // los valores guardados mandan; lo preparado de la IA se vuelve a mostrar
      pendientesRetirar.forEach((x) => retirar.add(x));
      if (!antes) history.replaceState(null, '', `#admin-editar-${encodeURIComponent(ficha.id)}`); // recargar la página no pierde el borrador
    }
    if (r.ok) {
      borradorAutomatico = false; // el encargado ya guardó: cancelar no vuelve a preguntar
      if (desdeExhibicion && ficha?.id) { const x = desdeExhibicion; desdeExhibicion = null; vincularPiezaEducativa(x.piezaEducativaId, ficha.id); }
      if (r.aprobada) {
        aviso = { tipo: 'ok', texto: `Ficha aprobada. Código de inventario: ${ficha.codigoInventario}. La pieza sigue sin publicar.` };
        pintar();
        dialogo('Ficha aprobada', `<p>Código de inventario asignado por la base de datos:</p><p class="precio-grande">${esc(ficha.codigoInventario)}</p>
          <p class="tenue">La pieza no se publicó. Puedes publicarla desde Publicaciones cuando tenga su foto de presentación.</p>
          <div class="fila-botones"><a class="btn btn-pri" href="#admin-publicaciones" data-cerrar>Ir a Publicaciones</a><button class="btn btn-sec" data-exhibicion>Agregar a la exhibición</button><button class="btn btn-sec" data-cerrar>Seguir editando</button></div>`, { ancho: 480 })
          .querySelector('[data-exhibicion]').addEventListener('click', (ev) => {
            ev.target.closest('dialog').close();
            ofrecerExhibicion(fichaParaExhibicion(), (ficha.fotos ?? []).sort((a, b) => a.orden - b.orden).map((f) => urlImagenSegura(f.url)).filter(Boolean), { titulo: 'Agregar a la exhibición' });
          });
        return;
      }
      const sinConfirmar = IA.rellenosPendientes(ia, valores).length;
      const nota = sinConfirmar ? ` ${sinConfirmar} ${sinConfirmar === 1 ? 'sugerencia sigue' : 'sugerencias siguen'} sin confirmar (no se guardaron).` : '';
      aviso = { tipo: 'ok', texto: `${r.pasos.length ? `Guardado: ${r.pasos.join(', ')}.` : 'No había cambios por guardar.'}${nota}` };
      pintar(); verAviso();
      return;
    }
    const err = r.error;
    const guardada = ficha ? ` La ficha ${ficha.codigoInventario || 'en borrador'} ya está guardada; lo que escribiste se conserva para reintentar.` : '';
    if (err.esConflicto && !IA.esConflictoSobrescribir(err)) aviso = { tipo: 'conflicto', texto: `${err.message} Tus cambios no se aplicaron sobre la versión de otra persona.` };
    else if (err.tipo === 'sinAutorizacion') aviso = { tipo: 'error', texto: `${err.message} ${textoGuardadoParcial(r)}` };
    else if ((err.esValidacion || err.tipo === 'tamano') && r.paso !== 'decisiones') { errores = erroresPorCampo(err.detalle); aviso = { tipo: 'error', texto: `${err.message}${guardada}` }; }
    else if (err.esSesion) aviso = { tipo: 'error', texto: `${err.message} Lo que escribiste se conserva.` };
    else if (err.tipo === 'borradorDudoso') aviso = { tipo: 'error', texto: err.message };
    else aviso = { tipo: 'error', texto: r.paso === 'ficha' && !r.pasos.length ? `${textoError(err)}${guardada}` : textoGuardadoParcial(r) };
    if (err.tipo === 'tamano') for (const pos of Object.keys(fotosNuevas)) errores[`foto${pos}`] ??= 'Revisa el tamaño de esta foto (máx. 8 MB).';
    pintar(); verAviso();
  });

  /** Cancelar con un borrador creado solo para analizar: conservarlo o enviarlo a la papelera (nunca se borra definitivamente). */
  async function salir() {
    const pendientes = [];
    if (Object.keys(fotosNuevas).length) pendientes.push('las fotos de este equipo aún no se subieron');
    if (Object.keys(ia.locales).length) pendientes.push('tus decisiones sobre las sugerencias no se guardaron');
    const op = await preguntar('¿Qué hacemos con el borrador?', `<p>Al analizar con IA se creó un borrador de esta ficha.</p>
      ${pendientes.length ? `<p class="nota">Atención: ${esc(pendientes.join(' y '))}. Para conservarlas, usa «Guardar borrador».</p>` : ''}
      <p class="tenue">Las consultas a la IA quedan registradas en cualquier caso. La papelera se puede restaurar.</p>`,
    [['conservar', 'Conservar el borrador', 'btn-pri'], ['papelera', 'Enviar a la papelera', 'btn-peligro'], ['seguir', 'Seguir editando', 'btn-sec']]);
    if (op === 'conservar') { salidaDecidida = true; location.hash = 'admin'; return; }
    if (op !== 'papelera') return;
    try {
      await api.eliminarPieza(ficha.id, ficha.version);
      salidaDecidida = true;
      toast('Borrador enviado a la papelera');
      location.hash = 'admin';
    } catch (err) { toast(err.esConflicto ? `${textoError(err)} Recarga la ficha.` : textoError(err), 'error'); }
  }

  pintar();
  if (usaIA()) {
    comprobarServicio().then(() => refrescarIA());
    cargarAnalisisAnterior();
  }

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
    if (t.id === 'r-tipo') { cambiarTipo(t.value); return; }
    if (t.id === 'r-agregar-pais' && t.value) { leerFormulario(); valores.paises = [...valores.paises, Number(t.value)]; ia = IA.alCambiarCampo(ia, 'paises', valores.paises); pintar(); return; }
    if (t.id === 'r-archivo') { elegirFoto(t.files?.[0]); return; }
    if (t.id === 'r-archivo-ia') { elegirFotosAnalisis([...(t.files ?? [])]); return; }
    if (t.name && ia.detalle) {
      leerFormulario();
      const campo = t.name === 'pais' ? 'paises' : t.name;
      ia = IA.alCambiarCampo(ia, campo, valores[campo]);
      refrescarIA();
    }
    if ((t.name === 'anioInicio' || t.name === 'era') && !periodoManual && $('#r-periodo', c)) { $('#r-periodo', c).value = periodoSugerido($('#r-anioInicio', c)?.value, $('#r-era', c)?.value) ?? ''; }
    if (t.name === 'periodo') periodoManual = Boolean(t.value);
    if ((t.name === 'pesoGramos' || t.name === 'fineza') && $('#r-contenidoOnzaTroy', c) && !$('#r-contenidoOnzaTroy', c).value) {
      $('#r-contenidoOnzaTroy', c).value = onzasPropuestas($('#r-pesoGramos', c)?.value, $('#r-fineza', c)?.value);
    }
  });

  /** Tras cambiar fotos: si ya hay un análisis de otras fotos, se avisa que sus sugerencias son de las anteriores. */
  function revisarCambioFotos() {
    if (ia.firma) fotosCambiadas = IA.firmaFotos(fuenteFotos().archivos) !== ia.firma;
    refrescarIA();
  }
  let posDestino = 1;
  function elegirFoto(archivo) {
    if (!archivo || analizando) return;
    if (!ACEPTA_FOTO.includes(archivo.type)) { toast('Formato no permitido: usa JPG, PNG o WebP.', 'error'); return; }
    if (archivo.size > LIMITES.bytesFoto) { toast('La foto supera 8 MB.', 'error'); return; }
    leerFormulario();
    if (vistas[posDestino]) URL.revokeObjectURL(vistas[posDestino]);
    fotosNuevas[posDestino] = archivo;
    vistas[posDestino] = URL.createObjectURL(archivo); // vista previa local: nunca se guarda en localStorage
    delete errores[`foto${posDestino}`];
    $('#r-fotos', c).innerHTML = fotosHTML();
    revisarCambioFotos();
  }
  function elegirFotosAnalisis(archivos) {
    if (!archivos.length || analizando) return;
    const maximo = servicioIA.datos?.fotos?.maximas ?? 3;
    if (archivos.length > maximo) { toast(`Elige como máximo ${maximo} fotos.`, 'error'); return; }
    if (archivos.some((a) => !ACEPTA_FOTO.includes(a.type))) { toast('Formato no permitido: usa JPG, PNG o WebP.', 'error'); return; }
    if (archivos.some((a) => a.size > LIMITES.bytesFoto)) { toast('Alguna foto supera 8 MB.', 'error'); return; }
    leerFormulario();
    fotosAnalisis = archivos; // solo en memoria: no se suben ni se guardan en el navegador
    errorIA = null;
    revisarCambioFotos();
  }
  c.addEventListener('click', async (e) => {
    const volver = e.target.closest('[data-volver]');
    if (volver && borradorAutomatico && ficha?.estado === 'BORRADOR') { e.preventDefault(); salir(); return; }
    const slot = e.target.closest('.foto-slot[data-pos]');
    if (slot) { if (analizando) return; posDestino = Number(slot.dataset.pos); const a = $('#r-archivo', c); a.value = ''; a.click(); return; }
    const desc = e.target.closest('[data-descartar-foto]');
    if (desc) { if (analizando) return; const pos = desc.dataset.descartarFoto; URL.revokeObjectURL(vistas[pos]); delete vistas[pos]; delete fotosNuevas[pos]; $('#r-fotos', c).innerHTML = fotosHTML(); revisarCambioFotos(); return; }
    const quitar = e.target.closest('[data-quitar-foto]');
    if (quitar) { retirar.add(quitar.dataset.quitarFoto); $('#r-fotos', c).innerHTML = fotosHTML(); return; }
    const deshacer = e.target.closest('[data-deshacer-quitar]');
    if (deshacer) { retirar.delete(deshacer.dataset.deshacerQuitar); $('#r-fotos', c).innerHTML = fotosHTML(); return; }
    const qp = e.target.closest('[data-quitar-pais]');
    if (qp) { leerFormulario(); valores.paises = valores.paises.filter((x) => x !== Number(qp.dataset.quitarPais)); ia = IA.alCambiarCampo(ia, 'paises', valores.paises); pintar(); return; }
    if (e.target.closest('[data-precios-ficha]') && ficha) { dialogoPrecios(ficha.id); return; }
    if (e.target.closest('[data-recargar-ficha]') && ficha) {
      if (!confirm('Se mostrará la versión vigente de la ficha. Los cambios escritos que no se guardaron se descartarán; tus decisiones sobre las sugerencias de la IA se conservan. ¿Continuar?')) return;
      try {
        aplicarFicha(await api.obtenerPieza(ficha.id));
        if (ia.detalle?.solicitud?.id) {
          try { const d = await api.obtenerAnalisisIA(ficha.id, ia.detalle.solicitud.id); ia = { ...ia, detalle: d }; ({ valores, ia } = IA.reaplicar(fichaAValores(ficha), ia)); } catch { /* se conserva el detalle anterior */ }
        }
        aviso = { tipo: 'ok', texto: 'Ficha recargada con la versión vigente.' }; errores = {}; pintar();
      } catch (err) { toast(textoError(err), 'error'); }
      return;
    }
    // Catalogación asistida
    if (e.target.closest('[data-ia-analizar]')) { analizar(false); return; }
    if (e.target.closest('[data-ia-forzar]')) {
      if (confirm('Se hará una consulta NUEVA a la IA con las fotos actuales (tiene costo). ¿Continuar?')) analizar(true);
      return;
    }
    if (e.target.closest('[data-ia-cancelar]')) { controlAnalisis?.abort(); return; }
    if (e.target.closest('[data-ia-elegir-fotos]')) { const a = $('#r-archivo-ia', c); a.value = ''; a.click(); return; }
    if (e.target.closest('[data-ia-basicas]')) {
      leerFormulario();
      const r = IA.confirmarBasicas(ia, valores, valores.tipo);
      ia = r.ia;
      toast(`${r.confirmadas} ${r.confirmadas === 1 ? 'sugerencia confirmada' : 'sugerencias confirmadas'}. Se guardarán con «Guardar borrador».`);
      refrescarIA();
      return;
    }
    const bConf = e.target.closest('[data-ia-confirmar]');
    if (bConf) {
      e.preventDefault();
      leerFormulario();
      const s = (ia.detalle?.sugerencias ?? []).find((x) => x.id === bConf.dataset.iaConfirmar);
      const r = IA.confirmar(ia, bConf.dataset.iaConfirmar, s ? valores[s.campo] : '');
      if (r.error) { toast(r.error, 'error'); return; }
      ia = r.ia; refrescarIA();
      $(`[data-ia-slot="${CSS.escape(s.campo)}"] .ia-circulo`, c)?.focus();
      return;
    }
    const bRet = e.target.closest('[data-ia-retirar]');
    if (bRet) { e.preventDefault(); leerFormulario(); ia = IA.retirar(ia, bRet.dataset.iaRetirar); refrescarIA(); return; }
    const bDesc = e.target.closest('[data-ia-descartar]');
    if (bDesc) { e.preventDefault(); leerFormulario(); ({ ia, valores } = IA.descartar(ia, bDesc.dataset.iaDescartar, valores)); pintarConservandoFoco(); return; }
    const bUsar = e.target.closest('[data-ia-usar]');
    if (bUsar) {
      e.preventDefault();
      leerFormulario();
      const s = (ia.detalle?.sugerencias ?? []).find((x) => x.id === bUsar.dataset.iaUsar);
      if (!s) return;
      const actual = valores[s.campo];
      let autorizado = false;
      if (!IA.vacio(actual) && !IA.mismoValor(actual, s.valorSugerido)) {
        const opciones = { catalogos, tipo: valores.tipo };
        if (!confirm(`«${IA.etiquetaCampo(s.campo, valores.tipo)}» ya tiene «${IA.textoValor(s.campo, actual, opciones)}». ¿Reemplazarlo por «${IA.textoValor(s.campo, s.valorSugerido, opciones)}»?`)) return;
        autorizado = true;
      }
      ({ ia, valores } = IA.usar(ia, s.id, valores, { autorizado }));
      pintarConservandoFoco();
      $(`[data-ia-slot="${CSS.escape(s.campo)}"] .ia-circulo`, c)?.focus();
    }
  });
  // Las URLs firmadas vencen: si una foto deja de cargar, se pide la ficha otra vez (una vez cada 30 s).
  c.addEventListener('error', async (e) => {
    if (!e.target?.matches?.('[data-foto-img]') || !ficha || renovandoUrls) return;
    renovandoUrls = true;
    try { const f = await api.obtenerPieza(ficha.id); ficha = { ...ficha, fotos: f.fotos }; $('#r-fotos', c).innerHTML = fotosHTML(); } catch { /* se queda sin vista */ }
    setTimeout(() => { renovandoUrls = false; }, 30000);
  }, true);

  return () => {
    vigente = false;
    controlAnalisis?.abort();
    for (const u of Object.values(vistas)) URL.revokeObjectURL(u);
    if (borradorAutomatico && !salidaDecidida && ficha?.estado === 'BORRADOR') toast('El borrador creado para el análisis con IA se conservó en el inventario.');
  };
}

function hoyISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

/* ============================== PUBLICACIONES ============================== */
const FILTROS_PUB = [['todas', 'Todas'], ['publicables', 'Listas para publicar'], ['activas', 'Publicadas'], ['inactivas', 'Pausadas'], ['noPublicados', 'Aprobadas sin publicar'], ['recientes', 'Publicadas este mes'], ['lotes', 'Sets y lotes']];
let estadoPub = { filtro: 'todas', q: '', pagina: 1 };
const seleccion = crearSeleccion(); // sobrevive al cambio de página y de filtro

export async function vistaPublicacionesReal(c) {
  c.innerHTML = `<p class="eyebrow">Catálogo público</p><h1>Publicaciones</h1>
    <p class="tenue">Publicar muestra una pieza aprobada en el catálogo. Pausar la retira sin borrar su ficha ni su inventario. «Promoción» aplica un descuento temporal a una pieza sin cambiar el precio de su ficha.</p>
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
        <td class="num">${f.precio === null ? '—' : f.promocion?.estado === 'VIGENTE' && f.promocion.precioPromocional
          ? `<s class="tenue">${precio(f.precio)}</s> ${precio(f.promocion.precioPromocional)}` : precio(f.precio)}${f.promocion ? `<br><small class="tenue">${esc(textoPromocion(f.promocion))}</small>` : ''}</td>
        <td>${f.disponible ? 'Disponible' : '<span class="tenue">Agotada</span>'}</td>
        <td>${estadoHTML(f)}</td>
        <td><div class="fila-botones">
          ${f.activa ? `<button type="button" class="btn btn-sec btn-sm" data-pausar="${esc(f.id)}">Pausar</button><a class="btn btn-sec btn-sm" href="#pieza-${esc(f.id)}">Ver en el catálogo</a>` : ''}
          ${f.pausada && f.publicable ? `<button type="button" class="btn btn-pri btn-sm" data-reactivar="${esc(f.id)}">Reactivar</button>` : ''}
          ${!f.activa && !f.pausada && f.publicable ? `<button type="button" class="btn btn-pri btn-sm" data-publicar="${esc(f.id)}">Publicar</button>` : ''}
          ${f.tienePublicacion ? `<button type="button" class="btn btn-sec btn-sm" data-promocion="${esc(f.id)}">Promoción</button>` : ''}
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
    const promo = e.target.closest('[data-promocion]');
    if (promo) { dialogoPromociones(promo.dataset.promocion, { alCambiar: () => pintar() }); return; }
    const b = e.target.closest('[data-publicar],[data-pausar],[data-reactivar]');
    if (!b) return;
    if (b.dataset.publicar) accion(b, () => api.publicar(b.dataset.publicar), (r) => (r?.resultado === 'sinCambios' ? 'La pieza ya estaba publicada' : 'Pieza publicada en el catálogo'));
    if (b.dataset.pausar) accion(b, () => api.pausarPublicacion(b.dataset.pausar), () => 'Publicación pausada: ya no aparece en el catálogo');
    if (b.dataset.reactivar) accion(b, () => api.reactivarPublicacion(b.dataset.reactivar), () => 'Publicación reactivada');
  });
  await pintar();
  return () => ultima.cancelar();
}
