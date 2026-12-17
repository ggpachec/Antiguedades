/**
 * Reglas de la página de inicio: diapositivas del banner principal (carrusel).
 *
 * Se comparten entre la API simulada (que valida como lo hará el backend) y las
 * vistas (validación inmediata en el formulario y estado de cada diapositiva).
 *
 * Modelo de una diapositiva (tabla DIAPOSITIVA_INICIO en el producto final):
 *   id, orden, activo, intro?, titulo, mensaje?,
 *   recurso: { tipo: 'pieza', piezaId } | { tipo: 'imagen', src, alt } | { tipo: 'ninguno' },
 *   animacion: 'giro' | 'estatica',
 *   botones: [{ texto, destino: { tipo, piezaId? } }]  (0 a 2),
 *   inicio: 'AAAA-MM-DD' | null  (null = desde ya),
 *   fin:    'AAAA-MM-DD' | null  (null = sin fecha de caducidad),
 *   creadaEn, actualizadaEn, actualizadaPor
 */

export const MAX_DIAPOSITIVAS = 4;
export const MAX_BOTONES = 2;
export const INTERVALO_CARRUSEL = 5000;
export const LIMITES_DIAPOSITIVA = { intro: 60, titulo: 90, lineasTitulo: 3, mensaje: 300, textoBoton: 32, alt: 140 };

/**
 * Imágenes personalizadas. En el prototipo viajan como data URL dentro del
 * almacenamiento local (≈5 MB por sitio), por eso se optimizan y se limitan.
 */
export const IMAGEN_DIAPOSITIVA = {
  tipos: ['image/jpeg', 'image/png', 'image/webp'],
  bytesArchivo: 8 * 1024 * 1024,   // archivo original
  ladoMax: 1600,                   // px del lado mayor tras optimizar (sin recortar)
  caracteresMax: 1_200_000,        // ≈ 900 KB de imagen ya optimizada
};

/** Destinos internos permitidos para los botones (solo rutas que existen). */
export const DESTINOS = [
  ['catalogo', 'Catálogo completo'],
  ['monedas', 'Monedas'],
  ['billetes', 'Billetes'],
  ['medallas', 'Medallas'],
  ['sala', 'Exhibición virtual'],
  ['pieza', 'Ficha de una pieza'],
];
const DESTINOS_SIMPLES = new Set(DESTINOS.map(([k]) => k).filter(k => k !== 'pieza'));
const ID_PIEZA = /^[a-z0-9][a-z0-9-]{0,63}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const RUTA_RECURSO = /^assets\/[\w\-./]+\.(jpe?g|png|webp|svg)$/i;
/** Modo real: imagen ya guardada en el servidor (URL firmada temporal); al editar no se vuelve a enviar. */
const URL_GUARDADA = /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/)/;

export const esIdPieza = (id) => ID_PIEZA.test(String(id ?? ''));

/** Enlace (hash) de un destino validado, o null si no es un destino permitido. */
export function hrefDestino(destino) {
  if (!destino) return null;
  if (destino.tipo === 'pieza') return esIdPieza(destino.piezaId) ? `#pieza-${destino.piezaId}` : null;
  return DESTINOS_SIMPLES.has(destino.tipo) ? `#${destino.tipo}` : null;
}

/** Fecha local de hoy en formato AAAA-MM-DD (las vigencias son por día, inclusivas). */
export function hoyLocal(ahora = new Date()) {
  const d = new Date(ahora);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const ESTADOS_DIAPOSITIVA = {
  PUBLICADA:   { nombre: 'Publicada',   clase: 'chip-publicada', ayuda: 'Visible hoy en la página de inicio.' },
  PROGRAMADA:  { nombre: 'Programada',  clase: 'chip-privada',   ayuda: 'Se mostrará a partir de su fecha de inicio.' },
  DESACTIVADA: { nombre: 'Desactivada', clase: 'chip-borrador',  ayuda: 'No se muestra hasta que la actives.' },
  VENCIDA:     { nombre: 'Vencida',     clase: 'chip-vencida',   ayuda: 'Su periodo terminó; la configuración se conserva.' },
};

export function estadoDiapositiva(d, hoy = hoyLocal()) {
  if (!d.activo) return 'DESACTIVADA';
  if (d.fin && d.fin < hoy) return 'VENCIDA';
  if (d.inicio && d.inicio > hoy) return 'PROGRAMADA';
  return 'PUBLICADA';
}
export const esVigente = (d, hoy) => estadoDiapositiva(d, hoy) === 'PUBLICADA';
export const porOrden = (a, b) => (a.orden ?? 0) - (b.orden ?? 0);

const L = LIMITES_DIAPOSITIVA;
const texto = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const linea = (v, max) => texto(v, max).replace(/\s*\n\s*/g, ' ');

/** Deja solo los campos conocidos, con tipos y longitudes correctos. */
export function normalizarDiapositiva(x = {}) {
  const r = x.recurso ?? {};
  const tipoRecurso = ['pieza', 'imagen', 'ninguno'].includes(r.tipo) ? r.tipo : 'ninguno';
  const recurso = tipoRecurso === 'pieza' ? { tipo: 'pieza', piezaId: String(r.piezaId ?? '').trim() }
    : tipoRecurso === 'imagen' ? { tipo: 'imagen', src: String(r.src ?? ''), alt: linea(r.alt, L.alt) }
    : { tipo: 'ninguno' };
  const botones = (Array.isArray(x.botones) ? x.botones : []).slice(0, MAX_BOTONES).map(b => {
    const tipo = String(b?.destino?.tipo ?? '');
    return { texto: linea(b?.texto, L.textoBoton), destino: tipo === 'pieza' ? { tipo, piezaId: String(b.destino.piezaId ?? '').trim() } : { tipo } };
  });
  const fecha = (v) => (v == null || v === '' ? null : String(v));
  return {
    intro: linea(x.intro, L.intro),
    titulo: texto(x.titulo, L.titulo).split('\n').map(s => s.trim()).filter(Boolean).slice(0, L.lineasTitulo).join('\n'),
    mensaje: linea(x.mensaje, L.mensaje),
    recurso,
    animacion: x.animacion === 'estatica' ? 'estatica' : 'giro',
    botones,
    inicio: fecha(x.inicio),
    fin: fecha(x.fin),
    activo: x.activo !== false,
  };
}

/** Errores de forma (sin consultar datos). Claves = campos del formulario. */
export function validarDiapositiva(d) {
  const e = {};
  if (!d.titulo) e.titulo = 'Escribe el título principal.';
  if (d.recurso.tipo === 'pieza' && !esIdPieza(d.recurso.piezaId)) e.recurso = 'Selecciona una pieza publicada del catálogo.';
  if (d.recurso.tipo === 'imagen') {
    const src = d.recurso.src;
    if (!src) e.recurso = 'Carga una imagen.';
    else if (!(DATA_URL.test(src) || RUTA_RECURSO.test(src) || URL_GUARDADA.test(src))) e.recurso = 'La imagen no tiene un formato válido (JPG, PNG o WebP).';
    else if (src.length > IMAGEN_DIAPOSITIVA.caracteresMax) e.recurso = 'La imagen es demasiado pesada para guardarse. Usa una de menor tamaño.';
  }
  d.botones.forEach((b, i) => {
    if (!b.texto) e[`boton${i}`] = 'Escribe el texto del botón.';
    else if (!hrefDestino(b.destino)) e[`boton${i}`] = b.destino.tipo === 'pieza' ? 'Selecciona la pieza de destino.' : 'Selecciona un destino válido.';
  });
  if (d.inicio && !FECHA.test(d.inicio)) e.inicio = 'Fecha no válida.';
  if (d.fin && !FECHA.test(d.fin)) e.fin = 'Fecha no válida.';
  if (!e.inicio && !e.fin && d.inicio && d.fin && d.fin < d.inicio) e.fin = 'La fecha de finalización no puede ser anterior a la de inicio.';
  return e;
}

/** Contenido institucional: el banner original del prototipo. */
const BANNER_ORIGINAL = {
  intro: 'Patrimonio que se descubre',
  titulo: 'Cada pieza\ntiene su propia historia.',
  mensaje: 'Monedas, billetes y medallas que conectan épocas. Explora la colección, gira cada pieza y recorre nuestra sala virtual.',
  recurso: { tipo: 'pieza', piezaId: 'mo-chl-1751-001' },
  animacion: 'giro',
  botones: [
    { texto: 'Explorar catálogo', destino: { tipo: 'catalogo' } },
    { texto: 'Entrar a la exhibición', destino: { tipo: 'sala' } },
  ],
};

/** Datos iniciales (semilla y migración de versiones anteriores): una diapositiva igual al banner original. */
export function diapositivasIniciales(fecha) {
  return [{ id: 'd-inicial', orden: 1, activo: true, ...structuredClone(BANNER_ORIGINAL), inicio: null, fin: null, creadaEn: fecha, actualizadaEn: fecha, actualizadaPor: 'Sistema' }];
}

/**
 * Diapositiva de respaldo para cuando no hay ninguna vigente.
 * `piezas`: piezas públicas disponibles; usa la moneda original o, si ya no está publicada, la más reciente.
 */
export function diapositivaRespaldo(piezas = []) {
  const pieza = piezas.find(p => p.id === BANNER_ORIGINAL.recurso.piezaId) ?? piezas[0] ?? null;
  const s = { id: 'respaldo', respaldo: true, ...structuredClone(BANNER_ORIGINAL), pieza };
  if (!pieza) s.recurso = { tipo: 'ninguno' };
  return s;
}
