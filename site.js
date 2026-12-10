/* bobbyangel.net: small progressive enhancements. Everything works without this file. */
(function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 1. Scroll reveal, only for elements that start below the first screen (no flash). */
  function reveal() {
    if (reduce || !('IntersectionObserver' in window)) return;
    var sel = '.card, .job, .fig, .svc, .outs li, .reach > div, .sect, .whead, .carousel, .wmore, table, .trust, .on-card, .panel, section.card';
    var els = Array.prototype.slice.call(document.querySelectorAll(sel));
    var vh = window.innerHeight;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    var lastParent = null, n = 0;
    els.forEach(function (el) {
      if (el.closest('.rv') || el.closest('dialog') || el.closest('.slide')) return;
      if (el.getBoundingClientRect().top < vh) return;
      if (el.parentElement !== lastParent) { lastParent = el.parentElement; n = 0; }
      el.style.setProperty('--d', Math.min(n++ % 4, 3) * 0.08 + 's');
      el.classList.add('rv');
      io.observe(el);
    });
  }

  /* 2. Count up the numbers in the home figures when they scroll into view. */
  function countUp() {
    if (reduce || !('IntersectionObserver' in window)) return;
    var figs = document.querySelectorAll('.fig b');
    if (!figs.length) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        var el = e.target, text = el.textContent, parts = text.split(/(\d+)/);
        if (parts.length < 2) return;
        var t0 = null, dur = 1100;
        function frame(t) {
          if (t0 === null) t0 = t;
          var k = Math.min((t - t0) / dur, 1), ease = 1 - Math.pow(1 - k, 3);
          el.textContent = parts.map(function (p) { return /^\d+$/.test(p) ? String(Math.round(+p * ease)) : p; }).join('');
          if (k < 1) requestAnimationFrame(frame); else el.textContent = text;
        }
        requestAnimationFrame(frame);
      });
    }, { threshold: 0.6 });
    figs.forEach(function (f) { io.observe(f); });
  }

  /* 3. Carousel: native scroll-snap track, with buttons, filters and an auto-advance that can be paused. */
  function carousel(root) {
    var track = root.querySelector('.track');
    var slides = Array.prototype.slice.call(track.children);
    var prev = root.querySelector('[data-prev]'), next = root.querySelector('[data-next]'), play = root.querySelector('[data-play]');
    var cur = root.querySelector('[data-cur]'), tot = root.querySelector('[data-tot]');
    var bar = root.querySelector('.prog i');
    var section = root.closest('section') || document;
    var DELAY = 6000, timer = null, playing = !reduce, hovered = false, visible = false;
    root.style.setProperty('--dur', DELAY / 1000 + 's');

    function shown() { return slides.filter(function (s) { return !s.hidden; }); }
    function step() { var s = shown(); return s.length > 1 ? s[1].offsetLeft - s[0].offsetLeft : track.clientWidth; }
    function index() { return Math.round(track.scrollLeft / Math.max(step(), 1)); }
    function maxIndex() { return Math.max(shown().length - Math.round(track.clientWidth / Math.max(step(), 1)), 0); }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function update() {
      var s = shown(), i = Math.min(index(), s.length - 1);
      cur.textContent = pad(i + 1); tot.textContent = pad(s.length);
      prev.disabled = false; next.disabled = false;
    }
    function go(i) {
      var m = maxIndex();
      if (i > m) i = 0; if (i < 0) i = m;
      track.scrollTo({ left: i * step(), behavior: reduce ? 'auto' : 'smooth' });
    }
    function restartBar() { if (!bar) return; bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = ''; }
    function schedule() {
      clearTimeout(timer);
      var run = playing && !hovered && visible && !document.hidden;
      root.classList.toggle('playing', playing);
      root.classList.toggle('hold', playing && !run);
      if (run) timer = setTimeout(function () { go(index() + 1); restartBar(); schedule(); }, DELAY);
    }
    function setPlaying(p) {
      playing = p;
      play.textContent = p ? '❚❚' : '▶';
      play.setAttribute('aria-label', p ? 'Pause automatic rotation' : 'Start automatic rotation');
      restartBar(); schedule();
    }

    prev.addEventListener('click', function () { go(index() - 1); setPlaying(false); });
    next.addEventListener('click', function () { go(index() + 1); setPlaying(false); });
    play.addEventListener('click', function () { setPlaying(!playing); });
    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); go(index() + 1); setPlaying(false); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(index() - 1); setPlaying(false); }
    });
    var st; track.addEventListener('scroll', function () { clearTimeout(st); st = setTimeout(update, 60); }, { passive: true });
    ['pointerenter', 'focusin'].forEach(function (ev) { root.addEventListener(ev, function () { hovered = true; schedule(); }); });
    root.addEventListener('pointerleave', function () { hovered = false; schedule(); });
    root.addEventListener('focusout', function (e) { if (!root.contains(e.relatedTarget)) { hovered = false; schedule(); } });
    track.addEventListener('touchstart', function () { if (playing) setPlaying(false); }, { passive: true });
    document.addEventListener('visibilitychange', schedule);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { visible = en[0].isIntersecting; schedule(); }, { threshold: 0.35 }).observe(root);
    } else { visible = true; }

    section.querySelectorAll('.filters button').forEach(function (b, _, all) {
      b.addEventListener('click', function () {
        all.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        var f = b.getAttribute('data-f');
        slides.forEach(function (s) { s.hidden = f !== 'all' && s.getAttribute('data-kind') !== f; });
        track.scrollTo({ left: 0, behavior: 'auto' });
        update(); restartBar(); schedule();
      });
    });
    window.addEventListener('resize', update);
    setPlaying(playing); update();
  }

  /* 4. Wide tables: fade the edge that has more to scroll, so people know to scroll sideways. */
  function scrollCues() {
    document.querySelectorAll('.on-tablebox').forEach(function (box) {
      function upd() {
        var max = box.scrollWidth - box.clientWidth;
        box.classList.toggle('more-r', box.scrollLeft < max - 2);
        box.classList.toggle('more-l', box.scrollLeft > 2);
      }
      box.addEventListener('scroll', upd, { passive: true });
      window.addEventListener('resize', upd);
      upd(); setTimeout(upd, 800);
    });
  }

  function init() {
    document.querySelectorAll('[data-carousel]').forEach(carousel);
    reveal(); countUp(); scrollCues();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
