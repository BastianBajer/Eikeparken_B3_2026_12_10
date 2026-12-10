(function () {
  'use strict';

  /* ------------------------------------------------------------------
   * Konfiguracja sekwencji. Ścieżki są względne, więc działają
   * zarówno lokalnie, jak i pod adresem GitHub Pages.
   * Pliki: ./B3/B3_0000 copy.jpg ... ./B3/B3_0100 copy.jpg
   * ------------------------------------------------------------------ */
  var SETS = {
    B3: { folder: 'B3', prefix: 'B3_', suffix: ' copy.jpg', start: 0, count: 101 },
    B4: { folder: 'B4', prefix: 'B4_', suffix: ' copy.jpg', start: 0, count: 100 }
  };
  var SET_ORDER = ['B3', 'B4'];
  var CONCURRENCY = 6;              // równoległe pobieranie klatek
  var AUTO_SECONDS_PER_TURN = 14;   // czas jednego pełnego obrotu w auto-obrocie
  var DRAG_TURN_WIDTHS = 1.4;       // ile szerokości ekranu = pełny obrót przy przeciąganiu
  var FRICTION = 0.92;              // bezwładność po puszczeniu (na klatkę 60 fps)
  var START_FRAME = { B3: 8, B4: 0 }; // klatka startowa każdego widoku (B3 i B4 osobno)
  var FADE_MS = 500;               // przenikanie przy przełączaniu B3 <-> B4

  function frameUrl(set, i) {
    var n = String(set.start + i);
    while (n.length < 4) n = '0' + n;
    return './' + set.folder + '/' + encodeURIComponent(set.prefix + n + set.suffix);
  }

  /* ---------------------- DOM ---------------------- */
  var app = document.getElementById('app');
  var stage = document.getElementById('stage');
  var canvas = document.getElementById('viewer');
  var ctx = canvas.getContext('2d');
  var preloader = document.getElementById('preloader');
  var preloaderLabel = document.getElementById('preloaderLabel');
  var preloaderPct = document.getElementById('preloaderPct');
  var barFill = document.getElementById('barFill');
  var hint = document.getElementById('hint');
  var playBtn = document.getElementById('playBtn');
  var fsBtn = document.getElementById('fsBtn');
  var switchEl = document.querySelector('.switch');
  var switchBtns = Array.prototype.slice.call(document.querySelectorAll('.switch__btn'));

  /* ---------------------- Stan ---------------------- */
  var state = {
    setName: 'B3',
    pos: 0,               // pozycja w klatkach (float, bez zawijania)
    velocity: 0,          // klatki / ms
    dragging: false,
    playing: false,
    lastDrawKey: '',
    needsDraw: true,
    pxPerFrame: 10
  };

  state.pos = START_FRAME[state.setName] || 0;
  var fade = { img: null, start: 0 };

  // Stan wczytywania każdej sekwencji
  var store = {};
  SET_ORDER.forEach(function (name) {
    store[name] = {
      images: new Array(SETS[name].count),
      loaded: 0,
      done: false,
      promise: null,
      listeners: []
    };
  });

  /* ---------------------- Wczytywanie ---------------------- */
  function loadImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () {
        // decode() zapobiega szarpaniu przy pierwszym rysowaniu klatki
        if (img.decode) img.decode().then(function () { resolve(img); }, function () { resolve(img); });
        else resolve(img);
      };
      img.onerror = function () {
        console.warn('Nie udało się wczytać klatki:', src);
        resolve(null);
      };
      img.src = src;
    });
  }

  function loadSet(name) {
    var s = store[name];
    if (s.promise) return s.promise;
    var set = SETS[name];
    var next = 0;

    s.promise = new Promise(function (resolve) {
      var active = 0;
      function pump() {
        if (next >= set.count && active === 0) {
          s.done = true;
          notify(name);
          resolve(s);
          return;
        }
        while (active < CONCURRENCY && next < set.count) {
          (function (i) {
            active++;
            loadImage(frameUrl(set, i)).then(function (img) {
              s.images[i] = img;
              s.loaded++;
              active--;
              notify(name);
              if (name === state.setName) state.needsDraw = true;
              pump();
            });
          })(next++);
        }
      }
      pump();
    });
    return s.promise;
  }

  function notify(name) {
    store[name].listeners.forEach(function (fn) { fn(store[name]); });
  }

  function onProgress(name, fn) {
    store[name].listeners.push(fn);
    return function off() {
      var l = store[name].listeners;
      var idx = l.indexOf(fn);
      if (idx > -1) l.splice(idx, 1);
    };
  }

  /* ---------------------- Preloader ---------------------- */
  var shownPct = 0;
  function setProgress(ratio) {
    var pct = Math.round(ratio * 100);
    if (pct < shownPct) pct = shownPct; // pasek nigdy się nie cofa
    shownPct = pct;
    barFill.style.transform = 'scaleX(' + (pct / 100) + ')';
    preloaderPct.textContent = pct + '%';
  }

  function showPreloaderFor(name, overlay) {
    var s = store[name];
    shownPct = 0;
    setProgress(s.loaded / SETS[name].count);
    preloaderLabel.textContent = 'Loading ' + name;
    preloader.classList.toggle('is-overlay', !!overlay);
    preloader.classList.remove('is-hidden');

    return new Promise(function (resolve) {
      if (s.done) { finish(); return; }
      var off = onProgress(name, function (st) {
        setProgress(st.loaded / SETS[name].count);
        if (st.done) { off(); finish(); }
      });
      function finish() {
        setProgress(1);
        // krótka pauza, żeby pasek zdążył dojechać do 100%
        setTimeout(function () {
          preloader.classList.add('is-hidden');
          resolve();
        }, 300);
      }
    });
  }

  /* ---------------------- Rysowanie ---------------------- */
  function currentSet() { return SETS[state.setName]; }

  function mod(n, m) { return ((n % m) + m) % m; }

  function currentIndex() {
    return mod(Math.round(state.pos), currentSet().count);
  }

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = stage.clientWidth;
    var h = stage.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    state.pxPerFrame = Math.max(3, (w * DRAG_TURN_WIDTHS) / currentSet().count);
    state.lastDrawKey = '';
    state.needsDraw = true;
  }

  function pickImage(index) {
    var imgs = store[state.setName].images;
    var count = imgs.length;
    if (imgs[index]) return imgs[index];
    // jeśli klatka jeszcze nie dotarła, pokaż najbliższą wczytaną
    for (var d = 1; d < count; d++) {
      var a = imgs[mod(index - d, count)];
      if (a) return a;
      var b = imgs[mod(index + d, count)];
      if (b) return b;
    }
    return null;
  }

  function drawContain(img, alpha) {
    var cw = canvas.width, ch = canvas.height;
    var iw = img.naturalWidth, ih = img.naturalHeight;
    var scale = Math.min(cw / iw, ch / ih); // "contain"
    var dw = Math.round(iw * scale), dh = Math.round(ih * scale);
    var dx = Math.round((cw - dw) / 2), dy = Math.round((ch - dh) / 2);
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.globalAlpha = 1;
  }

  function draw() {
    var index = currentIndex();
    var key = state.setName + ':' + index + ':' + canvas.width + 'x' + canvas.height;
    var fading = !!fade.img;
    if (!fading && !state.needsDraw && key === state.lastDrawKey) return;
    var img = pickImage(index);
    if (!img) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    drawContain(img, 1);

    // przenikanie: poprzedni widok wygasa na nowym
    if (fading) {
      var t = (performance.now() - fade.start) / FADE_MS;
      if (t >= 1) fade.img = null;
      else drawContain(fade.img, 1 - t * t * (3 - 2 * t)); // smoothstep
    }

    state.lastDrawKey = key;
    state.needsDraw = false;
  }

  /* ---------------------- Pętla animacji ---------------------- */
  var lastT = 0;
  function tick(t) {
    var dt = lastT ? Math.min(t - lastT, 64) : 16;
    lastT = t;

    if (!state.dragging) {
      if (Math.abs(state.velocity) > 0.0005) {
        state.pos += state.velocity * dt;
        state.velocity *= Math.pow(FRICTION, dt / 16.67);
      } else {
        state.velocity = 0;
        if (state.playing) {
          state.pos += (currentSet().count / (AUTO_SECONDS_PER_TURN * 1000)) * dt;
        }
      }
    }

    // utrzymuj pos w rozsądnym zakresie (pełne zapętlenie)
    var c = currentSet().count;
    if (Math.abs(state.pos) > c * 1000) state.pos = mod(state.pos, c);

    draw();
    requestAnimationFrame(tick);
  }

  /* ---------------------- Przeciąganie (mysz + dotyk) ---------------------- */
  var drag = { id: null, x: 0, t: 0, startPos: 0, startX: 0 };

  stage.addEventListener('pointerdown', function (e) {
    if (e.button !== undefined && e.button !== 0) return;
    drag.id = e.pointerId;
    drag.x = drag.startX = e.clientX;
    drag.t = performance.now();
    drag.startPos = state.pos;
    state.dragging = true;
    state.velocity = 0;
    stage.classList.add('is-dragging');
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    hideHint();
    e.preventDefault();
  });

  stage.addEventListener('pointermove', function (e) {
    if (!state.dragging || e.pointerId !== drag.id) return;
    var now = performance.now();
    var dx = e.clientX - drag.x;
    var dt = Math.max(1, now - drag.t);
    var dFrames = -dx / state.pxPerFrame;
    state.pos += dFrames;
    // wygładzona prędkość do bezwładności
    state.velocity = state.velocity * 0.6 + (dFrames / dt) * 0.4;
    drag.x = e.clientX;
    drag.t = now;
    e.preventDefault();
  });

  function endDrag(e) {
    if (!state.dragging || (e && e.pointerId !== drag.id)) return;
    state.dragging = false;
    stage.classList.remove('is-dragging');
    // jeśli palec stał w miejscu przed puszczeniem, brak bezwładności
    if (performance.now() - drag.t > 80) state.velocity = 0;
    var max = 0.08;
    state.velocity = Math.max(-max, Math.min(max, state.velocity));
    try { stage.releasePointerCapture(drag.id); } catch (err) { /* noop */ }
    drag.id = null;
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('lostpointercapture', endDrag);

  // Dodatkowa blokada przewijania / "gumki" i zoomu gestem w iOS Safari
  stage.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  stage.addEventListener('dragstart', function (e) { e.preventDefault(); });

  /* ---------------------- Podpowiedź ---------------------- */
  var hintTimer = null;
  function showHint() {
    hint.classList.add('is-visible');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(hideHint, 3500);
  }
  function hideHint() {
    clearTimeout(hintTimer);
    hint.classList.remove('is-visible');
  }

  /* ---------------------- Auto-obrót ---------------------- */
  function setPlaying(on) {
    state.playing = on;
    playBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    playBtn.setAttribute('aria-label', on ? 'Zatrzymaj auto-obrót' : 'Auto-obrót');
    if (on) hideHint();
  }
  playBtn.addEventListener('click', function () { setPlaying(!state.playing); });

  /* ---------------------- Przełącznik B3 / B4 ---------------------- */
  var switching = false;
  function switchTo(name) {
    if (name === state.setName || switching || !SETS[name]) return;
    switching = true;

    var oldCount = currentSet().count;
    // obrót liczony względem klatki startowej starego widoku
    var angle = mod(state.pos - (START_FRAME[state.setName] || 0), oldCount) / oldCount;

    switchBtns.forEach(function (b) {
      var active = b.getAttribute('data-set') === name;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    switchEl.setAttribute('data-active', name);

    loadSet(name);
    var ready = store[name].done ? Promise.resolve() : showPreloaderFor(name, true);
    ready.then(function () {
      fade.img = pickImage(currentIndex()); // ostatnia klatka starego widoku
      fade.start = performance.now();
      state.setName = name;
      state.pos = (START_FRAME[name] || 0) + angle * SETS[name].count;
      state.velocity = 0;
      resize();
      switching = false;
    });
  }
  switchBtns.forEach(function (b) {
    b.addEventListener('click', function () { switchTo(b.getAttribute('data-set')); });
  });

  /* ---------------------- Pełny ekran ---------------------- */
  var fsSupported = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);

  function isNativeFs() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }
  function updateFsState() {
    var on = isNativeFs() || app.classList.contains('is-pseudo-fs');
    app.classList.toggle('is-fullscreen', on);
    fsBtn.setAttribute('aria-label', on ? 'Zamknij pełny ekran' : 'Pełny ekran');
    resize();
  }
  function toggleFullscreen() {
    if (fsSupported) {
      if (isNativeFs()) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        var req = app.requestFullscreen || app.webkitRequestFullscreen;
        var p = req.call(app);
        if (p && p.catch) p.catch(function () { /* odmowa przeglądarki */ });
      }
    } else {
      // iPhone: brak Fullscreen API dla elementów — tryb zastępczy
      app.classList.toggle('is-pseudo-fs');
      updateFsState();
    }
  }
  fsBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', updateFsState);
  document.addEventListener('webkitfullscreenchange', updateFsState);

  /* ---------------------- Klawiatura ---------------------- */
  document.addEventListener('keydown', function (e) {
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    switch (e.key) {
      case 'ArrowLeft': state.pos -= 1; state.velocity = 0; break;
      case 'ArrowRight': state.pos += 1; state.velocity = 0; break;
      case ' ':
        if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
        e.preventDefault(); setPlaying(!state.playing); break;
      case 'f': case 'F': toggleFullscreen(); break;
      case '1': switchTo('B3'); break;
      case '2': switchTo('B4'); break;
      default: return;
    }
  });

  /* ---------------------- Rozmiar ---------------------- */
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  else window.addEventListener('resize', resize);

  /* ---------------------- Start ---------------------- */
  switchEl.setAttribute('data-active', state.setName);
  resize();
  requestAnimationFrame(tick);

  // 1) wczytaj w całości widok startowy (B3) z paskiem postępu,
  // 2) następnie w tle dociągnij pozostałe sekwencje (B4),
  //    żeby przełączenie było natychmiastowe.
  loadSet(state.setName);
  showPreloaderFor(state.setName, false).then(function () {
    state.needsDraw = true;
    showHint();
    SET_ORDER.forEach(function (name) { loadSet(name); });
  });
})();
