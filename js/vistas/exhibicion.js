/**
 * Exhibición virtual educativa (público).
 *  #sala, #sala-<zona>  Sala 3D: en cada pared, los personajes guía de cada época sobre un pedestal.
 *  #epoca-<id>          Página de la época: el personaje da la bienvenida (texto + voz) y presenta sus piezas.
 *                       Cada pieza se abre en una ficha educativa con visor 3D, descripción y narración ES/EN.
 * Las piezas son educativas: no tienen precio ni se venden.
 */
import * as api from '../servicios/api.js';
import * as EXH from '../dominio/exhibicion.js';
import { esc, $, $$, dialogo, toast, ilustracion } from '../ui/componentes.js';
import { crearSala, PUNTOS, htmlFigura } from '../galeria/sala3d.js';
import { crearVisor } from '../galeria/visor-pieza.js';
import { svgPersonaje, urlPersonaje } from '../galeria/personajes.js';
import { narrar, detenerNarracion } from '../galeria/narrador.js';
import { urlMedio } from '../servicios/medios.js';

/* ---------------------------- Idioma ---------------------------- */
let idioma = (() => { try { return sessionStorage.getItem('decoleccion.idioma') === 'en' ? 'en' : 'es'; } catch { return 'es'; } })();
function fijarIdioma(l) { idioma = l === 'en' ? 'en' : 'es'; try { sessionStorage.setItem('decoleccion.idioma', idioma); } catch {} }

const T = {
  es: {
    exhibicion: 'Exhibición virtual', titulo: 'Elige un personaje y descubre su época', ayudaEntrada: 'Monedas a la izquierda · Billetes al fondo · Medallas a la derecha',
    ayudaPared: 'Toca un personaje para entrar a su época', salir: 'Salir al catálogo', lista: 'Ver como lista', sala3d: 'Volver a la sala 3D',
    ayudaSala: 'Arrastra para mirar · toca los círculos del piso para avanzar · teclas 1-3 y Esc', puntos: { entrada: '← Sala principal', monedas: 'Monedas', billetes: 'Billetes', medallas: 'Medallas' },
    escuchar: 'Escuchar', detener: 'Detener', recorrido: 'Recorrido guiado', detenerRecorrido: 'Detener recorrido', piezas: (n) => `${n} ${n === 1 ? 'pieza' : 'piezas'}`,
    vacio: 'Pronto habrá piezas en esta sección.', volverSala: 'Volver a la sala', sabias: '¿Sabías que…?', credito: 'Imagen', educativa: 'Pieza con fines educativos · no está a la venta',
    similar: 'Ver piezas parecidas en el catálogo', anterior: 'Anterior', siguiente: 'Siguiente', grabada: 'Narración grabada', generada: 'Voz del navegador',
    sinTraduccion: '', nota: 'Contenido con fines educativos. Algunas piezas pertenecen a otras colecciones; el crédito de cada imagen aparece en su ficha.',
    noEncontrada: 'Esta sección no está disponible.', sinVoz: 'Este navegador no puede leer el texto en voz alta.', giro: 'Arrastra la pieza para girarla',
    visor: {},
  },
  en: {
    exhibicion: 'Virtual exhibition', titulo: 'Choose a character and discover their era', ayudaEntrada: 'Coins on the left · Banknotes at the back · Medals on the right',
    ayudaPared: 'Tap a character to enter their era', salir: 'Back to the catalog', lista: 'View as a list', sala3d: 'Back to the 3D room',
    ayudaSala: 'Drag to look around · tap the floor circles to move · keys 1-3 and Esc', puntos: { entrada: '← Main hall', monedas: 'Coins', billetes: 'Banknotes', medallas: 'Medals' },
    escuchar: 'Listen', detener: 'Stop', recorrido: 'Guided tour', detenerRecorrido: 'Stop tour', piezas: (n) => `${n} ${n === 1 ? 'piece' : 'pieces'}`,
    vacio: 'Pieces will be added to this section soon.', volverSala: 'Back to the room', sabias: 'Did you know?', credito: 'Image', educativa: 'Educational piece · not for sale',
    similar: 'See similar pieces in the catalog', anterior: 'Previous', siguiente: 'Next', grabada: 'Recorded narration', generada: 'Browser voice',
    sinTraduccion: 'English version coming soon — showing the Spanish text.', nota: 'Educational content. Some pieces belong to other collections; each image credit is shown on its page.',
    noEncontrada: 'This section is not available.', sinVoz: 'This browser cannot read the text aloud.', giro: 'Drag the piece to rotate it',
    visor: { anverso: 'Front', reverso: 'Back', ayuda: 'Drag to rotate · scroll or +/− to zoom', ilustrativa: 'illustrative image', escena: '3D piece. Drag or use the arrow keys to rotate it.', alejar: 'Zoom out', acercar: 'Zoom in', restablecer: 'Reset view' },
  },
};
const t = () => T[idioma];
const tx = (v) => EXH.enIdioma(v, idioma).texto;

function selectorIdioma() {
  return `<div class="idioma" role="group" aria-label="Idioma / Language">${[['es', 'Español'], ['en', 'English']].map(([k, n]) =>
    `<button data-idioma="${k}" aria-pressed="${idioma === k}" lang="${k}">${n}</button>`).join('')}</div>`;
}

/* ---------------------------- Recursos ---------------------------- */
async function imagenGuia(e) {
  if (e.personaje.imagen) return (await urlMedio(e.personaje.imagen)) ?? urlPersonaje(e.personajeBase);
  return urlPersonaje(e.personajeBase);
}
/** Figura del guía: SVG en línea (con ojos y boca animables) o la imagen subida por el encargado. */
async function htmlGuia(e, clase = '') {
  if (!e.personaje.imagen) return `<div class="guia ${clase}" aria-hidden="true">${svgPersonaje(e.personajeBase)}</div>`;
  return `<div class="guia guia-img ${clase}" aria-hidden="true"><img src="${esc(await imagenGuia(e))}" alt=""></div>`;
}
const datosIlustracion = (p, sala) => ({ tipo: EXH.SALAS[sala]?.tipo ?? 'moneda', pais: p.pais, denominacion: p.denominacion || p.titulo.es, anio: p.anio, material: p.material, nombre: p.titulo.es });
async function fotosDe(p, sala) {
  return Promise.all(p.fotos.map(async f => ({ cara: f.cara, src: f.src === 'ilustracion' ? ilustracion(datosIlustracion(p, sala), f.cara === 'reverso' ? 'reverso' : 'anverso') : await urlMedio(f.src) })));
}
const aspecto = (src) => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth / i.naturalHeight || 1); i.onerror = () => r(1); i.src = src; });
async function formaVisor(p, sala, fotos) {
  if (sala === 'billetes') return 'plano';
  if (!fotos.length || p.fotos[0].src === 'ilustracion') return 'disco';
  const a = await aspecto(fotos[0].src);
  return Math.abs(a - 1) < 0.08 ? 'disco' : 'capsula';
}

/** Qué se reproduce: audio subido del idioma, o voz generada a partir del texto. */
function fuenteNarracion(audio, textoBilingue, textoNarrado) {
  const conIngles = !!textoBilingue?.en;
  if (idioma === 'en' && conIngles) return { audio: audio?.en ?? null, texto: textoNarrado ?? textoBilingue.en, idioma: 'en' };
  return { audio: audio?.es ?? null, texto: textoNarrado ?? textoBilingue?.es ?? '', idioma: 'es' };
}

/** Narra y espera el final. alEstado recibe 'hablando' | 'fin' | 'error'. */
function narrarYEsperar(fuente, alEstado) {
  return new Promise((res) => {
    narrar({ ...fuente, alCambiar: (st, info) => { alEstado?.(st, info); if (st === 'fin' || st === 'error') res(st); } })
      .then(f => { if (f === 'sin-voz') { toast(t().sinVoz, 'error'); res('error'); } });
  });
}

/* ============================== SALA 3D ============================== */
export async function vistaExhibicion(c, ctx, zonaInicial) {
  const salas = await api.obtenerExhibicion();
  const figuras = {};
  for (const s of salas) figuras[s.id] = await Promise.all(s.epocas.map(async e => ({
    id: e.id, img: await imagenGuia(e), etiqueta: tx(e.nombre), detalle: tx(e.periodo),
    alt: `${tx(e.personaje.nombre)} · ${tx(e.nombre)} (${tx(e.periodo)})`,
  })));

  c.innerHTML = `<section class="sala sala-exhibicion" aria-label="${esc(t().exhibicion)}" lang="${idioma}">
    <div id="escena" style="position:absolute;inset:0"></div>
    <div class="sala-cab"><div><p class="eyebrow">${esc(t().exhibicion)} · De Colección</p><h1 id="sala-titulo">${esc(t().titulo)}</h1><p id="sala-sub">${esc(t().ayudaEntrada)}</p></div>
      <div class="fila-botones" style="justify-content:flex-end">${selectorIdioma()}<button class="btn btn-sec btn-sm" id="ver-lista">${esc(t().lista)}</button><a class="btn btn-oro btn-sm" href="#catalogo">${esc(t().salir)}</a></div></div>
    <p class="sala-ayuda">${esc(t().ayudaSala)}</p>
    <nav class="sala-barra" aria-label="Puntos del recorrido">${Object.keys(PUNTOS).map(id => `<button data-punto="${id}">${esc(t().puntos[id])}</button>`).join('')}</nav>
    <div class="exh-lista" id="exh-lista" hidden></div>
  </section>`;

  const sala = crearSala($('#escena', c), {
    cargarZona: async (z) => figuras[z] ?? [],
    renderObjeto: htmlFigura,
    distribuir: true,
    inicio: zonaInicial && PUNTOS[zonaInicial] ? zonaInicial : 'entrada',
    onPunto: (id) => {
      $$('.sala-barra button', c).forEach(b => b.setAttribute('aria-current', String(b.dataset.punto === id)));
      const s = salas.find(x => x.id === id);
      $('#sala-titulo', c).textContent = s ? tx(s.nombre) : t().titulo;
      $('#sala-sub', c).textContent = s ? t().ayudaPared : t().ayudaEntrada;
    },
    onSeleccionar: (item) => { location.hash = 'epoca-' + item.id; },
  });

  // Vista alternativa en 2D: accesible y cómoda en teléfonos
  const lista = $('#exh-lista', c);
  lista.innerHTML = `<div class="exh-lista-cab"><h2>${esc(t().exhibicion)}</h2><div class="fila-botones">${selectorIdioma()}<button class="btn btn-sec btn-sm" id="cerrar-lista">${esc(t().sala3d)}</button></div></div>
    ${(await Promise.all(salas.map(async s => `<section><h3>${esc(tx(s.nombre))}</h3><div class="exh-tarjetas">${(await Promise.all(s.epocas.map(async e =>
      `<a class="exh-tarjeta-epoca" href="#epoca-${esc(e.id)}">${await htmlGuia(e, 'guia-mini')}<span><strong>${esc(tx(e.nombre))}</strong><small>${esc(tx(e.periodo))} · ${esc(t().piezas(e.totalPiezas))}</small><small>${esc(tx(e.personaje.nombre))}</small></span></a>`))).join('')}</div></section>`))).join('')}`;
  const abrirLista = (v) => { lista.hidden = !v; if (v) $('#cerrar-lista', c).focus(); };
  $('#ver-lista', c).onclick = () => abrirLista(true);
  $('#cerrar-lista', c).onclick = () => abrirLista(false);
  if (matchMedia('(max-width: 600px)').matches) abrirLista(true);

  c.querySelector('.sala-barra').onclick = (e) => { const b = e.target.closest('[data-punto]'); if (b) sala.irA(b.dataset.punto); };
  c.querySelectorAll('.idioma').forEach(g => g.onclick = (e) => { const b = e.target.closest('[data-idioma]'); if (b && b.dataset.idioma !== idioma) { fijarIdioma(b.dataset.idioma); ctx.recargar(); } });
  await sala.listo;
  if (lista.hidden) c.querySelector('.sala-vista').focus({ preventScroll: true });
  return () => { sala.destruir(); detenerNarracion(); };
}

/* ============================== ÉPOCA ============================== */
export async function vistaEpoca(c, ctx, id) {
  const r = await api.obtenerEpocaExhibicion(id);
  if (!r) { c.innerHTML = `<div class="envoltura seccion"><div class="vacio"><h2>${esc(t().noEncontrada)}</h2><a class="btn btn-pri" href="#sala">${esc(t().volverSala)}</a></div></div>`; return; }
  const { epoca: e, piezas, hermanas } = r;
  const sala = EXH.SALAS[e.sala];
  const fotos = await Promise.all(piezas.map(p => fotosDe(p, e.sala)));
  const iHermana = hermanas.findIndex(h => h.id === e.id);
  const prev = hermanas[iHermana - 1], next = hermanas[iHermana + 1];
  const sinIngles = idioma === 'en' && !e.personaje.bienvenida.en;

  c.innerHTML = `<div class="exh-epoca" lang="${idioma}">
    <section class="epoca-hero"><div class="envoltura epoca-hero-in">
      <div class="epoca-guia">${await htmlGuia(e, 'guia-grande')}</div>
      <div class="epoca-texto">
        <nav class="migas migas-claras"><a href="#sala">${esc(t().exhibicion)}</a> / <a href="#sala-${esc(e.sala)}">${esc(tx(sala.nombre))}</a></nav>
        <p class="eyebrow">${esc(tx(sala.nombre))} · ${esc(tx(e.periodo))}</p>
        <h1>${esc(tx(e.nombre))}</h1>
        <div class="bocadillo"><p class="bocadillo-quien">${esc(tx(e.personaje.nombre))}</p><p id="bienvenida">${esc(tx(e.personaje.bienvenida))}</p>
          ${sinIngles ? `<p class="nota-idioma">${esc(t().sinTraduccion)}</p>` : ''}</div>
        <div class="fila-botones">
          <button class="btn btn-oro" id="escuchar"><span aria-hidden="true">▶</span> ${esc(t().escuchar)}</button>
          ${piezas.length ? `<button class="btn btn-sec" id="recorrido">${esc(t().recorrido)}</button>` : ''}
          ${selectorIdioma()}
        </div>
        <p class="epoca-fuente" id="fuente-bienvenida">${esc(e.personaje.audio?.[EXH.enIdioma(e.personaje.bienvenida, idioma).idioma] ? t().grabada : t().generada)}</p>
      </div></div></section>
    <section class="envoltura seccion">
      <div class="seccion-cab"><h2 style="margin:0">${esc(t().piezas(piezas.length))}</h2>
        <div class="fila-botones">${prev ? `<a class="btn btn-sec btn-sm" href="#epoca-${esc(prev.id)}">← ${esc(tx(prev.nombre))}</a>` : ''}${next ? `<a class="btn btn-sec btn-sm" href="#epoca-${esc(next.id)}">${esc(tx(next.nombre))} →</a>` : ''}</div></div>
      ${piezas.length ? `<div class="rejilla exh-piezas">${piezas.map((p, i) => `<button class="tarjeta exh-pieza" data-abrir="${i}">
          <span class="tarjeta-img"><img src="${esc(fotos[i].find(f => f.cara === 'anverso')?.src ?? fotos[i][0]?.src ?? '')}" alt="" loading="lazy"></span>
          <span class="tarjeta-cuerpo"><span class="eyebrow">${esc([p.pais, p.anio].filter(Boolean).join(' · '))}</span><span class="exh-pieza-titulo">${esc(tx(p.titulo))}</span>
          <span class="exh-escuchar" aria-hidden="true">▶ ${esc(t().escuchar)}</span></span></button>`).join('')}</div>`
      : `<div class="vacio"><p class="tenue">${esc(t().vacio)}</p></div>`}
      <p class="tenue exh-nota">${esc(t().nota)}</p>
    </section></div>`;

  const guiaHero = $('.epoca-guia .guia', c);
  const estadoHabla = (el) => (st) => el?.classList.toggle('hablando', st === 'hablando');
  let recorridoActivo = null, dialogoAbierto = null;

  const btnEsc = $('#escuchar', c);
  const marcarBoton = (hablando) => { btnEsc.innerHTML = hablando ? `<span aria-hidden="true">■</span> ${esc(t().detener)}` : `<span aria-hidden="true">▶</span> ${esc(t().escuchar)}`; btnEsc.dataset.hablando = hablando ? '1' : ''; };
  const bienvenida = () => fuenteNarracion(e.personaje.audio, e.personaje.bienvenida);
  btnEsc.onclick = () => {
    if (btnEsc.dataset.hablando) { detenerNarracion(); return; }
    narrarYEsperar(bienvenida(), (st) => { estadoHabla(guiaHero)(st); marcarBoton(st === 'hablando'); });
  };

  /* ---------- ficha educativa (diálogo) ---------- */
  let visor = null;
  async function abrirPieza(i, { auto = false } = {}) {
    const p = piezas[i], f = fotos[i];
    if (!dialogoAbierto) {
      dialogoAbierto = dialogo(tx(e.nombre), '<div id="exh-ficha"></div>', { ancho: 1080, clase: 'dialogo-exh' });
      dialogoAbierto.addEventListener('close', () => { visor?.destruir(); visor = null; dialogoAbierto = null; detenerNarracion(); if (recorridoActivo) recorridoActivo.cancelado = true; });
    }
    const d = dialogoAbierto;
    visor?.destruir();
    const desc = EXH.enIdioma(p.descripcion, idioma), dato = EXH.enIdioma(p.dato, idioma);
    const fuente = fuenteNarracion(p.audio, p.descripcion, EXH.guionPieza(p, idioma).texto);
    $('#exh-ficha', d).innerHTML = `<div class="exh-ficha" lang="${idioma}">
      <div class="exh-ficha-visor"><div id="exh-visor"></div></div>
      <div class="exh-ficha-info">
        <p class="eyebrow">${esc(tx(sala.nombre))} · ${esc(tx(e.periodo))} · ${i + 1}/${piezas.length}</p>
        <h2>${esc(tx(p.titulo))}</h2>
        <p class="tenue">${esc([p.denominacion, p.pais, p.anio, p.material].filter(Boolean).join(' · '))}</p>
        <div class="exh-narrador">${await htmlGuia(e, 'guia-mini')}<div><button class="btn btn-pri btn-sm" id="pz-escuchar"><span aria-hidden="true">▶</span> ${esc(t().escuchar)}</button>
          <small>${esc(fuente.audio ? t().grabada : t().generada)}</small></div></div>
        ${desc.respaldo ? `<p class="nota-idioma">${esc(t().sinTraduccion)}</p>` : ''}
        <p class="exh-desc" ${desc.idioma !== idioma ? `lang="${desc.idioma}"` : ''}>${esc(desc.texto)}</p>
        ${dato.texto ? `<div class="exh-dato"><strong>${esc(t().sabias)}</strong> ${esc(dato.texto)}</div>` : ''}
        <p class="exh-educativa">${esc(t().educativa)}</p>
        <p class="tenue exh-credito">${esc(t().credito)}: ${esc(p.credito)}</p>
        ${p.piezaCatalogoId ? `<a class="btn btn-sec btn-sm" href="#pieza-${esc(p.piezaCatalogoId)}">${esc(t().similar)}</a>` : ''}
        <div class="fila-botones exh-nav"><button class="btn btn-sec btn-sm" data-nav="-1" ${i === 0 ? 'disabled' : ''}>← ${esc(t().anterior)}</button>
          <button class="btn btn-sec btn-sm" data-nav="1" ${i === piezas.length - 1 ? 'disabled' : ''}>${esc(t().siguiente)} →</button></div>
      </div></div>`;
    const mini = $('.exh-narrador .guia', d), btn = $('#pz-escuchar', d);
    const marcar = (h) => { btn.innerHTML = h ? `<span aria-hidden="true">■</span> ${esc(t().detener)}` : `<span aria-hidden="true">▶</span> ${esc(t().escuchar)}`; btn.dataset.hablando = h ? '1' : ''; };
    const hablar = () => narrarYEsperar(fuente, (st) => { estadoHabla(mini)(st); marcar(st === 'hablando'); });
    btn.onclick = () => { if (btn.dataset.hablando) { detenerNarracion(); if (recorridoActivo) recorridoActivo.cancelado = true; } else hablar(); };
    d.querySelector('.exh-nav').onclick = (ev) => { const b = ev.target.closest('[data-nav]'); if (b) { if (recorridoActivo) recorridoActivo.cancelado = true; detenerNarracion(); abrirPieza(i + Number(b.dataset.nav)); } };
    const pieza = { id: p.id, tipo: sala.tipo, pais: p.pais, denominacion: p.denominacion, anio: p.anio, material: p.material, graduador: 'Sin graduar', fotos: f, ilustracion: p.fotos[0]?.src === 'ilustracion' };
    visor = await crearVisor($('#exh-visor', d), pieza, { autoGiro: true, forma: await formaVisor(p, e.sala, f), textos: t().visor });
    if (auto) return hablar();
  }
  c.querySelector('.exh-piezas')?.addEventListener('click', (ev) => { const b = ev.target.closest('[data-abrir]'); if (b) abrirPieza(Number(b.dataset.abrir)); });

  /* ---------- recorrido guiado: bienvenida y luego cada pieza narrada ---------- */
  const btnRec = $('#recorrido', c);
  if (btnRec) btnRec.onclick = async () => {
    if (recorridoActivo) { recorridoActivo.cancelado = true; detenerNarracion(); return; }
    const rec = recorridoActivo = { cancelado: false };
    btnRec.textContent = t().detenerRecorrido;
    const st = await narrarYEsperar(bienvenida(), (s) => { estadoHabla(guiaHero)(s); marcarBoton(s === 'hablando'); });
    for (let i = 0; i < piezas.length && !rec.cancelado && st !== 'error'; i++) {
      const r2 = await abrirPieza(i, { auto: true });
      if (r2 === 'error' || rec.cancelado) break;
      await new Promise(res => setTimeout(res, 700));
    }
    recorridoActivo = null;
    btnRec.textContent = t().recorrido;
  };

  c.querySelectorAll('.idioma').forEach(g => g.onclick = (ev) => { const b = ev.target.closest('[data-idioma]'); if (b && b.dataset.idioma !== idioma) { fijarIdioma(b.dataset.idioma); detenerNarracion(); ctx.recargar(); } });
  return () => { if (recorridoActivo) recorridoActivo.cancelado = true; detenerNarracion(); dialogoAbierto?.close(); visor?.destruir(); };
}
