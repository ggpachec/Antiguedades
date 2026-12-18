/**
 * Exhibición virtual educativa: reglas puras (sin DOM ni almacenamiento).
 *
 * Contenido con fines educativos: las piezas de la exhibición NO son inventario
 * de la tienda (pueden ser fotos de piezas de terceros, con su crédito y permiso).
 * Cada sala (monedas, billetes, medallas) se divide en ÉPOCAS / CLASIFICACIONES,
 * y cada época tiene un PERSONAJE guía con vestimenta de su tiempo, que da la
 * bienvenida y narra las piezas en español e inglés.
 *
 * Modelo (tablas EXH_EPOCA y EXH_PIEZA en el producto final):
 *  EXH_EPOCA: id, sala, orden, activo, personajeBase,
 *             nombre{es,en}, periodo{es,en}, personaje{nombre{es,en}, imagen?, bienvenida{es,en}, audio{es?,en?}}
 *  EXH_PIEZA: id, epocaId, orden, estado (BORRADOR|PUBLICADA), titulo{es,en}, pais, anio, denominacion, material,
 *             fotos[{cara,src}], credito, permiso, descripcion{es,en}, dato{es,en}, audio{es?,en?},
 *             galeria[{tipo foto|video, src, leyenda{es,en}}], relacion (EDUCATIVA|SIMILAR|INVENTARIO),
 *             iaGenerado{es,en}, piezaCatalogoId?, version, creadaEn, actualizadaEn, actualizadaPor
 *  Relación con la tienda: EDUCATIVA (no está en la tienda), SIMILAR (hay una parecida a la venta)
 *  o INVENTARIO (es la misma pieza que está en el inventario/catálogo de la tienda).
 *  Las referencias a archivos (imagen, fotos, audio) apuntan al almacenamiento de medios:
 *   'medio:<id>' (subido) · 'assets/...' (archivo del sitio) · 'ilustracion' (dibujo de ejemplo del prototipo).
 */

export const IDIOMAS = ['es', 'en'];

export const SALAS = {
  monedas:  { id: 'monedas',  tipo: 'moneda',  nombre: { es: 'Monedas',  en: 'Coins' } },
  billetes: { id: 'billetes', tipo: 'billete', nombre: { es: 'Billetes', en: 'Banknotes' } },
  medallas: { id: 'medallas', tipo: 'medalla', nombre: { es: 'Medallas', en: 'Medals' } },
};
/** Máximo de épocas por sala: una por posición en la pared de la sala 3D. */
export const MAX_EPOCAS_POR_SALA = 4;

export const LIMITES_EXH = {
  titulo: 90, pais: 60, anio: 30, denominacion: 60, material: 40, credito: 160,
  descripcion: 1500, dato: 220,
  nombreEpoca: 40, periodo: 40, nombrePersonaje: 60, bienvenida: 400,
};

export const ARCHIVOS_EXH = {
  imagen: { tipos: ['image/jpeg', 'image/png', 'image/webp'], bytes: 8 * 1024 * 1024, ladoMax: 1600 },
  personaje: { tipos: ['image/png', 'image/webp'], bytes: 8 * 1024 * 1024, ladoMax: 1200 },
  video: { tipos: ['video/mp4', 'video/webm'], bytes: 50 * 1024 * 1024, segundosMax: 180 },
  audio: { tipos: ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm'], bytes: 10 * 1024 * 1024, segundosMax: 180 },
};

export const ESTADOS_EXH = {
  BORRADOR:  { nombre: 'Borrador',  clase: 'chip-borrador',  ayuda: 'Solo la ve el encargado.' },
  PUBLICADA: { nombre: 'Publicada', clase: 'chip-publicada', ayuda: 'Visible en la exhibición.' },
};

const REF_MEDIO = /^medio:[a-z0-9-]{6,64}$/i;
const REF_ASSET = /^assets\/[\w\-./]+\.(jpe?g|png|webp|svg|mp3|m4a|ogg|wav|mp4|webm)$/i;
export const esReferenciaValida = (ref, { ilustracion = false } = {}) =>
  REF_MEDIO.test(String(ref ?? '')) || REF_ASSET.test(String(ref ?? '')) || (ilustracion && ref === 'ilustracion');

const texto = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
const linea = (v, max) => texto(v, max).replace(/\s*\n\s*/g, ' ');
const bilingue = (v, max, fn = texto) => ({ es: fn(v?.es, max), en: fn(v?.en, max) });
const refONull = (v, op) => (esReferenciaValida(v, op) ? v : null);

/** Fotos y videos adicionales de una pieza (además de anverso, reverso y detalle). */
export const MAX_GALERIA = 8;
export const LIMITE_LEYENDA = 120;
export const RELACIONES = {
  EDUCATIVA: { nombre: 'Solo educativa', ayuda: 'La pieza no está en la tienda (por ejemplo, la foto es de otra colección).' },
  SIMILAR: { nombre: 'Hay una parecida a la venta', ayuda: 'Muestra el botón «Ver piezas parecidas en el catálogo».' },
  INVENTARIO: { nombre: 'La tienda tiene esta pieza', ayuda: 'Es la misma pieza del inventario. Si aún no tiene ficha, se puede crear y queda vinculada al guardarla.' },
};
export function normalizarGaleria(lista) {
  return (Array.isArray(lista) ? lista : [])
    .filter(g => ['foto', 'video'].includes(g?.tipo) && esReferenciaValida(g.src))
    .slice(0, MAX_GALERIA)
    .map(g => ({ tipo: g.tipo, src: g.src, leyenda: bilingue(g.leyenda, LIMITE_LEYENDA, linea) }));
}

/* ------------------------------ Épocas ------------------------------ */
export function normalizarEpoca(x = {}) {
  const L = LIMITES_EXH;
  const p = x.personaje ?? {};
  return {
    nombre: bilingue(x.nombre, L.nombreEpoca, linea),
    periodo: bilingue(x.periodo, L.periodo, linea),
    personaje: {
      nombre: bilingue(p.nombre, L.nombrePersonaje, linea),
      imagen: refONull(p.imagen),
      bienvenida: bilingue(p.bienvenida, L.bienvenida),
      audio: { es: refONull(p.audio?.es), en: refONull(p.audio?.en) },
    },
    activo: x.activo !== false,
  };
}
export function validarEpoca(e) {
  const r = {};
  if (!e.nombre.es) r['nombre.es'] = 'Escribe el nombre de la época en español.';
  if (!e.periodo.es) r['periodo.es'] = 'Indica el periodo que se muestra bajo el personaje.';
  if (!e.personaje.nombre.es) r['personaje.nombre.es'] = 'Escribe el nombre del personaje.';
  if (!e.personaje.bienvenida.es) r['personaje.bienvenida.es'] = 'Escribe el texto de bienvenida en español.';
  return r;
}

/* --------------------------- Piezas educativas --------------------------- */
export function normalizarPiezaEducativa(x = {}) {
  const L = LIMITES_EXH;
  const fotos = (Array.isArray(x.fotos) ? x.fotos : [])
    .filter(f => ['anverso', 'reverso', 'detalle'].includes(f?.cara) && esReferenciaValida(f.src, { ilustracion: true }))
    .slice(0, 3).map(f => ({ cara: f.cara, src: f.src }));
  return {
    epocaId: String(x.epocaId ?? '').trim(),
    titulo: bilingue(x.titulo, L.titulo, linea),
    pais: linea(x.pais, L.pais), anio: linea(x.anio, L.anio),
    denominacion: linea(x.denominacion, L.denominacion), material: linea(x.material, L.material),
    fotos,
    credito: linea(x.credito, L.credito),
    permiso: x.permiso === true,
    descripcion: bilingue(x.descripcion, L.descripcion),
    dato: bilingue(x.dato, L.dato, linea),
    audio: { es: refONull(x.audio?.es), en: refONull(x.audio?.en) },
    galeria: normalizarGaleria(x.galeria),
    iaGenerado: { es: !!x.iaGenerado?.es, en: !!x.iaGenerado?.en },
    ...relacionYPieza(x),
    estado: x.estado === 'PUBLICADA' ? 'PUBLICADA' : 'BORRADOR',
  };
}

/** Relación con la tienda. Datos antiguos con piezaCatalogoId y sin relación = SIMILAR. */
function relacionYPieza(x) {
  const id = x.piezaCatalogoId ? String(x.piezaCatalogoId).trim() : null;
  let relacion = RELACIONES[x.relacion] ? x.relacion : (id ? 'SIMILAR' : 'EDUCATIVA');
  if (relacion === 'EDUCATIVA') return { relacion, piezaCatalogoId: null };
  return { relacion, piezaCatalogoId: id };
}

/** Errores que impiden guardar (incluso como borrador). */
export function validarPiezaEducativa(p) {
  const e = {};
  if (!p.epocaId) e.epocaId = 'Elige la época o clasificación.';
  if (!p.titulo.es) e['titulo.es'] = 'Escribe el título en español.';
  if (p.relacion === 'SIMILAR' && !p.piezaCatalogoId) e.piezaCatalogoId = 'Elige la pieza parecida del catálogo.';
  return e;
}

/**
 * Requisitos para PUBLICAR. Se muestran como lista de verificación en el formulario.
 * El inglés y el audio son recomendables, no obligatorios (si falta el audio, se narra con la voz del navegador).
 */
export function requisitosPublicacion(p) {
  return [
    { clave: 'titulo', ok: !!p.titulo.es, texto: 'Título en español' },
    { clave: 'foto', ok: p.fotos.some(f => f.cara === 'anverso'), texto: 'Foto principal (anverso o frente)' },
    { clave: 'credito', ok: !!p.credito, texto: 'Crédito o fuente de la imagen' },
    { clave: 'permiso', ok: p.permiso, texto: 'Permiso de uso de la imagen confirmado' },
    { clave: 'descripcion', ok: p.descripcion.es.length >= 40, texto: 'Descripción en español (mínimo 40 caracteres)' },
  ];
}
export function recomendaciones(p) {
  return [
    { clave: 'ingles', ok: !!(p.titulo.en && p.descripcion.en), texto: 'Título y descripción en inglés' },
    { clave: 'audioEs', ok: !!p.audio.es, texto: 'Audio de narración en español (si falta, se usa la voz del navegador)' },
    { clave: 'audioEn', ok: !!p.audio.en, texto: 'Audio de narración en inglés (si falta, se usa la voz del navegador)' },
    { clave: 'reverso', ok: p.fotos.some(f => f.cara === 'reverso'), texto: 'Foto del reverso (permite girar la pieza)' },
  ];
}
export const puedePublicarse = (p) => requisitosPublicacion(p).every(r => r.ok);

/** Texto a mostrar/narrar en un idioma, con respaldo al español. */
export function enIdioma(valor, idioma) {
  if (!valor) return { texto: '', idioma: 'es', respaldo: false };
  if (idioma === 'en' && valor.en) return { texto: valor.en, idioma: 'en', respaldo: false };
  return { texto: valor.es ?? '', idioma: 'es', respaldo: idioma === 'en' };
}

/** Guion de narración de una pieza: título, descripción y dato curioso. */
export function guionPieza(p, idioma) {
  const t = enIdioma(p.titulo, idioma), d = enIdioma(p.descripcion, idioma), x = enIdioma(p.dato, idioma);
  const lang = d.idioma;
  const sabias = lang === 'en' ? 'Did you know? ' : '¿Sabías que…? ';
  return { idioma: lang, texto: [t.texto + '.', d.texto, x.texto ? sabias + x.texto : ''].filter(Boolean).join(' ') };
}

/* ------------------------------ Datos iniciales ------------------------------ */
const E = (id, sala, orden, personajeBase, nombre, periodo, personaje, bienvenida) => ({
  id, sala, orden, activo: true, personajeBase,
  nombre, periodo,
  personaje: { nombre: personaje, imagen: null, bienvenida, audio: { es: null, en: null } },
});

/** Épocas y clasificaciones pedidas por el cliente (textos editables desde el panel). */
export const EPOCAS_INICIALES = [
  E('mo-antiguas', 'monedas', 1, 'romano', { es: 'Antiguas', en: 'Ancient' }, { es: 'Hasta 1450', en: 'Up to 1450' },
    { es: 'Lucio, mercader romano', en: 'Lucius, a Roman merchant' },
    { es: 'Salve, viajero. Soy Lucio, mercader de Roma. En mi tiempo las monedas se acuñaban a golpe de martillo, entre dos cuños de metal; por eso no hay dos iguales. Acércate a ver las que llevo en mi bolsa.',
      en: 'Greetings, traveler. I am Lucius, a merchant from Rome. In my time coins were struck by hammer between two metal dies, so no two are alike. Come and see the ones I carry in my purse.' }),
  E('mo-modernas', 'monedas', 2, 'colonial', { es: 'Modernas', en: 'Early modern' }, { es: '1451 – 1800', en: '1451 – 1800' },
    { es: 'Doña Mariana, vecina de la Real Audiencia', en: 'Doña Mariana, a colonial resident' },
    { es: 'Bienvenidos. En la época colonial usábamos reales y escudos de plata y oro. Las primeras monedas de las cecas americanas eran irregulares, las llamaban macuquinas; luego llegaron las acuñadas a máquina, redondas y con canto.',
      en: 'Welcome. In colonial times we used silver reales and gold escudos. The first coins from the American mints were irregular, called cobs; later came machine-struck coins, round and with an edge.' }),
  E('mo-siglo-xix', 'monedas', 3, 'decimononico', { es: 'Siglo XIX', en: '19th century' }, { es: '1801 – 1900', en: '1801 – 1900' },
    { es: 'Don Vicente, comerciante de Guayaquil', en: 'Don Vicente, a Guayaquil trader' },
    { es: 'Buenas tardes. Tras la independencia, las nuevas repúblicas acuñaron sus propias monedas con sus escudos. En 1884 nació el sucre ecuatoriano. ¿Me acompaña a ver la colección?',
      en: 'Good afternoon. After independence, the new republics struck their own coins bearing their coats of arms. The Ecuadorian sucre was born in 1884. Will you join me to see the collection?' }),
  E('mo-siglo-xx', 'monedas', 4, 'siglo20', { es: 'Siglo XX', en: '20th century' }, { es: '1901 – 2000', en: '1901 – 2000' },
    { es: 'Rosa, maestra guayaquileña', en: 'Rosa, a teacher from Guayaquil' },
    { es: 'Hola. En el siglo veinte la plata fue reemplazada por níquel, cobre y otras aleaciones. En el año 2000 el Ecuador adoptó el dólar y el sucre pasó a ser una pieza de colección.',
      en: 'Hello. In the twentieth century silver was replaced by nickel, copper and other alloys. In the year 2000 Ecuador adopted the US dollar and the sucre became a collector’s item.' }),
  E('bi-bancos-privados', 'billetes', 1, 'banquero', { es: 'Bancos privados', en: 'Private banks' }, { es: 'Siglo XIX', en: '19th century' },
    { es: 'Don Aurelio, banquero', en: 'Don Aurelio, a banker' },
    { es: 'Pase usted. En el siglo diecinueve los bancos privados emitían sus propios billetes, prometiendo cambiarlos por monedas de metal. Cada banco tenía sus diseños y sus firmas.',
      en: 'Please come in. In the nineteenth century private banks issued their own banknotes, promising to exchange them for metal coins. Each bank had its own designs and signatures.' }),
  E('bi-centrales-papel', 'billetes', 2, 'cajera', { es: 'Bancos centrales · papel', en: 'Central banks · paper' }, { es: 'Siglo XX', en: '20th century' },
    { es: 'Elena, cajera del Banco Central', en: 'Elena, a central bank cashier' },
    { es: 'Bienvenidos. Con la creación de los bancos centrales, cada país pasó a tener un solo emisor de billetes. El Banco Central del Ecuador se fundó en 1927. Fíjense en sus marcas de agua y grabados.',
      en: 'Welcome. With the creation of central banks, each country came to have a single issuer of banknotes. The Central Bank of Ecuador was founded in 1927. Notice their watermarks and engravings.' }),
  E('bi-centrales-polimero', 'billetes', 3, 'disenadora', { es: 'Bancos centrales · híbridos y polímeros', en: 'Central banks · hybrid and polymer' }, { es: 'Desde 1988', en: 'Since 1988' },
    { es: 'Sofía, diseñadora de billetes', en: 'Sofía, a banknote designer' },
    { es: 'Hola. Hoy muchos billetes son de polímero, un plástico resistente con ventanas transparentes; Australia fue pionera en 1988. Los híbridos combinan papel de algodón y polímero.',
      en: 'Hi. Today many banknotes are made of polymer, a durable plastic with clear windows; Australia pioneered it in 1988. Hybrid notes combine cotton paper and polymer.' }),
  E('me-siglo-xix', 'medallas', 1, 'coronel', { es: 'Siglo XIX', en: '19th century' }, { es: '1801 – 1900', en: '1801 – 1900' },
    { es: 'Coronel Andrade', en: 'Colonel Andrade' },
    { es: 'A sus órdenes. En mi siglo las medallas premiaban el valor militar y conmemoraban las gestas de la independencia. Se grababan a mano en bronce, plata y oro.',
      en: 'At your service. In my century medals rewarded military valor and commemorated the deeds of independence. They were hand-engraved in bronze, silver and gold.' }),
  E('me-siglo-xx', 'medallas', 2, 'atleta', { es: 'Siglo XX', en: '20th century' }, { es: '1901 – 2000', en: '1901 – 2000' },
    { es: 'Clara, atleta', en: 'Clara, an athlete' },
    { es: '¡Hola! En el siglo veinte las medallas celebraron deportes, aniversarios y obras públicas. Se produjeron en serie, pero cada una guarda la memoria de un acontecimiento.',
      en: 'Hi! In the twentieth century medals celebrated sports, anniversaries and public works. They were mass-produced, yet each one keeps the memory of an event.' }),
  E('me-siglo-xxi', 'medallas', 3, 'coleccionista', { es: 'Siglo XXI', en: '21st century' }, { es: 'Desde 2001', en: 'Since 2001' },
    { es: 'Mateo, coleccionista', en: 'Mateo, a collector' },
    { es: 'Bienvenidos. Las medallas actuales tienen acabados espejo, color y ediciones limitadas con certificado. Les muestro algunas de mis favoritas.',
      en: 'Welcome. Today’s medals feature mirror finishes, color and limited editions with certificates. Let me show you some of my favorites.' }),
];

/** Piezas de ejemplo (marcadas como ejemplo; el cliente las reemplaza desde el panel). */
const P = (id, epocaId, orden, titulo, datos, descripcion, dato, fotos) => ({
  id, epocaId, orden, estado: 'PUBLICADA', ejemplo: true, titulo, ...datos, fotos,
  credito: 'Ejemplo del prototipo · reemplazar por la fuente real', permiso: true,
  descripcion, dato, audio: { es: null, en: null }, iaGenerado: { es: false, en: false }, piezaCatalogoId: null, version: 1,
});
const ILU = [{ cara: 'anverso', src: 'ilustracion' }, { cara: 'reverso', src: 'ilustracion' }];
export const PIEZAS_EJEMPLO = [
  P('x-denario', 'mo-antiguas', 1, { es: 'Denario romano', en: 'Roman denarius' }, { pais: 'Roma', anio: 'Siglo I', denominacion: '1 Denario', material: 'Plata' },
    { es: 'El denario fue la moneda de plata más usada del Imperio romano. En su anverso solía aparecer el retrato del emperador, una forma de recordar a todos quién gobernaba. Con él se pagaban salarios de soldados y el comercio diario.',
      en: 'The denarius was the most widely used silver coin of the Roman Empire. Its obverse usually showed the emperor’s portrait, a way of reminding everyone who ruled. Soldiers’ wages and daily trade were paid with it.' },
    { es: 'La palabra «dinero» viene del latín denarius.', en: 'The Spanish word “dinero” (money) comes from the Latin denarius.' }, ILU),
  P('x-8-escudos', 'mo-modernas', 1, { es: '8 escudos de Fernando VI', en: '8 escudos of Ferdinand VI' }, { pais: 'Chile', anio: '1751', denominacion: '8 Escudos', material: 'Oro' },
    { es: 'Moneda de oro acuñada en Santiago de Chile durante el reinado de Fernando VI. Las piezas de 8 escudos eran las de mayor valor de su época y se usaban en grandes transacciones entre comerciantes del imperio español.',
      en: 'Gold coin struck in Santiago, Chile, during the reign of Ferdinand VI. The 8 escudos pieces were the highest-value coins of their time and were used in large transactions among merchants of the Spanish empire.' },
    { es: 'Este ejemplar está protegido en una cápsula de certificación, como hacen los coleccionistas con las piezas valiosas.', en: 'This specimen is sealed in a grading holder, as collectors do with valuable pieces.' },
    [{ cara: 'anverso', src: 'assets/piezas/mo-chl-1751-a.jpg' }, { cara: 'reverso', src: 'assets/piezas/mo-chl-1751-r.jpg' }, { cara: 'detalle', src: 'assets/piezas/mo-chl-1751-c.jpg' }]),
  P('x-20-reales', 'mo-siglo-xix', 1, { es: '20 reales de vellón', en: '20 reales de vellón' }, { pais: 'España', anio: '1809', denominacion: '20 Reales', material: 'Plata' },
    { es: 'Acuñada en Madrid en 1809, durante el gobierno de José Bonaparte. Su historia recuerda los años de la invasión napoleónica a España, que encendieron los movimientos de independencia en América.',
      en: 'Struck in Madrid in 1809, under Joseph Bonaparte. Its story recalls the years of the Napoleonic invasion of Spain, which sparked the independence movements in the Americas.' },
    { es: 'La «M» coronada indica que fue acuñada en la ceca de Madrid.', en: 'The crowned “M” shows it was struck at the Madrid mint.' },
    [{ cara: 'anverso', src: 'assets/piezas/mo-esp-1809-a.jpg' }, { cara: 'reverso', src: 'assets/piezas/mo-esp-1809-r.jpg' }]),
  P('x-set-2000', 'mo-siglo-xx', 1, { es: 'Último set del sucre', en: 'The last sucre set' }, { pais: 'Ecuador', anio: '2000', denominacion: 'Set de monedas', material: '' },
    { es: 'Cartilla oficial con las monedas del año 2000, el año en que el Ecuador cambió el sucre por el dólar. Es un recuerdo de una de las transformaciones económicas más importantes del país.',
      en: 'Official set with the coins of the year 2000, when Ecuador replaced the sucre with the US dollar. It is a reminder of one of the most important economic changes in the country.' },
    { es: 'El sucre circuló durante 116 años, de 1884 a 2000.', en: 'The sucre circulated for 116 years, from 1884 to 2000.' },
    [{ cara: 'anverso', src: 'assets/piezas/lmo-ecu-2000-a.jpg' }, { cara: 'reverso', src: 'assets/piezas/lmo-ecu-2000-r.jpg' }]),
  P('x-billete-privado', 'bi-bancos-privados', 1, { es: 'Billete de banco privado', en: 'Private bank note' }, { pais: 'Ecuador', anio: 'Siglo XIX', denominacion: '1 Peso', material: 'Papel' },
    { es: 'Antes de los bancos centrales, cada banco imprimía sus billetes. Su valor dependía de la confianza del público en que el banco podría cambiarlos por monedas de plata u oro.',
      en: 'Before central banks, each bank printed its own notes. Their value depended on the public’s trust that the bank could exchange them for silver or gold coins.' },
    { es: 'Muchos billetes llevaban firmas a mano del gerente y del cajero.', en: 'Many notes carried hand signatures of the manager and the cashier.' }, ILU),
  P('x-medalla-xix', 'me-siglo-xix', 1, { es: 'Medalla conmemorativa', en: 'Commemorative medal' }, { pais: 'Ecuador', anio: 'Siglo XIX', denominacion: 'Medalla', material: 'Bronce' },
    { es: 'Las medallas del siglo diecinueve conmemoraban batallas, próceres y fechas patrias. Eran entregadas en ceremonias oficiales y se conservaban como recuerdo familiar.',
      en: 'Nineteenth-century medals commemorated battles, national heroes and patriotic dates. They were awarded at official ceremonies and kept as family heirlooms.' },
    { es: 'A diferencia de una moneda, una medalla no tiene valor de cambio: su valor es simbólico.', en: 'Unlike a coin, a medal has no exchange value: its value is symbolic.' }, ILU),
];

export function exhibicionInicial(fecha) {
  return {
    version: 1,
    epocas: structuredClone(EPOCAS_INICIALES).map(e => ({ ...e, actualizadaEn: fecha })),
    piezas: structuredClone(PIEZAS_EJEMPLO).map(p => ({ ...p, creadaEn: fecha, actualizadaEn: fecha, actualizadaPor: 'Sistema' })),
  };
}

export const porOrden = (a, b) => (a.orden ?? 0) - (b.orden ?? 0);
