/**
 * Panel del encargado · Exhibición virtual educativa.
 * Rutas: #admin-exhibicion (piezas) · #admin-exhibicion-nueva · #admin-exhibicion-editar-<id>
 *        #admin-exhibicion-epocas · #admin-exhibicion-epoca-<id>
 *        #admin-exhibicion-evaluacion-<epocaId> (preguntas de la mini evaluación)
 *        #admin-exhibicion-recompensas (puntos, recompensas y canjes)
 * Los archivos (fotos, imagen del personaje, audios) se guardan al elegirlos en el almacenamiento
 * de medios; si se sale sin guardar, se borran los que quedaron sin usar.
 */
import * as api from '../servicios/api.js';
import * as EXH from '../dominio/exhibicion.js';
import { esc, $, $$, toast, dialogo, ilustracion } from '../ui/componentes.js';
import { svgPersonaje, urlPersonaje } from '../galeria/personajes.js';
import { narrar, detenerNarracion } from '../galeria/narrador.js';
import { guardarMedio, urlMedio, eliminarMedio, optimizarImagen, duracionAudio } from '../servicios/medios.js';
import * as EV from '../dominio/evaluacion.js';
import { tomarPrellenadoExhibicion, crearFichaDesdeExhibicion } from '../admin/puente-exhibicion.js';

const L = EXH.LIMITES_EXH, A = EXH.ARCHIVOS_EXH;
const salaNombre = (id) => EXH.SALAS[id]?.nombre.es ?? id;
const chip = (estado) => { const e = EXH.ESTADOS_EXH[estado]; return `<span class="chip ${e.clase}" title="${esc(e.ayuda)}">${e.nombre}</span>`; };
const mensajeError = (err) => err.message + (err.detalle ? ' ' + Object.values(err.detalle).join(' · ') : '');

export async function vistaAdminExhibicion(c, ctx, ruta) {
  if (ruta.evaluacionId) return editorEvaluacion(c, ctx, ruta.evaluacionId);
  if (ruta.recompensas) return vistaRecompensas(c, ctx);
  if (ruta.epocaId) return editorEpoca(c, ctx, ruta.epocaId);
  if (ruta.epocas) return listadoEpocas(c);
  if (ruta.nueva || ruta.piezaId) return editorPieza(c, ctx, ruta.piezaId);
  return listadoPiezas(c);
}

const pestanas = (activa) => `<p class="eyebrow">Contenido educativo</p><h1>Exhibición virtual</h1>
  <p class="tenue">Piezas con fines educativos (no se venden), organizadas por épocas. Cada época tiene un personaje guía que da la bienvenida y narra en español e inglés.</p>
  <div class="tabs-cat" role="tablist">
    <a class="btn ${activa === 'piezas' ? 'btn-oro' : 'btn-sec'}" href="#admin-exhibicion">Piezas educativas</a>
    <a class="btn ${activa === 'epocas' ? 'btn-oro' : 'btn-sec'}" href="#admin-exhibicion-epocas">Épocas y personajes</a>
    <a class="btn ${activa === 'recompensas' ? 'btn-oro' : 'btn-sec'}" href="#admin-exhibicion-recompensas">Puntos y recompensas</a>
    <a class="btn btn-txt" href="#sala">Ver la exhibición</a></div>`;

async function miniaturaPieza(p, sala) {
  const f = p.fotos.find(x => x.cara === 'anverso') ?? p.fotos[0];
  if (!f) return '<span class="mini mini-vacia">—</span>';
  const src = f.src === 'ilustracion' ? ilustracion({ tipo: EXH.SALAS[sala]?.tipo ?? 'moneda', pais: p.pais, denominacion: p.denominacion || p.titulo.es, anio: p.anio, material: p.material }, 'anverso') : await urlMedio(f.src);
  return `<img class="mini" src="${esc(src)}" alt="">`;
}

/* ============================== PIEZAS ============================== */
let filtro = { sala: '', epocaId: '', estado: '', q: '' };
async function listadoPiezas(c) {
  const epocas = await api.listarEpocasExhibicion();
  const epoca = (id) => epocas.find(e => e.id === id);
  c.innerHTML = `${pestanas('piezas')}
    <div class="fila-botones" style="margin:6px 0 16px"><a class="btn btn-pri" href="#admin-exhibicion-nueva">Nueva pieza educativa</a></div>
    <div class="barra-herr"><input id="f-q" type="search" placeholder="Buscar por título, país o año" value="${esc(filtro.q)}">
      <select id="f-sala"><option value="">Todas las salas</option>${Object.values(EXH.SALAS).map(s => `<option value="${s.id}" ${filtro.sala === s.id ? 'selected' : ''}>${s.nombre.es}</option>`).join('')}</select>
      <select id="f-epoca"><option value="">Todas las épocas</option>${epocas.filter(e => !filtro.sala || e.sala === filtro.sala).map(e => `<option value="${esc(e.id)}" ${filtro.epocaId === e.id ? 'selected' : ''}>${esc(salaNombre(e.sala))} · ${esc(e.nombre.es)}</option>`).join('')}</select>
      <select id="f-estado"><option value="">Todos los estados</option><option value="PUBLICADA" ${filtro.estado === 'PUBLICADA' ? 'selected' : ''}>Publicadas</option><option value="BORRADOR" ${filtro.estado === 'BORRADOR' ? 'selected' : ''}>Borradores</option></select></div>
    <div class="tabla-env"><table><thead><tr><th>Pieza</th><th>Época</th><th>Idiomas</th><th>Narración</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="filas"></tbody></table></div>`;

  async function pintar() {
    const l = await api.listarPiezasEducativas(filtro);
    const filas = await Promise.all(l.map(async p => {
      const e = epoca(p.epocaId);
      const hermanas = l.filter(x => x.epocaId === p.epocaId);
      const k = hermanas.indexOf(p);
      return `<tr><td><div class="celda-pieza">${await miniaturaPieza(p, e?.sala)}<div><strong>${esc(p.titulo.es)}</strong><small>${esc([p.pais, p.anio].filter(Boolean).join(' · ') || '—')}${p.ejemplo ? ' · ejemplo' : ''}${p.relacion === 'INVENTARIO' ? (p.piezaCatalogoId ? ' · en la tienda' : ' · ficha de inventario pendiente') : ''}${p.galeria?.length ? ` · ${p.galeria.length} fotos/videos extra` : ''}</small></div></div></td>
        <td>${esc(salaNombre(e?.sala))}<br><small class="tenue">${esc(e?.nombre.es ?? '—')}</small></td>
        <td>ES ${p.descripcion.es ? '✓' : '—'} · EN ${p.descripcion.en ? '✓' : '—'}</td>
        <td><small>ES: ${p.audio.es ? 'grabada' : 'voz del navegador'}<br>EN: ${p.audio.en ? 'grabada' : p.descripcion.en ? 'voz del navegador' : '—'}</small></td>
        <td>${chip(p.estado)}</td>
        <td><div class="fila-botones"><a class="btn btn-sec btn-sm" href="#admin-exhibicion-editar-${esc(p.id)}">Editar</a>
          ${p.estado === 'PUBLICADA' ? `<button class="btn btn-sec btn-sm" data-estado="BORRADOR" data-id="${esc(p.id)}">Pasar a borrador</button>` : `<button class="btn btn-pri btn-sm" data-estado="PUBLICADA" data-id="${esc(p.id)}">Publicar</button>`}
          ${filtro.epocaId || hermanas.length > 1 ? `<button class="btn-icono" data-mover="-1" data-id="${esc(p.id)}" aria-label="Subir" ${k === 0 ? 'disabled' : ''}>↑</button><button class="btn-icono" data-mover="1" data-id="${esc(p.id)}" aria-label="Bajar" ${k === hermanas.length - 1 ? 'disabled' : ''}>↓</button>` : ''}
          <button class="btn btn-peligro btn-sm" data-eliminar="${esc(p.id)}">Eliminar</button></div></td></tr>`;
    }));
    $('#filas', c).innerHTML = filas.join('') || `<tr><td colspan="6" class="tenue" style="text-align:center;padding:30px">No hay piezas con estos criterios.</td></tr>`;
  }
  $('#f-q', c).oninput = (e) => { filtro.q = e.target.value; pintar(); };
  $('#f-sala', c).onchange = (e) => { filtro.sala = e.target.value; filtro.epocaId = ''; listadoPiezas(c); };
  $('#f-epoca', c).onchange = (e) => { filtro.epocaId = e.target.value; pintar(); };
  $('#f-estado', c).onchange = (e) => { filtro.estado = e.target.value; pintar(); };
  c.onclick = async (e) => {
    const est = e.target.closest('[data-estado]'), mov = e.target.closest('[data-mover]'), del = e.target.closest('[data-eliminar]');
    try {
      if (est) { await api.cambiarEstadoPiezaEducativa(est.dataset.id, est.dataset.estado); toast(est.dataset.estado === 'PUBLICADA' ? 'Pieza publicada en la exhibición' : 'Pieza pasada a borrador'); pintar(); }
      if (mov) { await api.moverPiezaEducativa(mov.dataset.id, Number(mov.dataset.mover)); pintar(); }
    } catch (err) { toast(mensajeError(err), 'error'); }
    if (del) {
      const d = dialogo('Eliminar pieza educativa', `<p>¿Eliminar esta pieza de la exhibición? También se borran sus fotos y audios. No se puede deshacer.</p><p class="tenue" style="font-size:13.5px">Para ocultarla sin borrarla, pásala a borrador.</p>
        <div class="fila-botones"><button class="btn btn-peligro" id="si">Eliminar</button><button class="btn btn-sec" data-cerrar>Cancelar</button></div>`);
      $('#si', d).onclick = async () => { try { await api.eliminarPiezaEducativa(del.dataset.eliminar); toast('Pieza eliminada'); } catch (err) { toast(mensajeError(err), 'error'); } d.close(); pintar(); };
    }
  };
  await pintar();
}

/* --------------------- utilidades de formulario --------------------- */
/** Campo bilingüe: español y inglés lado a lado. */
function parBilingue(clave, etiqueta, valor, { max, area = false, req = false, ayuda = '' } = {}) {
  const control = (l) => area
    ? `<textarea name="${clave}.${l}" maxlength="${max}" rows="${max > 600 ? 7 : 3}" lang="${l}">${esc(valor?.[l] ?? '')}</textarea>`
    : `<input name="${clave}.${l}" maxlength="${max}" value="${esc(valor?.[l] ?? '')}" lang="${l}">`;
  return `<div class="par-bilingue ancho">
    <label class="campo">${esc(etiqueta)} · Español${req ? ' *' : ''}${control('es')}<span class="contador" data-contar="${clave}.es">${(valor?.es ?? '').length}/${max}</span><span class="error" data-error="${clave}.es"></span></label>
    <label class="campo">${esc(etiqueta)} · English${control('en')}<span class="contador" data-contar="${clave}.en">${(valor?.en ?? '').length}/${max}</span><span class="error" data-error="${clave}.en"></span></label>
    ${ayuda ? `<span class="ayuda ancho">${esc(ayuda)}</span>` : ''}</div>`;
}
async function campoAudio(l, ref) {
  const url = ref ? await urlMedio(ref) : null;
  return `<div class="campo-audio" data-audio="${l}"><p style="font-weight:700;font-size:13px;margin:0 0 6px">Narración en ${l === 'es' ? 'español' : 'inglés'}</p>
    ${url ? `<audio controls src="${esc(url)}" preload="metadata"></audio>` : '<p class="tenue" style="font-size:13px;margin:0 0 6px">Sin audio grabado: se narra el texto con la voz del navegador.</p>'}
    <div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" data-subir-audio="${l}">${url ? 'Reemplazar audio' : 'Subir audio'}</button>
      ${url ? `<button type="button" class="btn btn-txt btn-sm" data-quitar-audio="${l}">Quitar</button>` : ''}
      <button type="button" class="btn btn-txt btn-sm" data-probar-voz="${l}">Probar voz del navegador</button></div></div>`;
}
function elegirArchivo(accept) {
  return new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files[0] ?? null); i.click(); });
}
async function subirAudio() {
  const f = await elegirArchivo([...A.audio.tipos, '.mp3', '.m4a', '.wav', '.ogg'].join(','));
  if (!f) return null;
  const tipoOk = A.audio.tipos.includes(f.type) || /\.(mp3|m4a|wav|ogg|webm)$/i.test(f.name);
  if (!tipoOk) { toast('Formato no permitido: usa MP3, M4A, WAV u OGG.', 'error'); return null; }
  if (f.size > A.audio.bytes) { toast('El audio supera 10 MB.', 'error'); return null; }
  const s = await duracionAudio(f);
  if (s === null) { toast('No se pudo leer el audio. Prueba con un MP3.', 'error'); return null; }
  if (s > A.audio.segundosMax) { toast(`El audio dura ${Math.round(s)} s; el máximo es ${A.audio.segundosMax / 60} minutos.`, 'error'); return null; }
  return guardarMedio(f, f.name);
}
async function subirImagen(config, transparencia) {
  const f = await elegirArchivo(config.tipos.join(','));
  if (!f) return null;
  if (!config.tipos.includes(f.type)) { toast(`Formato no permitido: usa ${config.tipos.map(x => x.split('/')[1].toUpperCase()).join(', ')}.`, 'error'); return null; }
  if (f.size > config.bytes) { toast('La imagen supera 8 MB.', 'error'); return null; }
  return guardarMedio(await optimizarImagen(f, config.ladoMax, { transparencia }), f.name);
}
function duracionVideo(archivo) {
  return new Promise((resolver) => {
    const v = document.createElement('video'), url = URL.createObjectURL(archivo);
    const fin = (x) => { URL.revokeObjectURL(url); resolver(x); };
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => fin(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => fin(null);
    v.src = url;
  });
}
async function subirVideo() {
  const f = await elegirArchivo([...A.video.tipos, '.mp4', '.webm'].join(','));
  if (!f) return null;
  if (!A.video.tipos.includes(f.type) && !/\.(mp4|webm)$/i.test(f.name)) { toast('Formato no permitido: usa MP4 o WebM.', 'error'); return null; }
  if (f.size > A.video.bytes) { toast('El video supera 50 MB. Acórtalo o comprímelo.', 'error'); return null; }
  const s = await duracionVideo(f);
  if (s === null) { toast('Este navegador no puede reproducir el video. Prueba con un MP4 (H.264).', 'error'); return null; }
  if (s > A.video.segundosMax) { toast(`El video dura ${Math.round(s)} s; el máximo es ${A.video.segundosMax / 60} minutos.`, 'error'); return null; }
  return guardarMedio(f, f.name);
}
function mostrarErrores(form, errores = {}) {
  $$('[data-error]', form).forEach(s => { s.textContent = ''; });
  for (const [k, m] of Object.entries(errores)) { const s = form.querySelector(`[data-error="${k}"]`); if (s) s.textContent = m; }
  form.querySelector('[data-error]:not(:empty)')?.closest('label, .campo, fieldset, .panel')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}
const leerBilingue = (fd, clave) => ({ es: fd.get(clave + '.es') ?? '', en: fd.get(clave + '.en') ?? '' });

/* ============================== EDITOR DE PIEZA ============================== */
async function editorPieza(c, ctx, id) {
  const epocas = await api.listarEpocasExhibicion();
  const { items: catalogo } = await api.listarPiezasPublicas({ orden: 'recientes' });
  let p = id ? await api.obtenerPiezaEducativa(id) : EXH.normalizarPiezaEducativa({ epocaId: filtro.epocaId || '' });
  const nueva = !id;
  const pendientes = new Set();     // archivos subidos en esta edición y aún no guardados
  let guardado = false;
  let fotos = [...p.fotos], audio = { ...p.audio }, galeria = [...(p.galeria ?? [])];

  // Pieza que viene de una ficha del inventario («Agregar a la exhibición»): datos y fotos.
  const desdeInventario = nueva ? tomarPrellenadoExhibicion() : null;
  if (desdeInventario) {
    p = EXH.normalizarPiezaEducativa({ ...desdeInventario, fotos: [], credito: 'Foto de De Colección (pieza del inventario de la tienda)' });
    fotos = [];
    for (const [i, url] of (desdeInventario.fotos ?? []).entries()) {
      try {
        const ref = await guardarMedio(await optimizarImagen(await (await fetch(url)).blob(), A.imagen.ladoMax), `inventario-${i + 1}.jpg`);
        pendientes.add(ref); fotos.push({ cara: ['anverso', 'reverso', 'detalle'][i], src: ref });
      } catch { /* si una foto no se puede leer, el encargado la sube a mano */ }
    }
  }
  // Una ficha vinculada que no está publicada no aparece en el catálogo público: se conserva igual.
  if (p.piezaCatalogoId && !catalogo.some(x => String(x.id) === String(p.piezaCatalogoId)))
    catalogo.unshift({ id: p.piezaCatalogoId, codigo: 'Ficha vinculada', denominacion: '(sin publicar o de otra página del catálogo)' });

  const opcionesEpoca = () => epocas.map(e => `<option value="${esc(e.id)}" ${p.epocaId === e.id ? 'selected' : ''}>${esc(salaNombre(e.sala))} · ${esc(e.nombre.es)} (${esc(e.periodo.es)})</option>`).join('');
  const slotFoto = async (cara, etiqueta) => {
    const f = fotos.find(x => x.cara === cara);
    const src = f ? (f.src === 'ilustracion' ? ilustracion({ tipo: 'moneda', pais: p.pais, denominacion: p.denominacion || p.titulo.es, anio: p.anio, material: p.material }, cara) : await urlMedio(f.src)) : null;
    return `<div class="foto-slot" data-cara="${cara}" tabindex="0" role="button" aria-label="Foto ${etiqueta}">${src ? `<img src="${esc(src)}" alt=""><button type="button" class="btn-icono quitar" data-quitar-foto="${cara}" aria-label="Quitar foto">✕</button>` : `${etiqueta}`}</div>`;
  };

  async function pintar() {
    c.innerHTML = `<nav class="migas" style="margin-top:0"><a href="#admin-exhibicion">Exhibición virtual</a> / ${nueva ? 'Nueva pieza educativa' : 'Editar pieza'}</nav>
    <div class="seccion-cab" style="margin-bottom:12px"><h1 style="margin:0">${nueva ? 'Nueva pieza educativa' : esc(p.titulo.es)}</h1>${nueva ? '' : chip(p.estado)}</div>
    <form id="f-exh" novalidate><div class="ficha-form-layout">
      <div class="lista">
        <div class="panel"><h3>Ubicación en la exhibición</h3>
          <label class="campo">Época o clasificación *<select name="epocaId"><option value="">— Elige —</option>${opcionesEpoca()}</select><span class="error" data-error="epocaId"></span></label></div>
        <div class="panel"><h3>Datos de la pieza</h3><div class="form-rejilla">
          ${parBilingue('titulo', 'Título', p.titulo, { max: L.titulo, req: true })}
          <label class="campo">País o emisor<input name="pais" maxlength="${L.pais}" value="${esc(p.pais)}"></label>
          <label class="campo">Año o época<input name="anio" maxlength="${L.anio}" value="${esc(p.anio)}" placeholder="1809, siglo I, 1920-1930"></label>
          <label class="campo">Denominación<input name="denominacion" maxlength="${L.denominacion}" value="${esc(p.denominacion)}"></label>
          <label class="campo">Material<input name="material" maxlength="${L.material}" value="${esc(p.material)}"></label>
        </div></div>
        <div class="panel"><div class="seccion-cab" style="margin-bottom:6px"><h3 style="margin:0">Textos educativos</h3></div>
          <p class="tenue" style="font-size:13px">Escribe la descripción y el dato curioso en español y, si es posible, en inglés. El botón «Escuchar» los lee con la voz del navegador.</p>
          <div class="form-rejilla">
            ${parBilingue('descripcion', 'Descripción', p.descripcion, { max: L.descripcion, area: true, req: true, ayuda: 'Lo que narra el personaje. Lenguaje sencillo, 3 a 6 oraciones.' })}
            ${parBilingue('dato', '¿Sabías que…?', p.dato, { max: L.dato, area: true, ayuda: 'Opcional: un dato curioso corto.' })}
          </div></div>
        <div class="panel"><h3>Narración (audio)</h3>
          <p class="tenue" style="font-size:13px">Puedes subir una grabación (MP3, M4A, WAV u OGG, hasta 3 minutos y 10 MB). Si no hay audio, el personaje lee el texto con la voz del navegador (gratis, sin servicios externos).</p>
          <div class="form-rejilla" style="grid-template-columns:repeat(2,minmax(0,1fr))">${await campoAudio('es', audio.es)}${await campoAudio('en', audio.en)}</div></div>
      </div>
      <div class="lista">
        <div class="panel"><h3>Fotografías</h3><p class="tenue" style="font-size:13px">Anverso o frente obligatorio; el reverso permite girar la pieza en 3D.</p>
          <div class="fotos-ficha">${await slotFoto('anverso', 'Anverso *')}${await slotFoto('reverso', 'Reverso')}${await slotFoto('detalle', 'Detalle')}</div>
          <label class="campo" style="margin-top:12px">Crédito o fuente de la imagen *<input name="credito" maxlength="${L.credito}" value="${esc(p.credito)}" placeholder="Ej.: Museo Numismático del BCE · Foto de Juan Pérez"><span class="error" data-error="credito"></span></label>
          <label class="interruptor" style="margin-top:10px;align-items:flex-start"><input type="checkbox" name="permiso" ${p.permiso ? 'checked' : ''}> <span>Confirmo que tenemos permiso para publicar esta imagen con fines educativos.</span></label></div>
        <div class="panel"><h3>Más fotos y videos</h3>
          <p class="tenue" style="font-size:13px">Hasta ${EXH.MAX_GALERIA}: detalles, el canto, la pieza en su contexto o un video corto (MP4 o WebM, hasta 3 minutos y 50 MB). Se ven bajo la descripción.</p>
          <div class="galeria-edit">${await itemsGaleria()}</div>
          ${galeria.length < EXH.MAX_GALERIA ? `<div class="fila-botones" style="margin-top:10px"><button type="button" class="btn btn-sec btn-sm" data-galeria-agregar="foto">Agregar foto</button><button type="button" class="btn btn-sec btn-sm" data-galeria-agregar="video">Agregar video</button></div>` : ''}</div>
        <div class="panel"><h3>Relación con la tienda</h3>
          <div class="relacion-opciones" role="radiogroup">${Object.entries(EXH.RELACIONES).map(([k, v]) => `<label><input type="radio" name="relacion" value="${k}" ${p.relacion === k ? 'checked' : ''}>
            <span><strong>${esc(v.nombre)}</strong><br><small class="tenue">${esc(v.ayuda)}</small></span></label>`).join('')}</div>
          ${p.relacion === 'EDUCATIVA' ? '' : `<label class="campo">${p.relacion === 'SIMILAR' ? 'Pieza parecida en venta *' : 'Ficha de esta pieza en el catálogo'}
            <select name="piezaCatalogoId"><option value="">${p.relacion === 'SIMILAR' ? '— Elige —' : '— Todavía no tiene ficha —'}</option>${catalogo.map(x => `<option value="${esc(x.id)}" ${String(p.piezaCatalogoId) === String(x.id) ? 'selected' : ''}>${esc(x.codigo)} · ${esc([x.denominacion || x.nombre, x.pais, x.anio].filter(Boolean).join(' · '))}</option>`).join('')}</select>
            <span class="error" data-error="piezaCatalogoId"></span></label>`}
          ${p.relacion === 'INVENTARIO' && !p.piezaCatalogoId ? `<label class="interruptor" style="margin-top:10px;align-items:flex-start"><input type="checkbox" name="crearFicha" ${crearFicha ? 'checked' : ''}>
            <span>Crear su ficha en el inventario al guardar. Se abrirá «Nueva ficha» con estos datos y fotos; al guardarla, quedará vinculada.</span></label>` : ''}</div>
        <div class="panel"><h3>Antes de publicar</h3><ul class="checklist" id="requisitos"></ul><ul class="checklist recomendado" id="recomendaciones"></ul><span class="error" data-error="estado"></span></div>
      </div></div>
      <div class="fila-botones" style="margin-top:18px"><a class="btn btn-sec" href="#admin-exhibicion">Volver</a>
        <button class="btn btn-sec" name="accion" value="BORRADOR">Guardar como borrador</button>
        <button class="btn btn-pri" name="accion" value="PUBLICADA">Guardar y publicar</button></div>
    </form>`;
    actualizarChecklist();
  }

  let crearFicha = false;
  async function itemsGaleria() {
    return (await Promise.all(galeria.map(async (g, k) => {
      const url = await urlMedio(g.src);
      return `<div class="galeria-edit-item">${g.tipo === 'video' ? `<video src="${esc(url ?? '')}" muted preload="metadata"></video>` : `<img src="${esc(url ?? '')}" alt="">`}
        <div class="leyendas"><label class="campo">Leyenda · Español<input name="galeria.${k}.es" maxlength="${EXH.LIMITE_LEYENDA}" value="${esc(g.leyenda.es)}" placeholder="${g.tipo === 'video' ? 'Ej.: la pieza girando' : 'Ej.: detalle del canto'}"></label>
          <label class="campo">Caption · English<input name="galeria.${k}.en" maxlength="${EXH.LIMITE_LEYENDA}" value="${esc(g.leyenda.en)}" lang="en"></label></div>
        <div class="fila-botones"><button type="button" class="btn-icono" data-galeria-mover="-1" data-k="${k}" aria-label="Subir" ${k === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="btn-icono" data-galeria-mover="1" data-k="${k}" aria-label="Bajar" ${k === galeria.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="btn-icono" data-galeria-quitar="${k}" aria-label="Quitar">✕</button></div></div>`;
    }))).join('') || '<p class="tenue" style="font-size:13px;margin:0">Sin fotos ni videos adicionales.</p>';
  }
  const leerGaleria = (fd) => galeria.map((g, k) => ({ ...g, leyenda: { es: fd.get(`galeria.${k}.es`) ?? g.leyenda.es, en: fd.get(`galeria.${k}.en`) ?? g.leyenda.en } }));
  const leer = () => {
    const fd = new FormData($('#f-exh', c));
    crearFicha = fd.has('crearFicha');
    return EXH.normalizarPiezaEducativa({ ...p, epocaId: fd.get('epocaId'), titulo: leerBilingue(fd, 'titulo'), pais: fd.get('pais'), anio: fd.get('anio'),
      denominacion: fd.get('denominacion'), material: fd.get('material'), descripcion: leerBilingue(fd, 'descripcion'), dato: leerBilingue(fd, 'dato'),
      credito: fd.get('credito'), permiso: fd.has('permiso'), relacion: fd.get('relacion') || p.relacion, piezaCatalogoId: fd.get('piezaCatalogoId') || null,
      fotos, audio, galeria: leerGaleria(fd) });
  };
  function actualizarChecklist() {
    const n = leer();
    const li = (r) => `<li class="${r.ok ? 'ok' : ''}">${r.ok ? '✓' : '○'} ${esc(r.texto)}</li>`;
    $('#requisitos', c).innerHTML = EXH.requisitosPublicacion(n).map(li).join('');
    $('#recomendaciones', c).innerHTML = EXH.recomendaciones(n).map(li).join('');
  }
  const conservar = () => { const n = leer(); galeria = n.galeria; p = { ...n, id: p.id, version: p.version, estado: p.estado }; };

  await pintar();
  c.oninput = (e) => {
    const k = e.target.name; if (!k) return;
    const cont = c.querySelector(`[data-contar="${k}"]`); if (cont) cont.textContent = `${e.target.value.length}/${e.target.maxLength}`;
    actualizarChecklist();
  };
  c.onchange = (e) => { if (e.target.name === 'relacion' || (e.target.name === 'piezaCatalogoId' && p.relacion === 'INVENTARIO')) { conservar(); return pintar(); } actualizarChecklist(); };
  c.onclick = async (e) => {
    const ga = e.target.closest('[data-galeria-agregar]');
    if (ga) {
      const tipo = ga.dataset.galeriaAgregar;
      const ref = tipo === 'video' ? await subirVideo() : await subirImagen(A.imagen, false);
      if (!ref) return;
      pendientes.add(ref); conservar();
      galeria = [...galeria, { tipo, src: ref, leyenda: { es: '', en: '' } }].slice(0, EXH.MAX_GALERIA);
      p.galeria = galeria; return pintar();
    }
    const gm = e.target.closest('[data-galeria-mover]');
    if (gm) { conservar(); const k = Number(gm.dataset.k), j = k + Number(gm.dataset.galeriaMover); [galeria[k], galeria[j]] = [galeria[j], galeria[k]]; p.galeria = galeria; return pintar(); }
    const gq = e.target.closest('[data-galeria-quitar]');
    if (gq) { conservar(); galeria = galeria.filter((_, k) => k !== Number(gq.dataset.galeriaQuitar)); p.galeria = galeria; return pintar(); }
    const quitar = e.target.closest('[data-quitar-foto]');
    if (quitar) { e.stopPropagation(); fotos = fotos.filter(f => f.cara !== quitar.dataset.quitarFoto); conservar(); return pintar(); }
    const slot = e.target.closest('.foto-slot');
    if (slot) {
      const ref = await subirImagen(A.imagen, false); if (!ref) return;
      pendientes.add(ref);
      fotos = [...fotos.filter(f => f.cara !== slot.dataset.cara), { cara: slot.dataset.cara, src: ref }];
      conservar(); return pintar();
    }
    const sa = e.target.closest('[data-subir-audio]');
    if (sa) { const ref = await subirAudio(); if (ref) { pendientes.add(ref); audio = { ...audio, [sa.dataset.subirAudio]: ref }; conservar(); pintar(); toast('Audio cargado'); } return; }
    const qa = e.target.closest('[data-quitar-audio]');
    if (qa) { audio = { ...audio, [qa.dataset.quitarAudio]: null }; conservar(); return pintar(); }
    const pv = e.target.closest('[data-probar-voz]');
    if (pv) {
      const n = leer(), l = pv.dataset.probarVoz;
      const g = EXH.guionPieza(n, l);
      if (!(l === 'en' ? n.descripcion.en : n.descripcion.es)) return toast(`Escribe primero la descripción en ${l === 'en' ? 'inglés' : 'español'}.`, 'error');
      return narrar({ texto: g.texto, idioma: g.idioma, alCambiar: (st, info) => { if (info?.motivo === 'sin-voz') toast('Este navegador no tiene voz sintética.', 'error'); } });
    }
  };
  c.onsubmit = async (e) => {
    e.preventDefault();
    const datos = { ...leer(), estado: e.submitter?.value === 'PUBLICADA' ? 'PUBLICADA' : 'BORRADOR' };
    const errores = EXH.validarPiezaEducativa(datos);
    if (datos.estado === 'PUBLICADA' && !EXH.puedePublicarse(datos)) errores.estado = 'Completa los requisitos marcados con ○ para publicar, o guárdala como borrador.';
    if (Object.keys(errores).length) { mostrarErrores($('#f-exh', c), errores); return toast('Revisa los campos marcados', 'error'); }
    try {
      const r = nueva ? await api.crearPiezaEducativa(datos) : await api.actualizarPiezaEducativa(p.id, { ...datos, version: p.version });
      guardado = true; pendientes.clear();
      toast(r.estado === 'PUBLICADA' ? 'Pieza guardada y publicada' : 'Pieza guardada como borrador');
      if (crearFicha && r.relacion === 'INVENTARIO' && !r.piezaCatalogoId) {
        const sala = epocas.find(x => x.id === r.epocaId)?.sala;
        const urls = await Promise.all(['anverso', 'reverso', 'detalle'].map(cara => r.fotos.find(f => f.cara === cara)).filter(Boolean)
          .map(f => (f.src === 'ilustracion' ? null : urlMedio(f.src))));
        return crearFichaDesdeExhibicion(r, sala, urls.filter(Boolean));
      }
      location.hash = 'admin-exhibicion';
    } catch (err) { mostrarErrores($('#f-exh', c), err.detalle); toast(err.message, 'error'); }
  };
  return () => { detenerNarracion(); if (!guardado) pendientes.forEach(eliminarMedio); };
}

/* ============================== ÉPOCAS ============================== */
async function listadoEpocas(c) {
  const epocas = await api.listarEpocasExhibicion();
  const img = async (e) => e.personaje.imagen ? (await urlMedio(e.personaje.imagen)) : urlPersonaje(e.personajeBase);
  const secciones = await Promise.all(Object.values(EXH.SALAS).map(async s => `<section style="margin-bottom:22px"><h2>${esc(s.nombre.es)}</h2><div class="exh-tarjetas">
    ${(await Promise.all(epocas.filter(e => e.sala === s.id).map(async e => `<div class="exh-tarjeta-epoca${e.activo ? '' : ' apagada'}">
      <img class="exh-mini-guia" src="${esc(await img(e))}" alt="">
      <span><strong>${esc(e.nombre.es)}</strong> <small class="tenue">/ ${esc(e.nombre.en || '—')}</small>
        <small>${esc(e.periodo.es)} · ${esc(e.personaje.nombre.es)}</small>
        <small>${e.publicadas} publicadas · ${e.borradores} borradores · ${e.personaje.imagen ? 'imagen propia' : 'ilustración predeterminada'}</small>
        <span class="fila-botones" style="margin-top:8px"><a class="btn btn-sec btn-sm" href="#admin-exhibicion-epoca-${esc(e.id)}">Editar</a>
          <a class="btn btn-sec btn-sm" href="#admin-exhibicion-evaluacion-${esc(e.id)}">Mini evaluación</a>
          <label class="interruptor"><input type="checkbox" data-activo="${esc(e.id)}" ${e.activo ? 'checked' : ''}> Visible</label></span></span></div>`))).join('')}
    </div></section>`));
  c.innerHTML = `${pestanas('epocas')}<p class="tenue" style="font-size:13.5px">Las épocas son las pedidas por el cliente (máximo ${EXH.MAX_EPOCAS_POR_SALA} por sala, una por posición de la pared). Edita sus nombres, el personaje, su imagen, la bienvenida y los audios.</p>${secciones.join('')}`;
  c.onchange = async (e) => {
    const id = e.target.dataset.activo; if (!id) return;
    try { await api.actualizarEpocaExhibicion(id, { activo: e.target.checked }); toast(e.target.checked ? 'Época visible' : 'Época oculta en la exhibición'); }
    catch (err) { toast(mensajeError(err), 'error'); }
    listadoEpocas(c);
  };
}

async function editorEpoca(c, ctx, id) {
  const e = (await api.listarEpocasExhibicion()).find(x => x.id === id);
  if (!e) { c.innerHTML = `<div class="vacio"><h2>La época no existe</h2><a class="btn btn-pri" href="#admin-exhibicion-epocas">Volver</a></div>`; return; }
  const pendientes = new Set(); let guardado = false;
  let estado = structuredClone(e);

  async function pintar() {
    const imgUrl = estado.personaje.imagen ? await urlMedio(estado.personaje.imagen) : null;
    c.innerHTML = `<nav class="migas" style="margin-top:0"><a href="#admin-exhibicion-epocas">Épocas y personajes</a> / ${esc(salaNombre(e.sala))} · ${esc(e.nombre.es)}</nav>
    <h1>${esc(salaNombre(e.sala))} · ${esc(estado.nombre.es)}</h1>
    <form id="f-epoca" novalidate><div class="ficha-form-layout">
      <div class="lista">
        <div class="panel"><h3>Época</h3><div class="form-rejilla">
          ${parBilingue('nombre', 'Nombre de la época', estado.nombre, { max: L.nombreEpoca, req: true })}
          ${parBilingue('periodo', 'Periodo (bajo el personaje)', estado.periodo, { max: L.periodo, req: true, ayuda: 'Ej.: «1801 – 1900» o «Siglo XIX».' })}</div></div>
        <div class="panel"><h3>Personaje guía</h3><div class="form-rejilla">
          ${parBilingue('personaje.nombre', 'Nombre del personaje', estado.personaje.nombre, { max: L.nombrePersonaje, req: true })}
          ${parBilingue('personaje.bienvenida', 'Bienvenida', estado.personaje.bienvenida, { max: L.bienvenida, area: true, req: true, ayuda: 'Lo que dice el personaje al entrar a su época (primera persona, 2 a 4 oraciones).' })}</div></div>
        <div class="panel"><h3>Audio de la bienvenida</h3><div class="form-rejilla" style="grid-template-columns:repeat(2,minmax(0,1fr))">${await campoAudio('es', estado.personaje.audio.es)}${await campoAudio('en', estado.personaje.audio.en)}</div></div>
      </div>
      <div class="lista">
        <div class="panel"><h3>Imagen del personaje</h3>
          <div class="vista-guia">${imgUrl ? `<img src="${esc(imgUrl)}" alt="">` : svgPersonaje(e.personajeBase)}</div>
          <p class="tenue" style="font-size:12.5px">PNG o WebP con fondo transparente, de cuerpo entero y vertical (proporción 1:2). Puede encargarse a un ilustrador o dibujarse.</p>
          <div class="fila-botones"><button type="button" class="btn btn-sec btn-sm" id="subir-img">${imgUrl ? 'Reemplazar imagen' : 'Subir imagen'}</button>
            ${imgUrl ? '<button type="button" class="btn btn-txt btn-sm" id="quitar-img">Usar la ilustración predeterminada</button>' : ''}</div></div>
        <div class="panel"><label class="interruptor"><input type="checkbox" name="activo" ${estado.activo ? 'checked' : ''}> Visible en la exhibición</label></div>
      </div></div>
      <div class="fila-botones" style="margin-top:18px"><a class="btn btn-sec" href="#admin-exhibicion-epocas">Volver</a><button class="btn btn-pri">Guardar cambios</button><a class="btn btn-sec" href="#admin-exhibicion-evaluacion-${esc(e.id)}">Mini evaluación</a><a class="btn btn-txt" href="#epoca-${esc(e.id)}">Ver en la exhibición</a></div>
    </form>`;
  }
  const leer = () => {
    const fd = new FormData($('#f-epoca', c));
    return { nombre: leerBilingue(fd, 'nombre'), periodo: leerBilingue(fd, 'periodo'), activo: fd.has('activo'),
      personaje: { ...estado.personaje, nombre: leerBilingue(fd, 'personaje.nombre'), bienvenida: leerBilingue(fd, 'personaje.bienvenida') } };
  };
  const conservar = () => { estado = { ...estado, ...leer() }; };
  await pintar();
  c.oninput = (ev) => { const k = ev.target.name; const cont = k && c.querySelector(`[data-contar="${k}"]`); if (cont) cont.textContent = `${ev.target.value.length}/${ev.target.maxLength}`; };
  c.onclick = async (ev) => {
    if (ev.target.id === 'subir-img') { const ref = await subirImagen(A.personaje, true); if (ref) { pendientes.add(ref); conservar(); estado.personaje.imagen = ref; pintar(); } return; }
    if (ev.target.id === 'quitar-img') { conservar(); estado.personaje.imagen = null; return pintar(); }
    const sa = ev.target.closest('[data-subir-audio]');
    if (sa) { const ref = await subirAudio(); if (ref) { pendientes.add(ref); conservar(); estado.personaje.audio = { ...estado.personaje.audio, [sa.dataset.subirAudio]: ref }; pintar(); } return; }
    const qa = ev.target.closest('[data-quitar-audio]');
    if (qa) { conservar(); estado.personaje.audio = { ...estado.personaje.audio, [qa.dataset.quitarAudio]: null }; return pintar(); }
    const pv = ev.target.closest('[data-probar-voz]');
    if (pv) { const l = pv.dataset.probarVoz, b = leer().personaje.bienvenida; if (!b[l]) return toast('Escribe primero la bienvenida en ese idioma.', 'error'); narrar({ texto: b[l], idioma: l }); }
  };
  c.onsubmit = async (ev) => {
    ev.preventDefault();
    conservar();
    const errores = EXH.validarEpoca(EXH.normalizarEpoca(estado));
    if (Object.keys(errores).length) { mostrarErrores($('#f-epoca', c), errores); return toast('Revisa los campos marcados', 'error'); }
    try { await api.actualizarEpocaExhibicion(e.id, estado); guardado = true; pendientes.clear(); toast('Época actualizada'); location.hash = 'admin-exhibicion-epocas'; }
    catch (err) { mostrarErrores($('#f-epoca', c), err.detalle); toast(err.message, 'error'); }
  };
  return () => { detenerNarracion(); if (!guardado) pendientes.forEach(eliminarMedio); };
}

/* ============================== MINI EVALUACIÓN ============================== */
/**
 * Preguntas de la mini evaluación de una época. Las automáticas se arman solas con los datos de las
 * piezas publicadas (sin IA ni costo): aquí se revisan y se desactivan las que no convengan.
 * También se escriben preguntas propias y se ajustan los puntos.
 */
async function editorEvaluacion(c, ctx, epocaId) {
  const epoca = (await api.listarEpocasExhibicion()).find(x => x.id === epocaId);
  if (!epoca) { c.innerHTML = `<div class="vacio"><h2>La época no existe</h2><a class="btn btn-pri" href="#admin-exhibicion-epocas">Volver</a></div>`; return; }
  let datos = await api.obtenerConfigEvaluacion(epocaId);
  let config = structuredClone(datos.config);
  const nombrePieza = (id) => datos.piezas.find(x => x.id === id)?.titulo.es ?? '';
  const L = EV.LIMITES_EVAL;
  let errores = {};

  function htmlPropia(q, k) {
    return `<div class="panel" data-propia="${k}" style="padding:14px">
      <div class="seccion-cab" style="margin-bottom:8px"><strong>Pregunta propia ${k + 1}</strong><button type="button" class="btn btn-txt btn-sm" data-quitar-propia="${k}">Quitar</button></div>
      <div class="form-rejilla" style="grid-template-columns:1fr 1fr">
        <label class="campo">Pregunta · Español *<input name="p${k}.enunciado.es" maxlength="${L.enunciado}" value="${esc(q.enunciado.es)}"></label>
        <label class="campo">Question · English<input name="p${k}.enunciado.en" maxlength="${L.enunciado}" value="${esc(q.enunciado.en)}" lang="en"></label></div>
      <p class="tenue" style="font-size:12.5px;margin:8px 0 4px">Opciones (marca la correcta):</p>
      <div class="ev-opciones-edit">${[0, 1, 2, 3].map(i => `<div class="fila"><input type="radio" name="p${k}.correcta" value="${i}" ${q.correcta === i ? 'checked' : ''} aria-label="Opción ${i + 1} es la correcta">
        <input name="p${k}.op${i}.es" maxlength="${L.opcion}" value="${esc(q.opciones[i]?.es ?? '')}" placeholder="Opción ${i + 1}${i < 2 ? ' *' : ' (opcional)'}">
        <input name="p${k}.op${i}.en" maxlength="${L.opcion}" value="${esc(q.opciones[i]?.en ?? '')}" placeholder="Option ${i + 1}" lang="en"></div>`).join('')}</div>
      <div class="form-rejilla" style="grid-template-columns:1fr 1fr;margin-top:8px">
        <label class="campo">Explicación al responder · Español<input name="p${k}.explicacion.es" maxlength="${L.explicacion}" value="${esc(q.explicacion.es)}"></label>
        <label class="campo">Explanation · English<input name="p${k}.explicacion.en" maxlength="${L.explicacion}" value="${esc(q.explicacion.en)}" lang="en"></label></div>
      <span class="error" data-error="propias.${k}">${esc(errores[`propias.${k}`] ?? '')}</span></div>`;
  }

  function pintar() {
    const tx = (v) => v?.es ?? '';
    const activas = datos.automaticas.filter(q => !config.excluidas.includes(q.id)).length;
    c.innerHTML = `<nav class="migas" style="margin-top:0"><a href="#admin-exhibicion-epocas">Épocas y personajes</a> / ${esc(salaNombre(epoca.sala))} · ${esc(epoca.nombre.es)} / Mini evaluación</nav>
    <h1>Mini evaluación · ${esc(epoca.nombre.es)}</h1>
    <p class="tenue">Al terminar el recorrido de esta época, el visitante responde unas preguntas sobre sus piezas y gana puntos para canjear. Las preguntas automáticas se arman solas con los datos de cada pieza publicada (país, material, denominación, época y foto), <strong>sin IA ni costo</strong>. Revisa cuáles usar y agrega las tuyas.</p>
    <form id="f-ev" novalidate><div class="ficha-form-layout">
      <div class="lista">
        <div class="panel"><div class="seccion-cab" style="margin-bottom:6px"><h3 style="margin:0">Preguntas automáticas</h3><span class="tenue" style="font-size:13px">${activas} de ${datos.automaticas.length} activas</span></div>
          ${datos.automaticas.length ? `<p class="tenue" style="font-size:13px">Cada intento elige al azar entre las activas (máximo 2 por pieza) y cambia el orden de las opciones. Se actualizan solas cuando cambias o publicas piezas.</p>
          <div class="ev-banco">${datos.automaticas.map(q => `<label class="ev-banco-item${config.excluidas.includes(q.id) ? ' apagada' : ''}">
            <input type="checkbox" data-auto="${esc(q.id)}" ${config.excluidas.includes(q.id) ? '' : 'checked'}>
            <span><strong>${esc(tx(q.enunciado))}</strong><small>Respuesta: ${esc(tx(q.opciones[q.correcta]))} · otras: ${esc(q.opciones.filter((_, i) => i !== q.correcta).map(tx).join(', '))}</small><small>Pieza: ${esc(nombrePieza(q.piezaId))}</small></span></label>`).join('')}</div>`
          : '<p class="tenue">Todavía no hay preguntas automáticas: publica piezas con país, material, denominación o foto en esta época.</p>'}</div>
        <div class="panel"><div class="seccion-cab" style="margin-bottom:6px"><h3 style="margin:0">Preguntas propias</h3>
          ${config.propias.length < L.propiasMax ? '<button type="button" class="btn btn-sec btn-sm" id="agregar-propia">Agregar pregunta</button>' : ''}</div>
          <p class="tenue" style="font-size:13px">Siempre se incluyen en el intento. Útiles para preguntar sobre la historia que cuenta el personaje.</p>
          <div class="lista">${config.propias.map(htmlPropia).join('') || '<p class="tenue" style="margin:0">Sin preguntas propias.</p>'}</div></div>
      </div>
      <div class="lista">
        <div class="panel"><h3>Puntos</h3>
          <label class="interruptor"><input type="checkbox" name="activa" ${config.activa ? 'checked' : ''}> Mini evaluación activa en esta época</label>
          <div class="form-rejilla" style="margin-top:12px">
            <label class="campo">Preguntas por intento<input type="number" name="preguntasPorIntento" min="2" max="8" value="${config.preguntasPorIntento}"></label>
            <label class="campo">Puntos por acierto<input type="number" name="puntosPorAcierto" min="1" max="100" value="${config.puntosPorAcierto}"></label>
            <label class="campo">Bono por acertar todas<input type="number" name="bonoPerfecto" min="0" max="500" value="${config.bonoPerfecto}"></label></div>
          <p class="tenue" style="font-size:12.5px">Máximo por intento: ${config.preguntasPorIntento * config.puntosPorAcierto + config.bonoPerfecto} puntos. Repetir la evaluación solo suma si se supera la mejor marca anterior, así nadie acumula puntos repitiendo.</p></div>
        <div class="panel"><h3>Disponibles ahora</h3><p style="margin:0"><strong>${datos.disponibles}</strong> preguntas en el banco.${datos.disponibles < 2 ? ' <span class="error">Se necesitan al menos 2 para mostrar la evaluación.</span>' : ''}</p></div>
      </div></div>
      <div class="fila-botones" style="margin-top:18px"><a class="btn btn-sec" href="#admin-exhibicion-epocas">Volver</a><button class="btn btn-pri">Guardar evaluación</button><a class="btn btn-txt" href="#epoca-${esc(epoca.id)}">Probarla en la exhibición</a></div>
    </form>`;
  }

  const leer = () => {
    const fd = new FormData($('#f-ev', c));
    const propias = config.propias.map((q, k) => {
      const ops = [0, 1, 2, 3].map(i => ({ es: fd.get(`p${k}.op${i}.es`) ?? '', en: fd.get(`p${k}.op${i}.en`) ?? '' })).filter(o => o.es.trim() || o.en.trim());
      return { ...q, enunciado: { es: fd.get(`p${k}.enunciado.es`) ?? '', en: fd.get(`p${k}.enunciado.en`) ?? '' },
        opciones: ops, correcta: Number(fd.get(`p${k}.correcta`) ?? 0),
        explicacion: { es: fd.get(`p${k}.explicacion.es`) ?? '', en: fd.get(`p${k}.explicacion.en`) ?? '' } };
    });
    const excluidas = datos.automaticas.filter(q => !c.querySelector(`[data-auto="${CSS.escape(q.id)}"]`)?.checked).map(q => q.id);
    return { ...config, activa: fd.has('activa'), preguntasPorIntento: fd.get('preguntasPorIntento'), puntosPorAcierto: fd.get('puntosPorAcierto'),
      bonoPerfecto: fd.get('bonoPerfecto'), excluidas: [...new Set([...config.excluidas.filter(id => !datos.automaticas.some(q => q.id === id)), ...excluidas])], propias };
  };
  pintar();
  c.onchange = (e) => { if (e.target.dataset.auto) e.target.closest('.ev-banco-item').classList.toggle('apagada', !e.target.checked); };
  c.onclick = (e) => {
    if (e.target.id === 'agregar-propia') { config = leer(); config.propias.push(EV.normalizarPreguntaPropia({ opciones: [{ es: '' }, { es: '' }] })); pintar(); c.querySelector(`[name="p${config.propias.length - 1}.enunciado.es"]`)?.focus(); }
    const q = e.target.closest('[data-quitar-propia]');
    if (q) { config = leer(); config.propias.splice(Number(q.dataset.quitarPropia), 1); pintar(); }
  };
  c.onsubmit = async (e) => {
    e.preventDefault();
    config = leer();
    errores = {};
    config.propias.forEach((q, k) => { const er = EV.validarPreguntaPropia(EV.normalizarPreguntaPropia(q)); if (Object.keys(er).length) errores[`propias.${k}`] = Object.values(er).join(' '); });
    if (Object.keys(errores).length) { pintar(); return toast('Revisa las preguntas propias marcadas', 'error'); }
    try {
      await api.actualizarConfigEvaluacion(epocaId, config);
      datos = await api.obtenerConfigEvaluacion(epocaId); config = structuredClone(datos.config);
      toast('Mini evaluación guardada'); pintar();
    } catch (err) { errores = err.detalle ?? {}; pintar(); toast(err.message, 'error'); }
  };
}

/* ============================== PUNTOS Y RECOMPENSAS ============================== */
let filtroCanjes = { q: '', estado: 'PENDIENTE' };
async function vistaRecompensas(c) {
  const recompensas = await api.listarRecompensas({ todas: true });
  c.innerHTML = `${pestanas('recompensas')}
    <p class="tenue" style="font-size:13.5px">Los visitantes ganan puntos en la mini evaluación de cada época (con su cuenta de cliente) y los canjean por estas recompensas. Al canjear reciben un código como <span class="codigo-canje" style="font-size:13px;padding:2px 8px">DC-ABC-234</span> para presentar en la tienda; aquí lo validas. No hay pagos en línea.</p>
    <div class="nota nota-info" style="margin-bottom:16px">Mientras la exhibición no esté conectada al backend, los puntos y canjes se guardan en este navegador: solo verás los canjes hechos aquí.</div>
    <section class="panel" style="margin-bottom:18px"><div class="seccion-cab" style="margin-bottom:8px"><h2 style="margin:0">Recompensas</h2><button class="btn btn-pri btn-sm" id="nueva-recompensa">Nueva recompensa</button></div>
      <div class="tabla-env"><table><thead><tr><th>Recompensa</th><th>Tipo</th><th>Puntos</th><th>Disponibles</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
      ${recompensas.map(r => `<tr><td><strong>${esc(r.nombre.es)}</strong><br><small class="tenue">${esc(r.descripcion.es)}</small></td>
        <td>${esc(EV.TIPOS_RECOMPENSA[r.tipo].es)}${r.tipo === 'DESCUENTO' ? ` · ${r.porcentaje} %` : ''}</td><td>${r.puntos}</td><td>${r.stock === null ? 'Sin límite' : r.stock}</td>
        <td>${r.activa ? '<span class="chip chip-publicada">Activa</span>' : '<span class="chip chip-privada">Inactiva</span>'}</td>
        <td><div class="fila-botones"><button class="btn btn-sec btn-sm" data-editar-recompensa="${esc(r.id)}">Editar</button><button class="btn btn-peligro btn-sm" data-borrar-recompensa="${esc(r.id)}">Eliminar</button></div></td></tr>`).join('')
        || '<tr><td colspan="6" class="tenue" style="text-align:center;padding:24px">Sin recompensas.</td></tr>'}
      </tbody></table></div></section>
    <section class="panel"><h2>Canjes</h2>
      <div class="barra-herr"><input id="c-q" type="search" placeholder="Buscar por código, cliente o correo" value="${esc(filtroCanjes.q)}">
        <select id="c-estado"><option value="">Todos</option>${Object.entries(EV.ESTADOS_CANJE).map(([k, v]) => `<option value="${k}" ${filtroCanjes.estado === k ? 'selected' : ''}>${esc(v.nombre.es)}</option>`).join('')}</select></div>
      <div class="tabla-env"><table><thead><tr><th>Código</th><th>Cliente</th><th>Recompensa</th><th>Fecha</th><th>Estado</th><th>Acciones</th></tr></thead><tbody id="canjes"></tbody></table></div></section>`;

  async function pintarCanjes() {
    const l = await api.listarCanjes(filtroCanjes);
    $('#canjes', c).innerHTML = l.map(k => `<tr><td><strong style="font-family:ui-monospace,monospace">${esc(k.codigo)}</strong></td>
      <td>${esc(k.cliente ?? '')}<br><small class="tenue">${esc(k.email ?? '')}</small></td>
      <td>${esc(k.nombre.es)}<br><small class="tenue">${k.puntos} puntos</small></td><td>${esc(new Date(k.fecha).toLocaleDateString('es-EC'))}</td>
      <td><span class="chip ${EV.ESTADOS_CANJE[k.estado].clase}">${esc(EV.ESTADOS_CANJE[k.estado].nombre.es)}</span></td>
      <td>${k.estado === 'PENDIENTE' ? `<div class="fila-botones"><button class="btn btn-pri btn-sm" data-canje="${esc(k.id)}" data-estado="ENTREGADO">Marcar entregado</button><button class="btn btn-sec btn-sm" data-canje="${esc(k.id)}" data-estado="ANULADO">Anular</button></div>` : '—'}</td></tr>`).join('')
      || `<tr><td colspan="6" class="tenue" style="text-align:center;padding:24px">No hay canjes con estos criterios.</td></tr>`;
  }
  $('#c-q', c).oninput = (e) => { filtroCanjes.q = e.target.value; pintarCanjes(); };
  $('#c-estado', c).onchange = (e) => { filtroCanjes.estado = e.target.value; pintarCanjes(); };
  c.onclick = async (e) => {
    if (e.target.id === 'nueva-recompensa') return dialogoRecompensa(null, () => vistaRecompensas(c));
    const ed = e.target.closest('[data-editar-recompensa]');
    if (ed) return dialogoRecompensa(recompensas.find(r => r.id === ed.dataset.editarRecompensa), () => vistaRecompensas(c));
    const bo = e.target.closest('[data-borrar-recompensa]');
    if (bo) {
      try { const r = await api.eliminarRecompensa(bo.dataset.borrarRecompensa); toast(r.desactivada ? 'Ya tenía canjes: se desactivó y sus códigos siguen válidos' : 'Recompensa eliminada'); vistaRecompensas(c); }
      catch (err) { toast(mensajeError(err), 'error'); }
      return;
    }
    const k = e.target.closest('[data-canje]');
    if (k) {
      const anular = k.dataset.estado === 'ANULADO';
      const d = dialogo(anular ? 'Anular canje' : 'Entregar canje', `<p>${anular ? 'Se devolverán los puntos al cliente y la recompensa vuelve a estar disponible.' : 'Confirma que entregaste la recompensa o aplicaste el descuento. El código ya no se podrá usar.'}</p>
        <div class="fila-botones"><button class="btn ${anular ? 'btn-peligro' : 'btn-pri'}" id="si">${anular ? 'Anular y devolver puntos' : 'Marcar entregado'}</button><button class="btn btn-sec" data-cerrar>Cancelar</button></div>`, { ancho: 460 });
      $('#si', d).onclick = async () => { try { await api.cambiarEstadoCanje(k.dataset.canje, k.dataset.estado); toast(anular ? 'Canje anulado: puntos devueltos' : 'Canje entregado'); } catch (err) { toast(mensajeError(err), 'error'); } d.close(); pintarCanjes(); };
    }
  };
  await pintarCanjes();
}

function dialogoRecompensa(r, alGuardar) {
  const x = r ?? EV.normalizarRecompensa({ tipo: 'PREMIO', puntos: 100 });
  const L = EV.LIMITES_RECOMPENSA;
  const d = dialogo(r ? 'Editar recompensa' : 'Nueva recompensa', `<form id="f-rec" class="form-rejilla" style="grid-template-columns:1fr 1fr" novalidate>
    <label class="campo">Nombre · Español *<input name="nombre.es" maxlength="${L.nombre}" value="${esc(x.nombre.es)}" placeholder="Ej.: 10 % de descuento"><span class="error" data-error="nombre.es"></span></label>
    <label class="campo">Name · English<input name="nombre.en" maxlength="${L.nombre}" value="${esc(x.nombre.en)}" lang="en"></label>
    <label class="campo">Descripción · Español<textarea name="descripcion.es" maxlength="${L.descripcion}" rows="2">${esc(x.descripcion.es)}</textarea></label>
    <label class="campo">Description · English<textarea name="descripcion.en" maxlength="${L.descripcion}" rows="2" lang="en">${esc(x.descripcion.en)}</textarea></label>
    <label class="campo">Tipo<select name="tipo">${Object.entries(EV.TIPOS_RECOMPENSA).map(([k, v]) => `<option value="${k}" ${x.tipo === k ? 'selected' : ''}>${esc(v.es)}</option>`).join('')}</select></label>
    <label class="campo">Descuento (%)<input type="number" name="porcentaje" min="${L.porcentajeMin}" max="${L.porcentajeMax}" value="${x.porcentaje ?? 5}"><span class="ayuda">Solo para «Descuento en el catálogo».</span></label>
    <label class="campo">Puntos necesarios<input type="number" name="puntos" min="${L.puntosMin}" max="${L.puntosMax}" value="${x.puntos}"></label>
    <label class="campo">Disponibles<input type="number" name="stock" min="0" value="${x.stock ?? ''}" placeholder="Sin límite"></label>
    <label class="interruptor ancho"><input type="checkbox" name="activa" ${x.activa ? 'checked' : ''}> Visible para los clientes</label>
    <div class="fila-botones ancho"><button class="btn btn-pri">Guardar</button><button type="button" class="btn btn-sec" data-cerrar>Cancelar</button></div></form>`, { ancho: 640 });
  $('#f-rec', d).onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const datos = { nombre: leerBilingue(fd, 'nombre'), descripcion: leerBilingue(fd, 'descripcion'), tipo: fd.get('tipo'), porcentaje: fd.get('porcentaje'),
      puntos: fd.get('puntos'), stock: fd.get('stock'), activa: fd.has('activa') };
    try { await api.guardarRecompensa(r?.id ?? null, datos); toast('Recompensa guardada'); d.close(); alGuardar(); }
    catch (err) { mostrarErrores(e.target, err.detalle); toast(err.message, 'error'); }
  };
}
