/**
 * Selección múltiple de publicaciones (requisito 20.5). Lógica PURA.
 * La selección sobrevive al cambio de página o de filtro (se guarda por id) y
 * queda lista para acciones futuras (promociones en lote).
 */
import { enLotes } from '../servicios/http.js';

export function crearSeleccion() {
  const mapa = new Map(); // id → datos de la fila (para informar resultados)
  return {
    fijar(id, datos, marcado) { if (marcado) mapa.set(id, datos); else mapa.delete(id); },
    alternar(id, datos) { this.fijar(id, datos, !mapa.has(id)); return mapa.has(id); },
    tiene: (id) => mapa.has(id),
    /** Marca o desmarca todas las filas de la página actual. */
    marcarPagina(filas, marcado) { for (const f of filas) this.fijar(f.id, f, marcado); },
    paginaCompleta: (filas) => filas.length > 0 && filas.every((f) => mapa.has(f.id)),
    elementos: () => [...mapa.values()],
    ids: () => [...mapa.keys()],
    get tamano() { return mapa.size; },
    limpiar() { mapa.clear(); },
  };
}

const SIN_PROCESAR = Symbol('sinProcesar');
/**
 * Aplica una acción individual a varias filas con concurrencia limitada
 * (restaurar o eliminar en lote). Cada fila tiene su resultado: nunca se
 * informa éxito total si algo falló. Con `senal` (AbortSignal) se puede
 * detener: lo que ya empezó termina; lo demás queda «sin procesar».
 * @returns { completadas: [fila], fallidas: [{ fila, mensaje, estado }], sinProcesar: [fila] }
 */
export async function aplicarEnLote(filas, tarea, { concurrencia = 2, senal } = {}) {
  const resultados = await enLotes(filas, (f) => { if (senal?.aborted) throw SIN_PROCESAR; return tarea(f); }, { concurrencia });
  return {
    completadas: resultados.filter((r) => r.ok).map((r) => r.elemento),
    fallidas: resultados.filter((r) => !r.ok && r.error !== SIN_PROCESAR)
      .map((r) => ({ fila: r.elemento, mensaje: r.error?.message ?? 'Error desconocido.', estado: r.error?.estado })),
    sinProcesar: resultados.filter((r) => !r.ok && r.error === SIN_PROCESAR).map((r) => r.elemento),
  };
}

/**
 * Reúne todas las filas de un listado paginado (para «Vaciar papelera»):
 * primero se leen todas las páginas y solo después se actúa, porque eliminar
 * mientras se pagina desplazaría las páginas. `maximo` evita recorridos sin fin.
 * listar({ pagina, porPagina }) → { elementos, totalPaginas }.
 */
export async function reunirTodas(listar, { porPagina = 100, maximo = 2000 } = {}) {
  const todas = new Map();
  for (let pagina = 1; ; pagina += 1) {
    const r = await listar({ pagina, porPagina });
    for (const el of r.elementos ?? []) todas.set(el.id, el);
    if (todas.size >= maximo) return { elementos: [...todas.values()].slice(0, maximo), completo: false };
    if (!r.elementos?.length || pagina >= (r.totalPaginas ?? 1)) return { elementos: [...todas.values()], completo: true };
  }
}

/**
 * Pausa en lote reutilizando el endpoint individual, con concurrencia
 * limitada. Nunca informa éxito total si algo falló.
 * @returns { completadas: [fila], fallidas: [{ fila, mensaje }], omitidas: [{ fila, motivo }] }
 */
export async function pausarEnLote(filas, pausar, { concurrencia = 3 } = {}) {
  const activas = filas.filter((f) => f.activa);
  const omitidas = filas.filter((f) => !f.activa).map((fila) => ({ fila, motivo: 'No tiene una publicación activa.' }));
  const resultados = await enLotes(activas, (f) => pausar(f.id), { concurrencia });
  return {
    completadas: resultados.filter((r) => r.ok).map((r) => r.elemento),
    fallidas: resultados.filter((r) => !r.ok).map((r) => ({ fila: r.elemento, mensaje: r.error?.message ?? 'Error desconocido.' })),
    omitidas,
  };
}
