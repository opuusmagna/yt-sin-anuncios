/*
 * YouTube sin anuncios — módulo para TizenBrew (Samsung Tizen)
 *
 * Qué hace:
 *   1. Quita los anuncios de YouTube TV borrándolos de las respuestas de YouTube
 *      antes de que el reproductor las lea (misma técnica que uBlock Origin).
 *   2. Salta patrocinios, autopromoción, intros, etc. usando SponsorBlock.
 *
 * A quién se conecta:
 *   - YouTube (la página oficial youtube.com/tv, como siempre).
 *   - sponsor.ajay.app (SponsorBlock). Solo se envían los 4 primeros caracteres
 *     del hash SHA-256 del ID del vídeo, así SponsorBlock no sabe qué vídeo ves.
 *   Nada más. No lee contraseñas ni cookies y no envía datos de tu cuenta.
 *
 * Escrito en JavaScript "antiguo" (sin ?. ni ??) porque el navegador de las
 * TV con Tizen 6 está basado en un Chromium viejo.
 */
(function () {
  'use strict';

  var raiz = typeof window !== 'undefined' ? window : globalThis;
  if (raiz.__ytSinAnuncios) return; // no cargar dos veces

  // ---------------------------------------------------------------------------
  // Configuración: cambia true/false o quita categorías si quieres.
  // ---------------------------------------------------------------------------
  var CONFIG = {
    quitarAnuncios: true,
    sponsorBlock: true,
    // Categorías de SponsorBlock que se saltan solas:
    //   sponsor = patrocinio, selfpromo = autopromoción, interaction = "suscríbete",
    //   intro, outro, preview = resumen/avance, music_offtopic = partes sin música
    //   en vídeos musicales, filler = relleno.
    categorias: ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'music_offtopic'],
    avisoAlSaltar: true,
    depurar: false
  };

  var API_SPONSORBLOCK = 'https://sponsor.ajay.app/api';

  var NOMBRES = {
    sponsor: 'patrocinio',
    selfpromo: 'autopromoción',
    interaction: 'recordatorio de suscripción',
    intro: 'intro',
    outro: 'final',
    preview: 'resumen',
    music_offtopic: 'parte sin música',
    filler: 'relleno'
  };

  function log() {
    if (!CONFIG.depurar || typeof console === 'undefined') return;
    var args = Array.prototype.slice.call(arguments);
    args.unshift('[yt-sin-anuncios]');
    console.log.apply(console, args);
  }

  // Devuelve obj[a][b][c]... o undefined si algún paso no existe.
  function ruta(obj, pasos) {
    var actual = obj;
    for (var i = 0; i < pasos.length; i++) {
      if (actual === null || typeof actual !== 'object') return undefined;
      actual = actual[pasos[i]];
    }
    return actual;
  }

  // Filtra la lista que hay en obj[pasos...] y la vuelve a guardar en su sitio.
  function filtrarLista(obj, pasos, quedarse) {
    var padre = ruta(obj, pasos.slice(0, -1));
    var clave = pasos[pasos.length - 1];
    if (!padre || !Array.isArray(padre[clave])) return;
    padre[clave] = padre[clave].filter(quedarse);
  }

  function noEsAnuncio(item) {
    return !(item && item.adSlotRenderer);
  }

  // ---------------------------------------------------------------------------
  // 1. ANUNCIOS
  // ---------------------------------------------------------------------------
  var SECCIONES_INICIO = ['contents', 'tvBrowseRenderer', 'content', 'tvSurfaceContentRenderer',
    'content', 'sectionListRenderer', 'contents'];

  function limpiarEstanterias(estanterias) {
    if (!Array.isArray(estanterias)) return;
    for (var i = 0; i < estanterias.length; i++) {
      filtrarLista(estanterias[i], ['shelfRenderer', 'content', 'horizontalListRenderer', 'items'], noEsAnuncio);
    }
  }

  function limpiar(r) {
    if (!CONFIG.quitarAnuncios || !r || typeof r !== 'object') return r;

    // Anuncios dentro del vídeo (antes, durante y después).
    if (r.adPlacements) r.adPlacements = [];
    if (r.adSlots) r.adSlots = [];
    if (r.playerAds) r.playerAds = false;
    if (r.adBreakHeartbeatParams) delete r.adBreakHeartbeatParams;

    // Banner grande de anuncio en la pantalla de inicio y anuncios en las filas.
    filtrarLista(r, SECCIONES_INICIO, noEsAnuncio);
    limpiarEstanterias(ruta(r, SECCIONES_INICIO));
    filtrarLista(r, ['contents', 'sectionListRenderer', 'contents'], noEsAnuncio);
    limpiarEstanterias(ruta(r, ['contents', 'sectionListRenderer', 'contents']));

    // Filas que se cargan al bajar (continuaciones).
    filtrarLista(r, ['continuationContents', 'horizontalListContinuation', 'items'], noEsAnuncio);
    filtrarLista(r, ['continuationContents', 'sectionListContinuation', 'contents'], noEsAnuncio);
    limpiarEstanterias(ruta(r, ['continuationContents', 'sectionListContinuation', 'contents']));
    filtrarLista(r, ['continuationContents', 'gridContinuation', 'items'], noEsAnuncio);

    // Anuncios entre Shorts.
    if (!Array.isArray(r) && Array.isArray(r.entries)) {
      r.entries = r.entries.filter(function (e) {
        return !ruta(e, ['command', 'reelWatchEndpoint', 'adClientParams', 'isAd']);
      });
    }
    return r;
  }

  // YouTube lee sus datos con JSON.parse: lo envolvemos para limpiar cada respuesta.
  var parseOriginal = JSON.parse;
  function parseLimpio() {
    var r = parseOriginal.apply(this, arguments);
    try { limpiar(r); } catch (e) { log('error limpiando', e); }
    return r;
  }

  // Le decimos a YouTube que la reproducción es "sin anuncios" (evita cortes).
  var stringifyOriginal = JSON.stringify;
  function stringifyLimpio(valor, reemplazo, espacio) {
    var ctx = ruta(valor, ['playbackContext', 'contentPlaybackContext']);
    if (ctx && !ctx.isInlinePlaybackNoAd) {
      var copia = parseOriginal(stringifyOriginal(valor));
      copia.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd = true;
      return stringifyOriginal.call(this, copia, reemplazo, espacio);
    }
    return stringifyOriginal.call(this, valor, reemplazo, espacio);
  }

  JSON.parse = parseLimpio;
  JSON.stringify = stringifyLimpio;

  // Por si YouTube usa response.json() en lugar de JSON.parse.
  if (raiz.Response && raiz.Response.prototype && raiz.Response.prototype.json) {
    var jsonOriginal = raiz.Response.prototype.json;
    raiz.Response.prototype.json = function () {
      return jsonOriginal.call(this).then(function (r) {
        try { limpiar(r); } catch (e) { log('error limpiando', e); }
        return r;
      });
    };
  }

  // YouTube TV guarda copias propias de JSON en window._yttv: las parcheamos también.
  function parchearYttv() {
    var yttv = raiz._yttv;
    if (!yttv) return;
    for (var k in yttv) {
      if (yttv[k] && yttv[k].JSON && yttv[k].JSON.parse && yttv[k].JSON.parse !== parseLimpio) {
        yttv[k].JSON.parse = parseLimpio;
        yttv[k].JSON.stringify = stringifyLimpio;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. SPONSORBLOCK
  // ---------------------------------------------------------------------------
  var estado = { videoId: null, segmentos: [], peticion: 0 };

  // En YouTube TV la URL es tipo https://www.youtube.com/tv#/watch?v=XXXXXXXXXXX
  function extraerVideoId(hash) {
    var m = /[?&]v=([A-Za-z0-9_-]{11})/.exec(hash || '');
    return m ? m[1] : null;
  }

  function sha256Hex(texto) {
    var c = raiz.crypto;
    if (!c || !c.subtle || typeof TextEncoder === 'undefined') return Promise.resolve(null);
    return c.subtle.digest('SHA-256', new TextEncoder().encode(texto)).then(function (buf) {
      var bytes = new Uint8Array(buf);
      var hex = '';
      for (var i = 0; i < bytes.length; i++) hex += ('0' + bytes[i].toString(16)).slice(-2);
      return hex;
    });
  }

  function pedirSegmentos(videoId) {
    var cats = encodeURIComponent(stringifyOriginal(CONFIG.categorias));
    return sha256Hex(videoId).then(function (hash) {
      // Con hash: privado (SponsorBlock solo ve 4 caracteres). Sin hash: plan B.
      var url = hash
        ? API_SPONSORBLOCK + '/skipSegments/' + hash.slice(0, 4) + '?categories=' + cats
        : API_SPONSORBLOCK + '/skipSegments?videoID=' + videoId + '&categories=' + cats;
      return raiz.fetch(url).then(function (res) {
        if (res.status === 404) return [];
        if (!res.ok) throw new Error('SponsorBlock HTTP ' + res.status);
        return res.text().then(function (t) { return parseOriginal(t); });
      }).then(function (datos) {
        var lista = datos;
        if (hash) {
          lista = [];
          for (var i = 0; i < datos.length; i++) {
            if (datos[i].videoID === videoId) { lista = datos[i].segments || []; break; }
          }
        }
        return lista.filter(function (s) {
          return s && s.segment && (!s.actionType || s.actionType === 'skip') &&
            CONFIG.categorias.indexOf(s.category) !== -1;
        }).map(function (s) {
          return { inicio: s.segment[0], fin: s.segment[1], categoria: s.category };
        });
      });
    });
  }

  function alCambiarVideo() {
    var id = extraerVideoId(raiz.location && raiz.location.hash);
    if (id === estado.videoId) return;
    estado.videoId = id;
    estado.segmentos = [];
    if (!id || !CONFIG.sponsorBlock) return;
    var numero = ++estado.peticion;
    pedirSegmentos(id).then(function (segs) {
      if (numero !== estado.peticion) return; // ya cambió de vídeo
      estado.segmentos = segs;
      log('segmentos para', id, segs);
    }).catch(function (e) { log('SponsorBlock no disponible', e); });
  }

  // Si el vídeo está dentro de un segmento, devuelve a qué segundo saltar.
  function segmentoActual(tiempo, duracion, segmentos) {
    for (var i = 0; i < segmentos.length; i++) {
      var s = segmentos[i];
      if (tiempo >= s.inicio && tiempo < s.fin - 0.3) {
        var destino = s.fin;
        if (duracion && duracion - destino < 1) destino = Math.max(s.inicio, duracion - 1);
        return { destino: destino, categoria: s.categoria };
      }
    }
    return null;
  }

  function comprobarSalto() {
    if (!estado.segmentos.length || !raiz.document) return;
    var video = raiz.document.querySelector('video');
    if (!video || video.paused) return;
    var salto = segmentoActual(video.currentTime, video.duration, estado.segmentos);
    if (salto && salto.destino > video.currentTime) {
      video.currentTime = salto.destino;
      log('saltado', salto.categoria);
      avisar('Saltado: ' + (NOMBRES[salto.categoria] || salto.categoria));
    }
  }

  var temporizadorAviso = null;
  function avisar(texto) {
    if (!CONFIG.avisoAlSaltar || !raiz.document || !raiz.document.body) return;
    var d = raiz.document;
    var caja = d.getElementById('yt-sin-anuncios-aviso');
    if (!caja) {
      caja = d.createElement('div');
      caja.id = 'yt-sin-anuncios-aviso';
      caja.style.cssText = 'position:fixed;right:4vw;bottom:8vh;z-index:2147483647;' +
        'padding:1.2vh 1.6vw;border-radius:1vh;background:rgba(0,0,0,.8);color:#fff;' +
        'font:500 2.4vh Roboto,Arial,sans-serif;transition:opacity .4s;opacity:0;pointer-events:none';
      d.body.appendChild(caja);
    }
    caja.textContent = texto;
    caja.style.opacity = '1';
    clearTimeout(temporizadorAviso);
    temporizadorAviso = setTimeout(function () { caja.style.opacity = '0'; }, 2500);
  }

  // ---------------------------------------------------------------------------
  // Arranque
  // ---------------------------------------------------------------------------
  if (raiz.addEventListener) {
    raiz.addEventListener('hashchange', alCambiarVideo);
  }
  setInterval(function () {
    parchearYttv();
    alCambiarVideo(); // por si la URL cambió sin evento
    comprobarSalto();
  }, 300);

  // Para las pruebas automáticas (test/prueba.js).
  raiz.__ytSinAnuncios = {
    CONFIG: CONFIG,
    limpiar: limpiar,
    extraerVideoId: extraerVideoId,
    pedirSegmentos: pedirSegmentos,
    segmentoActual: segmentoActual,
    estado: estado
  };
  log('cargado');
})();
