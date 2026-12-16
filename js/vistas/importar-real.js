/**
 * «Cargar desde Excel» en MODO REAL (fases 8A y 8B). Misma sección, marcado y
 * clases que la carga masiva del prototipo (js/vistas/admin.js), conectada al
 * backend:
 *   plantilla → subir → resumen → filas paginadas → detalle (fotos,
 *   correcciones, sugerencias de IA) → análisis con IA bajo pedido → importar
 *   como borradores.
 *
 * Nada se aprueba ni se publica desde aquí. Las sugerencias pendientes nunca se
 * guardan: solo lo que el encargado acepta o corrige. La importación manual
 * funciona igual sin IA. En el modo real nunca se usan respuestas simuladas:
 * los errores del servidor se muestran tal cual.
 *
 * Recuperación: la importación abierta va en la dirección (#admin-importar-<id>)
 * y su estado (filas, análisis, decisiones) se lee siempre del servidor.
 */
import * as api from '../servicios/api.js';
import { esc, $, toast, dialogo, fecha } from '../ui/componentes.js';
import { TIPOS } from '../config/catalogos.js';
import { valorCampoContrato, urlImagenSegura } from '../servicios/adaptadores.js';
import { CAMPOS_REALES, opcionesCatalogo, filtroMaterial, etiquetaCalidad } from '../admin/campos-reales.js';
import { crearSeleccion, reunirTodas } from '../admin/seleccion.js';
import * as IA from '../admin/catalogacion-ia.js';
import * as L from '../importacion/importacion-real.js';

const textoError = (err) => err?.message ?? 'Error desconocido.';
const cargando = (t = 'Cargando…') => `<p class="tenue cargando" role="status">${esc(t)}</p>`;
const nombreTipo = (t) => TIPOS[t]?.nombre ?? (t ? String(t) : 'Tipo sin reconocer');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ESTADOS_IMP = { REVISION: 'En revisión', PROCESANDO: 'Procesando', COMPLETADA: 'Completada', CANCELADA: 'Cancelada', ERROR: 'Con error' };
const FILTROS = [['', 'Todas'], ['LISTA', 'Listas'], ['CON_ERRORES', 'Con errores'], ['OMITIDA', 'Omitidas'], ['IMPORTADA', 'Importadas']];

/** Estado de la sección: sobrevive a la navegación dentro de la página; tras recargar se relee del servidor. */
const S = {
  id: null, imp: null, asistencia: null, filtro: '', hoja: '', pagina: 1, filas: [], total: 0,
  seleccion: crearSeleccion(), cola: null, progreso: null, ultimoAnalisis: null, importando: null, catalogos: null,
  numeros: new Map(), // idFila → número de fila (para los mensajes de resultados)
};
const recordarNumeros = (filas) => { for (const f of filas ?? []) S.numeros.set(f.id, f.numeroFila); };

function reiniciar(id) {
  Object.assign(S, { id, imp: null, asistencia: null, filtro: '', hoja: '', pagina: 1, filas: [], total: 0, progreso: null, ultimoAnalisis: null, importando: null });
  S.seleccion.limpiar();
  S.numeros.clear();
}

/** Entrada de la ruta #admin-importar y #admin-importar-<id>. Devuelve la limpieza (temporizadores). */
export async function vistaImportarReal(c, _ctx, idRuta = null) {
  let temporizador = null;
  let vigente = true;
  const limpiar = () => { vigente = false; clearTimeout(temporizador); };
  if (idRuta && !UUID.test(idRuta)) { location.hash = 'admin-importar'; return limpiar; }
  if ((idRuta ?? null) !== S.id) reiniciar(idRuta ?? null);
  S.catalogos ??= await api.catalogosAdmin();

  c.innerHTML = `<p class="eyebrow">Carga masiva</p><h1>Cargar desde Excel</h1>
    <p class="tenue">Sube tu Excel de inventario tal como lo llevas. Cada fila se revisa aquí y se importa como ficha <strong>borrador</strong>; luego la apruebas y publicas como siempre. La IA solo completa campos vacíos y nada se guarda sin tu decisión.</p>
    <div id="imp-cuerpo">${cargando()}</div>`;
  const cuerpo = $('#imp-cuerpo', c);

  if (!S.id) await pintarInicio(); else await recargar();
  return limpiar;

  /* ============================ Sin importación abierta ============================ */
  async function pintarInicio() {
    cuerpo.innerHTML = `<div class="zona-archivo" id="zona" tabindex="0" role="button" aria-describedby="zona-ayuda"><h3 style="margin-bottom:6px">Arrastra aquí el archivo .xlsx o haz clic para elegirlo</h3>
        <p class="tenue" style="margin:0" id="zona-ayuda">Se reconocen tus encabezados en cualquier orden; el tipo sale del nombre de la hoja (p. ej. «MONEDAS POR LOTES») o de una columna TIPO. Las fotos van dentro de las celdas FOTO 1–3. Subir el archivo no crea fichas ni consulta a la IA.</p></div>
      <input type="file" id="xlsx" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>
      <div class="fila-botones" style="margin:14px 0 24px"><button type="button" class="btn btn-sec" id="plantilla">Descargar plantilla</button><span class="tenue" style="align-self:center">Opcional: solo si empiezas un inventario nuevo.</span></div>
      <div id="imp-subida" aria-live="polite"></div>
      <h3>Importaciones recientes</h3><div id="imp-recientes">${cargando()}</div>`;
    const zona = $('#zona', c), input = $('#xlsx', c);
    zona.onclick = () => input.click();
    zona.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
    zona.ondragover = (e) => { e.preventDefault(); zona.classList.add('encima'); };
    zona.ondragleave = () => zona.classList.remove('encima');
    zona.ondrop = (e) => { e.preventDefault(); zona.classList.remove('encima'); subir(e.dataTransfer.files[0]); };
    input.onchange = () => { subir(input.files[0]); input.value = ''; };
    $('#plantilla', c).onclick = descargarPlantilla;
    try {
      const r = await api.listarImportaciones({ limite: 10 });
      const l = r?.importaciones ?? [];
      $('#imp-recientes', c).innerHTML = l.length ? `<div class="tabla-env"><table><thead><tr><th>Archivo</th><th>Subido</th><th class="num">Filas</th><th>Estado</th><th></th></tr></thead><tbody>
        ${l.map((i) => `<tr><td><strong>${esc(i.nombreArchivo)}</strong>${i.creadaPor ? `<br><small class="tenue">${esc(i.creadaPor)}</small>` : ''}</td><td>${esc(fecha(i.creadaEn))}</td><td class="num">${esc(i.totalFilas ?? '—')}</td>
          <td>${esc(ESTADOS_IMP[i.estado] ?? i.estado)}${i.resumen ? `<br><small class="tenue">${i.resumen.importadas} importadas · ${i.resumen.listas} por importar</small>` : ''}</td>
          <td><a class="btn btn-sec btn-sm" href="#admin-importar-${esc(i.id)}">${i.estado === 'REVISION' ? 'Continuar' : 'Ver'}</a></td></tr>`).join('')}</tbody></table></div>`
        : '<p class="tenue">Todavía no hay importaciones.</p>';
    } catch (err) { $('#imp-recientes', c).innerHTML = `<p class="nota nota-error" role="alert">${esc(textoError(err))}</p>`; }
  }

  async function descargarPlantilla(e) {
    const b = e.currentTarget; b.disabled = true;
    try {
      const blob = await api.plantillaImportacion();
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: 'plantilla-importacion-inventario.xlsx' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { toast(textoError(err), 'error'); }
    finally { b.disabled = false; }
  }

  async function subir(archivo) {
    if (!archivo) return;
    const zonaMsg = $('#imp-subida', c);
    if (!/\.xlsx$/i.test(archivo.name)) { zonaMsg.innerHTML = '<p class="nota nota-error" role="alert">Sube un archivo .xlsx (Excel).</p>'; return; }
    zonaMsg.innerHTML = '<p class="ia-progreso" role="status"><span class="ia-giro" aria-hidden="true"></span>Leyendo el archivo y sus fotos… puede tardar con archivos grandes.</p>';
    try {
      const imp = await api.prepararImportacion(archivo);
      toast('Archivo leído. Revisa las filas antes de importar.');
      location.hash = `admin-importar-${imp.id}`;
    } catch (err) {
      const det = Object.values(err?.detalle ?? {}).filter((x) => typeof x === 'string');
      zonaMsg.innerHTML = `<div class="nota nota-error" role="alert">${esc(textoError(err))}${det.length ? `<ul class="lista-msg">${det.map((m) => `<li class="e">${esc(m)}</li>`).join('')}</ul>` : ''}</div>`;
    }
  }

  /* ============================ Importación abierta ============================ */
  async function recargar({ soloFilas = false } = {}) {
    try {
      const [imp, filas, asistencia] = await Promise.all([
        soloFilas && S.imp ? S.imp : api.obtenerImportacion(S.id),
        api.listarFilasImportacion(S.id, { pagina: S.pagina, limite: L.FILAS_POR_PAGINA, ...(S.filtro ? { estado: S.filtro } : {}), ...(S.hoja ? { hoja: S.hoja } : {}) }),
        api.estadoAsistenciaImportacion(S.id).catch((err) => ({ error: err })),
      ]);
      if (!vigente) return;
      S.imp = imp; S.filas = filas.filas ?? []; S.total = filas.total ?? 0; S.asistencia = asistencia;
      recordarNumeros(S.filas);
      pintarImportacion();
      programarActualizacion();
    } catch (err) {
      if (!vigente) return;
      if (err?.estado === 404) { reiniciar(null); cuerpo.innerHTML = '<p class="nota" role="alert">Esa importación no existe.</p>'; setTimeout(() => { location.hash = 'admin-importar'; }, 1500); return; }
      cuerpo.innerHTML = `<div class="nota nota-error" role="alert">${esc(textoError(err))} <button type="button" class="btn btn-sec btn-sm" id="imp-reintentar">Reintentar</button></div>`;
      $('#imp-reintentar', c).onclick = () => recargar();
    }
  }

  /** Mientras alguna fila se está analizando (p. ej. tras recargar la página), se relee cada pocos segundos: nunca consulta a la IA. */
  function programarActualizacion() {
    clearTimeout(temporizador);
    if (S.cola?.activa || !(S.filas.some(L.analisisEnCurso) || S.asistencia?.resumen?.enCurso)) return;
    temporizador = setTimeout(() => { if (vigente && !S.cola?.activa) recargar(); }, 8000);
  }

  function abierta() { return S.imp?.estado === 'REVISION'; }

  function pintarImportacion() {
    const imp = S.imp;
    const r = imp.resumen ?? {};
    const hojas = (imp.hojas ?? []).filter((h) => h.importada !== false);
    const ignoradas = (imp.hojas ?? []).filter((h) => h.importada === false);
    const temporales = imp.temporales;
    const totalPaginas = Math.max(1, Math.ceil(S.total / L.FILAS_POR_PAGINA));
    cuerpo.innerHTML = `
      <div class="panel" style="margin-bottom:16px"><div class="seccion-cab" style="margin:0;flex-wrap:wrap;gap:12px"><div>
          <h3 style="margin:0">${esc(imp.nombreArchivo)} <span class="chip">${esc(ESTADOS_IMP[imp.estado] ?? imp.estado)}</span></h3>
          <p class="tenue" style="margin:0">${imp.totalFilas} filas · ${r.listas ?? 0} listas · ${r.conErrores ?? 0} con errores · ${r.omitidas ?? 0} omitidas · ${r.importadas ?? 0} importadas${imp.fotos ? ` · ${imp.fotos.guardadas} fotos leídas${imp.fotos.invalidas ? ` (${imp.fotos.invalidas} no válidas)` : ''}` : ''}</p>
          ${temporales && !temporales.eliminados && abierta() ? `<p class="tenue" style="margin:0;font-size:13px">Las fotos del archivo se guardan temporalmente hasta el ${esc(fecha(temporales.expiranEn))}: importa antes de esa fecha.</p>` : ''}
          ${temporales?.eliminados && abierta() ? '<p class="nota" style="margin:6px 0 0">Las fotos temporales ya se eliminaron: las filas que queden se importan sin fotos (las añades luego en cada ficha).</p>' : ''}
        </div>
        <div class="fila-botones"><a class="btn btn-sec" href="#admin-importar">Subir otro archivo</a>${abierta() ? '<button type="button" class="btn btn-txt" id="imp-cancelar">Cancelar importación</button>' : ''}</div></div>
        ${imp.archivoRepetido?.length ? `<p class="nota" style="margin:12px 0 0">Este mismo archivo ya se subió ${imp.archivoRepetido.length === 1 ? 'antes' : `${imp.archivoRepetido.length} veces`} (${imp.archivoRepetido.map((x) => esc(fecha(x.creadaEn))).join(', ')}). Revisa que no estés importando las mismas piezas dos veces.</p>` : ''}
        ${ignoradas.length ? `<p class="nota" style="margin:12px 0 0">Hojas sin importar: ${ignoradas.map((h) => esc(h.nombre)).join(', ')}.</p>` : ''}
        ${imp.avisos?.length ? `<details class="ia-avisos" style="margin-top:12px"><summary>${imp.avisos.length} ${imp.avisos.length === 1 ? 'observación' : 'observaciones'} del archivo</summary><ul>${imp.avisos.slice(0, 50).map((a) => `<li>${esc(a.mensaje ?? a)}${a.hoja ? ` <small class="tenue">(${esc(a.hoja)}${a.celda ? ` ${esc(a.celda)}` : ''})</small>` : ''}</li>`).join('')}</ul></details>` : ''}
      </div>
      <div class="panel panel-ia" id="imp-ia" style="margin-bottom:16px">${panelIA()}</div>
      <div class="tabs-pub" role="tablist" aria-label="Filtrar filas">${FILTROS.map(([k, t]) => `<button type="button" role="tab" data-filtro="${k}" aria-selected="${S.filtro === k}">${t}</button>`).join('')}</div>
      ${hojas.length > 1 ? `<div class="barra-herr"><select id="imp-hoja" aria-label="Hoja"><option value="">Todas las hojas</option>${hojas.map((h) => `<option ${S.hoja === h.nombre ? 'selected' : ''}>${esc(h.nombre)}</option>`).join('')}</select></div>` : ''}
      <div class="barra-seleccion" id="imp-sel">${barraSeleccion()}</div>
      <div id="imp-resultado" aria-live="polite">${S.importando ? resultadoImportacionHTML(S.importando) : ''}</div>
      <div class="tabla-env"><table><thead><tr><th><input type="checkbox" id="imp-pagina" aria-label="Seleccionar las filas de esta página" style="width:18px;height:18px;min-height:0" ${S.filas.length && S.seleccion.paginaCompleta(S.filas.filter(seleccionable)) ? 'checked' : ''}></th>
        <th>Fila</th><th>Fotos</th><th>Pieza</th><th>Revisión</th><th>Asistencia IA</th><th>Estado</th><th></th></tr></thead>
        <tbody>${S.filas.length ? S.filas.map(filaHTML).join('') : `<tr><td colspan="8" class="tenue" style="text-align:center;padding:30px">${S.filtro ? 'No hay filas en este filtro.' : 'El archivo no tiene filas.'}</td></tr>`}</tbody></table></div>
      ${S.total > L.FILAS_POR_PAGINA ? `<nav class="paginacion" aria-label="Páginas"><button type="button" class="btn btn-sec btn-sm" data-pagina="${S.pagina - 1}" ${S.pagina <= 1 ? 'disabled' : ''}>‹ Anterior</button>
        <span class="tenue">Página ${S.pagina} de ${totalPaginas} · ${S.total} filas</span><button type="button" class="btn btn-sec btn-sm" data-pagina="${S.pagina + 1}" ${S.pagina >= totalPaginas ? 'disabled' : ''}>Siguiente ›</button></nav>` : ''}`;
    conectar();
  }

  function seleccionable(f) { return abierta() && f.estado === 'LISTA'; }

  function filaHTML(f) {
    const tipo = valor(f, 'tipo');
    const titulo = [valor(f, 'denominacion') || valor(f, 'nombre'), texto(f, 'paises'), valor(f, 'anioInicio')].filter(Boolean).join(' · ') || 'Sin datos de identificación';
    const fotos = (f.fotos ?? []).filter((x) => x.estado === 'TEMPORAL' || x.estado === 'COPIADA').length;
    const faltan = (f.faltantesAprobacion ?? []).map((k) => IA.etiquetaCampo(k, tipo));
    const iaE = L.estadoIAFila(f);
    const e = L.ESTADOS_FILA[f.estado] ?? { texto: f.estado, chip: '' };
    const conIA = Object.values(f.procedencia ?? {}).filter((p) => p?.origen === 'IA').length;
    return `<tr class="${f.errores?.length ? 'fila-error' : f.advertencias?.length ? 'fila-aviso' : ''}">
      <td>${seleccionable(f) ? `<input type="checkbox" data-sel="${esc(f.id)}" ${S.seleccion.tiene(f.id) ? 'checked' : ''} aria-label="Seleccionar fila ${f.numeroFila}" style="width:18px;height:18px;min-height:0">` : ''}</td>
      <td><strong>${f.numeroFila}</strong><br><small class="tenue">${esc(f.hoja)}</small></td>
      <td>${fotos ? `${fotos} ${fotos === 1 ? 'foto' : 'fotos'}` : '<span class="tenue" style="font-size:12px">Sin fotos</span>'}</td>
      <td>${esc(titulo)}<br><small class="tenue">${esc(nombreTipo(tipo))}</small>${conIA ? `<br><span class="ia-marca ia-revisado"><span class="ia-texto">✓ ${conIA} ${conIA === 1 ? 'valor' : 'valores'} de IA revisados</span></span>` : ''}</td>
      <td>${f.errores?.length ? `<ul class="lista-msg">${f.errores.slice(0, 3).map((x) => `<li class="e">${esc(IA.etiquetaCampo(x.campo, tipo))}: ${esc(x.mensaje)}</li>`).join('')}${f.errores.length > 3 ? `<li class="e">y ${f.errores.length - 3} más</li>` : ''}</ul>`
        : f.estado === 'IMPORTADA' ? (f.idArticulo ? `<a href="#admin-editar-${esc(f.idArticulo)}">Ver borrador</a>` : f.idArticuloEliminado ? '<span class="tenue">Ficha eliminada</span>' : '—')
        : faltan.length ? `<small class="tenue">Para aprobar faltará: ${esc(faltan.slice(0, 4).join(', '))}${faltan.length > 4 ? '…' : ''}</small>` : '<span class="chip chip-publicada">Completa</span>'}
        ${f.advertencias?.length && !f.errores?.length ? `<br><small class="tenue">${f.advertencias.length} ${f.advertencias.length === 1 ? 'observación' : 'observaciones'}</small>` : ''}</td>
      <td><span class="ia-marca ia-${iaE.clave === 'pendientes' ? 'verificar' : iaE.clave === 'revisada' ? 'revisado' : iaE.clave === 'porAnalizar' ? 'sugerido' : 'descartado'}" title="${esc(iaE.ayuda)}"><span class="ia-texto">${esc(iaE.texto)}</span></span></td>
      <td><span class="chip ${e.chip}">${esc(e.texto)}</span></td>
      <td><button type="button" class="btn btn-sec btn-sm" data-revisar="${esc(f.id)}">Revisar</button></td></tr>`;
  }

  function barraSeleccion() {
    if (!abierta()) return '';
    const sel = S.seleccion.elementos();
    if (!sel.length) return '<span class="tenue">Marca filas para analizarlas con IA o importarlas.</span> <button type="button" class="btn-txt" id="sel-listas">Seleccionar todas las listas</button>';
    const est = L.estimarAnalisis(S.asistencia, sel);
    const importables = sel.filter((f) => f.estado === 'LISTA').length;
    return `<strong>${sel.length} ${sel.length === 1 ? 'fila seleccionada' : 'filas seleccionadas'}</strong>
      ${disponibleIA() ? `<button type="button" class="btn btn-sec btn-sm" id="sel-analizar" ${est.total && !S.cola?.activa ? '' : 'disabled'}>Analizar con IA (${est.total})</button>` : ''}
      <button type="button" class="btn btn-pri btn-sm" id="sel-importar" ${importables && !S.cola?.activa ? '' : 'disabled'}>Importar ${importables} como borradores</button>
      <button type="button" class="btn-txt" id="sel-limpiar">Quitar selección</button>`;
  }

  function disponibleIA() { return Boolean(S.asistencia && !S.asistencia.error && S.asistencia.disponible && abierta()); }

  function panelIA() {
    const a = S.asistencia;
    const partes = ['<h3>Asistencia con IA</h3>'];
    if (!a || a.error) {
      const msg = a?.error?.estado === 404 || a?.error?.estado === 501 ? 'La asistencia con IA no está habilitada en el servidor.' : textoError(a?.error);
      partes.push(`<p class="nota ia-panel-nota" role="status">${esc(msg)} Puedes revisar e importar las filas manualmente.</p>`);
      return partes.join('');
    }
    const r = a.resumen ?? {};
    partes.push('<p class="ia-panel-texto">La IA solo completa campos vacíos de filas sin errores y nunca cambia lo que viene del Excel ni lo que corriges. Solo se consulta cuando lo pides.</p>');
    if (!a.disponible) partes.push('<p class="nota ia-panel-nota" role="status">La IA no está disponible en este momento. Puedes revisar, corregir e importar las filas manualmente.</p>');
    const datos = [
      [r.porAnalizar, `por analizar (${r.porAnalizarConFotos ?? 0} con fotos, ${r.porAnalizarSoloTexto ?? 0} solo con texto${r.fallidas ? `; ${r.fallidas} tras un análisis fallido` : ''})`],
      [r.conPendientes, 'con sugerencias por revisar'], [r.enCurso, 'analizándose ahora'],
      [r.noNecesitan, 'completas (sin IA)'], [r.insuficientes, 'sin datos suficientes'], [r.conErrores, 'por corregir antes'],
    ].filter(([n]) => n);
    if (datos.length) partes.push(`<p class="ia-panel-texto">${datos.map(([n, t]) => `<strong>${n}</strong> ${esc(t)}`).join(' · ')}.</p>`);
    if (a.disponible && a.uso) partes.push(`<p class="tenue ia-panel-texto">Consultas disponibles ahora: ${a.uso.restantes}${a.uso.enCurso ? ` · ${a.uso.enCurso} en curso` : ''}. Costo aproximado por fila: ${esc(L.textoCosto(a.estimacion?.porConsulta?.FOTOS?.costoUsd))} con fotos, ${esc(L.textoCosto(a.estimacion?.porConsulta?.TEXTO?.costoUsd))} solo con texto${a.estimacion?.porConsulta?.FOTOS?.base === 'HISTORICO' ? ' (según el consumo reciente)' : ' (referencia)'}.</p>`);
    if (S.progreso) {
      const p = S.progreso;
      partes.push(`<div role="status"><p class="ia-progreso"><span class="ia-giro" aria-hidden="true"></span>Analizando con IA… ${p.hechas} de ${p.total} filas</p>
        <progress max="${p.total}" value="${p.hechas}" style="width:100%" aria-label="Progreso del análisis"></progress>
        <div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" id="ia-detener">Detener</button></div>
        <p class="tenue ia-pequeno">Detener no pierde lo analizado: la fila en curso termina y se guarda.</p></div>`);
    } else if (a.disponible && abierta()) {
      partes.push(`<div class="fila-botones">${r.porAnalizar ? `<button type="button" class="btn btn-sec btn-sm" id="ia-elegir">${r.porAnalizar === 1 ? 'Seleccionar la fila por analizar' : `Seleccionar las ${r.porAnalizar} filas por analizar`}</button>` : ''}
        ${r.fallidas ? `<button type="button" class="btn btn-sec btn-sm" id="ia-fallidas">${r.fallidas === 1 ? 'Seleccionar solo la fallida' : `Seleccionar solo las ${r.fallidas} fallidas`}</button>` : ''}
        ${r.enCurso ? '<button type="button" class="btn btn-txt" id="ia-actualizar">Actualizar</button>' : ''}</div>`);
    }
    if (S.ultimoAnalisis) partes.push(ultimoAnalisisHTML(S.ultimoAnalisis));
    return partes.join('');
  }

  function ultimoAnalisisHTML(u) {
    const s = L.resumirAnalisis(u.resultados);
    const t = [s.analizadas && `${s.analizadas} ${s.analizadas === 1 ? 'fila analizada' : 'filas analizadas'}`, s.sinConsulta && `${s.sinConsulta} sin consulta nueva`,
      s.fallidas && `${s.fallidas} con error (puedes reintentarlas)`, s.noProcesadas && `${s.noProcesadas} sin procesar`].filter(Boolean).join(' · ');
    const motivo = u.detenido?.motivo ? `${u.detenido.motivo}${u.detenido.reintentarEn ? ` Podrás seguir en ${Math.max(1, Math.ceil(u.detenido.reintentarEn / 60))} min.` : ''}` : '';
    const problemas = u.resultados.filter((x) => !L.analisisCorrecto(x) && x.resultado !== 'NO_PROCESADA');
    return `<div class="ia-resultado"><p class="ia-panel-texto"><strong>Último análisis:</strong> ${esc(t || 'sin cambios')}.</p>
      ${motivo ? `<p class="nota ia-panel-nota" role="status">${esc(motivo)}</p>` : ''}
      ${problemas.length ? `<details class="ia-avisos"><summary>Detalle por fila</summary><ul>${problemas.slice(0, 30).map((x) => `<li>Fila ${esc(numeroDe(x.idFila))}: ${esc(L.TEXTO_RESULTADO_ANALISIS[x.resultado] ?? x.resultado)}${x.mensaje ? ` — ${esc(x.mensaje)}` : ''}</li>`).join('')}</ul></details>` : ''}</div>`;
  }

  function numeroDe(idFila) { return S.numeros.get(idFila) ?? '—'; }

  function resultadoImportacionHTML(r) {
    if (r.enCurso) return `<p class="ia-progreso" role="status"><span class="ia-giro" aria-hidden="true"></span>Creando borradores… ${r.hechas ?? 0} de ${r.total}</p>`;
    const otros = r.resultados.filter((x) => x.resultado !== 'IMPORTADA');
    return `<div class="nota ${r.creadas && !otros.length ? 'nota-ok' : ''}" role="status" style="margin-bottom:12px"><strong>${r.creadas} ${r.creadas === 1 ? 'borrador creado' : 'borradores creados'}.</strong>
      ${r.creadas ? ' Revísalos, apruébalos y publícalos desde el <a href="#admin">inventario</a>.' : ''}
      ${otros.length ? `<ul class="lista-msg">${otros.slice(0, 30).map((x) => `<li class="a">Fila ${esc(numeroDe(x.idFila))}: ${esc(L.TEXTO_RESULTADO_IMPORTACION[x.resultado] ?? x.resultado)}${x.mensaje && !L.TEXTO_RESULTADO_IMPORTACION[x.resultado] ? ` — ${esc(x.mensaje)}` : ''}</li>`).join('')}</ul>` : ''}</div>`;
  }

  function repintarParcial() {
    const ia = $('#imp-ia', c); if (ia) ia.innerHTML = panelIA();
    const sel = $('#imp-sel', c); if (sel) sel.innerHTML = barraSeleccion();
    const res = $('#imp-resultado', c); if (res) res.innerHTML = S.importando ? resultadoImportacionHTML(S.importando) : '';
  }

  /* ------------------------------ Acciones ------------------------------ */
  function conectar() {
    cuerpo.onchange = (e) => {
      const m = e.target.closest('[data-sel]');
      if (m) { const f = S.filas.find((x) => x.id === m.dataset.sel); S.seleccion.fijar(f.id, f, m.checked); repintarParcial(); return; }
      if (e.target.id === 'imp-pagina') { S.seleccion.marcarPagina(S.filas.filter(seleccionable), e.target.checked); pintarImportacion(); return; }
      if (e.target.id === 'imp-hoja') { S.hoja = e.target.value; S.pagina = 1; recargar({ soloFilas: true }); }
    };
    cuerpo.onclick = async (e) => {
      const t = e.target;
      const filtro = t.closest('[data-filtro]');
      if (filtro) { S.filtro = filtro.dataset.filtro; S.pagina = 1; recargar({ soloFilas: true }); return; }
      const pag = t.closest('[data-pagina]');
      if (pag && !pag.disabled) { S.pagina = Number(pag.dataset.pagina); recargar({ soloFilas: true }); return; }
      const rev = t.closest('[data-revisar]');
      if (rev) { abrirFila(rev.dataset.revisar); return; }
      switch (t.id) {
        case 'sel-limpiar': S.seleccion.limpiar(); pintarImportacion(); break;
        case 'sel-listas': await seleccionarTodas((f) => f.estado === 'LISTA'); break;
        case 'ia-elegir': await seleccionarTodas(L.necesitaAnalisis); break;
        case 'ia-fallidas': await seleccionarTodas(L.analisisFallido); break;
        case 'ia-actualizar': await recargar(); break;
        case 'sel-analizar': confirmarAnalisis(S.seleccion.elementos()); break;
        case 'sel-importar': confirmarImportacion(); break;
        case 'ia-detener': S.cola?.detener(); t.disabled = true; t.textContent = 'Deteniendo…'; break;
        case 'imp-cancelar': confirmarCancelacion(); break;
        default:
      }
    };
  }

  /** Reúne todas las filas (todas las páginas) y selecciona las que cumplen `criterio`. */
  async function seleccionarTodas(criterio) {
    try {
      const { elementos } = await reunirTodas(async ({ pagina, porPagina }) => {
        const r = await api.listarFilasImportacion(S.id, { pagina, limite: porPagina });
        return { elementos: r.filas, totalPaginas: Math.ceil((r.total ?? 0) / porPagina) };
      }, { porPagina: 200, maximo: 5000 });
      recordarNumeros(elementos);
      S.seleccion.limpiar();
      for (const f of elementos.filter(criterio)) S.seleccion.fijar(f.id, f, true);
      pintarImportacion();
      if (!S.seleccion.tamano) toast('No hay filas que cumplan ese criterio.');
    } catch (err) { toast(textoError(err), 'error'); }
  }

  /* ------------------------------ Análisis con IA ------------------------------ */
  function confirmarAnalisis(filas, { forzar = false, alTerminar = null } = {}) {
    const est = forzar ? { ...L.estimarAnalisis(S.asistencia, filas.map((f) => ({ ...f, ia: { ...f.ia, analisis: null } }))) } : L.estimarAnalisis(S.asistencia, filas);
    if (!est.total) { toast('Ninguna de esas filas necesita la IA (completas, con errores o ya analizadas).'); return; }
    const d = dialogo('Analizar con IA', `<p>Se consultará a la IA por <strong>${est.total} ${est.total === 1 ? 'fila' : 'filas'}</strong>${est.conFotos && est.soloTexto ? ` (${est.conFotos} con fotos y ${est.soloTexto} solo con texto)` : est.soloTexto ? ' solo con texto (sin fotos)' : ' con sus fotos'}.</p>
      <p>Costo aproximado: <strong>${esc(L.textoCosto(est.costoUsd))}</strong> <span class="tenue">(${est.base === 'HISTORICO' ? 'según el consumo reciente' : 'valor de referencia'}).</span></p>
      ${est.superaLimite ? `<p class="nota">Quedan ${est.restantes} consultas disponibles por ahora: el análisis se detendrá al llegar al límite y podrás seguir más tarde.</p>` : ''}
      <p class="tenue">Se analiza por lotes de ${S.asistencia?.limites?.lote ?? L.LOTE_ANALISIS}. La IA solo completa campos vacíos; nada se guarda en las filas hasta que lo revises.${est.soloTexto ? ' Sin fotos, no se estiman calidad, código de catálogo ni precio sin base.' : ''}</p>
      <div class="fila-botones"><button type="button" class="btn btn-pri" id="ia-confirmar">Analizar</button><button type="button" class="btn btn-sec" data-cerrar>Cancelar</button></div>`);
    $('#ia-confirmar', d).onclick = () => { d.close(); ejecutarAnalisis(est.filas.map((f) => f.id), { forzar }).then(() => alTerminar?.()); };
  }

  async function ejecutarAnalisis(ids, { forzar = false } = {}) {
    if (S.cola?.activa) return;
    clearTimeout(temporizador);
    S.cola = L.crearColaAnalisis({
      api, idImportacion: S.id, lote: S.asistencia?.limites?.lote ?? L.LOTE_ANALISIS,
      alProgreso: (p) => { S.progreso = p.terminado ? null : { hechas: p.hechas, total: p.total }; if (vigente) repintarParcial(); },
    });
    S.progreso = { hechas: 0, total: ids.length };
    repintarParcial();
    const r = await S.cola.ejecutar(ids, { forzar });
    S.progreso = null;
    S.ultimoAnalisis = r;
    const s = L.resumirAnalisis(r.resultados);
    toast(s.analizadas ? `${s.analizadas} ${s.analizadas === 1 ? 'fila analizada' : 'filas analizadas'}: revisa sus sugerencias.` : (r.detenido?.motivo ?? 'Análisis terminado.'), s.fallidas || r.error ? 'error' : 'ok');
    // Quedan seleccionadas solo las que aún necesitan análisis (p. ej. fallidas).
    for (const x of r.resultados) if (L.analisisCorrecto(x)) S.seleccion.fijar(x.idFila, null, false);
    if (vigente) await recargar();
  }

  /* ------------------------------ Importar ------------------------------ */
  function confirmarImportacion() {
    const sel = S.seleccion.elementos().filter((f) => f.estado === 'LISTA');
    const conPendientes = sel.filter((f) => L.sugerenciasPendientes(f) > 0).length;
    const analizando = sel.filter(L.analisisEnCurso).length;
    const sinFotos = Boolean(S.imp?.temporales?.eliminados);
    const d = dialogo('Importar como borradores', `<p>Se crearán hasta <strong>${sel.length} ${sel.length === 1 ? 'ficha' : 'fichas'} borrador</strong> con los valores del Excel, tus correcciones y las sugerencias que aceptaste. Nada se aprueba ni se publica.</p>
      ${conPendientes ? `<p class="nota">${conPendientes} ${conPendientes === 1 ? 'fila tiene' : 'filas tienen'} sugerencias de IA sin revisar: se importan <strong>sin</strong> ellas (solo pasa lo que aceptaste).</p>` : ''}
      ${analizando ? `<p class="nota">${analizando} ${analizando === 1 ? 'fila se está' : 'filas se están'} analizando: no se importarán hasta que termine.</p>` : ''}
      ${sinFotos ? '<p class="nota">Las fotos temporales ya se eliminaron: estas filas se importan sin fotos.</p>' : ''}
      <div class="fila-botones"><button type="button" class="btn btn-pri" id="imp-confirmar">Importar</button><button type="button" class="btn btn-sec" data-cerrar>Cancelar</button></div>`);
    $('#imp-confirmar', d).onclick = async () => {
      d.close();
      S.importando = { enCurso: true, hechas: 0, total: sel.length };
      repintarParcial();
      const r = await L.importarEnLotes({
        api, idImportacion: S.id, ids: sel.map((f) => f.id), sinFotos,
        alProgreso: (p) => { S.importando = { enCurso: true, ...p }; if (vigente) repintarParcial(); },
      });
      S.importando = r;
      for (const x of r.resultados) if (x.resultado === 'IMPORTADA' || x.resultado === 'YA_IMPORTADA' || x.resultado === 'FICHA_ELIMINADA') S.seleccion.fijar(x.idFila, null, false);
      toast(`${r.creadas} ${r.creadas === 1 ? 'borrador creado' : 'borradores creados'}${r.fallidas ? ` · ${r.fallidas} sin importar` : ''}`, r.fallidas || r.error ? 'error' : 'ok');
      if (vigente) await recargar();
    };
  }

  function confirmarCancelacion() {
    const d = dialogo('Cancelar la importación', `<p>Las filas que queden sin importar ya no se podrán importar desde este archivo y sus fotos temporales se eliminarán.</p>
      <p>Las fichas ya creadas se conservan como borradores y el historial (incluidos los análisis con IA) se mantiene.</p>
      <div class="fila-botones"><button type="button" class="btn btn-pri" id="cancelar-si">Cancelar importación</button><button type="button" class="btn btn-sec" data-cerrar>Volver</button></div>`);
    $('#cancelar-si', d).onclick = async () => {
      d.close();
      try { await api.cancelarImportacion(S.id); toast('Importación cancelada.'); S.seleccion.limpiar(); await recargar(); }
      catch (err) { toast(textoError(err), 'error'); }
    };
  }

  /* ============================ Detalle de una fila ============================ */
  async function abrirFila(idFila) {
    const d = dialogo('Revisar fila', cargando(), { ancho: 920, clase: 'dialogo-fila' });
    const st = { fila: null, fotos: [], analisis: null, historial: [], error: null, ocupado: false, corrigiendo: null };
    const cuerpoD = $('.dialogo-cuerpo', d);
    try {
      st.fila = await api.obtenerFilaImportacion(S.id, idFila);
      await Promise.all([cargarFotos(), cargarAnalisis()]);
    } catch (err) { cuerpoD.innerHTML = `<p class="nota nota-error" role="alert">${esc(textoError(err))}</p>`; return; }
    pintar();
    d.addEventListener('close', () => { if (vigente && !S.cola?.activa) recargar({ soloFilas: false }); });

    async function cargarFotos() {
      st.fotos = [];
      if (!(st.fila.fotos ?? []).some((f) => f.conArchivoTemporal)) return;
      try { st.fotos = (await api.fotosFilaImportacion(S.id, st.fila.id)).fotos ?? []; } catch (err) { st.errorFotos = textoError(err); }
    }
    async function cargarAnalisis() {
      st.analisis = null; st.historial = [];
      if (!st.fila.ia?.analisis) return;
      try { const r = await api.sugerenciasFilaImportacion(S.id, st.fila.id); st.analisis = r.analisis; st.historial = r.historial ?? []; }
      catch (err) { if (err?.estado !== 404) st.errorAnalisis = textoError(err); }
    }

    function pintar() {
      const f = st.fila;
      const tipo = valor(f, 'tipo');
      const editable = abierta() && (f.estado === 'LISTA' || f.estado === 'CON_ERRORES' || f.estado === 'OMITIDA');
      const sugs = L.sugerenciaPorCampo(st.analisis);
      const iaE = L.estadoIAFila(f);
      $('.dialogo-cab h2', d).textContent = `Fila ${f.numeroFila} · ${f.hoja}`;
      cuerpoD.innerHTML = `
        <p class="tenue" style="margin-top:0"><span class="chip ${L.ESTADOS_FILA[f.estado]?.chip ?? ''}">${esc(L.ESTADOS_FILA[f.estado]?.texto ?? f.estado)}</span> ${esc(nombreTipo(tipo))}${f.idArticulo ? ` · <a href="#admin-editar-${esc(f.idArticulo)}">Ver borrador creado</a>` : ''}${f.idArticuloEliminado ? ' · su ficha se eliminó definitivamente (se conserva este historial)' : ''}</p>
        ${fotosHTML(f, editable)}
        ${f.errores?.length ? `<div class="nota nota-error" role="alert" style="margin-bottom:12px"><strong>Corrige antes de importar:</strong><ul class="lista-msg">${f.errores.map((x) => `<li class="e">${esc(IA.etiquetaCampo(x.campo, tipo))}${x.celda ? ` (${esc(x.celda)})` : ''}: ${esc(x.mensaje)}</li>`).join('')}</ul></div>` : ''}
        ${f.advertencias?.length ? `<details class="ia-avisos"><summary>${f.advertencias.length} ${f.advertencias.length === 1 ? 'observación' : 'observaciones'}</summary><ul>${f.advertencias.map((x) => `<li>${esc(x.mensaje)}</li>`).join('')}</ul></details>` : ''}
        <div class="panel panel-ia" style="margin:12px 0;padding:14px 16px">${bloqueIA(f, iaE, editable)}</div>
        ${st.error ? `<div class="nota nota-error" role="alert" style="margin-bottom:12px">${esc(st.error)}</div>` : ''}
        <form id="fila-form" novalidate><div class="tabla-env"><table><thead><tr><th style="width:22%">Campo</th><th style="width:22%">En el Excel</th><th>Valor que se importará</th></tr></thead><tbody>
          ${L.camposDeFila(tipo).map((campo) => campoHTML(f, campo, tipo, sugs[campo], editable)).join('')}
        </tbody></table></div>
        ${editable ? `<div class="fila-botones" style="margin-top:12px"><button type="submit" class="btn btn-pri" ${st.ocupado ? 'disabled' : ''}>Guardar correcciones</button>
          <button type="button" class="btn btn-sec" data-omitir="${f.estado === 'OMITIDA' ? 'no' : 'si'}" ${st.ocupado ? 'disabled' : ''}>${f.estado === 'OMITIDA' ? 'Volver a incluir la fila' : 'Omitir esta fila'}</button></div>
          <p class="tenue" style="font-size:12.5px">Vaciar un campo con valor lo deja vacío a propósito: la IA no lo completará. «Volver al Excel» deshace tu corrección.</p>` : ''}
        </form>`;
      conectarDetalle(editable, tipo);
    }

    function fotosHTML(f, editable) {
      const leidas = f.fotos ?? [];
      if (!leidas.length) return '<p class="tenue">Esta fila no tiene fotos en el Excel.</p>';
      return `<div class="fila-botones" style="align-items:flex-start;margin-bottom:12px">${leidas.map((x) => {
        const url = urlImagenSegura(st.fotos.find((u) => u.orden === x.orden)?.url ?? '');
        const etq = `Foto ${x.orden} (${String(x.tipoImagen ?? '').toLowerCase()})`;
        return `<figure style="margin:0;display:grid;gap:4px;justify-items:start">${url ? `<img src="${esc(url)}" alt="${esc(etq)}" style="width:120px;height:120px;object-fit:contain;background:#fff;border:1px solid var(--linea);border-radius:8px">` : `<span class="mini mini-vacia" aria-hidden="true" style="width:120px;height:120px"></span>`}
          <figcaption style="font-size:12px">${esc(etq)}${x.estado !== 'TEMPORAL' ? ` · <span class="tenue">${esc(x.mensaje ?? x.estado.toLowerCase())}</span>` : ''}</figcaption>
          ${editable && x.estado === 'TEMPORAL' ? `<button type="button" class="ia-accion" data-quitar-foto="${x.orden}">Descartar foto</button>` : ''}</figure>`;
      }).join('')}${st.errorFotos ? `<p class="nota">${esc(st.errorFotos)}</p>` : ''}</div>`;
    }

    function bloqueIA(f, iaE, editable) {
      const partes = [`<p class="ia-panel-texto" style="margin-bottom:6px"><strong>Asistencia con IA:</strong> ${esc(iaE.texto)}${iaE.ayuda ? ` <span class="tenue">— ${esc(iaE.ayuda)}</span>` : ''}</p>`];
      if (st.errorAnalisis) partes.push(`<p class="nota ia-panel-nota">${esc(st.errorAnalisis)}</p>`);
      const a = st.analisis;
      if (a) {
        const r = a.resultado ?? {};
        if (r.modo === 'TEXTO' || a.solicitud?.fotos === 0) partes.push('<p class="tenue ia-panel-texto">Análisis solo con los datos registrados (sin fotos): no se estiman calidad, código de catálogo ni precio sin base.</p>');
        if (r.resultado === 'NO_IDENTIFICADA') partes.push(`<p class="ia-panel-texto">${esc(IA.textoMotivo(r.motivo))} Completa los datos manualmente.</p>`);
        if (r.advertencias?.length) partes.push(`<details class="ia-avisos"><summary>Advertencias de la IA</summary><ul>${r.advertencias.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`);
        const basicas = L.sugerenciasBasicas(a);
        if (editable && basicas.length) partes.push(`<div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" data-basicas ${st.ocupado ? 'disabled' : ''}>Aceptar sugerencias básicas (${basicas.length})</button></div><p class="tenue ia-pequeno">Calidad, precio, material, peso, fineza, código y graduador se revisan uno por uno.</p>`);
        if (st.historial.length > 1) partes.push(`<p class="tenue ia-pequeno">Análisis anteriores de esta fila: ${st.historial.length - 1}. Se muestra el más reciente${a.solicitud?.creadaEn ? ` (${esc(fecha(a.solicitud.creadaEn))})` : ''}.</p>`);
      }
      if (editable && disponibleIA() && f.estado === 'LISTA') {
        if (L.necesitaAnalisis(f)) partes.push(`<div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" data-analizar ${st.ocupado || S.cola?.activa ? 'disabled' : ''}>${L.analisisFallido(f) ? 'Reintentar el análisis' : 'Analizar esta fila con IA'}</button></div>`);
        else if (f.ia?.apta && f.ia?.analisis?.estado === 'COMPLETADA') partes.push(`<div class="fila-botones"><button type="button" class="btn btn-txt" data-reanalizar ${st.ocupado || S.cola?.activa ? 'disabled' : ''}>Volver a analizar (consulta nueva)</button></div>`);
      }
      return partes.join('');
    }

    /** Una fila de la tabla del detalle: original del Excel, control editable, procedencia y sugerencia de IA. */
    function campoHTML(f, campo, tipo, sug, editable) {
      const proc = L.procedenciaCampo(f, campo);
      const efectivo = L.valorEfectivo(f, campo);
      const original = f.campos?.[campo]?.estado === 'vacio' ? '' : L.originalExcel(f, campo);
      const error = L.errorDeCampo(f, campo);
      const etq = campo === 'tipo' ? 'Tipo' : campo === 'existencias' ? 'Ubicación y cantidad' : IA.etiquetaCampo(campo, tipo);
      const corregido = proc === 'IA' || proc === 'ENCARGADO' || proc === 'VACIO_DECIDIDO';
      const asistible = (f.ia?.campos ?? []).includes(campo); // campos que la IA completaría en esta fila
      const marca = proc === 'IA'
        ? `<span class="ia-marca ia-revisado"><span class="ia-circulo" role="img" aria-label="Revisado">✓</span><span class="ia-texto">${esc(L.TEXTO_PROCEDENCIA.IA)}</span></span>`
        : `<small class="tenue">${esc(L.TEXTO_PROCEDENCIA[proc])}</small>`;
      return `<tr class="${error ? 'fila-error' : ''}"><td><label for="c-${esc(campo)}"><strong>${esc(etq)}</strong></label></td>
        <td>${original ? `«${esc(original)}»` : '<span class="tenue">vacío</span>'}${f.campos?.[campo]?.celda ? `<br><small class="tenue">${esc(f.campos[campo].celda)}</small>` : ''}</td>
        <td>${editable ? controlHTML(campo, efectivo, tipo) : esc(textoCampo(campo, efectivo, tipo))}
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:4px">${marca}
          ${editable && corregido && proc !== 'IA' ? `<button type="button" class="ia-accion" data-volver="${esc(campo)}">${original ? 'Volver al Excel' : 'Deshacer'}</button>` : ''}
          ${editable && proc === 'VACIO' && asistible && f.estado === 'LISTA' ? `<button type="button" class="ia-accion" data-vacio="${esc(campo)}" title="La IA no completará este campo">Dejar vacío</button>` : ''}</div>
          ${error ? `<p class="error-campo" style="margin:4px 0 0;color:var(--rojo);font-size:12.5px">${esc(error)}</p>` : ''}
          ${sug ? sugerenciaHTML(sug, campo, tipo, editable) : ''}</td></tr>`;
    }

    function sugerenciaHTML(sug, campo, tipo, editable) {
      const e = L.estadoSugerencia(sug);
      if (!e) return '';
      const cat = S.catalogos;
      const propuesta = IA.textoValor(campo, sug.valorSugerido, { catalogos: cat, tipo });
      if (e.clave === 'sinCatalogo') return `<div class="ia-marca ia-sinCatalogo" style="margin-top:6px"><span class="ia-texto">IA propuso «${esc(IA.textoOriginal(sug.valorOriginal))}»: no está en el catálogo.</span></div>`;
      const info = [sug.origen && IA.ORIGENES[sug.origen] ? `Origen: ${IA.ORIGENES[sug.origen]}${sug.certeza ? ` · certeza ${String(sug.certeza).toLowerCase()}` : ''}` : '', sug.evidencia ? `Evidencia: ${sug.evidencia}` : '', sug.motivo ?? '',
        campo === 'idCalidad' ? IA.avisoCalidad(sug.valorSugerido, cat) : '', campo === 'precio' ? 'Estimación de la IA sin referencias externas de mercado.' : ''].filter(Boolean);
      const corrigiendo = st.corrigiendo === sug.id;
      return `<div class="ia-marca ia-${esc(e.clave)}" style="margin-top:6px" data-ia-campo="${esc(campo)}">
        <span class="ia-texto">${esc(e.texto)}${e.clave !== 'revisado' && e.clave !== 'corregido' ? `: <span class="ia-propuesta">${esc(propuesta)}</span>` : ''}</span>
        ${campo === 'precio' ? IA.precioHTML(sug) : ''}
        ${editable && e.aceptar && !corrigiendo ? `<button type="button" class="ia-accion" data-decidir="ACEPTADA" data-sug="${esc(sug.id)}" ${st.ocupado ? 'disabled' : ''}>Aceptar</button>` : ''}
        ${editable && e.corregir && !corrigiendo ? `<button type="button" class="ia-accion" data-corregir="${esc(sug.id)}" ${st.ocupado ? 'disabled' : ''}>Corregir</button>` : ''}
        ${editable && e.retirar ? `<button type="button" class="ia-accion" data-decidir="PENDIENTE" data-sug="${esc(sug.id)}" ${st.ocupado ? 'disabled' : ''}>${e.clave === 'descartado' ? 'Deshacer' : 'Retirar'}</button>` : ''}
        ${info.length ? `<details class="ia-info"><summary aria-label="Detalles de la sugerencia de ${esc(IA.etiquetaCampo(campo, tipo))}" title="Detalles">i</summary><span class="ia-info-cuerpo">${info.map(esc).join('<br>')}</span></details>` : ''}
        ${editable && e.descartar && !corrigiendo ? `<button type="button" class="ia-accion ia-quitar" data-decidir="DESCARTADA" data-sug="${esc(sug.id)}" aria-label="Descartar la sugerencia de ${esc(IA.etiquetaCampo(campo, tipo))}" title="Descartar sugerencia" ${st.ocupado ? 'disabled' : ''}>✕</button>` : ''}
        ${corrigiendo ? `<span style="display:flex;gap:6px;flex-basis:100%;align-items:center;flex-wrap:wrap">${controlHTML(campo, sug.valorSugerido, tipo, { id: `corr-${sug.id}` })}
          <button type="button" class="btn btn-pri btn-sm" data-guardar-corr="${esc(sug.id)}" ${st.ocupado ? 'disabled' : ''}>Guardar</button><button type="button" class="btn btn-txt btn-sm" data-cancelar-corr>Cancelar</button></span>` : ''}</div>`;
    }

    function conectarDetalle(editable, tipo) {
      if (!editable) return;
      const form = $('#fila-form', d);
      form.onsubmit = async (e) => {
        e.preventDefault();
        const valores = {};
        for (const campo of L.camposDeFila(tipo)) {
          const v = leerControl(form, campo, `c-${campo}`);
          if (v !== undefined) valores[campo] = v;
        }
        const correcciones = L.correccionesDesdeFormulario(st.fila, valores);
        if (!Object.keys(correcciones).length) { toast('No hay cambios que guardar.'); return; }
        await corregir({ correcciones });
      };
      cuerpoD.onclick = async (e) => {
        const t = e.target;
        if (t.dataset.volver) return corregir({ descartarCorrecciones: [t.dataset.volver] });
        if (t.dataset.vacio) return corregir({ correcciones: { [t.dataset.vacio]: null } });
        if (t.dataset.quitarFoto) return corregir({ descartarFotos: [Number(t.dataset.quitarFoto)] });
        if (t.dataset.omitir) return corregir({ omitir: t.dataset.omitir === 'si' });
        if (t.dataset.decidir) return decidir([{ idSugerencia: t.dataset.sug, decision: t.dataset.decidir }]);
        if (t.dataset.corregir) { st.corrigiendo = t.dataset.corregir; pintar(); $(`#corr-${CSS.escape(st.corrigiendo)}`, d)?.focus(); return; }
        if (t.hasAttribute('data-cancelar-corr')) { st.corrigiendo = null; pintar(); return; }
        if (t.dataset.guardarCorr) {
          const sug = st.analisis.sugerencias.find((s) => s.id === t.dataset.guardarCorr);
          const v = leerControl(cuerpoD, sug.campo, `corr-${sug.id}`);
          if (IA.vacio(v)) { toast('Escribe el valor corregido o descarta la sugerencia.', 'error'); return; }
          return decidir([{ idSugerencia: sug.id, decision: 'CORREGIDA', valor: IA.valorDecision(sug.campo, v) }]);
        }
        if (t.hasAttribute('data-basicas')) return decidir(L.sugerenciasBasicas(st.analisis).map((s) => ({ idSugerencia: s.id, decision: 'ACEPTADA' })));
        if (t.hasAttribute('data-analizar')) { d.close(); confirmarAnalisis([st.fila]); return; }
        if (t.hasAttribute('data-reanalizar')) { d.close(); confirmarAnalisis([st.fila], { forzar: true }); }
      };
    }

    async function corregir(cambios) {
      if (st.ocupado) return;
      st.ocupado = true; st.error = null;
      try {
        st.fila = await api.corregirFilaImportacion(S.id, st.fila.id, { version: st.fila.version, ...cambios });
        if (cambios.descartarFotos) await cargarFotos();
        await cargarAnalisis();
        toast('Fila actualizada.');
      } catch (err) { await manejarError(err); }
      finally { st.ocupado = false; st.corrigiendo = null; pintar(); }
    }

    async function decidir(decisiones) {
      if (st.ocupado || !decisiones.length || !st.analisis) return;
      st.ocupado = true; st.error = null;
      try {
        const r = await api.decidirSugerenciasFila(S.id, st.fila.id, st.analisis.solicitud.id, st.fila.version, decisiones);
        st.fila = r.fila; st.analisis = r.analisis;
      } catch (err) { await manejarError(err); }
      finally { st.ocupado = false; st.corrigiendo = null; pintar(); }
    }

    /** 409: la fila cambió (otra pestaña o la importación avanzó) → se relee. 422: se muestran los motivos. */
    async function manejarError(err) {
      const det = Object.entries(err?.detalle ?? {}).filter(([, m]) => typeof m === 'string').map(([k, m]) => `${IA.etiquetaCampo(k.replace(/^correcciones\./, ''), valor(st.fila, 'tipo'))}: ${m}`);
      st.error = `${textoError(err)}${det.length ? ` ${det.join(' · ')}` : ''}`;
      if (err?.estado === 409) {
        try { st.fila = await api.obtenerFilaImportacion(S.id, st.fila.id); await cargarAnalisis(); } catch { /* se muestra el error original */ }
      }
    }
  }

  /* ------------------------------ Controles de campo ------------------------------ */
  function controlHTML(campo, valorActual, tipo, { id = `c-${campo}` } = {}) {
    const cat = S.catalogos ?? {};
    const v = valorActual;
    const attrs = `id="${esc(id)}" name="${esc(campo)}"`;
    if (campo === 'tipo') return `<select ${attrs}><option value="">—</option>${Object.values(TIPOS).map((t) => `<option value="${t.id}" ${v === t.id ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}</select>`;
    if (campo === 'paises') {
      const ids = (Array.isArray(v) ? v : v ? [v] : []).map(Number);
      const multiple = String(tipo ?? '').startsWith('lote');
      return `<select ${attrs} ${multiple ? 'multiple size="4"' : ''}>${multiple ? '' : '<option value="">—</option>'}${opcionesCatalogo(cat.paises, ids[0]).concat((cat.paises ?? []).filter((p) => ids.includes(p.id) && !p.activo).map((p) => ({ id: p.id, texto: `${p.nombre} (inactivo)` })))
        .filter((o, i, l) => l.findIndex((x) => x.id === o.id) === i).map((o) => `<option value="${o.id}" ${ids.includes(o.id) ? 'selected' : ''}>${esc(o.texto)}</option>`).join('')}</select>`;
    }
    if (campo === 'existencias') {
      const e = (Array.isArray(v) ? v : [])[0] ?? {};
      return `<span style="display:flex;gap:6px"><select ${attrs} aria-label="Ubicación"><option value="">—</option>${opcionesCatalogo(cat.ubicaciones, e.idUbicacion, { etiqueta: (r) => r.codigo }).map((o) => `<option value="${o.id}" ${Number(e.idUbicacion) === o.id ? 'selected' : ''}>${esc(o.texto)}</option>`).join('')}</select>
        <input type="number" id="${esc(id)}-cantidad" min="0" step="1" value="${esc(e.cantidad ?? '')}" aria-label="Cantidad" style="max-width:100px"></span>${(Array.isArray(v) ? v : []).length > 1 ? '<small class="tenue">Tiene varias ubicaciones: guardar aquí deja solo la primera.</small>' : ''}`;
    }
    const def = (CAMPOS_REALES[tipo] ?? []).find((x) => x.k === campo) ?? { t: 'texto' };
    const s = v === null || v === undefined ? '' : String(v);
    if (def.t === 'select') return `<select ${attrs}>${(def.opciones ?? []).map(([k, t]) => `<option value="${esc(k)}" ${s === String(k) ? 'selected' : ''}>${esc(t)}</option>`).join('')}${s && !(def.opciones ?? []).some(([k]) => String(k) === s) ? `<option value="${esc(s)}" selected>${esc(s)}</option>` : ''}</select>`;
    if (def.t === 'catalogo') {
      const opts = opcionesCatalogo(cat[def.catalogo], s, { filtro: def.catalogo === 'materiales' ? filtroMaterial(tipo) : () => true, etiqueta: def.catalogo === 'calidades' ? etiquetaCalidad : (r) => r.nombre });
      return `<select ${attrs}><option value="">—</option>${opts.map((o) => `<option value="${o.id}" ${s === String(o.id) ? 'selected' : ''}>${esc(o.texto)}</option>`).join('')}</select>`;
    }
    if (def.t === 'casillas') {
      const marcadas = Array.isArray(v) ? v : [];
      return `<span id="${esc(id)}" style="display:flex;flex-wrap:wrap;gap:4px 12px">${(def.opciones ?? []).map(([k, t]) => `<label class="opcion" style="font-size:13px"><input type="checkbox" name="${esc(id)}" value="${esc(k)}" ${marcadas.includes(k) ? 'checked' : ''}>${esc(t)}</label>`).join('')}</span>`;
    }
    if (def.t === 'area') return `<textarea ${attrs} rows="2" ${def.max ? `maxlength="${def.max}"` : ''}>${esc(s)}</textarea>`;
    const tipoInput = def.t === 'entero' ? 'number' : def.t === 'fecha' ? 'date' : 'text';
    return `<input type="${tipoInput}" ${attrs} value="${esc(s)}" ${def.max && tipoInput === 'text' ? `maxlength="${def.max}"` : ''} ${def.t === 'decimal' ? 'inputmode="decimal"' : ''}>`;
  }

  /** Valor de un control en el formato del contrato (undefined si el control no existe). */
  function leerControl(raiz, campo, id) {
    const el = raiz.querySelector(`#${CSS.escape(id)}`);
    if (!el) return undefined;
    if (campo === 'paises') return [...el.selectedOptions].map((o) => Number(o.value)).filter((x) => x > 0);
    if (campo === 'existencias') {
      const cant = raiz.querySelector(`#${CSS.escape(id)}-cantidad`)?.value ?? '';
      if (!el.value && cant === '') return [];
      return [{ idUbicacion: Number(el.value) || null, cantidad: cant === '' ? null : Number(cant) }];
    }
    if (el.tagName === 'SPAN') return [...el.querySelectorAll('input:checked')].map((x) => x.value);
    if (campo === 'tipo') return el.value || null;
    return valorCampoContrato(campo, el.value);
  }

  function textoCampo(campo, v, tipo) {
    if (campo === 'tipo') return v ? nombreTipo(v) : '—';
    if (campo === 'existencias') return (Array.isArray(v) && v.length) ? v.map((e) => `${(S.catalogos?.ubicaciones ?? []).find((u) => u.id === Number(e.idUbicacion))?.codigo ?? '?'} × ${e.cantidad}`).join(', ') : '—';
    return IA.textoValor(campo, v, { catalogos: S.catalogos ?? {}, tipo });
  }
}

/* ------------------------------ Valores para la tabla ------------------------------ */
const valor = (f, campo) => {
  const v = L.valorEfectivo(f, campo);
  return v === null || v === undefined ? '' : v;
};
function texto(f, campo) {
  const ids = L.valorEfectivo(f, campo);
  if (!Array.isArray(ids) || !ids.length) return '';
  const regs = [...(S.catalogos?.paises ?? []), ...(f.campos?.[campo]?.registros ?? [])];
  return ids.map((id) => regs.find((r) => r.id === Number(id))?.nombre ?? '').filter(Boolean).join(', ');
}
