/* Injected first in every page the probe server serves. On the site's own page it beats every 10 ms: a beat that comes
   late means the page was locked that long (no tap, scroll listener or button could run). In the game's frame it times
   the calls into the graphics chip, so the two halves of a freeze (the game's own work, and waiting for the GPU's
   compiler) can be told apart. */
(function () {
  var role = '__ROLE__';
  if (role === 'game') {
    var gl = {};
    // How long a turn for the page (a timer of nothing) really takes here; and, to compare, turns by message instead.
    var turns = (gl.turns = [0, 0, 0]);
    var byMessage = '__CHANNEL__' === '1';
    var timer = window.setTimeout;
    var port = new MessageChannel();
    var waiting = [];
    port.port1.onmessage = function () {
      var f = waiting.shift();
      if (f) f();
    };
    window.setTimeout = function (f, ms) {
      if (ms || typeof f !== 'function' || arguments.length > 2) return timer.apply(window, arguments);
      var t = performance.now();
      var go = function () {
        var dt = performance.now() - t;
        turns[0]++;
        turns[1] += dt;
        if (dt > turns[2]) turns[2] = dt;
        f();
      };
      if (!byMessage) return timer.call(window, go, 0);
      waiting.push(go);
      port.port2.postMessage(0);
      return 0;
    };
    var wrap = function (proto) {
      if (!proto) return;
      Object.getOwnPropertyNames(proto).forEach(function (k) {
        var d = Object.getOwnPropertyDescriptor(proto, k);
        if (!d || typeof d.value !== 'function' || k === 'constructor') return;
        var f = d.value;
        proto[k] = function () {
          var t = performance.now();
          try {
            return f.apply(this, arguments);
          } finally {
            var e = (gl[k] = gl[k] || [0, 0, 0]);
            var dt = performance.now() - t;
            e[0]++;
            e[1] += dt;
            if (dt > e[2]) e[2] = dt;
          }
        };
      });
    };
    wrap(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
    window.__probeGl = gl;
    addEventListener('message', function (e) {
      if (e.data && e.data.type === 'probe:ask') {
        var marks = performance.getEntriesByType('mark').concat(performance.getEntriesByType('measure')).map(function (m) {
          return [m.name, Math.round(performance.timeOrigin + m.startTime), Math.round(m.duration)];
        });
        window.top.postMessage({ type: 'probe:game', gl: gl, marks: marks.slice(0, 400), origin: performance.timeOrigin }, '*');
      }
    });
    return;
  }
  if (window.top !== window) {
    // The site's play page inside the game page: pass the question on to the game's frame.
    addEventListener('message', function (e) {
      if (e.data && e.data.type === 'probe:ask') for (var i = 0; i < frames.length; i++) frames[i].postMessage(e.data, '*');
    });
    return;
  }
  var name = new URLSearchParams(location.search).get('probe');
  if (!name) return;
  var kind = name.split('.')[0];
  var t0 = performance.now();
  var last = t0;
  var blocks = [];
  var events = {};
  var game = null;
  var BEAT = 10;
  var beat = function () {
    var now = performance.now();
    var late = now - last - BEAT;
    // What a person notices: 50 ms and more with nothing answering.
    if (late >= 50) blocks.push([Math.round(last), Math.round(now - last)]);
    last = now;
    setTimeout(beat, BEAT);
  };
  setTimeout(beat, BEAT);
  var raf = [];
  var lastRaf = 0;
  requestAnimationFrame(function f(t) {
    if (lastRaf && t - lastRaf > 100) raf.push([Math.round(lastRaf), Math.round(t - lastRaf)]);
    lastRaf = t;
    requestAnimationFrame(f);
  });
  var see = function (k) {
    if (!(k in events)) events[k] = Math.round(performance.now());
  };
  addEventListener('message', function (e) {
    var t = e.data && e.data.type;
    if (t === 'tag:preview-ready') see('playPageUp');
    if (t === 'tag:hello') see('gameHello');
    if (t === 'tag:preview-shown' || (t === 'tag:game-ready' && kind === 'play')) {
      see('ready');
      if (!endAt) endAt = performance.now() + (Number(window.__probeTail) || 8000);
    }
    if (t === 'probe:game') game = e.data;
  });
  new MutationObserver(function () {
    if (document.querySelector('.gp-live')) see('frame');
  }).observe(document, { childList: true, subtree: true });
  var endAt = 0;
  var finished = false;
  var finish = function () {
    if (finished) return;
    finished = true;
    for (var i = 0; i < frames.length; i++) frames[i].postMessage({ type: 'probe:ask' }, '*');
    setTimeout(function () {
      var ready = events.ready || null;
      var upto = ready || Infinity;
      var during = blocks.filter(function (b) { return b[0] <= upto + 500; });
      var after = blocks.filter(function (b) { return b[0] > upto + 500; });
      var sum = function (l) { return l.reduce(function (s, b) { return s + b[1]; }, 0); };
      var max = function (l) { return l.reduce(function (s, b) { return Math.max(s, b[1]); }, 0); };
      var report = {
        name: name, ua: navigator.userAgent, ready: ready, events: events,
        worst: max(during), frozen: sum(during), blocks: during, afterWorst: max(after), afterFrozen: sum(after), after: after, raf: raf,
        gl: game && game.gl,
        // On this page's own clock, like the freezes.
        marks: game && game.marks.map(function (m) { return [m[0], Math.round(m[1] - performance.timeOrigin), m[2]]; }),
      };
      fetch('/__report', { method: 'POST', body: JSON.stringify(report) })
        .then(function (r) { return r.json(); })
        .then(function (r) { location.replace(r.next); });
    }, 1200);
  };
  setInterval(function () {
    var now = performance.now();
    if ((endAt && now > endAt) || now - t0 > 90000) finish();
  }, 250);
})();
