/**
 * Almacenamiento de MEDIOS del prototipo (imágenes de personajes, fotos y audios).
 *
 * Los audios y las imágenes son pesados para localStorage (≈5 MB), así que se guardan
 * como Blob en IndexedDB y el resto de los datos solo guarda su referencia 'medio:<id>'.
 * Producto final: este módulo se reemplaza por subidas al backend, que guarda el archivo
 * en Supabase Storage (bucket privado) y devuelve la misma referencia 'medio:<id>'.
 */
const BD = 'decoleccion-medios', TABLA = 'medios';
const memoria = new Map();            // respaldo si IndexedDB no está disponible
const urls = new Map();               // ref → object URL ya creado
let conexion = null;

function abrir() {
  if (conexion) return conexion;
  conexion = new Promise((resolver) => {
    try {
      const pet = indexedDB.open(BD, 1);
      pet.onupgradeneeded = () => pet.result.createObjectStore(TABLA, { keyPath: 'id' });
      pet.onsuccess = () => resolver(pet.result);
      pet.onerror = () => resolver(null);
    } catch { resolver(null); }
  });
  return conexion;
}
async function op(modo, fn) {
  const db = await abrir();
  if (!db) return null;
  return new Promise((resolver) => {
    try {
      const tx = db.transaction(TABLA, modo);
      const r = fn(tx.objectStore(TABLA));
      tx.oncomplete = () => resolver(r?.result ?? true);
      tx.onerror = () => resolver(null);
    } catch { resolver(null); }
  });
}

/** Guarda un archivo y devuelve su referencia 'medio:<id>'. */
export async function guardarMedio(blob, nombre = '') {
  const id = crypto.randomUUID();
  const registro = { id, blob, tipo: blob.type, nombre, bytes: blob.size, creado: new Date().toISOString() };
  const ok = await op('readwrite', (t) => t.put(registro));
  if (!ok) memoria.set(id, registro);
  return 'medio:' + id;
}

/** URL utilizable en <img>/<audio> para cualquier referencia (medio, asset o data URL). */
export async function urlMedio(ref) {
  if (!ref) return null;
  if (!String(ref).startsWith('medio:')) return ref;
  if (urls.has(ref)) return urls.get(ref);
  const id = ref.slice(6);
  const reg = memoria.get(id) ?? await op('readonly', (t) => t.get(id));
  if (!reg?.blob) return null;
  const url = URL.createObjectURL(reg.blob);
  urls.set(ref, url);
  return url;
}

export async function eliminarMedio(ref) {
  if (!String(ref ?? '').startsWith('medio:')) return;
  const id = ref.slice(6);
  memoria.delete(id);
  if (urls.has(ref)) { URL.revokeObjectURL(urls.get(ref)); urls.delete(ref); }
  await op('readwrite', (t) => t.delete(id));
}

export async function borrarTodo() {
  memoria.clear();
  urls.forEach(u => URL.revokeObjectURL(u)); urls.clear();
  const db = await abrir();
  if (db) { db.close(); conexion = null; }
  try { indexedDB.deleteDatabase(BD); } catch {}
}

/**
 * Reduce una imagen sin recortarla. WebP conserva la transparencia (personajes en PNG/WebP);
 * si el navegador no genera WebP, se usa PNG para imágenes con transparencia o JPEG para fotos.
 */
export async function optimizarImagen(archivo, ladoMax = 1600, { transparencia = false } = {}) {
  const bmp = await createImageBitmap(archivo);
  const k = Math.min(1, ladoMax / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = (tipo, q) => new Promise(r => c.toBlob(r, tipo, q));
  let b = await blob('image/webp', 0.88);
  if (!b || b.type !== 'image/webp') b = transparencia ? await blob('image/png') : await blob('image/jpeg', 0.85);
  return b;
}

/** Duración en segundos de un archivo de audio (o null si el navegador no puede leerlo). */
export function duracionAudio(archivo) {
  return new Promise((resolver) => {
    const a = new Audio(), url = URL.createObjectURL(archivo);
    const fin = (v) => { URL.revokeObjectURL(url); resolver(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => fin(Number.isFinite(a.duration) ? a.duration : null);
    a.onerror = () => fin(null);
    a.src = url;
  });
}
