# Ficha del formato Yapping (borrador desde los 5 reels de @arjuvm)

Medido sobre cuadros de 720×1280 y pasado a 1080×1920. Falta contrastarlo con la referencia que va a mandar Jhon.

## Los 5 reels

| # | Reel | Rinde | Hook de texto | Subtítulos |
|---|---|---|---|---|
| 13 | DVwS43AAAW4 "10 reglas" | 2,9x | "SE UN HOMBRE / 10/10", fino, mayúsculas, sale tras la intro | No hay. Solo el título de cada punto ("4. Valora tu libertad…") sobre el pecho |
| 38 | Df7obqaBoK1 "GTA 6" | 1,4x | Caja negra nativa de Instagram, una línea | Automáticos de Instagram, pequeños, arriba de la cabeza |
| 94 | DXM64c1AJgp "Ser cringe" | 0,5x | Negrita mayúsculas, 2 líneas, fijo todo el video | No hay |
| 102 | DWSTGr8AODM "Tus 20" | 0,5x | 2 líneas, segunda en mayúsculas, sale tras la intro | No hay |
| 106 | DZsfICsg3z1 "10/10 habilidades" | 0,4x | 2 líneas + paréntesis pequeño, fijo todo el video | Palabra por palabra (2 palabras) sobre el pecho, más imagen por punto |

## Lo que se repite

- Hook de texto: siempre 2 líneas, centrado, blanco sin caja, encima de la cabeza. Centro entre 370 y 520 px desde arriba (19 a 27 % del alto). Ancho máximo cerca de 700 px.
- Tamaño del hook: pequeño, unos 48 a 56 px de alto de letra. No tapa la cara ni compite con ella.
- Encuadre: selfie cerrado, cara en el tercio central, ojos entre 40 y 50 % del alto.
- Texto sobre el pecho: entre 1330 y 1500 px (69 a 78 %), blanco, 2 líneas como máximo.

## Lo que cambia (decisiones para la plantilla)

- Hook fijo todo el video o solo la intro. El que mejor rindió lo quita tras la intro.
- Subtítulos palabra por palabra: Arju casi no los usa en este formato. El que ganó usa etiquetas de lista (número + frase corta), no subtítulos.
- Tipografía: tres distintas en cinco reels. No hay una identidad fija que copiar.

## Propuesta para la plantilla Feroz

1. Hook de texto según la clase Psicología del Hook: 2 líneas, se lee en 3 segundos, misma idea que el hook hablado.
2. Si el guion es una lista, etiqueta numerada por punto sobre el pecho (la versión que rindió 2,9x).
3. Subtítulos de 1 a 3 palabras sobre el pecho como opción, apagados cuando hay etiqueta de lista en pantalla.
4. Zona segura de Instagram: 250 arriba, 420 abajo, 60 a los lados.

## Plantilla construida (2026-12-01)

Referencia: "10 reglas" (DVwS43AAAW4). Estilo `yapping` en `app/motor.js`; proyecto de prueba `proyectos/ref-10reglas`.

Medidas en 1080×1920, comprobadas dibujando la plantilla encima del texto original:

- Hook: Arial normal (sin negrita), 54 px, mayúsculas, interlineado 70, 2 líneas. La segunda línea queda justo sobre el pelo (línea base entre 400 y 570). Se ve de 0 a 3,6 s y sale en seco.
- Etiqueta de punto: Arial normal, 52 px, interlineado 60, máximo 2 líneas y 760 px de ancho, línea base unos 215 px bajo el mentón (1358 en la referencia). Dura 4,6 s desde que empieza el punto y sale en seco.
- Sin caja, sin contorno, sin rebote, sin zoom. Sombra casi invisible.
- La etiqueta no es lo que dice: dice "no intercambies tu tiempo por dinero" y la etiqueta es "4. Valora tu libertad por encima de todo". El asistente escribe el título de cada punto.
- En la referencia el hook está corrido unos 39 px a la izquierda (puesto a mano). La plantilla lo centra.

Forma del plan (`plan.json`): `gancho` (2 líneas), `ganchoSeg` (opcional), `lista: [{de, texto, seg?}]` donde `de` es el índice de la palabra en que empieza el punto. Sin `lista` se muestran subtítulos de 3 palabras en el mismo sitio; `subs: false` los apaga.

## Por medir todavía

- Segundo exacto en que sale el hook.
- Tipografía, peso y sombra.
- Cortes y zooms (ritmo).
