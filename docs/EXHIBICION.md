# Exhibición virtual educativa

Pedido del cliente (diciembre 2026):

- Publicar fotos e información de piezas **que no son de la tienda**, con **fines educativos**.
- Cada pieza con **descripción escrita y narrada (voz del navegador)** y, si es posible, también **en inglés**.
- En lugar de las repisas, al inicio se muestran **personajes con la vestimenta de su época**, con el periodo debajo:
  - **Monedas:** Antiguas · Modernas · Siglo XIX · Siglo XX
  - **Billetes:** Bancos privados (personaje del siglo XIX) · Bancos centrales de papel · Bancos centrales híbridos y polímeros
  - **Medallas:** Siglo XIX · Siglo XX · Siglo XXI
- Que sea **interactivo** y tenga **audios** (subidos por el encargado; si no hay, se usa la voz del navegador, sin costo).
- Todo el contenido se carga desde el **panel del encargado**.

## Cómo funciona

| Pantalla | Ruta | Qué hace |
|---|---|---|
| Sala 3D | `#sala`, `#sala-monedas` … | Recorrido por puntos. En cada pared, los personajes de cada época sobre un pedestal con su placa (época y periodo). Al tocar un personaje se entra a su época. «Ver como lista» muestra lo mismo en 2D (es lo que se abre por defecto en teléfonos). |
| Época | `#epoca-<id>` | El personaje da la bienvenida en un globo de diálogo y la **narra** (boca y ojos animados mientras habla). Debajo, las piezas de la época. **Recorrido guiado:** bienvenida y luego cada pieza narrada en secuencia. |
| Ficha educativa | (diálogo) | Visor 3D para girar la pieza, descripción, «¿Sabías que…?», narración, crédito de la imagen y la leyenda «Pieza con fines educativos · no está a la venta». Opcional: enlace a una pieza parecida del catálogo. |
| Idioma | botón Español / English | Cambia textos y narración. Si falta el inglés de una pieza, se avisa y se muestra el español. |
| Panel | `#admin-exhibicion` | Piezas educativas (crear, editar, publicar, ordenar, eliminar) y épocas/personajes. |

## Información que carga el encargado

### Por cada época (ya creadas las 10 pedidas; se editan)

| Campo | Obligatorio | Notas |
|---|---|---|
| Nombre de la época (ES / EN) | ES sí | Ej.: «Bancos privados» / «Private banks» |
| Periodo (ES / EN) | ES sí | Texto bajo el personaje: «1801 – 1900», «Desde 1988» |
| Nombre del personaje (ES / EN) | ES sí | Ej.: «Don Aurelio, banquero» |
| Bienvenida (ES / EN) | ES sí | Lo que dice el personaje, en primera persona, 2–4 oraciones (máx. 400) |
| Imagen del personaje | no | PNG o WebP **con fondo transparente**, cuerpo entero, vertical (≈1:2). Sin imagen se usa la ilustración predeterminada. |
| Audio de bienvenida (ES / EN) | no | MP3, M4A, WAV u OGG, máx. 3 min y 10 MB. Sin audio, se narra con voz generada. |
| Visible | — | Ocultar una época sin borrar su contenido. |

### Por cada pieza educativa

| Campo | Para publicar | Notas |
|---|---|---|
| Época o clasificación | sí | Define la sala (monedas, billetes o medallas) |
| Título (ES / EN) | ES sí | |
| País o emisor, año o época, denominación, material | no | Datos de la ficha |
| Foto anverso / frente | sí | JPG, PNG o WebP; se optimiza sin recortar |
| Foto reverso | recomendada | Permite girar la pieza en 3D |
| Foto de detalle | no | |
| **Crédito o fuente de la imagen** | sí | Las piezas pueden ser de otras colecciones |
| **Permiso de uso confirmado** | sí | Casilla obligatoria para publicar |
| Descripción (ES / EN) | ES sí (≥ 40 caracteres) | Lo que narra el personaje; máx. 1500 |
| ¿Sabías que…? (ES / EN) | no | Dato curioso corto (máx. 220) |
| Audio de narración (ES / EN) | no | Igual que en la bienvenida |
| Más fotos y videos | no | Hasta 8, con leyenda ES/EN. Fotos JPG/PNG/WebP; videos MP4 o WebM, hasta 3 min y 50 MB |
| Relación con la tienda | sí (una opción) | **Solo educativa** · **Hay una parecida a la venta** (elige la pieza; botón «Ver piezas parecidas») · **La tienda tiene esta pieza** (elige su ficha o marca «Crear su ficha en el inventario al guardar») |

El formulario muestra la lista «Antes de publicar» en vivo. Los textos los escribe el encargado (no se usa IA de pago).

## Inventario ⇄ exhibición

- **De la exhibición al inventario:** en la pieza educativa, «La tienda tiene esta pieza» + «Crear su ficha en el inventario al guardar». Al guardar se abre «Nueva ficha» con título, país, año, denominación, material, descripción y fotos; el encargado completa precio, calidad y existencias. Al guardar la ficha, la pieza educativa queda vinculada (en el modo real los catálogos se eligen por nombre exacto; si no coinciden, se eligen a mano).
- **Del inventario a la exhibición:** al guardar una ficha nueva (demostración) o al aprobarla (modo real, botón «Agregar a la exhibición»), se pregunta en qué época agregarla. Se abre «Nueva pieza educativa» con sus datos y fotos, ya vinculada.
- En la ficha pública de la exhibición: si la pieza vinculada está **publicada** aparece «Esta pieza está en la tienda» y «Ver en el catálogo»; si aún no lo está, «La tienda tiene esta pieza: pregunta por ella».
- Módulo: `js/admin/puente-exhibicion.js` (los datos viajan en `sessionStorage` de la pestaña y se borran al usarlos).

## Mini evaluación, puntos y recompensas

**Para qué:** que la exhibición tenga una finalidad. Al terminar una época (p. ej. *Billetes › Bancos privados*), el visitante responde unas preguntas sobre las piezas que acaba de ver, gana puntos y los canjea.

- **Cuándo aparece:** la tarjeta «Mini evaluación» se desbloquea cuando el visitante abrió todas las piezas de la época o terminó el **recorrido guiado** (al terminar el recorrido se le invita a hacerla).
- **Preguntas automáticas, sin IA y sin costo** (`js/dominio/evaluacion.js`): se arman con plantillas a partir de los datos de cada pieza publicada:
  ¿Qué pieza aparece en la imagen? · ¿De qué país o emisor es…? · ¿De qué material está hecha…? · ¿Qué denominación tiene…? · ¿En qué sección de la exhibición está…?
  Los distractores salen de las otras piezas de la sala y de listas de valores comunes; nunca se inventa un dato de la pieza. Si falta un dato, esa pregunta no se genera.
- **El encargado revisa** (`Épocas y personajes › Mini evaluación`): activa o desactiva cada pregunta automática, escribe **preguntas propias** (ES/EN, 2 a 4 opciones, explicación), y ajusta preguntas por intento (2–8), puntos por acierto y bono por acertar todas.
- **Cada intento:** elige al azar (máximo 2 preguntas por pieza, primero las propias) y cambia el orden de las opciones. Las preguntas llegan **sin la respuesta correcta**; se califica aparte (así funcionará también con backend). Botón «Escuchar» con la voz del navegador.
- **Puntos:** aciertos × puntos + bono. **Repetir solo suma si se supera la mejor marca** de esa época (no se acumulan puntos repitiendo). Cualquiera puede jugar; para **guardar** los puntos hay que tener cuenta de **cliente** (sin sesión se ofrece «Guardar mis puntos» → ingresar). El encargado solo la prueba.
- **Insignias** (calculadas, no se guardan aparte): Explorador/a (primera aprobada), Experto/a en cada época (todo correcto), Guía de cada sala (todas sus épocas aprobadas), Erudito/a (toda la exhibición).
- **Recompensas** (`Exhibición virtual › Puntos y recompensas`): el encargado crea premios o **descuentos en el catálogo** (%), con puntos necesarios y cantidad disponible. El cliente canjea en «Mi cuenta › Puntos y recompensas» y recibe un código `DC-XXX-XXX` para presentar en la tienda o por WhatsApp (no hay pagos en línea). El encargado lo busca y marca **Entregado** o **Anular** (devuelve los puntos y el cupo).

Endpoints previstos para el backend (mismas firmas que `exhibicion-local.js`):

```
GET    /api/exhibicion/epocas/:id/evaluacion            resumen (activa, preguntas, puntaje máximo)
POST   /api/exhibicion/epocas/:id/evaluacion            inicia intento → { intentoId, preguntas SIN respuesta }
POST   /api/exhibicion/evaluaciones/:intentoId/respuestas  califica; con sesión de cliente suma puntos
POST   /api/exhibicion/evaluaciones/:intentoId/reclamar    guarda un resultado hecho sin sesión
GET    /api/cuenta/puntos                                saldo, historial, progreso, insignias, canjes
GET    /api/recompensas                                  recompensas activas
POST   /api/cuenta/canjes { recompensaId }               canje → código
GET    /api/admin/exhibicion/epocas/:id/evaluacion        banco automático + configuración
PUT    /api/admin/exhibicion/epocas/:id/evaluacion        excluidas, propias, puntos
GET|POST|PUT|DELETE /api/admin/recompensas[/:id]
GET    /api/admin/canjes?q=&estado=   ·   PATCH /api/admin/canjes/:id { estado: ENTREGADO|ANULADO }
```

En el backend, los intentos y la calificación deben vivir en el servidor (la respuesta correcta nunca viaja al navegador antes de responder) y el saldo se calcula desde los movimientos.

## Estado actual: sin backend

La exhibición todavía **no usa el backend**: funciona igual en el modo simulado y en el modo real (`?modo=real`), con los datos guardados en el navegador de quien la usa.

| Parte | Ahora (este repositorio) | Al conectarla al backend |
|---|---|---|
| Datos (épocas, piezas, orden) | localStorage, clave `decoleccion.exhibicion.v1` (`js/servicios/exhibicion-local.js`) | Tablas `museo_sala`, `museo_pieza` y `museo_imagen` de Supabase |
| Fotos, imágenes de personajes y audios | IndexedDB del navegador (`js/servicios/medios.js`) | Bucket privado de Supabase Storage, misma referencia `medio:<id>` |
| Voz | Voz del navegador (Web Speech API), gratis; la voz depende del dispositivo | Igual (sin servicios de pago); el encargado puede subir audios propios |
| Videos de las piezas | IndexedDB (hasta 50 MB cada uno) | Bucket privado, con límite de tamaño en el bucket |
| Mini evaluación, puntos, recompensas y canjes | localStorage (misma clave); los intentos, en memoria | Tablas nuevas (intento, movimiento de puntos, recompensa, canje) |

Consecuencia: lo que una persona agrega solo lo ve ella, en ese navegador; lo mismo con los puntos y canjes (el encargado solo ve los canjes hechos en su navegador). «Restablecer datos» vuelve al contenido de ejemplo y borra puntos y canjes.

Para conectarla: en `js/servicios/api.js`, apuntar las funciones de la exhibición a `api-http.js` (mismas firmas) y cambiar `medios.js` por subidas al backend.

Endpoints previstos:

```
GET    /api/exhibicion                         salas con épocas activas
GET    /api/exhibicion/epocas/:id              época + piezas publicadas
GET    /api/admin/exhibicion/epocas
PUT    /api/admin/exhibicion/epocas/:id
GET    /api/admin/exhibicion/piezas?epocaId=&sala=&estado=&q=
GET    /api/admin/exhibicion/piezas/:id
POST   /api/admin/exhibicion/piezas
PUT    /api/admin/exhibicion/piezas/:id        (con version: control optimista)
PATCH  /api/admin/exhibicion/piezas/:id        { estado }
PUT    /api/admin/exhibicion/piezas/:id/orden  { delta }
DELETE /api/admin/exhibicion/piezas/:id        (borra también sus archivos)
```

## Archivos

```
js/dominio/exhibicion.js         modelo, límites, validación, requisitos para publicar, galería, relación con la tienda, épocas iniciales
js/dominio/evaluacion.js         preguntas automáticas, preguntas propias, calificación, puntos, insignias, recompensas
js/admin/puente-exhibicion.js    inventario ⇄ exhibición (prellenado y vínculo)
js/vistas/evaluacion-exh.js      diálogo de la mini evaluación (público)
js/servicios/medios.js           archivos (IndexedDB) + optimización de imágenes + duración de audios
js/galeria/narrador.js           reproduce audio subido o voz generada; una narración a la vez
js/galeria/personajes.js         10 personajes vectoriales provisionales (ojos y boca animables)
js/galeria/sala3d.js             htmlFigura(): pedestal con personaje; opción distribuir
js/vistas/exhibicion.js          sala, época, ficha educativa, recorrido guiado, idioma
js/vistas/admin-exhibicion.js    panel: piezas educativas, épocas/personajes, mini evaluación, puntos y recompensas
js/vistas/cuenta.js              «Mi cuenta › Puntos y recompensas» (saldo, canje, códigos, insignias, progreso)
css/exhibicion.css
pruebas/exhibicion.test.mjs      node pruebas/exhibicion.test.mjs
pruebas/exhibicion-local.test.mjs, pruebas/evaluacion.test.mjs   (npm test)
```

## Imágenes definitivas de los personajes

Las ilustraciones incluidas son provisionales. Para las definitivas (con IA o un ilustrador):

- Un personaje por época, **cuerpo entero, de frente, fondo transparente**, formato vertical (p. ej. 800 × 1600 px), mismo estilo para los 10.
- Vestimenta de la época y un objeto que la represente (bolsa de monedas, libro contable, medalla…).
- Personajes **originales**: no copiar personas reales ni personajes con derechos de autor.
- Al subir una imagen propia, el personaje respira y se mueve al hablar, pero la boca solo se anima en las ilustraciones vectoriales.

## Pendiente de confirmar con el cliente y la tutora

- **Alcance:** la galería acordada decía «sin narración». Audio y bilingüe son un cambio de alcance: dejarlo aprobado por escrito y actualizar historias de usuario (HU-14 a HU-17) y el Gantt.
- Dónde van las monedas **medievales** (hoy «Antiguas» = hasta 1450).
- Si las piezas de ejemplo con fotos de la tienda se reemplazan por piezas de terceros.
- **Puntos y recompensas:** valor de cada recompensa, vigencia de los códigos y si los descuentos se acumulan con promociones. Es un cambio de alcance (gamificación): dejarlo aprobado y agregarlo a las historias de usuario.
