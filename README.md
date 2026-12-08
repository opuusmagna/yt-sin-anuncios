# YouTube sin anuncios (módulo de TizenBrew)

Módulo propio para ver **YouTube sin anuncios** en televisores Samsung con
[TizenBrew](https://github.com/reisxd/TizenBrew), y **saltando patrocinios** con
[SponsorBlock](https://sponsor.ajay.app).

Es una alternativa pequeña a TizenTube: un solo archivo (`userScript.js`) que puedes
leer entero, sin servidor propio, sin analíticas y sin actualizaciones automáticas
de terceros.

## Qué hace

| Función | Cómo |
|---|---|
| Quita anuncios antes, durante y después del vídeo | Borra `adPlacements`, `adSlots` y `playerAds` de las respuestas de YouTube antes de que el reproductor las lea |
| Quita el banner de anuncio del inicio y anuncios entre vídeos y Shorts | Filtra los elementos `adSlotRenderer` y los Shorts marcados como anuncio |
| Salta patrocinios, autopromoción, intros… | Consulta SponsorBlock y adelanta el vídeo; muestra un aviso "Saltado: patrocinio" |

## Privacidad

- Solo se conecta a **YouTube** (la web oficial `youtube.com/tv`) y a **sponsor.ajay.app**.
- A SponsorBlock solo le envía **4 caracteres del hash SHA-256** del ID del vídeo, así que
  no sabe qué vídeo estás viendo.
- El inicio de sesión de YouTube lo hace la propia página de Google; el módulo no toca
  contraseñas ni cookies.

## Instalar en la TV

Requisitos: TizenBrew instalado y funcionando (modo desarrollador con IP `127.0.0.1`).

1. Abre **TizenBrew** → **gestor de módulos** (icono 📦).
2. **Añadir módulo** → tipo **GitHub** (`gh`).
3. Escribe `USUARIO/yt-sin-anuncios` (el usuario de GitHub donde esté este repositorio).
4. Vuelve al inicio de TizenBrew y abre **YouTube sin anuncios**.

TizenBrew descarga el módulo desde GitHub a través de jsDelivr, por eso el repositorio
tiene que ser público.

## Configuración

Al principio de `userScript.js` está el bloque `CONFIG`:

```js
var CONFIG = {
  quitarAnuncios: true,
  sponsorBlock: true,
  categorias: ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'music_offtopic'],
  avisoAlSaltar: true,
  depurar: false
};
```

Quita categorías de la lista si no quieres que se salten (por ejemplo `intro`), o añade
`filler` para saltar también el relleno.

## Pruebas

```
node test/prueba.js
```

Simulan respuestas de YouTube con anuncios y comprueban que se quitan, que SponsorBlock
salta los segmentos correctos, que no se envía el ID del vídeo y que el código es
compatible con el navegador de Tizen 6.

## Si deja de funcionar

YouTube cambia su web de vez en cuando. Si vuelven los anuncios, hay que ver qué
campo nuevo usan y añadirlo en la función `limpiar()`.

Quitar anuncios va contra las condiciones de uso de YouTube; úsalo bajo tu
responsabilidad.
