// נשימה – documentation page. A classic script (not a module), so the page also works
// from file:// with no server. All text is static in the HTML or set with textContent.
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  // ---------- Select groups: a button shows its panel (flow diagram, file tree) ----------
  function setUpSelectGroups() {
    var buttons = document.querySelectorAll('[data-select-group] [data-select]');
    Array.prototype.forEach.call(buttons, function (btn) {
      if (!btn.hasAttribute('aria-pressed')) btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', function () {
        var group = btn.closest('[data-select-group]').dataset.selectGroup;
        var key = btn.dataset.select;
        var all = document.querySelectorAll('[data-select-group="' + group + '"] [data-select]');
        Array.prototype.forEach.call(all, function (b) {
          b.setAttribute('aria-pressed', String(b === btn));
        });
        var panels = document.querySelectorAll('[data-panels="' + group + '"] [data-panel]');
        Array.prototype.forEach.call(panels, function (p) {
          p.hidden = p.dataset.panel !== key;
        });
      });
    });
  }

  // ---------- Double-tap lab: same rule as js/app.js (400 ms, 60 px) ----------
  var DOUBLE_TAP_MS = 400;
  var DOUBLE_TAP_DIST = 60;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function setUpTapLab() {
    var pad = $('tap-pad');
    var svg = $('tap-svg');
    var bar = $('tap-window');
    var out = { dt: $('tap-dt'), dist: $('tap-dist'), count: $('tap-count'), result: $('tap-result') };
    var last = null;
    var hits = 0;
    var expireTimer = null;
    var hitTimer = null;

    function shape(name, attrs) {
      var el = document.createElementNS(SVG_NS, name);
      Object.keys(attrs).forEach(function (k) { el.setAttribute(k, String(attrs[k])); });
      svg.appendChild(el);
      return el;
    }

    function clearMarks() {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
    }

    function ring(x, y, miss) {
      var el = shape('circle', { cx: x, cy: y, r: 24, 'class': miss ? 'tap-ring tap-ring--miss' : 'tap-ring' });
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 950);
    }

    function startWindow(x, y) {
      shape('circle', { cx: x, cy: y, r: DOUBLE_TAP_DIST, 'class': 'tap-range' });
      shape('circle', { cx: x, cy: y, r: 5, 'class': 'tap-dot' });
      bar.classList.remove('is-running');
      void bar.offsetWidth; // restart the CSS animation
      bar.classList.add('is-running');
      clearTimeout(expireTimer);
      expireTimer = setTimeout(function () {
        if (last) setResult('idle', 'החלון של 400ms נסגר. ההקשה הבאה תיחשב כהקשה ראשונה.');
      }, DOUBLE_TAP_MS);
    }

    function setResult(state, text) {
      out.result.dataset.result = state;
      out.result.textContent = text;
    }

    function tap(x, y) {
      var now = performance.now();
      pad.classList.add('is-active');
      clearTimeout(hitTimer);
      pad.classList.remove('is-hit');

      if (!last) {
        clearMarks();
        last = { t: now, x: x, y: y };
        out.dt.textContent = '–';
        out.dist.textContent = '–';
        setResult('idle', 'הקשה ראשונה. עכשיו עוד אחת, מהר וקרוב.');
        startWindow(x, y);
        return;
      }

      var dt = now - last.t;
      var dist = Math.hypot(x - last.x, y - last.y);
      out.dt.textContent = Math.round(dt) + ' ms';
      out.dist.textContent = Math.round(dist) + ' px';

      if (dt <= DOUBLE_TAP_MS && dist <= DOUBLE_TAP_DIST) {
        last = null;
        hits++;
        out.count.textContent = String(hits);
        clearTimeout(expireTimer);
        bar.classList.remove('is-running');
        ring(x, y, false);
        pad.classList.add('is-hit');
        hitTimer = setTimeout(function () { pad.classList.remove('is-hit'); }, 900);
        setResult('hit', 'הקשה כפולה ✓. באפליקציה זה מה שעוצר את הטיימר ומסיים את ההחזקה.');
        return;
      }

      var reasons = [];
      if (dt > DOUBLE_TAP_MS) reasons.push('איטי מדי (יותר מ-400ms)');
      if (dist > DOUBLE_TAP_DIST) reasons.push('רחוק מדי (יותר מ-60px)');
      setResult('miss', reasons.join(' ו') + '. ההקשה הזו נחשבת עכשיו כהקשה ראשונה.');
      clearMarks();
      last = { t: now, x: x, y: y };
      startWindow(x, y);
      ring(x, y, true);
    }

    pad.addEventListener('pointerdown', function (e) {
      if (!e.isPrimary) return; // ignore extra fingers, like the app
      var box = pad.getBoundingClientRect();
      tap(e.clientX - box.left, e.clientY - box.top);
    });

    // Keyboard: Enter or Space twice, like the app's hold area.
    pad.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tap(pad.clientWidth / 2, pad.clientHeight / 2);
      }
    });
  }

  // ---------- Count validator: same rule as js/storage.js ----------
  function parseCount(raw) {
    if (typeof raw !== 'string' || !/^\d{1,15}$/.test(raw)) return null;
    var n = Number(raw);
    return Number.isSafeInteger(n) ? n : null;
  }

  function setUpValidator() {
    var input = $('count-input');
    var output = $('count-output');
    function update() {
      var n = parseCount(input.value);
      output.textContent = n === null ? '0 (הערך נדחה)' : String(n);
      output.classList.toggle('is-rejected', n === null);
    }
    input.addEventListener('input', update);
    update();
  }

  // ---------- Update simulator ----------
  var SIM_STEPS = [
    {
      title: 'מצב רגיל',
      text: 'גרסה v1 מותקנת. כל 18 הקבצים במטמון neshima-v1, והאפליקציה עובדת גם בלי אינטרנט.',
      server: 'v1', active: 'v1', waiting: '–', caches: 'neshima-v1', screen: 'בית',
    },
    {
      title: 'משנים VERSION ומעלים',
      text: "אחרי שינוי בקוד, משנים ב-sw.js את VERSION ל-'v2' ומעלים את כל הקבצים. הטלפון עוד לא יודע על זה.",
      server: 'v2', active: 'v1', waiting: '–', caches: 'neshima-v1', screen: 'סגור',
    },
    {
      title: 'פותחים את האפליקציה',
      text: 'הדפדפן בודק את sw.js מול השרת (בלי מטמון), ורואה שהקובץ השתנה. v2 מותקנת ברקע: כל הקבצים יורדים למטמון חדש. אם קובץ אחד נכשל, ההתקנה נכשלת ו-v1 ממשיכה לעבוד. הדף עצמו עדיין מוגש מ-v1, ו-v2 ממתינה.',
      server: 'v2', active: 'v1', waiting: 'v2', caches: 'neshima-v1\nneshima-v2', screen: 'בית',
    },
    {
      title: 'מתרגלים',
      text: 'הגרסה הממתינה לא נוגעת בדף שפתוח. התרגול ממשיך כרגיל, כי כל השמע כבר בזיכרון כ-Blob. גם חזרה לבית בסוף התרגול לא מרעננת.',
      server: 'v2', active: 'v1', waiting: 'v2', caches: 'neshima-v1\nneshima-v2', screen: 'תרגול',
    },
    {
      title: 'הפתיחה הבאה',
      text: "בתחילת הפתיחה, בזמן מסך הפתיחה (לפני מסך הבטיחות, ואף פעם לא בתרגול), app.js רואה שיש גרסה ממתינה ושולח לה 'skip-waiting'. מסך הפתיחה מתחלף ברקע כהה עד הרענון.",
      server: 'v2', active: 'v1', waiting: 'v2', caches: 'neshima-v1\nneshima-v2', screen: 'מסך פתיחה',
    },
    {
      title: 'החלפה',
      text: 'v2 נכנסת לתוקף ומוחקת את המטמון של v1. הדף מקבל הודעה שהגרסה התחלפה ומתרענן פעם אחת. מסך הפתיחה מתחיל מההתחלה, ומסך הבטיחות מוצג פעם אחת בלבד.',
      server: 'v2', active: 'v2', waiting: '–', caches: 'neshima-v2', screen: 'רענון אחד',
    },
    {
      title: 'מעודכן',
      text: 'v2 פעילה ונשאר מטמון אחד. ואם שוכחים לשנות VERSION? sw.js נשאר זהה, אין התקנה, והטלפון ממשיך להגיש את הקבצים הישנים מהמטמון.',
      server: 'v2', active: 'v2', waiting: '–', caches: 'neshima-v2', screen: 'בטיחות ← בית',
    },
  ];
  var SIM_FIELDS = ['server', 'active', 'waiting', 'caches', 'screen'];

  function setUpSimulator() {
    var step = 0;
    var prev = $('sim-prev');
    var next = $('sim-next');
    var dotsBox = $('sim-dots');
    var dots = SIM_STEPS.map(function () {
      var d = document.createElement('span');
      d.className = 'sim__dot';
      dotsBox.appendChild(d);
      return d;
    });

    function render() {
      var s = SIM_STEPS[step];
      var before = step > 0 ? SIM_STEPS[step - 1] : s;
      SIM_FIELDS.forEach(function (f) {
        var el = $('sim-' + f);
        el.textContent = s[f];
        el.parentNode.classList.toggle('is-changed', s[f] !== before[f]);
      });
      $('sim-step').textContent = 'צעד ' + (step + 1) + ' מתוך ' + SIM_STEPS.length;
      $('sim-title').textContent = s.title;
      $('sim-text').textContent = s.text;
      dots.forEach(function (d, i) { d.classList.toggle('is-on', i === step); });
      prev.disabled = step === 0;
      next.textContent = step === SIM_STEPS.length - 1 ? 'מההתחלה' : 'הבא';
    }

    prev.addEventListener('click', function () {
      if (step > 0) { step--; render(); }
    });
    next.addEventListener('click', function () {
      step = step === SIM_STEPS.length - 1 ? 0 : step + 1;
      render();
    });
    render();
  }

  // ---------- Table of contents: highlight the section in view ----------
  function setUpToc() {
    if (!('IntersectionObserver' in window)) return;
    var links = document.querySelectorAll('.toc a');
    var byId = {};
    Array.prototype.forEach.call(links, function (a) { byId[a.getAttribute('href').slice(1)] = a; });
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        Array.prototype.forEach.call(links, function (a) {
          a.classList.toggle('is-current', a === byId[entry.target.id]);
        });
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    Object.keys(byId).forEach(function (id) {
      var section = $(id);
      if (section) observer.observe(section);
    });
  }

  setUpSelectGroups();
  setUpTapLab();
  setUpValidator();
  setUpSimulator();
  setUpToc();
}());
