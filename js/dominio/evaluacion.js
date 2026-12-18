/**
 * Mini evaluación de la exhibición virtual educativa (reglas puras, sin DOM ni almacenamiento).
 *
 * Al terminar el recorrido de una época (p. ej. Billetes › Bancos privados), el visitante
 * responde unas preguntas sobre las piezas que acaba de ver y gana puntos.
 *
 * PREGUNTAS AUTOMÁTICAS Y GRATIS: se arman con plantillas a partir de los datos que el
 * encargado ya registró en cada pieza (país, material, denominación, época e imagen).
 * No usan ningún servicio de IA ni tienen costo. El encargado puede desactivar las que no
 * le gusten y agregar preguntas propias.
 *
 * PUNTOS: aciertos × puntos por acierto (+ bono si acierta todas). Repetir una evaluación
 * sirve para practicar: solo suma la diferencia si se supera la mejor puntuación anterior,
 * así nadie acumula puntos repitiendo la misma época.
 *
 * INSIGNIAS: se calculan a partir del progreso (no se guardan aparte).
 * RECOMPENSAS: las define el encargado (premio o descuento en el catálogo). Al canjear se
 * genera un código para presentar en la tienda; no hay pagos en línea.
 */
import { normalizar } from './reglas.js';

export const CONFIG_EVALUACION_INICIAL = Object.freeze({
  activa: true,
  preguntasPorIntento: 4,   // 2 a 8
  puntosPorAcierto: 10,     // 1 a 100
  bonoPerfecto: 10,         // 0 a 500
  aprobarDesde: 0.6,        // proporción de aciertos para contar la época como completada
  excluidas: [],            // ids de preguntas automáticas desactivadas por el encargado
  propias: [],              // preguntas escritas por el encargado
});

export const LIMITES_EVAL = { enunciado: 200, opcion: 80, explicacion: 240, opcionesMin: 2, opcionesMax: 4, propiasMax: 20 };

/* --------------------------- Traducciones mínimas --------------------------- */
// Los datos de las piezas se escriben en español; para las opciones en inglés se traducen
// los valores más comunes. Si no está en la lista, se muestra el texto original.
const EN = {
  PAISES: { ECUADOR: 'Ecuador', ESPANA: 'Spain', CHILE: 'Chile', PERU: 'Peru', ROMA: 'Rome', MEXICO: 'Mexico', COLOMBIA: 'Colombia',
    'ESTADOS UNIDOS': 'United States', FRANCIA: 'France', ALEMANIA: 'Germany', ITALIA: 'Italy', 'REINO UNIDO': 'United Kingdom', INGLATERRA: 'England',
    BRASIL: 'Brazil', ARGENTINA: 'Argentina', BOLIVIA: 'Bolivia', VENEZUELA: 'Venezuela', CHINA: 'China', JAPON: 'Japan', AUSTRALIA: 'Australia',
    GRECIA: 'Greece', EGIPTO: 'Egypt', PORTUGAL: 'Portugal', SUIZA: 'Switzerland', RUSIA: 'Russia', CANADA: 'Canada', PANAMA: 'Panama', CUBA: 'Cuba' },
  MATERIALES: { PLATA: 'Silver', ORO: 'Gold', BRONCE: 'Bronze', COBRE: 'Copper', NIQUEL: 'Nickel', 'COBRE-NIQUEL': 'Copper-nickel', LATON: 'Brass',
    ALUMINIO: 'Aluminium', ACERO: 'Steel', PAPEL: 'Paper', POLIMERO: 'Polymer', HIBRIDO: 'Hybrid', PLATINO: 'Platinum', BIMETALICA: 'Bimetallic', ZINC: 'Zinc' },
};
const traducir = (tabla, v) => EN[tabla][normalizar(v)] ?? v;

/** Valores de relleno para completar opciones cuando la época tiene pocas piezas. */
const POZOS = {
  pais: ['Ecuador', 'España', 'Perú', 'Colombia', 'México', 'Chile', 'Francia', 'Estados Unidos'],
  material: { moneda: ['Plata', 'Oro', 'Bronce', 'Cobre', 'Níquel', 'Latón'], billete: ['Papel', 'Polímero', 'Híbrido'], medalla: ['Bronce', 'Plata', 'Oro', 'Cobre'] },
};

/* ------------------------------- Utilidades ------------------------------- */
const bi = (es, en) => ({ es, en: en ?? es });
const comillas = (t, l) => (l === 'en' ? `“${t}”` : `«${t}»`);
const tituloEn = (p, l) => (l === 'en' && p.titulo.en ? p.titulo.en : p.titulo.es);

/** Generador pseudoaleatorio reproducible (mulberry32). */
export function crearAzar(semilla = Date.now()) {
  let a = semilla >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function barajar(lista, azar = Math.random) {
  const r = [...lista];
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}

/** Distractores distintos del valor correcto (comparación sin tildes ni mayúsculas). */
function distractores(correcto, candidatos, n, azar) {
  const usados = new Set([normalizar(correcto)]);
  const r = [];
  for (const c of barajar(candidatos.filter(Boolean), azar)) {
    const k = normalizar(c);
    if (!k || usados.has(k)) continue;
    usados.add(k); r.push(c);
    if (r.length === n) break;
  }
  return r;
}

/** Arma una pregunta de opción múltiple con la respuesta correcta en una posición al azar. */
function armar({ id, piezaId, tipo, enunciado, correcta, otras, explicacion, imagen = null }, azar) {
  const opciones = barajar([correcta, ...otras], azar);
  return { id, origen: 'AUTO', piezaId, tipo, enunciado, opciones, correcta: opciones.indexOf(correcta), explicacion, imagen };
}

/* --------------------------- Preguntas automáticas --------------------------- */
/**
 * Todas las preguntas automáticas posibles de una época.
 * @param epoca   época con { id, sala, nombre{es,en} }
 * @param piezas  piezas PUBLICADAS de la época (en orden)
 * @param contexto { piezasSala: piezas publicadas de toda la sala, epocasSala: épocas activas de la sala, tipoSala }
 * Cada pregunta tiene id estable ('auto:<pieza>:<tipo>') para que el encargado pueda desactivarla.
 * Las opciones se guardan como objetos bilingües { es, en }.
 */
export function preguntasAutomaticas(epoca, piezas, { piezasSala = piezas, epocasSala = [epoca], tipoSala = 'moneda' } = {}, azar = crearAzar(1)) {
  const r = [];
  const otras = (p) => piezasSala.filter(x => x.id !== p.id);
  for (const p of piezas) {
    const t = (l) => comillas(tituloEn(p, l), l);
    const dato = p.dato?.es ? bi(p.dato.es, p.dato.en || p.dato.es) : null;

    // 1. ¿Cuál es esta pieza? (con la foto principal)
    const anverso = p.fotos?.find(f => f.cara === 'anverso')?.src;
    const titulosOtros = distractores(p.titulo.es, otras(p).map(x => x.titulo.es), 3, azar);
    if (anverso && titulosOtros.length >= 2) {
      const porTitulo = (es) => { const x = piezasSala.find(y => y.titulo.es === es); return bi(es, x?.titulo.en || es); };
      r.push(armar({ id: `auto:${p.id}:imagen`, piezaId: p.id, tipo: 'imagen', imagen: anverso,
        enunciado: bi('¿Qué pieza aparece en la imagen?', 'Which piece is shown in the picture?'),
        correcta: porTitulo(p.titulo.es), otras: titulosOtros.map(porTitulo),
        explicacion: bi(`Es ${comillas(p.titulo.es, 'es')}.`, `It is ${comillas(tituloEn(p, 'en'), 'en')}.`) }, azar));
    }

    // 2. País o emisor
    if (p.pais) {
      const o = distractores(p.pais, [...otras(p).map(x => x.pais), ...POZOS.pais], 3, azar);
      if (o.length >= 2) {
        const op = (v) => bi(v, traducir('PAISES', v));
        r.push(armar({ id: `auto:${p.id}:pais`, piezaId: p.id, tipo: 'pais',
          enunciado: bi(`¿De qué país o emisor es ${t('es')}?`, `Which country or issuer is ${t('en')} from?`),
          correcta: op(p.pais), otras: o.map(op),
          explicacion: dato ?? bi(`${comillas(p.titulo.es, 'es')} es de ${p.pais}.`, `${comillas(tituloEn(p, 'en'), 'en')} is from ${traducir('PAISES', p.pais)}.`) }, azar));
      }
    }

    // 3. Material
    if (p.material) {
      const o = distractores(p.material, [...otras(p).map(x => x.material), ...(POZOS.material[tipoSala] ?? POZOS.material.moneda)], 3, azar);
      if (o.length >= 2) {
        const op = (v) => bi(v, traducir('MATERIALES', v));
        r.push(armar({ id: `auto:${p.id}:material`, piezaId: p.id, tipo: 'material',
          enunciado: bi(`¿De qué material está hecha ${t('es')}?`, `What is ${t('en')} made of?`),
          correcta: op(p.material), otras: o.map(op),
          explicacion: bi(`Está hecha de ${p.material.toLowerCase()}.`, `It is made of ${traducir('MATERIALES', p.material).toLowerCase()}.`) }, azar));
      }
    }

    // 4. Denominación (solo si hay otras denominaciones reales con qué compararla)
    if (p.denominacion) {
      const o = distractores(p.denominacion, otras(p).map(x => x.denominacion), 3, azar);
      if (o.length >= 2) {
        r.push(armar({ id: `auto:${p.id}:denominacion`, piezaId: p.id, tipo: 'denominacion',
          enunciado: bi(`¿Qué denominación tiene ${t('es')}?`, `What is the denomination of ${t('en')}?`),
          correcta: bi(p.denominacion), otras: o.map(v => bi(v)),
          explicacion: bi(`Su denominación es ${p.denominacion}.`, `Its denomination is ${p.denominacion}.`) }, azar));
      }
    }

    // 5. ¿En qué época de la sala está? (necesita al menos 3 épocas en la sala)
    if (epocasSala.length >= 3) {
      const ops = epocasSala.map(e => bi(e.nombre.es, e.nombre.en || e.nombre.es));
      const correcta = ops.find(o => o.es === epoca.nombre.es);
      const resto = barajar(ops.filter(o => o !== correcta), azar).slice(0, 3);
      r.push(armar({ id: `auto:${p.id}:epoca`, piezaId: p.id, tipo: 'epoca',
        enunciado: bi(`¿En qué sección de la exhibición se encuentra ${t('es')}?`, `In which section of the exhibition is ${t('en')}?`),
        correcta, otras: resto,
        explicacion: bi(`Pertenece a ${comillas(epoca.nombre.es, 'es')}.`, `It belongs to ${comillas(epoca.nombre.en || epoca.nombre.es, 'en')}.`) }, azar));
    }
  }
  return r;
}

/* ----------------------------- Preguntas propias ----------------------------- */
const recortar = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Normaliza una pregunta escrita por el encargado. Opciones como [{es,en}], correcta = índice. */
export function normalizarPreguntaPropia(x = {}) {
  const L = LIMITES_EVAL;
  const opciones = (Array.isArray(x.opciones) ? x.opciones : []).slice(0, L.opcionesMax)
    .map(o => ({ es: recortar(o?.es, L.opcion), en: recortar(o?.en, L.opcion) }));
  const correcta = Number.isInteger(Number(x.correcta)) ? Number(x.correcta) : 0;
  return {
    id: /^propia:[\w-]{4,40}$/.test(String(x.id ?? '')) ? x.id : `propia:${Math.random().toString(36).slice(2, 10)}`,
    origen: 'PROPIA', piezaId: x.piezaId ? String(x.piezaId) : null, tipo: 'propia',
    enunciado: { es: recortar(x.enunciado?.es, L.enunciado), en: recortar(x.enunciado?.en, L.enunciado) },
    opciones, correcta,
    explicacion: { es: recortar(x.explicacion?.es, L.explicacion), en: recortar(x.explicacion?.en, L.explicacion) },
    imagen: null,
  };
}
export function validarPreguntaPropia(q) {
  const e = {};
  if (!q.enunciado.es) e.enunciado = 'Escribe la pregunta en español.';
  const llenas = q.opciones.filter(o => o.es);
  if (llenas.length < LIMITES_EVAL.opcionesMin) e.opciones = `Escribe al menos ${LIMITES_EVAL.opcionesMin} opciones en español.`;
  else if (llenas.length !== q.opciones.length) e.opciones = 'No dejes opciones vacías entre las llenas.';
  else if (new Set(q.opciones.map(o => normalizar(o.es))).size !== q.opciones.length) e.opciones = 'Las opciones deben ser distintas.';
  if (!(q.correcta >= 0 && q.correcta < q.opciones.length)) e.correcta = 'Marca cuál es la respuesta correcta.';
  return e;
}

/* ------------------------------- Configuración ------------------------------- */
const entero = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };

export function normalizarConfigEvaluacion(x = {}) {
  const d = CONFIG_EVALUACION_INICIAL;
  return {
    activa: x.activa !== false,
    preguntasPorIntento: entero(x.preguntasPorIntento, 2, 8, d.preguntasPorIntento),
    puntosPorAcierto: entero(x.puntosPorAcierto, 1, 100, d.puntosPorAcierto),
    bonoPerfecto: entero(x.bonoPerfecto, 0, 500, d.bonoPerfecto),
    aprobarDesde: d.aprobarDesde,
    excluidas: [...new Set((Array.isArray(x.excluidas) ? x.excluidas : []).filter(i => /^auto:/.test(String(i))).map(String))].slice(0, 200),
    propias: (Array.isArray(x.propias) ? x.propias : []).slice(0, LIMITES_EVAL.propiasMax).map(normalizarPreguntaPropia),
  };
}

/** Banco disponible: automáticas no excluidas + propias válidas. */
export function bancoDePreguntas(config, automaticas) {
  const propias = config.propias.filter(q => !Object.keys(validarPreguntaPropia(q)).length);
  return [...automaticas.filter(q => !config.excluidas.includes(q.id)), ...propias];
}

/** Cuántas preguntas distintas puede tener un intento (propias + hasta 2 por pieza). */
export function capacidad(banco) {
  const porPieza = new Map();
  for (const q of banco) if (q.origen === 'AUTO') porPieza.set(q.piezaId, Math.min(2, (porPieza.get(q.piezaId) ?? 0) + 1));
  return banco.filter(q => q.origen === 'PROPIA').length + [...porPieza.values()].reduce((s, n) => s + n, 0);
}

/**
 * Elige las preguntas de un intento: reparte entre las piezas (no más de 2 por pieza),
 * incluye primero las propias del encargado y no repite tipos seguidos cuando puede.
 */
export function elegirPreguntas(banco, cantidad, azar = Math.random) {
  const propias = barajar(banco.filter(q => q.origen === 'PROPIA'), azar);
  const auto = barajar(banco.filter(q => q.origen === 'AUTO'), azar);
  const elegidas = propias.slice(0, cantidad);
  const porPieza = new Map();
  for (const ronda of [1, 2]) {
    for (const q of auto) {
      if (elegidas.length >= cantidad) break;
      if (elegidas.includes(q)) continue;
      const n = porPieza.get(q.piezaId) ?? 0;
      if (n >= ronda) continue;
      porPieza.set(q.piezaId, n + 1); elegidas.push(q);
    }
  }
  return barajar(elegidas, azar);
}

/* ------------------------------- Resultado ------------------------------- */
/** respuestas: índice elegido por pregunta (en el orden de `preguntas`). */
export function calificar(preguntas, respuestas, config) {
  const detalle = preguntas.map((q, i) => ({ id: q.id, elegida: respuestas[i] ?? null, correcta: q.correcta, acierto: respuestas[i] === q.correcta }));
  const aciertos = detalle.filter(d => d.acierto).length;
  const total = preguntas.length;
  const perfecto = total > 0 && aciertos === total;
  const puntos = aciertos * config.puntosPorAcierto + (perfecto ? config.bonoPerfecto : 0);
  return { aciertos, total, perfecto, aprobada: total > 0 && aciertos / total >= config.aprobarDesde, puntos, maximo: total * config.puntosPorAcierto + config.bonoPerfecto, detalle };
}

/** Puntos que se suman a la cuenta: solo lo que supera la mejor puntuación anterior de esa época. */
export const puntosAOtorgar = (mejorAnterior, puntosNuevos) => Math.max(0, (puntosNuevos ?? 0) - (mejorAnterior ?? 0));

/* ------------------------------- Insignias ------------------------------- */
const NOMBRE_SALA = { monedas: bi('monedas', 'coins'), billetes: bi('billetes', 'banknotes'), medallas: bi('medallas', 'medals') };

/**
 * Insignias ganadas según el progreso.
 * @param progreso { [epocaId]: { mejorPuntos, aprobada, perfecto } }
 * @param epocas   épocas activas [{ id, sala, nombre{es,en} }]
 */
export function insigniasDe(progreso, epocas) {
  const r = [];
  const aprobadas = epocas.filter(e => progreso[e.id]?.aprobada);
  if (aprobadas.length) r.push({ id: 'explorador', icono: '🧭', nombre: bi('Explorador/a', 'Explorer'), detalle: bi('Completaste tu primera mini evaluación.', 'You completed your first quiz.') });
  for (const e of epocas) if (progreso[e.id]?.perfecto)
    r.push({ id: `experto:${e.id}`, icono: '🏅', nombre: bi(`Experto/a en ${e.nombre.es}`, `${e.nombre.en || e.nombre.es} expert`), detalle: bi('Todas las respuestas correctas.', 'All answers correct.') });
  const salas = [...new Set(epocas.map(e => e.sala))];
  const completas = salas.filter(s => epocas.filter(e => e.sala === s).every(e => progreso[e.id]?.aprobada));
  for (const s of completas)
    r.push({ id: `sala:${s}`, icono: '🏛️', nombre: bi(`Guía de ${NOMBRE_SALA[s]?.es ?? s}`, `${NOMBRE_SALA[s]?.en ?? s} guide`), detalle: bi('Aprobaste todas las épocas de la sala.', 'You passed every era in the room.') });
  if (salas.length && completas.length === salas.length)
    r.push({ id: 'erudito', icono: '👑', nombre: bi('Erudito/a de De Colección', 'De Colección scholar'), detalle: bi('Aprobaste toda la exhibición.', 'You passed the whole exhibition.') });
  return r;
}

/* ------------------------------- Recompensas ------------------------------- */
export const TIPOS_RECOMPENSA = {
  DESCUENTO: bi('Descuento en el catálogo', 'Catalog discount'),
  PREMIO: bi('Premio en la tienda', 'In-store gift'),
};
export const LIMITES_RECOMPENSA = { nombre: 60, descripcion: 200, puntosMin: 10, puntosMax: 100000, porcentajeMin: 1, porcentajeMax: 50 };

export function normalizarRecompensa(x = {}) {
  const L = LIMITES_RECOMPENSA;
  const tipo = x.tipo === 'DESCUENTO' ? 'DESCUENTO' : 'PREMIO';
  return {
    nombre: { es: recortar(x.nombre?.es, L.nombre), en: recortar(x.nombre?.en, L.nombre) },
    descripcion: { es: recortar(x.descripcion?.es, L.descripcion), en: recortar(x.descripcion?.en, L.descripcion) },
    tipo,
    puntos: entero(x.puntos, L.puntosMin, L.puntosMax, 100),
    porcentaje: tipo === 'DESCUENTO' ? entero(x.porcentaje, L.porcentajeMin, L.porcentajeMax, 5) : null,
    stock: x.stock === '' || x.stock == null ? null : entero(x.stock, 0, 100000, 0),
    activa: x.activa !== false,
  };
}
export function validarRecompensa(r) {
  const e = {};
  if (!r.nombre.es) e['nombre.es'] = 'Escribe el nombre de la recompensa.';
  return e;
}

export const RECOMPENSAS_INICIALES = [
  { id: 'r-desc5', ...normalizarRecompensa({ tipo: 'DESCUENTO', porcentaje: 5, puntos: 100, nombre: bi('5 % de descuento', '5% off'),
    descripcion: bi('En una pieza del catálogo de la tienda. Presenta el código al comprar.', 'On one piece from the store catalog. Show the code when buying.') }) },
  { id: 'r-postal', ...normalizarRecompensa({ tipo: 'PREMIO', puntos: 150, nombre: bi('Postal de colección', 'Collector postcard'),
    descripcion: bi('Una postal ilustrada de De Colección. Retírala en el local.', 'An illustrated De Colección postcard. Pick it up at the store.') }) },
  { id: 'r-desc10', ...normalizarRecompensa({ tipo: 'DESCUENTO', porcentaje: 10, puntos: 250, nombre: bi('10 % de descuento', '10% off'),
    descripcion: bi('En una pieza del catálogo de la tienda. Presenta el código al comprar.', 'On one piece from the store catalog. Show the code when buying.') }) },
];

/** Código de canje legible (sin 0/O ni 1/I). */
export function codigoCanje(azar = Math.random) {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += A[Math.floor(azar() * A.length)];
  return `DC-${s.slice(0, 3)}-${s.slice(3)}`;
}

export const ESTADOS_CANJE = {
  PENDIENTE: { nombre: bi('Por entregar', 'To be redeemed'), clase: 'chip-borrador' },
  ENTREGADO: { nombre: bi('Entregado', 'Redeemed'), clase: 'chip-publicada' },
  ANULADO: { nombre: bi('Anulado (puntos devueltos)', 'Cancelled (points refunded)'), clase: 'chip-vencida' },
};
