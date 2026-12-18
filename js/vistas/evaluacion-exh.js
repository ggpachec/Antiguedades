/**
 * Mini evaluación de una época de la exhibición (público).
 *
 * Se abre al terminar el recorrido (o desde la tarjeta «Mini evaluación» cuando el
 * visitante ya vio todas las piezas). Una pregunta a la vez, con la opción de
 * escucharla con la voz del navegador. Al final: aciertos, explicaciones, puntos
 * ganados e insignias nuevas.
 *
 * Cualquiera puede jugar. Los puntos se guardan en la cuenta del CLIENTE; sin
 * sesión, el resultado queda pendiente y se guarda si inicia sesión en ese momento.
 * El encargado puede probarla, pero no acumula puntos.
 */
import * as api from '../servicios/api.js';
import { esc, $, dialogo, toast } from '../ui/componentes.js';
import { narrar, detenerNarracion } from '../galeria/narrador.js';

const T = {
  es: {
    titulo: 'Mini evaluación', pregunta: (i, n) => `Pregunta ${i} de ${n}`, escuchar: 'Escuchar', siguiente: 'Siguiente', anterior: 'Anterior',
    resultado: 'Ver resultado', elige: 'Elige una respuesta.', aciertos: (a, n) => `${a} de ${n} respuestas correctas`,
    perfecto: '¡Perfecto! Acertaste todas.', aprobada: '¡Muy bien! Aprobaste esta época.', practica: 'Repasa las piezas y vuelve a intentarlo.',
    ganaste: (n) => `Ganaste ${n} puntos`, ninguno: 'Esta vez no sumaste puntos. Repasa las piezas y vuelve a intentarlo.', sinGanar: (m) => `No sumas puntos nuevos: tu mejor marca en esta época es ${m}. Supérala para sumar la diferencia.`,
    saldo: (n) => `Tienes ${n} puntos.`, pendiente: (n) => `Inicia sesión o crea tu cuenta para guardar estos ${n} puntos.`, guardar: 'Guardar mis puntos',
    guardados: (n) => `Se guardaron ${n} puntos en tu cuenta.`, encargado: 'Vista previa del encargado: no se suman puntos.',
    insignias: 'Insignias nuevas', verPuntos: 'Ver mis puntos y recompensas', repetir: 'Intentar otra vez', cerrar: 'Volver a la época',
    correcta: 'Correcta', tuRespuesta: 'Tu respuesta', sinResponder: 'Sin responder', motivoSesion: 'Inicia sesión para guardar los puntos de la mini evaluación.',
    noDisponible: 'La mini evaluación no está disponible.', imagen: 'Imagen de la pieza',
  },
  en: {
    titulo: 'Mini quiz', pregunta: (i, n) => `Question ${i} of ${n}`, escuchar: 'Listen', siguiente: 'Next', anterior: 'Back',
    resultado: 'See results', elige: 'Choose an answer.', aciertos: (a, n) => `${a} of ${n} correct answers`,
    perfecto: 'Perfect! You got them all.', aprobada: 'Well done! You passed this era.', practica: 'Review the pieces and try again.',
    ganaste: (n) => `You earned ${n} points`, ninguno: 'No points this time. Review the pieces and try again.', sinGanar: (m) => `No new points: your best score in this era is ${m}. Beat it to add the difference.`,
    saldo: (n) => `You have ${n} points.`, pendiente: (n) => `Sign in or create an account to keep these ${n} points.`, guardar: 'Keep my points',
    guardados: (n) => `${n} points were saved to your account.`, encargado: 'Manager preview: no points are added.',
    insignias: 'New badges', verPuntos: 'See my points and rewards', repetir: 'Try again', cerrar: 'Back to the era',
    correcta: 'Correct answer', tuRespuesta: 'Your answer', sinResponder: 'Not answered', motivoSesion: 'Sign in to keep your quiz points.',
    noDisponible: 'The quiz is not available.', imagen: 'Picture of the piece',
  },
};
const LETRAS = ['A', 'B', 'C', 'D'];

/**
 * @param ctx        contexto de la app (usuario, pedirSesion, refrescarUsuario)
 * @param epoca      época pública
 * @param imagenes   Map piezaId → URL de su foto principal ya resuelta
 * @param idioma     'es' | 'en'
 * @param alCerrar   se llama al cerrar el diálogo
 */
export async function abrirEvaluacion({ ctx, epoca, imagenes, idioma, alCerrar }) {
  const t = T[idioma] ?? T.es;
  const tx = (v) => (idioma === 'en' && v?.en ? v.en : v?.es ?? '');
  let intento;
  try { intento = await api.iniciarEvaluacion(epoca.id); }
  catch (err) { toast(err.message || t.noDisponible, 'error'); return; }

  const d = dialogo(`${t.titulo} · ${tx(epoca.nombre)}`, '<div id="ev-cuerpo" class="ev" aria-live="polite"></div>', { ancho: 720, clase: 'dialogo-evaluacion' });
  d.addEventListener('close', () => { detenerNarracion(); alCerrar?.(); });
  const cuerpo = $('#ev-cuerpo', d);
  const { preguntas } = intento;
  const respuestas = preguntas.map(() => null);
  let i = 0;
  const insigniasAntes = ctx.usuario?.rol === 'CLIENTE' ? await idsInsignias() : null;

  const guion = (q) => [tx(q.enunciado), ...q.opciones.map((o, k) => `${LETRAS[k]}. ${tx(o)}`)].join(' ');

  function pintarPregunta() {
    const q = preguntas[i];
    const img = q.tipo === 'imagen' ? imagenes.get(q.piezaId) : null;
    cuerpo.innerHTML = `<div class="ev-cab"><span class="eyebrow">${esc(t.pregunta(i + 1, preguntas.length))}</span>
        <div class="ev-progreso" role="progressbar" aria-valuemin="1" aria-valuemax="${preguntas.length}" aria-valuenow="${i + 1}"><span style="width:${((i + 1) / preguntas.length) * 100}%"></span></div></div>
      <fieldset class="ev-pregunta"><legend>${esc(tx(q.enunciado))}</legend>
        ${img ? `<img class="ev-imagen" src="${esc(img)}" alt="${esc(t.imagen)}">` : ''}
        <div class="ev-opciones">${q.opciones.map((o, k) => `<label class="ev-opcion"><input type="radio" name="op" value="${k}" ${respuestas[i] === k ? 'checked' : ''}>
          <span class="ev-letra" aria-hidden="true">${LETRAS[k]}</span><span>${esc(tx(o))}</span></label>`).join('')}</div>
      </fieldset>
      <p class="error" id="ev-error" role="alert"></p>
      <div class="fila-botones ev-acciones">
        <button type="button" class="btn btn-txt btn-sm" id="ev-escuchar"><span aria-hidden="true">▶</span> ${esc(t.escuchar)}</button>
        <span style="flex:1"></span>
        ${i > 0 ? `<button type="button" class="btn btn-sec" id="ev-anterior">${esc(t.anterior)}</button>` : ''}
        <button type="button" class="btn btn-pri" id="ev-siguiente">${esc(i === preguntas.length - 1 ? t.resultado : t.siguiente)}</button>
      </div>`;
    cuerpo.querySelector('input[name="op"]:checked, input[name="op"]')?.focus({ preventScroll: true });
    cuerpo.onchange = (e) => { if (e.target.name === 'op') { respuestas[i] = Number(e.target.value); $('#ev-error', cuerpo).textContent = ''; } };
    $('#ev-escuchar', cuerpo).onclick = () => narrar({ texto: guion(q), idioma });
    $('#ev-anterior', cuerpo)?.addEventListener('click', () => { detenerNarracion(); i--; pintarPregunta(); });
    $('#ev-siguiente', cuerpo).onclick = () => {
      if (respuestas[i] === null) { $('#ev-error', cuerpo).textContent = t.elige; return; }
      detenerNarracion();
      if (i < preguntas.length - 1) { i++; pintarPregunta(); } else enviar();
    };
  }

  async function enviar() {
    let r;
    try { r = await api.responderEvaluacion(intento.intentoId, respuestas, ctx.usuario); }
    catch (err) { toast(err.message, 'error'); return; }
    pintarResultado(r);
  }

  async function idsInsignias() {
    try { return new Set((await api.misPuntos(ctx.usuario)).insignias.map(x => x.id)); } catch { return new Set(); }
  }
  async function insigniasNuevas() {
    if (ctx.usuario?.rol !== 'CLIENTE') return [];
    try {
      const antes = insigniasAntes ?? new Set();
      return (await api.misPuntos(ctx.usuario)).insignias.filter(x => !antes.has(x.id));
    } catch { return []; }
  }

  async function pintarResultado(r) {
    const mensaje = r.perfecto ? t.perfecto : r.aprobada ? t.aprobada : t.practica;
    const nuevas = await insigniasNuevas();
    const rol = ctx.usuario?.rol;
    let puntosHtml;
    if (rol === 'ENCARGADO') puntosHtml = `<p class="tenue">${esc(t.encargado)}</p>`;
    else if (r.pendiente && !r.puntos) puntosHtml = `<p class="tenue">${esc(t.ninguno)}</p>`;
    else if (r.pendiente) puntosHtml = `<p>${esc(t.pendiente(r.puntos))}</p><button type="button" class="btn btn-oro" id="ev-guardar">${esc(t.guardar)}</button>`;
    else puntosHtml = `<p class="ev-puntos${r.ganados ? '' : ' sin'}">${esc(r.ganados ? t.ganaste(r.ganados) : r.puntos ? t.sinGanar(r.mejorAnterior) : t.ninguno)}</p><p class="tenue">${esc(t.saldo(r.saldo))}</p>`;

    cuerpo.innerHTML = `<div class="ev-resultado ${r.perfecto ? 'perfecto' : ''}">
        <p class="ev-marcador"><strong>${r.aciertos}</strong>/${r.total}</p>
        <h3>${esc(mensaje)}</h3><p class="tenue">${esc(t.aciertos(r.aciertos, r.total))} · ${r.puntos} / ${r.maximo} pts</p>
        <div id="ev-puntos">${puntosHtml}</div>
        ${nuevas.length ? `<div class="ev-insignias"><p class="eyebrow">${esc(t.insignias)}</p>${nuevas.map(b => `<span class="insignia"><span aria-hidden="true">${b.icono}</span> ${esc(tx(b.nombre))}</span>`).join('')}</div>` : ''}
      </div>
      <ol class="ev-repaso">${preguntas.map((q, k) => {
        const ok = r.detalle[k].acierto, elegida = respuestas[k];
        return `<li class="${ok ? 'ok' : 'mal'}"><p><span class="ev-marca" aria-hidden="true">${ok ? '✓' : '✗'}</span> <strong>${esc(tx(q.enunciado))}</strong></p>
          <p>${ok ? '' : `${esc(t.tuRespuesta)}: ${elegida === null ? esc(t.sinResponder) : esc(tx(q.opciones[elegida]))} · `}${esc(t.correcta)}: <strong>${esc(tx(q.opciones[r.correctas[k]]))}</strong></p>
          ${tx(r.explicaciones[k]) ? `<p class="tenue">${esc(tx(r.explicaciones[k]))}</p>` : ''}</li>`;
      }).join('')}</ol>
      <div class="fila-botones">
        ${rol === 'CLIENTE' ? `<a class="btn btn-sec" href="#cuenta" data-puntos>${esc(t.verPuntos)}</a>` : ''}
        <button type="button" class="btn btn-sec" id="ev-repetir">${esc(t.repetir)}</button>
        <button type="button" class="btn btn-pri" data-cerrar>${esc(t.cerrar)}</button>
      </div>`;
    $('#ev-repetir', cuerpo).onclick = () => { d.close(); abrirEvaluacion({ ctx, epoca, imagenes, idioma, alCerrar }); };
    cuerpo.querySelector('[data-puntos]')?.addEventListener('click', () => { sessionStorage.setItem('decoleccion.cuenta.pestana', 'puntos'); d.close(); });
    $('#ev-guardar', cuerpo)?.addEventListener('click', () => {
      ctx.pedirSesion(t.motivoSesion, async () => {
        if (ctx.usuario?.rol !== 'CLIENTE') { toast('Los puntos se guardan en cuentas de clientes.', 'error'); return; }
        try {
          const g = await api.reclamarEvaluacion(intento.intentoId, ctx.usuario);
          $('#ev-puntos', cuerpo).innerHTML = `<p class="ev-puntos">${esc(g.ganados ? t.guardados(g.ganados) : t.sinGanar(g.mejorAnterior))}</p><p class="tenue">${esc(t.saldo(g.saldo))}</p>`;
        } catch (err) { toast(err.message, 'error'); }
      });
    });
    cuerpo.querySelector('.ev-resultado')?.scrollIntoView({ block: 'start' });
  }

  pintarPregunta();
  return d;
}
