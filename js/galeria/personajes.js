/**
 * Personajes guía predeterminados (ilustraciones vectoriales originales).
 * Son PROVISIONALES: el encargado puede subir la imagen definitiva de cada personaje
 * (PNG o WebP con fondo transparente, p. ej. creada con IA o por un ilustrador).
 *
 * Cada SVG incluye grupos con clase `ojos` (parpadeo) y `boca` (habla) que el CSS anima
 * mientras el personaje narra. Las imágenes subidas se animan solo con el cuerpo entero.
 */

const PIEL = { clara: '#f2caa6', media: '#d9a079', morena: '#b07a52', oscura: '#7c5134' };
const svg = (cuerpo) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 420" class="personaje-svg">${cuerpo}</svg>`;

/* ---------- piezas reutilizables ---------- */
const sombra = '<ellipse cx="100" cy="410" rx="58" ry="8" fill="#000" opacity=".28"/>';
const piernas = (c, desde = 300) => `<rect x="79" y="${desde}" width="18" height="${400 - desde}" rx="7" fill="${c}"/><rect x="103" y="${desde}" width="18" height="${400 - desde}" rx="7" fill="${c}"/>`;
const zapatos = (c) => `<ellipse cx="86" cy="402" rx="15" ry="6.5" fill="${c}"/><ellipse cx="114" cy="402" rx="15" ry="6.5" fill="${c}"/>`;
const brazo = (lado, c, mano, { alto = false } = {}) => {
  const [x0, x1, xm] = lado === 'i' ? [64, 50, 54] : [136, 150, 148];
  const yFin = alto ? 225 : 285, ctrl = alto ? 205 : 230;
  const xf = alto ? (lado === 'i' ? 70 : 128) : xm;
  return `<path d="M${x0} 166 Q${x1} ${ctrl} ${xf} ${yFin}" stroke="${c}" stroke-width="21" stroke-linecap="round" fill="none"/><circle cx="${xf}" cy="${yFin + 4}" r="9" fill="${mano}"/>`;
};
const cuello = (p) => `<rect x="91" y="126" width="18" height="22" rx="6" fill="${p}"/>`;
function cabeza(p, { barba = null, bigote = null, lentes = false, mejillas = true } = {}) {
  return `<circle cx="68" cy="103" r="6.5" fill="${p}"/><circle cx="132" cy="103" r="6.5" fill="${p}"/>
  <circle cx="100" cy="100" r="32" fill="${p}"/>
  ${mejillas ? '<circle cx="84" cy="112" r="5" fill="#e88" opacity=".28"/><circle cx="116" cy="112" r="5" fill="#e88" opacity=".28"/>' : ''}
  <path d="M83 90 q5 -4 10 0 M107 90 q5 -4 10 0" stroke="#3b2a20" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <g class="ojos"><ellipse cx="88" cy="99" rx="3.3" ry="3.8" fill="#24180f"/><ellipse cx="112" cy="99" rx="3.3" ry="3.8" fill="#24180f"/></g>
  <path d="M100 102 q-3 6 0 8" stroke="#00000033" stroke-width="2" fill="none" stroke-linecap="round"/>
  ${barba ? `<path d="M74 104 Q76 136 100 138 Q124 136 126 104 Q118 124 100 124 Q82 124 74 104Z" fill="${barba}"/>` : ''}
  ${bigote ? `<path d="M88 114 Q100 108 112 114 Q100 116 88 114Z" fill="${bigote}"/>` : ''}
  <g class="boca"><ellipse cx="100" cy="119" rx="7" ry="2.4" fill="#7a3328"/></g>
  ${lentes ? '<g fill="none" stroke="#2a2a2a" stroke-width="2.2"><circle cx="88" cy="99" r="8"/><circle cx="112" cy="99" r="8"/><path d="M96 99 h8"/></g>' : ''}`;
}
const pelo = {
  corto: (c) => `<path d="M68 98 Q66 62 100 60 Q134 62 132 98 Q128 78 112 74 Q100 82 84 76 Q72 80 68 98Z" fill="${c}"/>`,
  canoso: (c) => `<path d="M68 102 Q64 86 72 80 Q76 92 80 86 M132 102 Q136 86 128 80 Q124 92 120 86" stroke="${c}" stroke-width="8" fill="none" stroke-linecap="round"/>`,
  mono: (c) => `<path d="M68 100 Q64 62 100 60 Q136 62 132 100 Q126 76 100 74 Q74 76 68 100Z" fill="${c}"/><circle cx="100" cy="58" r="15" fill="${c}"/>`,
  bob: (c) => `<path d="M66 122 Q58 64 100 60 Q142 64 134 122 Q130 106 130 92 Q120 74 100 74 Q80 74 70 92 Q70 106 66 122Z" fill="${c}"/>`,
  ondas: (c) => `<path d="M64 112 Q56 62 100 58 Q144 62 136 112 Q134 100 128 96 Q130 84 118 78 Q100 72 84 80 Q70 86 72 96 Q66 100 64 112Z" fill="${c}"/><circle cx="66" cy="112" r="7" fill="${c}"/><circle cx="134" cy="112" r="7" fill="${c}"/>`,
  coleta: (c) => `<path d="M68 100 Q64 62 100 60 Q136 62 132 100 Q126 78 100 76 Q74 78 68 100Z" fill="${c}"/><path d="M130 84 Q156 100 146 140 Q140 112 128 100Z" fill="${c}"/>`,
};
const sombrero = {
  copa: (c, banda = '#6b1f1f') => `<rect x="74" y="28" width="52" height="40" rx="4" fill="${c}"/><rect x="74" y="56" width="52" height="7" fill="${banda}"/><ellipse cx="100" cy="68" rx="40" ry="7" fill="${c}"/>`,
  laurel: () => `<g fill="#6f8f3a">${[[-28, 86], [-22, 76], [-14, 69], [-5, 65], [5, 65], [14, 69], [22, 76], [28, 86]].map(([dx, y], i) => `<ellipse cx="${100 + dx}" cy="${y}" rx="7" ry="3.4" transform="rotate(${dx * 1.5} ${100 + dx} ${y})"/>`).join('')}</g>`,
  kepi: (c) => `<path d="M72 76 L76 44 L124 44 L128 76Z" fill="${c}"/><rect x="72" y="70" width="56" height="7" fill="#c4a265"/><path d="M70 77 Q100 92 132 77 L130 82 Q100 96 70 82Z" fill="#1a1a1a"/><circle cx="100" cy="56" r="5" fill="#c4a265"/>`,
  cloche: (c) => `<path d="M64 98 Q62 56 100 54 Q138 56 136 98 Q120 84 100 84 Q80 84 64 98Z" fill="${c}"/><path d="M66 90 Q100 78 134 90" stroke="#c4a265" stroke-width="4" fill="none"/>`,
  peineta: () => `<path d="M80 60 Q100 30 120 60" fill="#3b2414"/><path d="M84 58 Q100 40 116 58" fill="none" stroke="#c4a265" stroke-width="2"/>`,
};

/* ---------- personajes ---------- */
const PERSONAJES = {
  romano: () => {
    const p = PIEL.media;
    return svg(`${sombra}${piernas(p, 350)}${zapatos('#7a5230')}
      <path d="M78 402 l-6 -40 M122 402 l6 -40" stroke="#7a5230" stroke-width="3"/>
      ${brazo('i', '#efe9dc', p)}${brazo('d', p, p)}
      <path d="M62 160 Q100 146 138 160 L132 366 Q100 376 68 366Z" fill="#efe9dc"/>
      <path d="M66 162 Q96 200 132 360 L118 364 Q90 214 64 176Z" fill="#9c2f2a"/>
      <path d="M72 230 Q100 240 128 228 M70 300 Q100 312 130 298" stroke="#d6cdb8" stroke-width="2" fill="none"/>
      <g transform="translate(150 292)"><path d="M-10 0 Q0 -16 10 0 Q12 16 0 18 Q-12 16 -10 0Z" fill="#7a5230"/><circle cx="0" cy="-3" r="3" fill="#c4a265"/></g>
      ${cuello(p)}${cabeza(p)}${pelo.corto('#3a2a1c')}${sombrero.laurel()}`);
  },
  colonial: () => {
    const p = PIEL.clara;
    return svg(`${sombra}
      <path d="M100 236 Q36 262 30 402 L170 402 Q164 262 100 236Z" fill="#8e2b33"/>
      <path d="M100 236 Q70 300 66 402 M100 236 Q130 300 134 402" stroke="#6e1f26" stroke-width="2" fill="none"/>
      <path d="M44 360 Q100 380 156 360" stroke="#c4a265" stroke-width="5" fill="none"/>
      ${brazo('i', '#8e2b33', p)}${brazo('d', '#8e2b33', p, { alto: true })}
      <path d="M70 160 Q100 148 130 160 L122 244 Q100 252 78 244Z" fill="#8e2b33"/>
      <path d="M64 158 Q100 186 136 158 Q132 176 100 196 Q68 176 64 158Z" fill="#f4ecd8" opacity=".95"/>
      <g transform="translate(128 226)"><path d="M0 0 L28 -30 L34 -24Z M0 0 L14 -38 L22 -36Z M0 0 L-2 -40 L6 -40Z" fill="#2c1b10"/></g>
      ${cuello(p)}${cabeza(p)}${pelo.mono('#2f1d12')}${sombrero.peineta()}`);
  },
  decimononico: () => {
    const p = PIEL.morena;
    return svg(`${sombra}${piernas('#3b3b40', 300)}${zapatos('#141414')}
      ${brazo('i', '#1f3d33', p)}${brazo('d', '#1f3d33', p)}
      <path d="M64 160 Q100 148 136 160 L134 330 L108 330 L100 250 L92 330 L66 330Z" fill="#1f3d33"/>
      <path d="M92 150 L100 200 L108 150Z" fill="#f4efe2"/><path d="M92 152 Q100 162 108 152 L104 166 L96 166Z" fill="#7d1d1d"/>
      <path d="M86 150 L100 210 L80 170Z M114 150 L100 210 L120 170Z" fill="#163029"/>
      <path d="M152 290 L164 404" stroke="#3a2414" stroke-width="4"/><circle cx="152" cy="290" r="5" fill="#c4a265"/>
      ${cuello(p)}${cabeza(p, { bigote: '#2a1a10' })}${pelo.corto('#2a1a10')}${sombrero.copa('#16161a')}`);
  },
  siglo20: () => {
    const p = PIEL.media;
    return svg(`${sombra}${piernas(p, 330)}${zapatos('#6b2a2a')}
      ${brazo('i', '#d7b98a', p)}${brazo('d', '#d7b98a', p)}
      <path d="M72 160 Q100 150 128 160 L126 240 L150 340 L50 340 L74 240Z" fill="#2f6f8f"/>
      <path d="M50 340 Q100 350 150 340" stroke="#1f5670" stroke-width="3" fill="none"/>
      <path d="M68 160 Q100 152 132 160 L130 250 L112 250 L100 178 L88 250 L70 250Z" fill="#d7b98a"/>
      <circle cx="100" cy="200" r="2.6" fill="#8a6a3e"/><circle cx="100" cy="220" r="2.6" fill="#8a6a3e"/>
      <g transform="translate(150 300)"><rect x="-14" y="0" width="28" height="22" rx="4" fill="#5a3320"/><path d="M-8 0 Q0 -12 8 0" stroke="#5a3320" stroke-width="3" fill="none"/></g>
      ${cuello(p)}${cabeza(p)}${pelo.ondas('#4a2c1a')}`);
  },
  banquero: () => {
    const p = PIEL.clara;
    return svg(`${sombra}${piernas('#55555c', 300)}${zapatos('#141414')}
      ${brazo('i', '#2a2a30', p)}${brazo('d', '#2a2a30', p, { alto: true })}
      <path d="M64 160 Q100 148 136 160 L134 326 L66 326Z" fill="#2a2a30"/>
      <path d="M84 156 L100 260 L116 156 Q112 150 100 150 Q88 150 84 156Z" fill="#7a5a2e"/>
      <path d="M92 150 L100 176 L108 150Z" fill="#fff"/><path d="M95 156 L100 174 L105 156Z" fill="#203040"/>
      <path d="M90 214 Q100 226 112 210" stroke="#c4a265" stroke-width="2" fill="none"/><circle cx="112" cy="210" r="3" fill="#c4a265"/>
      <g transform="translate(116 206) rotate(-12)"><rect x="0" y="0" width="34" height="42" rx="3" fill="#6b1f1f"/><rect x="4" y="4" width="26" height="34" fill="#f2ead6"/><path d="M8 12h18 M8 18h18 M8 24h12" stroke="#8a7a5e" stroke-width="1.6"/></g>
      ${cuello(p)}${cabeza(p, { barba: '#8a8a8a', bigote: '#9a9a9a' })}${pelo.canoso('#a8a8a8')}${sombrero.copa('#1c1c20', '#1c1c20')}`);
  },
  cajera: () => {
    const p = PIEL.morena;
    return svg(`${sombra}${piernas(p, 344)}${zapatos('#2a1a10')}
      ${brazo('i', '#5b4a7a', p)}${brazo('d', '#5b4a7a', p, { alto: true })}
      <path d="M70 160 Q100 150 130 160 L132 350 L68 350Z" fill="#5b4a7a"/>
      <path d="M86 152 L100 174 L114 152 L108 186 L92 186Z" fill="#f2ecdf"/>
      <path d="M70 246 H130" stroke="#3f3258" stroke-width="5"/>
      <g transform="translate(112 202) rotate(-8)"><rect x="0" y="0" width="44" height="22" rx="2" fill="#7da37a"/><rect x="5" y="4" width="34" height="14" fill="none" stroke="#3f6a3c" stroke-width="1.5"/><circle cx="22" cy="11" r="4" fill="#3f6a3c"/></g>
      ${cuello(p)}${cabeza(p)}${pelo.bob('#1e140d')}${sombrero.cloche('#7a3b3b')}`);
  },
  disenadora: () => {
    const p = PIEL.oscura;
    return svg(`${sombra}${piernas('#1f2a44', 300)}${zapatos('#f2f2f2')}
      ${brazo('i', '#c4a265', p)}${brazo('d', '#c4a265', p, { alto: true })}
      <path d="M66 160 Q100 150 134 160 L132 300 L68 300Z" fill="#c4a265"/>
      <path d="M88 154 L100 300 L112 154 Q106 150 100 150 Q94 150 88 154Z" fill="#1a1a1a"/>
      <path d="M86 156 L100 230 L78 176Z M114 156 L100 230 L122 176Z" fill="#a98a4e"/>
      <g transform="translate(108 196) rotate(-10)"><rect x="0" y="0" width="40" height="54" rx="5" fill="#222"/><rect x="3" y="4" width="34" height="44" rx="2" fill="#7fc4d6"/><rect x="8" y="16" width="24" height="12" rx="2" fill="#e8f6fa"/></g>
      ${cuello(p)}${cabeza(p, { lentes: true })}${pelo.coleta('#120c08')}`);
  },
  coronel: () => {
    const p = PIEL.media;
    return svg(`${sombra}${piernas('#e8e2d4', 300)}
      <rect x="76" y="352" width="24" height="52" rx="6" fill="#141414"/><rect x="100" y="352" width="24" height="52" rx="6" fill="#141414"/>
      ${brazo('i', '#1d2f5a', p)}${brazo('d', '#1d2f5a', p)}
      <path d="M64 160 Q100 148 136 160 L134 312 L66 312Z" fill="#1d2f5a"/>
      <rect x="56" y="152" width="26" height="12" rx="5" fill="#c4a265"/><rect x="118" y="152" width="26" height="12" rx="5" fill="#c4a265"/>
      <path d="M70 168 L132 288" stroke="#b02a2a" stroke-width="14"/>
      <path d="M100 160 V310" stroke="#c4a265" stroke-width="2" stroke-dasharray="1 12"/>
      <g><rect x="76" y="186" width="6" height="12" fill="#b02a2a"/><circle cx="79" cy="204" r="6" fill="#c4a265"/><rect x="88" y="186" width="6" height="12" fill="#2a5ab0"/><circle cx="91" cy="204" r="6" fill="#d0d0d0"/></g>
      <rect x="66" y="290" width="68" height="10" fill="#141414"/><rect x="94" y="288" width="12" height="14" fill="#c4a265"/>
      ${cuello(p)}${cabeza(p, { bigote: '#1e140d' })}${pelo.corto('#1e140d')}${sombrero.kepi('#1d2f5a')}`);
  },
  atleta: () => {
    const p = PIEL.morena;
    return svg(`${sombra}${piernas('#f2f2f2', 300)}${zapatos('#d33')}
      <path d="M79 300 h18 v40 h-18Z M103 300 h18 v40 h-18Z" fill="#1d4a8a"/>
      ${brazo('i', '#1d4a8a', p)}${brazo('d', '#1d4a8a', p, { alto: true })}
      <path d="M66 160 Q100 150 134 160 L132 304 L68 304Z" fill="#1d4a8a"/>
      <path d="M100 150 V304" stroke="#e8e8e8" stroke-width="3"/><path d="M66 200 L134 200" stroke="#fff" stroke-width="5" opacity=".9"/>
      <path d="M88 148 L100 214 L112 148" stroke="#c8202a" stroke-width="6" fill="none"/><circle cx="100" cy="222" r="12" fill="#c4a265" stroke="#9c7c3e" stroke-width="2"/><text x="100" y="227" text-anchor="middle" font-size="12" font-weight="700" fill="#7a5a22" font-family="Georgia">1</text>
      ${cuello(p)}${cabeza(p)}${pelo.coleta('#1a120c')}`);
  },
  coleccionista: () => {
    const p = PIEL.clara;
    return svg(`${sombra}${piernas('#35558a', 300)}${zapatos('#5a3320')}
      ${brazo('i', '#7a2f3a', p)}${brazo('d', '#7a2f3a', p, { alto: true })}
      <path d="M66 160 Q100 150 134 160 L132 306 L68 306Z" fill="#7a2f3a"/>
      <path d="M66 296 H132" stroke="#5e2330" stroke-width="10"/><path d="M90 152 Q100 166 110 152" stroke="#5e2330" stroke-width="7" fill="none"/>
      <g transform="translate(130 198)"><circle cx="10" cy="0" r="16" fill="#cfe6f0" fill-opacity=".55" stroke="#3a2a1c" stroke-width="4"/><path d="M-2 12 L-16 30" stroke="#3a2a1c" stroke-width="6" stroke-linecap="round"/><circle cx="10" cy="0" r="8" fill="#c4a265" opacity=".8"/></g>
      ${cuello(p)}${cabeza(p, { lentes: true, barba: '#6b4a2e' })}${pelo.corto('#6b4a2e')}`);
  },
};

export const CLAVES_PERSONAJE = Object.keys(PERSONAJES);
const cache = new Map();

/** SVG (texto) de un personaje predeterminado. */
export function svgPersonaje(clave) { return (PERSONAJES[clave] ?? PERSONAJES.coleccionista)(); }
/** Data URL del personaje predeterminado (para <img> en la sala 3D y miniaturas). */
export function urlPersonaje(clave) {
  if (!cache.has(clave)) cache.set(clave, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgPersonaje(clave)));
  return cache.get(clave);
}
