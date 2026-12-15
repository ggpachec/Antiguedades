/**
 * Panel del encargado · Exhibición virtual educativa.
 * Rutas: #admin-exhibicion (piezas) · #admin-exhibicion-nueva · #admin-exhibicion-editar-<id>
 *        #admin-exhibicion-epocas · #admin-exhibicion-epoca-<id>
 * Los archivos (fotos, imagen del personaje, audios) se guardan al elegirlos en el almacenamiento
 * de medios; si se sale sin guardar, se borran los que quedaron sin usar.
 */
import * as api from '../servicios/api.js';
import * as EXH from '../dominio/exhibicion.js';
import { esc, $, $$, toast, dialogo, ilustracion } from '../ui/componentes.js';
import { svgPersonaje, urlPersonaje } from '../galeria/personajes.js';
import { narrar, detenerNarracion } from '../galeria/narrador.js';
import { guardarMedio, urlMedio, eliminarMedio, optimizarImagen, duracionAudio } from '../servicios/medios.js';

const L = EXH.LIMITES_EXH, A = EXH.ARCHIVOS_EXH;
const salaNombre = (id) => EXH.SALAS[id]?.nombre.es ?? id;
const chip = (estado) => { const e = EXH.ESTADOS_EXH[estado]; return `<span class="chip ${e.clase}" title="${esc(e.ayuda)}">${e.nombre}</span>`; };
const mensajeError = (err) => err.message + (err.detalle ? ' ' + Object.values(err.detalle).join(' · ') : '');

export async function vistaAdminExhibicion(c, ctx, ruta) {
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
      return `<tr><td><div class="celda-pieza">${await miniaturaPieza(p, e?.sala)}<div><strong>${esc(p.titulo.es)}</strong><small>${esc([p.pais, p.anio].filter(Boolean).join(' · ') || '—')}${p.ejemplo ? ' · ejemplo' : ''}</small></div></div></td>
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
  let fotos = [...p.fotos], audio = { ...p.audio };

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
        <div class="panel"><h3>Relación con el catálogo</h3>
          <label class="campo">Pieza similar en venta (opcional)<select name="piezaCatalogoId"><option value="">— Ninguna —</option>${catalogo.map(x => `<option value="${esc(x.id)}" ${p.piezaCatalogoId === x.id ? 'selected' : ''}>${esc(x.codigo)} · ${esc([x.denominacion || x.nombre, x.pais, x.anio].filter(Boolean).join(' · '))}</option>`).join('')}</select>
          <span class="ayuda">Muestra el botón «Ver piezas parecidas en el catálogo».</span><span class="error" data-error="piezaCatalogoId"></span></label></div>
        <div class="panel"><h3>Antes de publicar</h3><ul class="checklist" id="requisitos"></ul><ul class="checklist recomendado" id="recomendaciones"></ul><span class="error" data-error="estado"></span></div>
      </div></div>
      <div class="fila-botones" style="margin-top:18px"><a class="btn btn-sec" href="#admin-exhibicion">Volver</a>
        <button class="btn btn-sec" name="accion" value="BORRADOR">Guardar como borrador</button>
        <button class="btn btn-pri" name="accion" value="PUBLICADA">Guardar y publicar</button></div>
    </form>`;
    actualizarChecklist();
  }

  const leer = () => {
    const fd = new FormData($('#f-exh', c));
    return EXH.normalizarPiezaEducativa({ ...p, epocaId: fd.get('epocaId'), titulo: leerBilingue(fd, 'titulo'), pais: fd.get('pais'), anio: fd.get('anio'),
      denominacion: fd.get('denominacion'), material: fd.get('material'), descripcion: leerBilingue(fd, 'descripcion'), dato: leerBilingue(fd, 'dato'),
      credito: fd.get('credito'), permiso: fd.has('permiso'), piezaCatalogoId: fd.get('piezaCatalogoId') || null, fotos, audio });
  };
  function actualizarChecklist() {
    const n = leer();
    const li = (r) => `<li class="${r.ok ? 'ok' : ''}">${r.ok ? '✓' : '○'} ${esc(r.texto)}</li>`;
    $('#requisitos', c).innerHTML = EXH.requisitosPublicacion(n).map(li).join('');
    $('#recomendaciones', c).innerHTML = EXH.recomendaciones(n).map(li).join('');
  }
  const conservar = () => { p = { ...leer(), id: p.id, version: p.version, estado: p.estado }; };

  await pintar();
  c.oninput = (e) => {
    const k = e.target.name; if (!k) return;
    const cont = c.querySelector(`[data-contar="${k}"]`); if (cont) cont.textContent = `${e.target.value.length}/${e.target.maxLength}`;
    actualizarChecklist();
  };
  c.onchange = () => actualizarChecklist();
  c.onclick = async (e) => {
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
      <div class="fila-botones" style="margin-top:18px"><a class="btn btn-sec" href="#admin-exhibicion-epocas">Volver</a><button class="btn btn-pri">Guardar cambios</button><a class="btn btn-txt" href="#epoca-${esc(e.id)}">Ver en la exhibición</a></div>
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
