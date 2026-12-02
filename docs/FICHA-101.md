# Ficha del formato 101 (título fijo + imagen de apoyo)

Referencia: "Testosterona 101" (DaMF60igIBM, 2,0x, 54 s). Mismo diseño en "Fiestas 101" (DaWDkJMAgEa, 0,7x).
Estilo `f101` en `app/motor.js`; proyecto de prueba `proyectos/ref-101`.

Ojo: el reel "% de grasa" (DXwzSUBAwB7, 2,2x) lo había metido en este grupo, pero es otro diseño: pantalla partida, imagen en la mitad de arriba y la persona abajo, con el subtítulo en la unión. No está cubierto por esta plantilla.

## Medidas (1080×1920), comprobadas dibujando la plantilla encima del original

- Título: caja negra con esquinas de 12 px, de 255 a 383 px desde arriba, ajustada al texto (16 px de margen a cada lado). Letra negrita tipo Helvetica, 97 px, blanca. Fijo todo el video.
- Imagen de apoyo: pegada debajo de la caja, centrada, entera (sin recortar), sin borde ni esquinas redondas. Cabe en 765 × 315 px. Cambia en seco con cada idea, cada 2 a 3 segundos. En 54 s hay unas 20 imágenes.
- Subtítulos: 1 a 3 palabras, letra fina (no negrita) de 62 px, blanca, sombra suave, sin signos de puntuación, unos 165 px bajo el mentón (1335 en la referencia). Entran y salen en seco.
- Sin zoom ni movimientos. Un solo plano.

## Regla de grabación (para el asistente de grabación)

La cabeza tiene que quedar baja en el cuadro: el pelo por debajo del 37 % del alto (unos 710 px), porque arriba van el título y la imagen. En la referencia el pelo empieza en el 41 %.

## Forma del plan (`plan.json`)

- `titulo`: texto de la caja ("Tema 101").
- `apoyos: [{de, img, a?}]`: `de` = índice de la palabra donde empieza la idea, `img` = número de imagen (`img/01.jpg`…). Sin imagen cargada se ve un marcador.
- `subs: false` apaga los subtítulos.

## Pendiente

- El motor solo admite 12 imágenes por proyecto y este formato usa unas 20.
- Las imágenes de la referencia son fotos de internet (NBA, películas, memes). Hay que decidir de dónde las sacan los estudiantes sin problema de derechos.
- En Windows el título sale en Arial negrita, un poco menos apretada que la Helvetica del original.
