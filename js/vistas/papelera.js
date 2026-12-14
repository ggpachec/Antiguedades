/**
 * Papelera de fichas (fase 6B, ampliación). Funciona en los dos modos a
 * través de la fachada js/servicios/api.js:
 *  - real: /api/admin/papelera (paginado en el servidor)
 *  - demostración: la papelera de api-simulada.js (almacenamiento local)
 *
 * Tres operaciones distintas y claramente separadas:
 *  1. Enviar a la papelera (desde el inventario): reversible.
 *  2. Restaurar: devuelve la MISMA ficha (código, fotos, existencias, precios);
 *     su publicación sigue pausada.
 *  3. Eliminar definitivamente: solo desde aquí, con confirmación de
 *     irreversibilidad. «Vaciar papelera» pide además escribir una palabra.
 *
 * Seguridad: todo dato entra al HTML con esc(); las URLs de imágenes pasan
 * por urlImagenSegura() (en filaPapelera). Los permisos los decide el backend.
 */
import * as api from '../servicios/api.js';
import { esc, $, $$, fecha, toast, dialogo } from '../ui/componentes.js';
import { esModoReal } from '../servicios/api.js';
import { TIPOS } from '../config/catalogos.js';
import { TIPOS_REALES, filaPapelera, urlImagenSegura, mensajeEliminada, textoLimpiezaPendiente } from '../servicios/adaptadores.js';
import { crearUltimaPeticion } from '../servicios/http.js';
import { crearSeleccion, aplicarEnLote, reunirTodas } from '../admin/seleccion.js';

const POR_PAGINA = 25;
const PALABRA_VACIAR = 'VACIAR';
/** Tipos del filtro: los del backend en modo real; los del prototipo en la demostración. */
const tiposDisponibles = () => (esModoReal() ? TIPOS_REALES : Object.values(TIPOS).filter((t) => !t.soloReal).map((t) => t.id));
const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const fotoMini = (url) => { const u = urlImagenSegura(url); return u ? `<img class="mini" src="${esc(u)}" alt="">` : '<span class="mini mini-vacia" aria-hidden="true"></span>'; };
const textoError = (err) => err?.message ?? 'Error desconocido.';
const nombreFicha = (f) => `${f.titulo}${f.codigo ? ` (${f.codigo})` : ''}`;
/** 501: la base de datos aún no tiene la función de eliminación definitiva (database/003_papelera.sql). */
const noDisponible = (err) => err?.estado === 501;

/* -------------------------- Diálogos de confirmación -------------------------- */
/**
 * Diálogo que resuelve true solo si se pulsa el botón de confirmar. Cerrar,
 * Cancelar o Escape resuelven false (no se envía nada).
 * exigir: 'casilla' (marcar «entiendo…») o { palabra } (escribirla).
 */
export function confirmar({ titulo, html, boton, peligro = true, exigir = null }) {
  return new Promise((resolver) => {
    let aceptado = false;
    const control = exigir === 'casilla'
      ? '<label class="confirmar-casilla"><input type="checkbox" id="conf-casilla">Entiendo que esta acción no se puede deshacer.</label>'
      : exigir?.palabra ? `<label class="campo"><span>Para confirmar, escribe <strong>${esc(exigir.palabra)}</strong></span><input id="conf-palabra" autocomplete="off" spellcheck="false" maxlength="20"></label>` : '';
    const d = dialogo(titulo, `${html}${control}
      <div class="fila-botones"><button type="button" class="btn ${peligro ? 'btn-peligro' : 'btn-pri'}" id="conf-si" ${exigir ? 'disabled' : ''}>${esc(boton)}</button>
      <button type="button" class="btn btn-sec" data-cerrar>Cancelar</button></div>`, { ancho: 560 });
    const si = $('#conf-si', d);
    $('#conf-casilla', d)?.addEventListener('change', (e) => { si.disabled = !e.target.checked; });
    $('#conf-palabra', d)?.addEventListener('input', (e) => { si.disabled = e.target.value.trim().toUpperCase() !== exigir.palabra; });
    si.addEventListener('click', () => { aceptado = true; d.close(); });
    d.addEventListener('close', () => resolver(aceptado));
  });
}

/**
 * Inventario → papelera (lo usan el inventario real y el de demostración).
 * fila: { id, titulo, codigo, version?, publicado }. Devuelve true si se envió.
 */
export async function enviarAPapelera(fila) {
  const ok = await confirmar({
    titulo: 'Enviar a la papelera',
    html: `<p>¿Enviar <strong>${esc(nombreFicha(fila))}</strong> a la papelera?</p>
      ${fila.publicado ? '<p class="nota">Está <strong>publicada</strong>: dejará de aparecer en el catálogo público y su publicación quedará pausada. Al restaurarla no se volverá a publicar sola.</p>' : ''}
      <p class="tenue">Sale del inventario, pero se conservan su código, fotografías, existencias y precios. Podrás restaurarla desde la Papelera.</p>`,
    boton: 'Enviar a la papelera',
  });
  if (!ok) return false;
  try {
    await api.eliminarPieza(fila.id, fila.version);
    toast('Ficha enviada a la papelera');
    return true;
  } catch (err) {
    toast(err?.estado === 409 ? `${textoError(err)} Se recargará la lista.` : textoError(err), 'error');
    if (err?.estado === 409) return true; // recargar para ver la versión vigente
    return false;
  }
}

/** Total de fichas en la papelera (una consulta de 1 elemento); null si no se pudo obtener. */
export async function contarPapelera() {
  try { return (await api.listarPapelera({ porPagina: 1 })).total ?? null; } catch { return null; }
}
export const textoBotonPapelera = (n) => (Number.isInteger(n) && n > 0 ? `Papelera (${n})` : 'Papelera');

/* ------------------------------ Vista ------------------------------ */
let estado = { q: '', tipo: '', pagina: 1 };
const seleccion = crearSeleccion();

function paginacion(pagina, totalPaginas, total) {
  if (!total) return '';
  return `<nav class="paginacion" aria-label="Páginas"><button type="button" class="btn btn-sec btn-sm" data-pagina="${pagina - 1}" ${pagina <= 1 ? 'disabled' : ''}>‹ Anterior</button>
    <span class="tenue">Página ${pagina} de ${Math.max(totalPaginas, 1)} · ${total} ${total === 1 ? 'ficha' : 'fichas'}</span>
    <button type="button" class="btn btn-sec btn-sm" data-pagina="${pagina + 1}" ${pagina >= totalPaginas ? 'disabled' : ''}>Siguiente ›</button></nav>`;
}

function resultadoLote(titulo, verbo, r, { cancelado = 0, seleccionadas = true, limpiezaPendiente = 0 } = {}) {
  const pendienteMigracion = r.fallidas.some((x) => x.estado === 501);
  dialogo(titulo, `<p><strong>${r.completadas.length}</strong> ${verbo} · <strong>${r.fallidas.length}</strong> con error${cancelado ? ` · <strong>${cancelado}</strong> sin procesar (detenido)` : ''}.</p>
    ${pendienteMigracion ? '<p class="nota">La eliminación definitiva aún no está habilitada en la base de datos. Las fichas siguen en la papelera.</p>' : ''}
    ${limpiezaPendiente ? `<p class="nota">${limpiezaPendiente} de las fichas eliminadas ${limpiezaPendiente === 1 ? 'tiene' : 'tienen'} fotografías pendientes de borrar en Storage. Ya no existen ni se pueden restaurar; los archivos se borrarán con el reintento automático.</p>` : ''}
    ${r.fallidas.length ? `<h3>Con error (siguen en la papelera${seleccionadas ? ' y seleccionadas' : ''})</h3><ul>${r.fallidas.map((x) => `<li>${esc(nombreFicha(x.fila))}: ${esc(x.mensaje)}</li>`).join('')}</ul>` : ''}
    <div class="fila-botones"><button class="btn btn-pri" data-cerrar>Cerrar</button></div>`, { ancho: 600 });
}

export async function vistaPapelera(c) {
  seleccion.limpiar();
  c.innerHTML = `<p class="eyebrow">Gestión de la colección</p><h1>Papelera</h1>
    <p class="tenue">Fichas enviadas a la papelera. No aparecen en el inventario ni en el catálogo. Restaurar devuelve la misma ficha con su código; si estaba publicada, su publicación sigue pausada.</p>
    <div class="fila-botones"><a class="btn btn-sec" href="#admin">‹ Volver al inventario</a><button type="button" class="btn btn-peligro" id="pap-vaciar" disabled>Vaciar papelera</button></div>
    <div id="pap-aviso"></div>
    <div id="pap-limpieza"></div>
    <div class="barra-herr">
      <input id="pap-q" type="search" maxlength="100" placeholder="Buscar por nombre, denominación o código" value="${esc(estado.q)}" aria-label="Buscar en la papelera">
      <select id="pap-tipo" aria-label="Tipo"><option value="">Todos los tipos</option>${tiposDisponibles().map((t) => `<option value="${t}" ${estado.tipo === t ? 'selected' : ''}>${esc(TIPOS[t]?.nombre ?? t)}</option>`).join('')}</select>
    </div>
    <div class="barra-seleccion" id="pap-sel" aria-live="polite"></div>
    <div id="pap-error"></div>
    <div class="tabla-env"><table><thead><tr><th><input type="checkbox" id="pap-todas" aria-label="Seleccionar todas las de esta página"></th><th>Pieza / código</th><th>Tipo</th><th>Estado original</th><th>Eliminada</th><th>Acciones</th></tr></thead>
      <tbody id="pap-filas"><tr><td colspan="6"><p class="tenue cargando" role="status">Cargando…</p></td></tr></tbody></table></div>
    <div id="pap-pag"></div>`;

  const ultima = crearUltimaPeticion();
  let filas = [];
  let ocupado = false; // evita operaciones superpuestas (doble clic, lote en curso)

  function pintarSeleccion() {
    const n = seleccion.tamano;
    $('#pap-sel', c).innerHTML = n ? `<strong>${n} ${n === 1 ? 'seleccionada' : 'seleccionadas'}</strong>
      <button type="button" class="btn btn-sec btn-sm" data-restaurar-lote ${ocupado ? 'disabled' : ''}>Restaurar seleccionadas</button>
      <button type="button" class="btn btn-peligro btn-sm" data-eliminar-lote ${ocupado ? 'disabled' : ''}>Eliminar definitivamente…</button>
      <button type="button" class="btn-txt" data-limpiar-sel>Quitar selección</button>` : '';
    const todas = $('#pap-todas', c);
    if (todas) { todas.checked = seleccion.paginaCompleta(filas); todas.indeterminate = !todas.checked && filas.some((f) => seleccion.tiene(f.id)); }
  }

  async function pintar() {
    const consulta = { pagina: estado.pagina, porPagina: POR_PAGINA };
    if (estado.q) consulta.q = estado.q;
    if (estado.tipo) consulta.tipo = estado.tipo;
    $('#pap-error', c).innerHTML = '';
    try {
      const { vigente, valor: r } = await ultima.ejecutar((senal) => api.listarPapelera(consulta, { senal }));
      if (!vigente) return;
      if (r.totalPaginas && estado.pagina > r.totalPaginas) { estado.pagina = r.totalPaginas; return pintar(); }
      filas = r.elementos.map(filaPapelera);
      // Las filas seleccionadas se actualizan con su versión vigente.
      for (const f of filas) if (seleccion.tiene(f.id)) seleccion.fijar(f.id, f, true);
      $('#pap-filas', c).innerHTML = filas.length ? filas.map((f) => `<tr>
        <td><input type="checkbox" data-sel="${esc(f.id)}" ${seleccion.tiene(f.id) ? 'checked' : ''} aria-label="Seleccionar ${esc(f.titulo)}"></td>
        <td><div class="celda-pieza">${fotoMini(f.foto)}<div><strong>${esc(f.titulo)}</strong><small>${esc(f.codigo || 'Sin código (borrador)')}${f.paises ? ' · ' + esc(f.paises) : ''}${f.anio ? ' · ' + esc(f.anio) : ''}</small></div></div></td>
        <td>${esc(f.tipoNombre)}</td>
        <td><span class="chip ${f.estado === 'BORRADOR' ? 'chip-borrador' : 'chip-privada'}">${esc(f.estadoOriginal)}</span></td>
        <td>${esc(fecha(f.eliminadoEn))}${f.eliminadoPor ? `<br><small class="tenue">por ${esc(f.eliminadoPor)}</small>` : ''}</td>
        <td><div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" data-restaurar="${esc(f.id)}">Restaurar</button>
          <button type="button" class="btn btn-peligro btn-sm" data-eliminar="${esc(f.id)}">Eliminar definitivamente</button></div></td></tr>`).join('')
        : `<tr><td colspan="6" class="tenue" style="text-align:center;padding:30px">${estado.q || estado.tipo ? 'No hay fichas en la papelera con estos criterios.' : 'La papelera está vacía.'}</td></tr>`;
      $('#pap-pag', c).innerHTML = paginacion(r.pagina, r.totalPaginas, r.total);
      $('#pap-vaciar', c).disabled = ocupado || !(r.total > 0) || Boolean(estado.q || estado.tipo);
      $('#pap-vaciar', c).title = estado.q || estado.tipo ? 'Quita la búsqueda y el filtro para vaciar toda la papelera' : '';
      pintarSeleccion();
    } catch (err) {
      $('#pap-filas', c).innerHTML = '';
      $('#pap-pag', c).innerHTML = '';
      $('#pap-error', c).innerHTML = `<div class="nota nota-error" role="alert">${esc(textoError(err))} <button type="button" class="btn btn-sec btn-sm" data-reintentar>Reintentar</button></div>`;
    }
  }

  /** Aviso de archivos de fichas ya eliminadas pendientes de borrar en Storage (solo si hay). */
  async function pintarLimpieza() {
    let texto = '';
    try { texto = textoLimpiezaPendiente(await api.resumenLimpieza()); } catch { /* sin aviso: no bloquea la papelera */ }
    const caja = $('#pap-limpieza', c);
    if (caja) caja.innerHTML = texto ? `<div class="nota" role="status">${esc(texto)} <button type="button" class="btn btn-sec btn-sm" data-reintentar-limpieza ${ocupado ? 'disabled' : ''}>Reintentar ahora</button></div>` : '';
  }

  async function reintentarLimpieza() {
    await bloquear(async () => {
      try {
        const r = await api.reintentarLimpieza();
        toast(r.anotaciones > 0 ? `Siguen pendientes ${r.archivos} archivo(s); se volverá a intentar automáticamente.` : 'Limpieza de Storage completada', r.anotaciones > 0 ? 'error' : undefined);
      } catch (err) { toast(textoError(err), 'error'); }
    });
  }

  function avisoMigracion() {
    $('#pap-aviso', c).innerHTML = '<div class="nota" role="status">La eliminación definitiva todavía no está habilitada en la base de datos (pendiente de aplicar la migración de la papelera). Enviar a la papelera y restaurar sí funcionan; ninguna ficha se ha eliminado.</div>';
  }

  /** Ejecuta una operación con la interfaz bloqueada; siempre vuelve a pintar. */
  async function bloquear(fn) {
    if (ocupado) return;
    ocupado = true; pintarSeleccion(); $('#pap-vaciar', c).disabled = true;
    try { await fn(); } finally { ocupado = false; await pintar(); await pintarLimpieza(); }
  }

  async function restaurar(f, boton) {
    await bloquear(async () => {
      boton.disabled = true;
      try {
        await api.restaurarPieza(f.id, f.version);
        seleccion.fijar(f.id, null, false);
        toast(f.tienePublicacion ? 'Ficha restaurada al inventario. Su publicación sigue pausada.' : 'Ficha restaurada al inventario');
      } catch (err) { toast(textoError(err), 'error'); }
    });
  }

  async function eliminarUna(f) {
    const ok = await confirmar({
      titulo: 'Eliminar definitivamente',
      html: `<p>Se eliminará <strong>${esc(nombreFicha(f))}</strong> de forma <strong>permanente</strong>, con todas sus fotografías (también las versiones anteriores), existencias e historial de precios.</p>
        <p class="tenue">El código de inventario no se volverá a asignar. Si la ficha tiene solicitudes de clientes u otros registros que deben conservarse, no se eliminará.</p>`,
      boton: 'Eliminar definitivamente', exigir: 'casilla',
    });
    if (!ok) return;
    await bloquear(async () => {
      try {
        const r = await api.eliminarDefinitivamente(f.id, f.version);
        seleccion.fijar(f.id, null, false);
        toast(mensajeEliminada(r));
      } catch (err) {
        if (noDisponible(err)) avisoMigracion();
        toast(textoError(err), 'error');
      }
    });
  }

  /** Lote con opción de detener: lo que no empezó queda sin procesar y en la papelera. */
  async function enLoteConProgreso(elegidas, tarea, { titulo, verbo, seleccionadas = true }) {
    const control = new AbortController();
    const prog = dialogo(titulo, `<p role="status" id="lote-prog">Procesando ${elegidas.length}…</p>
      <div class="fila-botones"><button type="button" class="btn btn-sec" id="lote-detener">Detener</button></div>`, { ancho: 440 });
    $('#lote-detener', prog).onclick = () => { control.abort(); $('#lote-detener', prog).disabled = true; $('#lote-prog', prog).textContent = 'Deteniendo… (termina lo que ya empezó)'; };
    let hechas = 0;
    let limpiezaPendiente = 0;
    const r = await aplicarEnLote(elegidas, async (f) => {
      const v = await tarea(f);
      if (v?.limpieza === 'pendiente') limpiezaPendiente += 1;
      hechas += 1; const p = $('#lote-prog', prog); if (p && !control.signal.aborted) p.textContent = `Procesadas ${hechas} de ${elegidas.length}…`;
      return v;
    }, { concurrencia: 2, senal: control.signal });
    prog.close();
    for (const f of r.completadas) seleccion.fijar(f.id, null, false);
    if (r.fallidas.some((x) => x.estado === 501)) avisoMigracion();
    resultadoLote(titulo, verbo, r, { cancelado: r.sinProcesar.length, seleccionadas, limpiezaPendiente });
  }

  async function restaurarSeleccionadas() {
    const elegidas = seleccion.elementos();
    await bloquear(() => enLoteConProgreso(elegidas, (f) => api.restaurarPieza(f.id, f.version), { titulo: 'Restaurar seleccionadas', verbo: 'restauradas' }));
  }

  async function eliminarSeleccionadas() {
    const elegidas = seleccion.elementos();
    const ok = await confirmar({
      titulo: 'Eliminar definitivamente las seleccionadas',
      html: `<p>Se eliminarán de forma <strong>permanente</strong> <strong>${elegidas.length}</strong> ${elegidas.length === 1 ? 'ficha' : 'fichas'}, con sus fotografías, existencias e historial de precios.</p>
        <ul>${elegidas.slice(0, 8).map((f) => `<li>${esc(nombreFicha(f))}</li>`).join('')}${elegidas.length > 8 ? `<li>… y ${elegidas.length - 8} más</li>` : ''}</ul>
        <p class="tenue">Las que tengan registros que deben conservarse no se eliminarán y se indicará el motivo.</p>`,
      boton: `Eliminar ${elegidas.length} definitivamente`, exigir: 'casilla',
    });
    if (!ok) return;
    await bloquear(() => enLoteConProgreso(elegidas, (f) => api.eliminarDefinitivamente(f.id, f.version), { titulo: 'Eliminación definitiva', verbo: 'eliminadas' }));
  }

  async function vaciar() {
    await bloquear(async () => {
      let todas;
      try { todas = await reunirTodas((p) => api.listarPapelera(p), { porPagina: 100 }); }
      catch (err) { toast(textoError(err), 'error'); return; }
      const elegidas = todas.elementos.map(filaPapelera);
      if (!elegidas.length) { toast('La papelera ya está vacía'); return; }
      const ok = await confirmar({
        titulo: 'Vaciar papelera',
        html: `<p>Se eliminarán de forma <strong>permanente</strong> las <strong>${elegidas.length}</strong> fichas de la papelera${todas.completo ? '' : ' (se procesará un bloque; repite para el resto)'}, con sus fotografías, existencias e historial de precios.</p>
          <p class="nota">Esta acción no se puede deshacer. Las fichas con registros que deben conservarse quedarán en la papelera.</p>`,
        boton: 'Vaciar papelera', exigir: { palabra: PALABRA_VACIAR },
      });
      if (!ok) return;
      await enLoteConProgreso(elegidas, (f) => api.eliminarDefinitivamente(f.id, f.version), { titulo: 'Vaciar papelera', verbo: 'eliminadas', seleccionadas: false });
    });
  }

  const buscar = debounce(() => { estado.pagina = 1; pintar(); });
  $('#pap-q', c).oninput = (e) => { estado.q = e.target.value.trim(); buscar(); };
  $('#pap-tipo', c).onchange = (e) => { estado.tipo = e.target.value; estado.pagina = 1; pintar(); };
  $('#pap-vaciar', c).onclick = () => vaciar();
  c.addEventListener('change', (e) => {
    const s = e.target.closest('[data-sel]');
    if (s) { seleccion.fijar(s.dataset.sel, filas.find((f) => f.id === s.dataset.sel), s.checked); pintarSeleccion(); return; }
    if (e.target.id === 'pap-todas') { seleccion.marcarPagina(filas, e.target.checked); $$('[data-sel]', c).forEach((x) => { x.checked = e.target.checked; }); pintarSeleccion(); }
  });
  c.addEventListener('click', (e) => {
    const pag = e.target.closest('[data-pagina]');
    if (pag && !pag.disabled) { estado.pagina = Number(pag.dataset.pagina); pintar(); return; }
    if (e.target.closest('[data-reintentar]')) { pintar(); return; }
    if (e.target.closest('[data-reintentar-limpieza]')) { if (!ocupado) reintentarLimpieza(); return; }
    if (e.target.closest('[data-limpiar-sel]')) { seleccion.limpiar(); $$('[data-sel]', c).forEach((x) => { x.checked = false; }); pintarSeleccion(); return; }
    if (ocupado) return;
    if (e.target.closest('[data-restaurar-lote]')) { restaurarSeleccionadas(); return; }
    if (e.target.closest('[data-eliminar-lote]')) { eliminarSeleccionadas(); return; }
    const r = e.target.closest('[data-restaurar]');
    if (r) { const f = filas.find((x) => x.id === r.dataset.restaurar); if (f) restaurar(f, r); return; }
    const d = e.target.closest('[data-eliminar]');
    if (d) { const f = filas.find((x) => x.id === d.dataset.eliminar); if (f) eliminarUna(f); }
  });
  await pintar();
  pintarLimpieza();
  return () => ultima.cancelar();
}
