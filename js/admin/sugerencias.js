/**
 * Preparación para la catalogación asistida (Gemini, fase siguiente).
 * Lógica PURA: recibe sugerencias estructuradas { campo: valor } y decide qué
 * aplicar al formulario manual existente, sin reconstruirlo. Nada aquí llama
 * a un servicio de IA ni inventa sugerencias.
 *
 * Reglas:
 *  - Solo campos que aplican al tipo y que la IA puede proponer (nunca precio,
 *    calidad, fecha de ingreso ni existencias: los define el encargado).
 *  - Valores de catálogos (material, graduador, países) solo si el id existe y
 *    está activo; nunca se sustituye un valor desconocido por otro parecido.
 *  - Se guarda el valor anterior para poder descartar la sugerencia.
 */
import { aplica } from '../servicios/adaptadores.js';

export const CAMPOS_SUGERIBLES = Object.freeze([
  'nombre', 'denominacion', 'codigoCatalogo', 'anioInicio', 'anioFin', 'era', 'periodo', 'tipoEmision', 'tipoEmisor',
  'tipoMedalla', 'idMaterial', 'idGraduador', 'pesoGramos', 'fineza', 'descripcion', 'paises',
]);
const DE_CATALOGO = { idMaterial: 'materiales', idGraduador: 'graduadores' };

/**
 * @param valores      valores actuales del formulario
 * @param sugerencias  { campo: valor } (p. ej. respuesta futura del backend)
 * @param catalogos    { materiales, graduadores, paises } con { id, activo }
 * @returns { valores, sugeridos: { campo: { anterior, sugerido } }, ignorados: [{ campo, motivo }] }
 */
export function fusionarSugerencias(valores, sugerencias, catalogos = {}) {
  const nuevos = { ...valores };
  const sugeridos = {};
  const ignorados = [];
  const activo = (lista, id) => (catalogos[lista] ?? []).some((r) => r.id === Number(id) && r.activo);
  for (const [campo, valor] of Object.entries(sugerencias ?? {})) {
    if (!CAMPOS_SUGERIBLES.includes(campo)) { ignorados.push({ campo, motivo: 'No se acepta como sugerencia.' }); continue; }
    if (!aplica(campo, valores.tipo)) { ignorados.push({ campo, motivo: 'No aplica a este tipo de pieza.' }); continue; }
    if (valor === null || valor === undefined || valor === '') continue;
    if (DE_CATALOGO[campo] && !activo(DE_CATALOGO[campo], valor)) { ignorados.push({ campo, motivo: 'Valor que no está en el catálogo.' }); continue; }
    let sugerido = valor;
    if (campo === 'paises') {
      const ids = (Array.isArray(valor) ? valor : [valor]).map(Number);
      if (!ids.length || !ids.every((id) => activo('paises', id))) { ignorados.push({ campo, motivo: 'País que no está en el catálogo.' }); continue; }
      sugerido = ids;
    } else sugerido = DE_CATALOGO[campo] ? String(Number(valor)) : String(valor);
    if (JSON.stringify(sugerido) === JSON.stringify(valores[campo])) continue;
    sugeridos[campo] = { anterior: valores[campo], sugerido };
    nuevos[campo] = sugerido;
  }
  return { valores: nuevos, sugeridos, ignorados };
}

/** Descarta una sugerencia: devuelve el valor anterior. */
export function descartarSugerencia(valores, sugeridos, campo) {
  if (!sugeridos[campo]) return { valores, sugeridos };
  const { [campo]: s, ...resto } = sugeridos;
  return { valores: { ...valores, [campo]: s.anterior }, sugeridos: resto };
}
