---
name: feroz-hook
description: Propone el hook de texto de un reel de Feroz Editor según la clase "Psicología del Hook" de Feroz Content Lab, con variantes y el porqué, y lo deja puesto en el reel; en los reels de lista también propone el título de cada punto. Úsala cuando escriban /feroz-hook, "ponle el hook", "qué hook le pongo", "proponme el gancho", "títulos de la lista" o al terminar de subir un video al editor.
---

# Hook de texto con el criterio de FCL

La carpeta del plugin es la **base directory** de esta skill subiendo dos niveles (`../..`). Los reels viven en `~/FerozEditor/proyectos/<reel>/` (Windows: `%USERPROFILE%\FerozEditor\proyectos\<reel>\`).

Habla en español, simple. **Usa solo el criterio de la clase**: nada de fórmulas de hook de otras fuentes.

## Antes de proponer
1. Lee `../../conocimiento/psicologia-del-hook.md` (la clase) y `../../conocimiento/formato-hook-texto.md` (cómo se parte el hook en líneas). Si alguno no está, dilo y no inventes el criterio.
2. Elige el reel: si la persona no dijo cuál, lista las carpetas de `proyectos/` con su fecha y pregunta. El más reciente suele ser.
3. Saca lo que dijo con sus tiempos: `node "<plugin>/scripts/palabras.mjs" <carpeta del reel>`. Si la persona tiene guion, pídelo y léelo también.
4. Lee `plan.json` del reel para saber el formato (`formato`).

## Qué proponer
- **Tres variantes de hook**, cada una ya partida en líneas y con una frase de por qué funciona según la clase (qué principio usa).
- Forma: 2 líneas cortas y, si suma, una **tercera línea pequeña entre paréntesis** con el marco de tiempo o la condición. De 6 a 14 palabras en total. Los números van en cifra.
- No prometas nada que el video no cumpla: el hook sale de lo que la persona dijo.
- Marca cuál recomiendas y por qué.

En el formato `yapping` (Talking Head con lista) propone además el **título de cada punto**: máximo 6 palabras, numerado, con el índice de la palabra donde la persona empieza a decirlo (sale de `palabras.mjs`).

En el formato `broll` no hay voz: pregunta la idea del montaje y propone la frase (una línea; si hay contraste, la segunda frase para la mitad del video).

## Dejarlo puesto
Cuando la persona elija, escribe en `plan.json` del reel **sin tocar lo demás**:

```json
"hook": { "lineas": ["línea 1", "línea 2", "(línea 3 o vacío)"], "estilo": "", "x": 0, "y": 0, "seg": 3.6 }
```
- `estilo` vacío deja que el editor elija el que mejor se lee sobre ese fondo. No lo cambies salvo que lo pidan (`titular`, `limpio`, `caja`, `sutil`).
- Lista de puntos: `"lista": [ { "de": <índice de palabra>, "texto": "1. Título" } ]`.
- Montaje: la frase va en el clip donde empieza, `clips[i].frase`.

Si el editor está abierto en ese reel, dile que **recargue la página antes de tocar nada**: el editor guarda solo, y si edita con la página vieja abierta pisa el hook que acabas de poner. Recuérdale que puede mover el hook arrastrándolo sobre el video y cambiar el texto en el paso de Edición.
