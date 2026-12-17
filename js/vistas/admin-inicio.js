/**
 * Panel del encargado · Página de inicio.
 * Diapositivas del banner principal (carrusel): listado, orden, activación,
 * eliminación y formulario con vista previa en vivo.
 * Rutas: #admin-inicio · #admin-inicio-nueva · #admin-inicio-editar-<id>
 */
import * as api from '../servicios/api.js';
import * as R from '../dominio/reglas.js';
import * as INI from '../dominio/inicio.js';
import { esc, $, $$, fecha, toast, dialogo, imagenPrincipal, comprimirImagen } from '../ui/componentes.js';
import { crearCarrusel } from '../ui/carrusel-inicio.js';
import { esModoReal } from '../config/entorno.js';

/**
 * Piezas publicadas para elegir. En modo real el catálogo es paginado: se
 * piden las más recientes (hasta 240) en lugar del inventario completo.
 */
async function piezasParaElegir() {
  if (!esModoReal()) return (await api.listarPiezasPublicas({ orden: 'recientes' })).items;
  const items = [];
  for (let pagina = 1; pagina <= 5; pagina += 1) {
    const r = await api.listarPiezasPublicas({ orden: 'recientes', pagina, porPagina: 48 });
    items.push(...r.items);
    if (pagina >= (r.totalPaginas ?? 1)) break;
  }
  return items;
}

const L = INI.LIMITES_DIAPOSITIVA;
const IMG = INI.IMAGEN_DIAPOSITIVA;
const nombreDestino = Object.fromEntries(INI.DESTINOS);

/** @param {{ nueva: boolean, id: string|null }} ruta */
export async function vistaPaginaInicio(c, ctx, ruta = {}) {
  if (ruta.nueva || ruta.id) return vistaEditor(c, ctx, ruta.id);
  await vistaListado(c);
}

const chipEstado = (estado) => { const e = INI.ESTADOS_DIAPOSITIVA[estado]; return `<span class="chip ${e.clase}" title="${esc(e.ayuda)}">${e.nombre}</span>`; };
const vigencia = (s) => `${s.inicio ? 'Desde el ' + fecha(s.inicio) : 'Desde su creación'} · ${s.fin ? 'hasta el ' + fecha(s.fin) : 'sin fecha de caducidad'}`;

/* ============================== LISTADO ============================== */
async function vistaListado(c) {
  // Modo real: cada diapositiva trae los datos mínimos de sus piezas (s.piezas); no se descarga el inventario.
  const [lista, inventario] = await Promise.all([api.listarDiapositivas(), esModoReal() ? [] : api.listarInventario()]);
  const pieza = (id) => inventario.find(p => p.id === id);
  const infoReal = (s, id) => s.piezas?.[id] ?? null;
  const lleno = lista.length >= INI.MAX_DIAPOSITIVAS;
  const visibles = lista.filter(s => s.estado === 'PUBLICADA').length;

  const miniatura = (s) => {
    if (s.recurso.tipo === 'pieza' && esModoReal()) { const i = infoReal(s, s.recurso.piezaId); return i?.imagen ? `<img class="mini" src="${esc(i.imagen)}" alt="">` : '<span class="mini mini-vacia">?</span>'; }
    if (s.recurso.tipo === 'pieza') { const p = pieza(s.recurso.piezaId); return p ? `<img class="mini" src="${esc(imagenPrincipal(p))}" alt="">` : '<span class="mini mini-vacia">?</span>'; }
    if (s.recurso.tipo === 'imagen') return `<img class="mini" src="${esc(s.recurso.src)}" alt="">`;
    return '<span class="mini mini-vacia">Aa</span>';
  };
  const recursoTxt = (s) => {
    if (s.recurso.tipo === 'pieza' && esModoReal()) {
      const i = infoReal(s, s.recurso.piezaId);
      if (!i?.existe) return '<span class="aviso-txt">La pieza ya no existe</span>';
      return `Pieza: ${esc(i.nombre)}${i.codigoInventario ? ' · ' + esc(i.codigoInventario) : ''}${i.publicada ? '' : ' <span class="aviso-txt">(ya no está publicada: se muestra sin imagen)</span>'}`;
    }
    if (s.recurso.tipo === 'pieza') {
      const p = pieza(s.recurso.piezaId);
      if (!p) return '<span class="aviso-txt">La pieza ya no existe</span>';
      return `Pieza: ${esc(R.tituloPieza(p))}${p.estado !== 'PUBLICADA' || !p.publicacion?.activo ? ' <span class="aviso-txt">(ya no está publicada: se muestra sin imagen)</span>' : ''}`;
    }
    return s.recurso.tipo === 'imagen' ? 'Imagen personalizada' : 'Sin recurso visual';
  };

  c.innerHTML = `<p class="eyebrow">Contenido público</p><h1>Página de inicio</h1>
    <p class="tenue">Configura el banner principal: hasta ${INI.MAX_DIAPOSITIVAS} diapositivas que se alternan cada ${INI.INTERVALO_CARRUSEL / 1000} segundos.
      Solo se muestran las activas dentro de su periodo de publicación. Si ninguna está vigente, se muestra el banner institucional.</p>
    <div class="fila-botones" style="margin-bottom:8px">
      ${lleno ? `<button class="btn btn-pri" disabled>Nueva diapositiva</button>` : `<a class="btn btn-pri" href="#admin-inicio-nueva">Nueva diapositiva</a>`}
      <a class="btn btn-sec" href="#inicio">Ver la página de inicio</a></div>
    <p class="tenue" style="font-size:13.5px">${lista.length} de ${INI.MAX_DIAPOSITIVAS} diapositivas · ${visibles} ${visibles === 1 ? 'visible' : 'visibles'} hoy${lleno ? ' · alcanzaste el máximo: elimina una para crear otra' : ''}</p>
    ${lista.length ? `<ol class="lista-diapos">${lista.map((s, i) => `<li class="fila-diapo${s.estado === 'PUBLICADA' ? '' : ' apagada'}">
        <span class="diapo-orden" aria-label="Posición ${i + 1}">${i + 1}</span>
        ${miniatura(s)}
        <div class="diapo-info"><strong>${esc(s.titulo.replace(/\n/g, ' '))}</strong>
          <small>${vigencia(s)}</small>
          <small>${recursoTxt(s)} · ${s.recurso.tipo === 'ninguno' ? '' : (s.animacion === 'giro' ? 'con rotación · ' : 'estática · ')}${s.botones.length ? s.botones.map(b => esc(b.texto)).join(', ') : 'sin botones'}</small></div>
        ${chipEstado(s.estado)}
        <div class="fila-botones diapo-acciones">
          <label class="interruptor"><input type="checkbox" data-activo="${esc(s.id)}" ${s.activo ? 'checked' : ''}> Activa</label>
          <button class="btn-icono" data-mover="-1" data-id="${esc(s.id)}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn-icono" data-mover="1" data-id="${esc(s.id)}" aria-label="Bajar" ${i === lista.length - 1 ? 'disabled' : ''}>↓</button>
          <a class="btn btn-sec btn-sm" href="#admin-inicio-editar-${esc(s.id)}">Editar</a>
          <button class="btn btn-peligro btn-sm" data-eliminar="${esc(s.id)}">Eliminar</button>
        </div></li>`).join('')}</ol>`
    : `<div class="vacio"><h3>No hay diapositivas</h3><p class="tenue">La página de inicio muestra el banner institucional.</p><a class="btn btn-pri" href="#admin-inicio-nueva">Crear la primera</a></div>`}
    <p class="tenue" style="font-size:12.5px;margin-top:16px">Estados: <strong>Publicada</strong> (visible hoy) · <strong>Programada</strong> (empieza más adelante) · <strong>Desactivada</strong> (apagada a mano) · <strong>Vencida</strong> (terminó su periodo; se conserva para reutilizarla).</p>`;

  const recargar = () => vistaListado(c);
  c.onchange = async (e) => {
    const id = e.target.dataset.activo; if (!id) return;
    try { await api.cambiarEstadoDiapositiva(id, e.target.checked); toast(e.target.checked ? 'Diapositiva activada' : 'Diapositiva desactivada'); }
    catch (err) { toast(mensajeError(err), 'error'); }
    recargar();
  };
  c.onclick = async (e) => {
    const mover = e.target.closest('[data-mover]');
    if (mover) {
      const ids = lista.map(s => s.id), i = ids.indexOf(mover.dataset.id), j = i + Number(mover.dataset.mover);
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      try { await api.ordenarDiapositivas(ids); toast('Orden actualizado'); } catch (err) { toast(mensajeError(err), 'error'); }
      return recargar();
    }
    const del = e.target.closest('[data-eliminar]');
    if (del) {
      const s = lista.find(x => x.id === del.dataset.eliminar);
      const d = dialogo('Eliminar diapositiva', `<p>¿Eliminar la diapositiva <strong>«${esc(s.titulo.replace(/\n/g, ' '))}»</strong>? Se borra su configuración y no se puede deshacer.</p>
        <p class="tenue" style="font-size:13.5px">Si solo quieres dejar de mostrarla, desactívala.</p>
        <div class="fila-botones"><button class="btn btn-peligro" id="si">Eliminar</button><button class="btn btn-sec" data-cerrar>Cancelar</button></div>`);
      $('#si', d).onclick = async () => {
        try { await api.eliminarDiapositiva(s.id); toast('Diapositiva eliminada'); } catch (err) { toast(mensajeError(err), 'error'); }
        d.close(); recargar();
      };
    }
  };
}

const mensajeError = (err) => err.message + (err.detalle ? ' ' + Object.values(err.detalle).join(' · ') : '');

/* ============================== EDITOR ============================== */
async function vistaEditor(c, ctx, id) {
  const [lista, piezas] = await Promise.all([api.listarDiapositivas(), piezasParaElegir()]);
  const nueva = !id;
  let s;
  if (nueva) {
    if (lista.length >= INI.MAX_DIAPOSITIVAS) {
      c.innerHTML = `<div class="vacio"><h2>Ya hay ${INI.MAX_DIAPOSITIVAS} diapositivas</h2><p class="tenue">Elimina una para crear otra, o edita una existente.</p><a class="btn btn-pri" href="#admin-inicio">Volver</a></div>`;
      return;
    }
    s = { intro: '', titulo: '', mensaje: '', recurso: { tipo: 'pieza', piezaId: '' }, animacion: 'giro', botones: [], inicio: INI.hoyLocal(), fin: null, activo: true };
  } else {
    s = lista.find(x => x.id === id);
    if (!s) { c.innerHTML = `<div class="vacio"><h2>La diapositiva no existe</h2><a class="btn btn-pri" href="#admin-inicio">Volver</a></div>`; return; }
  }
  let imagenSrc = s.recurso.tipo === 'imagen' ? s.recurso.src : '';
  const tituloPieza = (p) => `${R.tituloPieza(p)}${p.codigo ? ' · ' + p.codigo : ''}`;
  const opcionesPieza = (sel, filtro = '') => {
    const k = R.normalizar(filtro);
    const l = piezas.filter(p => !k || p.id === sel || R.normalizar(tituloPieza(p) + ' ' + p.pais + ' ' + p.anio).includes(k));
    const falta = sel && !piezas.some(p => p.id === sel);
    return `<option value="">— Selecciona una pieza publicada —</option>${falta ? `<option value="${esc(sel)}" selected>(${esc(sel)} · ya no está publicada)</option>` : ''}`
      + l.map(p => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(tituloPieza(p))}</option>`).join('');
  };
  const opcionesDestino = (sel) => INI.DESTINOS.map(([k, t]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const filaBoton = (i) => {
    const b = s.botones[i], on = !!b;
    const sugerido = [['Explorar catálogo', 'catalogo'], ['Entrar a la exhibición', 'sala']][i];
    const dest = b?.destino?.tipo ?? sugerido[1];
    return `<fieldset class="fila-boton" data-fila="${i}">
      <legend><label class="interruptor"><input type="checkbox" name="b${i}-mostrar" ${on ? 'checked' : ''}> Mostrar botón ${i + 1}</label> <span class="tenue" style="font-size:12.5px">${i === 0 ? 'estilo dorado' : 'estilo verde'}</span></legend>
      <div class="form-rejilla campos-boton" ${on ? '' : 'hidden'}>
        <label class="campo">Texto<input name="b${i}-texto" maxlength="${L.textoBoton}" value="${esc(b?.texto ?? sugerido[0])}"></label>
        <label class="campo">Destino<select name="b${i}-destino">${opcionesDestino(dest)}</select></label>
        <label class="campo" data-pieza-boton ${dest === 'pieza' ? '' : 'hidden'}>Pieza<select name="b${i}-pieza">${opcionesPieza(b?.destino?.piezaId ?? '')}</select></label>
        <span class="error ancho" data-error="fila${i}"></span>
      </div></fieldset>`;
  };

  c.innerHTML = `<nav class="migas" style="margin-top:0"><a href="#admin-inicio">Página de inicio</a> / ${nueva ? 'Nueva diapositiva' : 'Editar diapositiva'}</nav>
    <div class="seccion-cab" style="margin-bottom:14px"><h1 style="margin:0">${nueva ? 'Nueva diapositiva' : 'Editar diapositiva'}</h1>${nueva ? '' : chipEstado(s.estado)}</div>
    <div class="editor-diapo">
    <form id="f-diapo" class="lista" novalidate>
      <div class="panel"><h3>Contenido</h3><div class="lista">
        <label class="campo">Texto introductorio (opcional)<input name="intro" maxlength="${L.intro}" value="${esc(s.intro)}" placeholder="Ej.: Patrimonio que se descubre"></label>
        <label class="campo">Título principal *<textarea name="titulo" maxlength="${L.titulo}" rows="2" style="min-height:70px">${esc(s.titulo)}</textarea>
          <span class="ayuda">Usa Enter para partir el título en líneas (máx. ${L.lineasTitulo}).</span><span class="error" data-error="titulo"></span></label>
        <label class="campo">Mensaje o descripción<textarea name="mensaje" maxlength="${L.mensaje}" rows="3">${esc(s.mensaje)}</textarea></label>
      </div></div>

      <div class="panel"><h3>Recurso visual</h3>
        <div class="opciones-radio" role="radiogroup" aria-label="Tipo de recurso">
          ${[['pieza', 'Pieza del catálogo'], ['imagen', 'Imagen personalizada'], ['ninguno', 'Sin recurso visual']].map(([v, t]) => `<label><input type="radio" name="recursoTipo" value="${v}" ${s.recurso.tipo === v ? 'checked' : ''}> ${t}</label>`).join('')}
        </div>
        <div data-panel-recurso="pieza" class="lista" ${s.recurso.tipo === 'pieza' ? '' : 'hidden'}>
          <label class="campo">Buscar pieza<input type="search" id="filtro-pieza" placeholder="Nombre, país, año o código" autocomplete="off"></label>
          <label class="campo">Pieza publicada<select name="piezaId" id="sel-pieza">${opcionesPieza(s.recurso.piezaId ?? '')}</select>
            <span class="ayuda">Usa las fotos de la pieza y su visor 3D. Solo aparecen piezas publicadas.</span></label>
        </div>
        <div data-panel-recurso="imagen" class="lista" ${s.recurso.tipo === 'imagen' ? '' : 'hidden'}>
          <div class="carga-imagen"><div class="carga-imagen-vista" id="vista-imagen">${imagenSrc ? `<img src="${esc(imagenSrc)}" alt="">` : '<span class="tenue">Sin imagen</span>'}</div>
            <div><button type="button" class="btn btn-sec btn-sm" id="elegir-imagen">${imagenSrc ? 'Cambiar imagen' : 'Elegir imagen'}</button>
              <p class="tenue" style="font-size:12.5px;margin:8px 0 0">JPG, PNG o WebP · hasta 8 MB. Se optimiza a ${IMG.ladoMax} px como máximo, sin recortar ni deformar.</p></div></div>
          <input type="file" id="archivo-imagen" accept="${IMG.tipos.join(',')}" hidden>
          <label class="campo">Texto alternativo (accesibilidad)<input name="alt" maxlength="${L.alt}" value="${esc(s.recurso.alt ?? '')}" placeholder="Describe brevemente la imagen"></label>
        </div>
        <span class="error" data-error="recurso"></span>
        <div data-animacion ${s.recurso.tipo === 'ninguno' ? 'hidden' : ''}><p style="font-weight:700;font-size:13px;margin:14px 0 6px">Animación</p>
          <div class="opciones-radio">
            <label><input type="radio" name="animacion" value="giro" ${s.animacion !== 'estatica' ? 'checked' : ''}> Con rotación</label>
            <label><input type="radio" name="animacion" value="estatica" ${s.animacion === 'estatica' ? 'checked' : ''}> Estática</label></div>
          <p class="tenue" style="font-size:12.5px;margin:6px 0 0">Pieza: gira en el visor 3D con sus fotos de anverso y reverso. Imagen: balanceo suave, sin inventar un reverso. Si el visitante prefiere menos movimiento, se muestra quieta.</p></div>
      </div>

      <div class="panel"><h3>Botones (opcionales)</h3><p class="tenue" style="font-size:13px">Hasta ${INI.MAX_BOTONES}. Puedes publicar la diapositiva sin botones.</p>
        <div class="lista">${[0, 1].map(filaBoton).join('')}</div></div>

      <div class="panel"><h3>Publicación</h3>
        <label class="interruptor" style="margin-bottom:12px"><input type="checkbox" name="activo" ${s.activo ? 'checked' : ''}> Diapositiva activa</label>
        <div class="form-rejilla" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <label class="campo">Fecha de inicio<input type="date" name="inicio" value="${esc(s.inicio ?? '')}"><span class="ayuda">Vacía: se publica de inmediato.</span><span class="error" data-error="inicio"></span></label>
          <label class="campo">Fecha de finalización<input type="date" name="fin" value="${esc(s.fin ?? '')}" ${s.fin ? '' : 'disabled'}>
            <span class="error" data-error="fin"></span></label>
        </div>
        <label class="interruptor" style="margin-top:10px"><input type="checkbox" name="sinFin" ${s.fin ? '' : 'checked'}> Sin fecha de caducidad</label>
        <p class="tenue" style="font-size:13px;margin:12px 0 0" id="estado-previsto"></p>
      </div>

      <p class="nota" id="nota-error" hidden></p>
      <div class="fila-botones"><button class="btn btn-pri" id="guardar">${nueva ? 'Crear diapositiva' : 'Guardar cambios'}</button><a class="btn btn-sec" href="#admin-inicio">Cancelar</a>
        ${nueva ? '' : '<button type="button" class="btn btn-peligro" id="eliminar" style="margin-left:auto">Eliminar</button>'}</div>
    </form>
    <aside class="editor-vista-previa"><p class="eyebrow">Vista previa</p><p class="tenue" style="font-size:12.5px;margin-top:-4px">Así se verá en la página de inicio. Aún no se ha guardado.</p>
      <section class="vista-previa-inicio" id="vista-previa"></section></aside>
    </div>`;

  const form = $('#f-diapo', c);
  const archivo = $('#archivo-imagen', c);

  /** Lee el formulario. `filas` = índice de fila en pantalla de cada botón visible (para ubicar errores). */
  function leer() {
    const fd = new FormData(form);
    const tipo = fd.get('recursoTipo');
    const recurso = tipo === 'pieza' ? { tipo, piezaId: fd.get('piezaId') ?? '' }
      : tipo === 'imagen' ? { tipo, src: imagenSrc, alt: fd.get('alt') ?? '' } : { tipo: 'ninguno' };
    const filas = [0, 1].filter(i => fd.has(`b${i}-mostrar`));
    const botones = filas.map(i => ({ texto: fd.get(`b${i}-texto`), destino: { tipo: fd.get(`b${i}-destino`), piezaId: fd.get(`b${i}-pieza`) ?? '' } }));
    return {
      datos: { intro: fd.get('intro'), titulo: fd.get('titulo'), mensaje: fd.get('mensaje'), recurso, animacion: fd.get('animacion') ?? 'giro', botones,
        inicio: fd.get('inicio') || null, fin: fd.has('sinFin') ? null : (fd.get('fin') || null), activo: fd.has('activo') },
      filas,
    };
  }

  function mostrarErrores(errores, filas) {
    $$('[data-error]', c).forEach(el => { el.textContent = ''; });
    for (const [k, msg] of Object.entries(errores)) {
      const m = k.match(/^boton(\d)$/);
      const clave = m ? `fila${filas[+m[1]] ?? m[1]}` : k;
      const el = $(`[data-error="${clave}"]`, c);
      if (el) el.textContent = msg;
    }
  }

  /* ---------- Vista previa (mismo componente que la página pública) ---------- */
  let carrusel = null, espera = 0;
  function actualizarPrevia() {
    clearTimeout(espera); espera = 0;
    const s2 = INI.normalizarDiapositiva(leer().datos);
    const pieza = s2.recurso.tipo === 'pieza' ? piezas.find(p => p.id === s2.recurso.piezaId) ?? null : null;
    const prev = { ...s2, titulo: s2.titulo || 'Título de la diapositiva', pieza,
      recurso: s2.recurso.tipo === 'pieza' && !pieza ? { tipo: 'ninguno' } : s2.recurso,
      botones: s2.botones.filter(b => b.texto && INI.hrefDestino(b.destino)) };
    carrusel?.destruir();
    carrusel = crearCarrusel($('#vista-previa', c), [prev], { autoplay: false });
    // En la vista previa los botones no navegan (se perderían los cambios sin guardar)
    $$('#vista-previa a', c).forEach(a => { a.removeAttribute('href'); a.setAttribute('role', 'presentation'); a.title = `Destino: ${a.textContent}`; });
    const e = INI.ESTADOS_DIAPOSITIVA[INI.estadoDiapositiva(s2)];
    $('#estado-previsto', c).innerHTML = `Al guardar quedará: <span class="chip ${e.clase}">${e.nombre}</span> <span>${esc(e.ayuda)}</span>`;
  }
  const programarPrevia = () => { clearTimeout(espera); espera = setTimeout(actualizarPrevia, 350); };

  /* ---------- Eventos ---------- */
  form.addEventListener('input', (e) => {
    if (e.target.id === 'filtro-pieza') {
      const sel = $('#sel-pieza', c);
      sel.innerHTML = opcionesPieza(sel.value, e.target.value);
      return;
    }
    programarPrevia();
  });
  form.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.name === 'recursoTipo') {
      $$('[data-panel-recurso]', c).forEach(p => { p.hidden = p.dataset.panelRecurso !== t.value; });
      $('[data-animacion]', c).hidden = t.value === 'ninguno';
    }
    if (t.name?.endsWith('-mostrar')) t.closest('.fila-boton').querySelector('.campos-boton').hidden = !t.checked;
    if (t.name?.endsWith('-destino')) t.closest('.fila-boton').querySelector('[data-pieza-boton]').hidden = t.value !== 'pieza';
    if (t.name === 'sinFin') { const fin = form.elements.fin; fin.disabled = t.checked; if (!t.checked && !fin.value) fin.focus(); }
    if (t.id === 'archivo-imagen') return cargarImagen(t.files[0]);
    actualizarPrevia();
  });
  $('#elegir-imagen', c).onclick = () => { archivo.value = ''; archivo.click(); };

  async function cargarImagen(f) {
    if (!f) return;
    const error = (m) => { mostrarErrores({ recurso: m }, []); toast(m, 'error'); };
    if (!IMG.tipos.includes(f.type)) return error('Formato no permitido: usa JPG, PNG o WebP.');
    if (f.size > IMG.bytesArchivo) return error('La imagen supera 8 MB.');
    const formato = f.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';   // WebP conserva la transparencia
    let src;
    try {
      src = await comprimirImagen(f, IMG.ladoMax, 0.85, formato);
      if (src.length > IMG.caracteresMax) src = await comprimirImagen(f, 1200, 0.72, formato);
    } catch { return error('No se pudo leer la imagen. Prueba con otro archivo.'); }
    if (src.length > IMG.caracteresMax) return error('La imagen es demasiado pesada incluso optimizada. Usa una más liviana.');
    imagenSrc = src;
    $('#vista-imagen', c).innerHTML = `<img src="${esc(src)}" alt="">`;
    $('#elegir-imagen', c).textContent = 'Cambiar imagen';
    mostrarErrores({}, []);
    actualizarPrevia();
  }

  $('#eliminar', c)?.addEventListener('click', () => {
    const d = dialogo('Eliminar diapositiva', `<p>¿Eliminar esta diapositiva? Se borra su configuración y no se puede deshacer.</p><div class="fila-botones"><button class="btn btn-peligro" id="si">Eliminar</button><button class="btn btn-sec" data-cerrar>Cancelar</button></div>`);
    $('#si', d).onclick = async () => {
      try { await api.eliminarDiapositiva(id); d.close(); toast('Diapositiva eliminada'); location.hash = 'admin-inicio'; }
      catch (err) { d.close(); toast(mensajeError(err), 'error'); }
    };
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { datos, filas } = leer();
    const nota = $('#nota-error', c);
    nota.hidden = true;
    const errores = INI.validarDiapositiva(INI.normalizarDiapositiva(datos));
    mostrarErrores(errores, filas);
    if (Object.keys(errores).length) {
      toast('Revisa los campos marcados', 'error');
      c.querySelector('[data-error]:not(:empty)')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    const boton = $('#guardar', c);
    boton.disabled = true;
    try {
      if (nueva) await api.crearDiapositiva(datos); else await api.actualizarDiapositiva(id, datos);
      toast(nueva ? 'Diapositiva creada' : 'Cambios guardados');
      location.hash = 'admin-inicio';
    } catch (err) {
      boton.disabled = false;
      if (err.detalle) mostrarErrores(err.detalle, filas);
      nota.textContent = err.message; nota.hidden = false;
      toast(err.message, 'error');
    }
  });

  actualizarPrevia();
  return () => { clearTimeout(espera); carrusel?.destruir(); };
}
