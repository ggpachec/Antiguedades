/**
 * Punto único de acceso a datos para las vistas (fachada).
 *
 * El modo se elige UNA vez por carga de página (js/config/entorno.js):
 *  - simulado → api-simulada.js (demostración del prototipo, GitHub Pages)
 *  - real     → api-http.js (backend De Colección)
 * Nunca se mezclan: si el backend falla en modo real, el error llega a la
 * vista; no se recurre a los datos simulados.
 *
 * Las funciones nuevas del modo real (catálogos auxiliares, existencias,
 * fotos, paginación…) no existen en la demostración: en modo simulado lanzan
 * un error en lugar de inventar datos.
 */
import * as simulada from './api-simulada.js';
import * as real from './api-http.js';
import { MODO, esModoReal } from '../config/entorno.js';

export { MODO, esModoReal };
export { ErrorPendiente, EVENTO_SESION_EXPIRADA } from './api-http.js';

const impl = esModoReal() ? real : simulada;
const soloReal = (nombre) => (...a) => {
  if (!esModoReal()) return Promise.reject(new Error(`${nombre} solo está disponible en el modo real.`));
  return real[nombre](...a);
};

// Público
export const listarPiezasPublicas = (...a) => impl.listarPiezasPublicas(...a);
export const obtenerPiezaPublica = (...a) => impl.obtenerPiezaPublica(...a);
export const listarGaleria = (...a) => impl.listarGaleria(...a);
export const paisesPublicados = (...a) => impl.paisesPublicados(...a);
// Cuentas
export const usuarioActual = (...a) => impl.usuarioActual(...a);
export const registrarCliente = (...a) => impl.registrarCliente(...a);
export const iniciarSesion = (...a) => impl.iniciarSesion(...a);
export const cerrarSesion = (...a) => impl.cerrarSesion(...a);
export const solicitarRecuperacion = (...a) => impl.solicitarRecuperacion(...a);
export const restablecerClave = (...a) => impl.restablecerClave(...a);
export const actualizarPerfil = (...a) => impl.actualizarPerfil(...a);
export const alternarFavorito = (...a) => impl.alternarFavorito(...a);
export const listarFavoritos = (...a) => impl.listarFavoritos(...a);
export const registrarVista = (...a) => impl.registrarVista(...a);
export const listarVistos = (...a) => impl.listarVistos(...a);
export const crearSolicitud = (...a) => impl.crearSolicitud(...a);
export const misSolicitudes = (...a) => impl.misSolicitudes(...a);
// Administración (mismas firmas en ambos modos)
export const listarInventario = (...a) => impl.listarInventario(...a);
export const obtenerPieza = (...a) => impl.obtenerPieza(...a);
export const crearPieza = (...a) => impl.crearPieza(...a);
export const actualizarPieza = (...a) => impl.actualizarPieza(...a);
export const aprobarPieza = (...a) => impl.aprobarPieza(...a);
export const publicar = (...a) => impl.publicar(...a);
export const pausarPublicacion = (...a) => impl.pausarPublicacion(...a);
export const eliminarPieza = (...a) => impl.eliminarPieza(...a);
// Papelera (ambos modos; en la demostración vive en el almacenamiento local del navegador)
export const listarPapelera = (...a) => impl.listarPapelera(...a);
export const restaurarPieza = (...a) => impl.restaurarPieza(...a);
export const eliminarDefinitivamente = (...a) => impl.eliminarDefinitivamente(...a);
export const resumenLimpieza = (...a) => impl.resumenLimpieza(...a);
export const reintentarLimpieza = (...a) => impl.reintentarLimpieza(...a);
export const listarPublicaciones = (...a) => impl.listarPublicaciones(...a);
export const listarSolicitudes = (...a) => impl.listarSolicitudes(...a);
export const cambiarEstadoSolicitud = (...a) => impl.cambiarEstadoSolicitud(...a);
export const importarFichas = (...a) => impl.importarFichas(...a);
export const sugerirAtributos = (...a) => impl.sugerirAtributos(...a);
// Página de inicio
export const listarDiapositivasPublicas = (...a) => impl.listarDiapositivasPublicas(...a);
export const listarDiapositivas = (...a) => impl.listarDiapositivas(...a);
export const obtenerDiapositiva = (...a) => impl.obtenerDiapositiva(...a);
export const crearDiapositiva = (...a) => impl.crearDiapositiva(...a);
export const actualizarDiapositiva = (...a) => impl.actualizarDiapositiva(...a);
export const cambiarEstadoDiapositiva = (...a) => impl.cambiarEstadoDiapositiva(...a);
export const eliminarDiapositiva = (...a) => impl.eliminarDiapositiva(...a);
export const ordenarDiapositivas = (...a) => impl.ordenarDiapositivas(...a);
export const restablecerDatos = (...a) => impl.restablecerDatos(...a);
// Solo modo real (fase 6B)
export const catalogosAdmin = soloReal('catalogosAdmin');
export const listarInventarioPagina = soloReal('listarInventarioPagina');
export const actualizarExistencias = soloReal('actualizarExistencias');
export const historialPrecios = soloReal('historialPrecios');
export const subirFotos = soloReal('subirFotos');
export const retirarFoto = soloReal('retirarFoto');
export const listarPublicacionesPagina = soloReal('listarPublicacionesPagina');
export const estadoPublicacion = soloReal('estadoPublicacion');
export const reactivarPublicacion = soloReal('reactivarPublicacion');
