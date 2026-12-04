/**
 * Carrusel del banner principal de la página de inicio.
 *
 * - Muestra una diapositiva a la vez; todas se apilan en la misma celda de la
 *   rejilla, así el banner toma la altura de la más alta y no salta al cambiar.
 * - Avanza solo cada `intervalo` ms; se pausa con el puntero encima, con el foco
 *   dentro, con la pestaña oculta o fuera de pantalla, y se reanuda al terminar.
 *   Con «reducir movimiento» no avanza solo (se puede reanudar a mano).
 * - Solo la diapositiva visible tiene un visor 3D vivo (js/galeria/visor-pieza.js);
 *   las demás muestran la foto fija. Al cambiar, el visor saliente se destruye
 *   cuando termina la transición.
 *
 * Uso: const c = crearCarrusel(seccion, diapositivas, { autoplay }); … c.destruir();
 * Cada diapositiva: { intro, titulo, mensaje, recurso, animacion, botones, pieza? }
 */
import * as R from '../dominio/reglas.js';
import { hrefDestino, INTERVALO_CARRUSEL } from '../dominio/inicio.js';
import { esc, imagenCara } from './componentes.js';
import { crearVisor } from '../galeria/visor-pieza.js';

const TRANSICION_MS = 650;
const CLASE_BOTON = ['btn btn-oro', 'btn btn-hero-sec'];

const imagenPieza = (p) => `<img class="recurso-pieza" src="${esc(imagenCara(p, 'anverso'))}" alt="${esc(R.tituloPieza(p))}" draggable="false">`;
const tituloHTML = (t) => esc(t).replace(/\n/g, '<br>');

function recursoHTML(s) {
  if (s.recurso?.tipo === 'pieza' && s.pieza) return `<div class="hero-recurso" data-pieza>${imagenPieza(s.pieza)}</div>`;
  if (s.recurso?.tipo === 'imagen' && s.recurso.src)
    return `<div class="hero-recurso"><img class="recurso-imagen${s.animacion === 'giro' ? ' con-giro' : ''}" src="${esc(s.recurso.src)}" alt="${esc(s.recurso.alt)}" draggable="false"></div>`;
  return '';
}

function diapositivaHTML(s, i, total) {
  const visual = recursoHTML(s);
  const botones = (s.botones ?? []).map((b, k) => [b, hrefDestino(b.destino), k]).filter(([b, href]) => b.texto && href);
  const h = i === 0 ? 'h1' : 'h2';
  return `<div class="diapo${visual ? '' : ' sin-recurso'}" role="group" aria-roledescription="diapositiva" aria-label="${i + 1} de ${total}">
    <div class="hero-texto">
      ${s.intro ? `<p class="eyebrow">${esc(s.intro)}</p>` : ''}
      <${h} class="hero-titulo">${tituloHTML(s.titulo)}</${h}>
      ${s.mensaje ? `<p class="hero-mensaje">${esc(s.mensaje)}</p>` : ''}
      ${botones.length ? `<div class="fila-botones hero-botones">${botones.map(([b, href, k]) => `<a class="${CLASE_BOTON[k] ?? 'btn btn-sec'}" href="${esc(href)}">${esc(b.texto)}</a>`).join('')}</div>` : ''}
    </div>
    ${visual ? `<div class="hero-img">${visual}</div>` : ''}
  </div>`;
}

/**
 * @param {HTMLElement} raiz  sección que contendrá el carrusel
 * @param {object[]} diapositivas  al menos una
 * @param {{ autoplay?: boolean, intervalo?: number }} op
 */
export function crearCarrusel(raiz, diapositivas, { autoplay = true, intervalo = INTERVALO_CARRUSEL } = {}) {
  const lista = diapositivas.slice();
  const total = lista.length;
  const multiple = total > 1;
  const reducido = matchMedia('(prefers-reduced-motion: reduce)');
  const control = new AbortController();
  const { signal } = control;

  raiz.classList.add('hero', 'carrusel');
  raiz.classList.toggle('con-controles', multiple);
  raiz.setAttribute('aria-roledescription', 'carrusel');
  raiz.setAttribute('aria-label', 'Destacados de De Colección');
  raiz.innerHTML = `<div class="carrusel-pista" aria-live="off">${lista.map((s, i) => diapositivaHTML(s, i, total)).join('')}</div>
    ${multiple ? `<div class="carrusel-controles">
      <button type="button" class="carrusel-btn" data-mover="-1" aria-label="Diapositiva anterior">‹</button>
      <div class="carrusel-puntos">${lista.map((_, i) => `<button type="button" class="carrusel-punto" data-ir="${i}" aria-label="Ir a la diapositiva ${i + 1}"></button>`).join('')}</div>
      <button type="button" class="carrusel-btn" data-mover="1" aria-label="Diapositiva siguiente">›</button>
    </div>` : ''}`;

  const pista = raiz.querySelector('.carrusel-pista');
  const slides = [...raiz.querySelectorAll('.diapo')];
  const puntos = [...raiz.querySelectorAll('[data-ir]')];

  let actual = 0, vivo = true, timer = 0;
  let sinMovimiento = reducido.matches, encima = false, conFoco = false, visible = true;
  const esperas = new Set();     // temporizadores de fin de transición
  const visores = new Map();     // índice → { visor, vivo }

  /* ---------- Visor 3D: solo en la diapositiva visible ---------- */
  async function montarVisor(i) {
    const s = lista[i], caja = slides[i]?.querySelector('[data-pieza]');
    if (!vivo || !caja || s.animacion !== 'giro' || visores.has(i)) return;
    const reg = { visor: null, vivo: true };
    visores.set(i, reg);
    const host = document.createElement('div');
    host.className = 'hero-visor';
    caja.replaceChildren(host);
    const visor = await crearVisor(host, s.pieza, { autoGiro: true });
    if (!reg.vivo) { visor.destruir(); return; }   // se cambió de diapositiva mientras se creaba
    reg.visor = visor;
  }
  function desmontarVisor(i) {
    const reg = visores.get(i); if (!reg) return;
    visores.delete(i); reg.vivo = false; reg.visor?.destruir();
    const caja = slides[i].querySelector('[data-pieza]');
    if (caja) caja.innerHTML = imagenPieza(lista[i].pieza);
  }

  /* ---------- Estado visual ---------- */
  function pintar() {
    slides.forEach((el, i) => {
      const activa = i === actual;
      el.classList.toggle('activa', activa);
      el.inert = !activa;
      el.setAttribute('aria-hidden', String(!activa));
    });
    puntos.forEach((b, i) => b.setAttribute('aria-current', String(i === actual)));
  }
  /** Lectores de pantalla: anuncian el cambio solo cuando no hay avance automático. */
  function pintarAnuncios() {
    pista.setAttribute('aria-live', autoplay && multiple && !sinMovimiento ? 'off' : 'polite');
  }

  /* ---------- Navegación ---------- */
  function ir(n) {
    if (!vivo || !multiple) return;
    const siguiente = ((n % total) + total) % total;
    if (siguiente === actual) return;
    const anterior = actual;
    actual = siguiente;
    pintar();
    if (visible) montarVisor(actual);
    const t = setTimeout(() => { esperas.delete(t); if (actual !== anterior) desmontarVisor(anterior); }, reducido.matches ? 0 : TRANSICION_MS);
    esperas.add(t);
    programar();
  }

  /* ---------- Reproducción automática ---------- */
  function programar() {
    clearTimeout(timer); timer = 0;
    if (vivo && autoplay && multiple && !sinMovimiento && !encima && !conFoco && visible && !document.hidden)
      timer = setTimeout(() => ir(actual + 1), intervalo);
  }

  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mover],[data-ir]'); if (!b) return;
    if (b.dataset.mover) ir(actual + Number(b.dataset.mover));
    else ir(Number(b.dataset.ir));
  }, { signal });
  raiz.addEventListener('keydown', (e) => {
    if (!multiple || e.target.closest('.visor-escena, input, textarea, select')) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); ir(actual - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); ir(actual + 1); }
  }, { signal });
  raiz.addEventListener('pointerenter', () => { encima = true; programar(); }, { signal });
  raiz.addEventListener('pointerleave', () => { encima = false; programar(); }, { signal });
  raiz.addEventListener('focusin', () => { conFoco = true; programar(); }, { signal });
  raiz.addEventListener('focusout', (e) => { conFoco = raiz.contains(e.relatedTarget); programar(); }, { signal });
  document.addEventListener('visibilitychange', programar, { signal });
  reducido.addEventListener('change', () => { sinMovimiento = reducido.matches; pintarAnuncios(); programar(); }, { signal });

  // Fuera de pantalla: sin visor 3D ni animaciones ni avance automático
  const observador = new IntersectionObserver(([entrada]) => {
    visible = entrada.isIntersecting;
    raiz.classList.toggle('fuera', !visible);
    if (visible) montarVisor(actual); else desmontarVisor(actual);
    programar();
  });
  observador.observe(raiz);

  pintar(); pintarAnuncios();

  return {
    ir,
    get actual() { return actual; },
    destruir() {
      if (!vivo) return;
      vivo = false;
      clearTimeout(timer);
      esperas.forEach(clearTimeout); esperas.clear();
      [...visores.keys()].forEach(desmontarVisor);
      observador.disconnect();
      control.abort();
    },
  };
}
