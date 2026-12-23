/*!
 * Language Hub · Study Enhancer (shared module)
 * ------------------------------------------------------------------
 * Drop this file into any of the 4 language apps with:
 *
 *   <link rel="stylesheet" href="../shared/study-enhancer.css">
 *   <script src="../shared/study-enhancer.js"></script>
 *
 * (add the script at the end of <body>, after the app's own script)
 *
 * What it does, automatically:
 *   1. Native-pronunciation TTS  — injects a small 🔊 button beside words,
 *      phrases, grammar examples, flashcards and conversation lines, and shows
 *      a floating 1.0x / 0.8x speed toggle (Web Speech API).
 *   2. Spaced-repetition "오늘의 복습" — reads existing wrong/confusing marks
 *      (jlpt.vocab.mark.*, jlpt.kanji.mark.*, hsk.miss.*,
 *       spanish-dele.review.*, chinese-hsk.review.*) and anything the user
 *      spoke/reviewed, stores cards in localStorage `langhub.srs.<lang>.<id>`,
 *      and shows a floating "🧠 오늘의 복습 (N)" badge with a flip-card modal
 *      (다시 1일 / 애매 3일 / 완벽 7→14→30일).
 *   3. Streak & daily goal — every graded card or TTS study activity bumps
 *      `langhub.streak` and `langhub.dailyGoal` (shared with the launcher
 *      `../index.html` dashboard).
 *
 * Language is auto-detected from the URL path (/jp/, /zh/, /es/, /tr/),
 * <html lang>, or `data-study-lang="jp"` on <html> / the script tag.
 *
 * Custom pages (e.g. vocab-appendix.html): add `data-study-tts` to any
 * element to get a 🔊 button automatically (optional data-reading,
 * data-meaning, data-tts-text attributes).
 *
 * Public API (window.StudyEnhancer):
 *   speak(text, lang?)  setRate(0.8|1)  getRate()
 *   addToReview({text, reading, meaning, lang?})  rateCard(id, 'again'|'hard'|'easy')
 *   getDueCards(lang?)  listSrs(lang?)  seedFromMarks(lang?)
 *   recordActivity(lang, n?)  getStreak()  getDailyGoal()
 *   attach(el, {text, reading, meaning, appId})  openReview()  lang
 */
(function () {
  'use strict';

  if (window.StudyEnhancer) return;

  var VERSION = '1.0.0';
  var LANGS = {
    jp: { code: 'ja-JP', name: '일본어' },
    zh: { code: 'zh-CN', name: '중국어' },
    es: { code: 'es-ES', name: '스페인어' },
    tr: { code: 'tr-TR', name: '튀르키예어' },
    en: { code: 'en-US', name: '영어' }
  };
  var LANG_ORDER = ['jp', 'zh', 'es', 'tr', 'en'];
  var DEFAULT_GOALS = { jp: 20, zh: 20, es: 20, tr: 10, en: 20 };
  var SRS_LADDER = [7, 14, 30];

  /* ------------------------------------------------------------------ */
  /* small utilities                                                     */
  /* ------------------------------------------------------------------ */

  function clean(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }
  function normText(s) {
    return clean(s).toLowerCase().replace(/[.!?。！？，,、~…'"“”‘’()（）\[\]\s]+$/g, '');
  }
  /* drop Korean glosses in parentheses, e.g. "ここで...。(여기서 ...)" so TTS speaks only the target language */
  function speechText(s) {
    return clean(String(s == null ? '' : s)
      .replace(/\([^()]*[\uAC00-\uD7A3][^()]*\)/g, ' ')
      .replace(/\uff08[^\uff08\uff09]*[\uAC00-\uD7A3][^\uff08\uff09]*\uff09/g, ' '));
  }
  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dateStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function parseDate(s) {
    var a = String(s || '').split('-');
    return new Date(parseInt(a[0], 10) || 1970, (parseInt(a[1], 10) || 1) - 1, parseInt(a[2], 10) || 1);
  }
  function addDays(s, n) {
    var d = parseDate(s);
    d.setDate(d.getDate() + n);
    return dateStr(d);
  }
  function todayStr() { return dateStr(new Date()); }
  function hashText(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  /* storage */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function lsKeys() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k != null) out.push(k);
      }
    } catch (e) {}
    return out;
  }
  function readJSON(k, fb) {
    var raw = lsGet(k);
    if (raw == null) return fb;
    try {
      var v = JSON.parse(raw);
      return v == null ? fb : v;
    } catch (e) { return fb; }
  }
  function writeJSON(k, v) { return lsSet(k, JSON.stringify(v)); }
  function emit(name, detail) {
    try {
      var ev;
      if (typeof window.CustomEvent === 'function') ev = new CustomEvent(name, { detail: detail });
      else { ev = document.createEvent('CustomEvent'); ev.initCustomEvent(name, false, false, detail); }
      window.dispatchEvent(ev);
    } catch (e) {}
  }

  /* ------------------------------------------------------------------ */
  /* language detection                                                  */
  /* ------------------------------------------------------------------ */

  function detectLang() {
    var html = document.documentElement;
    var attr = html.getAttribute('data-study-lang');
    if (attr && LANGS[attr]) return attr;
    var script = document.currentScript || document.querySelector('script[src*="study-enhancer.js"]');
    if (script) {
      var sa = script.getAttribute('data-lang') || script.getAttribute('data-study-lang');
      if (sa && LANGS[sa]) return sa;
    }
    var p = (location.pathname || '').toLowerCase();
    var m = p.match(/\/(jp|zh|es|tr|en)(\/|$)/);
    if (m) return m[1];
    if (/jlpt|japanese/.test(p)) return 'jp';
    if (/hsk|chinese/.test(p)) return 'zh';
    if (/dele|spanish/.test(p)) return 'es';
    if (/turkish|tomer/.test(p)) return 'tr';
    if (/toeic/.test(p)) return 'en';
    var h = (html.lang || '').toLowerCase();
    if (h.indexOf('ja') === 0) return 'jp';
    if (h.indexOf('zh') === 0) return 'zh';
    if (h.indexOf('es') === 0) return 'es';
    if (h.indexOf('tr') === 0) return 'tr';
    if (h.indexOf('en') === 0) return 'en';
    return 'jp';
  }

  var lang = detectLang();

  function setLang(next) {
    if (!LANGS[next]) return lang;
    lang = next;
    scanAndAttach();
    seedFromMarks(lang);
    refreshChrome();
    return lang;
  }

  /* ------------------------------------------------------------------ */
  /* streak & daily goal (shared keys with launcher index.html)          */
  /* ------------------------------------------------------------------ */

  function normalizeStreak(raw) {
    var s = (raw && typeof raw === 'object') ? raw : {};
    var dates = Array.isArray(s.dates) ? s.dates.filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }) : [];
    var seen = {}, uniq = [];
    dates.forEach(function (d) { if (!seen[d]) { seen[d] = true; uniq.push(d); } });
    uniq.sort();
    var current = parseInt(s.current, 10);
    if (!(current >= 0)) current = 0;
    var longest = parseInt(s.longest, 10);
    if (!(longest >= 0)) longest = 0;
    var lastDate = (typeof s.lastDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.lastDate))
      ? s.lastDate
      : (uniq.length ? uniq[uniq.length - 1] : null);
    if (!lastDate && current > 0) current = 0;
    return { dates: uniq, current: current, longest: Math.max(longest, current), lastDate: lastDate };
  }

  function getStreak() {
    var s = normalizeStreak(readJSON('langhub.streak', null));
    var t = todayStr();
    var alive = s.lastDate === t || s.lastDate === addDays(t, -1);
    var shown = alive ? s.current : 0;
    return {
      dates: s.dates, current: shown, longest: s.longest, lastDate: s.lastDate,
      total: s.dates.length, todayDone: s.dates.indexOf(t) >= 0
    };
  }

  function getDailyGoal() {
    var raw = readJSON('langhub.dailyGoal', null);
    raw = (raw && typeof raw === 'object') ? raw : {};
    var gRaw = (raw.goals && typeof raw.goals === 'object') ? raw.goals : {};
    var cRaw = (raw.counts && typeof raw.counts === 'object') ? raw.counts : {};
    var t = todayStr();
    var out = { goals: {}, counts: { date: t } };
    LANG_ORDER.forEach(function (l) {
      var g = parseInt(gRaw[l], 10);
      if (!(g >= 5 && g <= 100)) g = DEFAULT_GOALS[l];
      out.goals[l] = g;
      out.counts[l] = (cRaw.date === t) ? Math.max(0, parseInt(cRaw[l], 10) || 0) : 0;
    });
    return out;
  }

  function recordActivity(whichLang, n) {
    n = (n == null) ? 1 : n;
    if (whichLang && !LANGS[whichLang]) whichLang = null;
    var t = todayStr();
    var s = normalizeStreak(readJSON('langhub.streak', null));
    if (s.lastDate !== t) {
      if (s.lastDate === addDays(t, -1)) s.current = (s.current || 0) + 1;
      else s.current = 1;
      if (s.dates.indexOf(t) < 0) s.dates.push(t);
      s.dates.sort();
      if (s.dates.length > 400) s.dates = s.dates.slice(-400);
      s.lastDate = t;
    }
    if (!s.current) s.current = 1;
    if (s.dates.indexOf(t) < 0) { s.dates.push(t); s.dates.sort(); }
    s.longest = Math.max(s.longest || 0, s.current);
    s.updatedAt = new Date().toISOString();
    writeJSON('langhub.streak', s);

    var g = getDailyGoal();
    if (!g.counts || g.counts.date !== t) {
      var fresh = { date: t };
      LANG_ORDER.forEach(function (l) { fresh[l] = 0; });
      g.counts = fresh;
    }
    if (whichLang) g.counts[whichLang] = (g.counts[whichLang] || 0) + n;
    g.updatedAt = s.updatedAt;
    writeJSON('langhub.dailyGoal', g);

    emit('langhub:updated', { lang: whichLang, streak: s, dailyGoal: g });
    refreshChrome();
    return { streak: s, dailyGoal: g };
  }

  /* ------------------------------------------------------------------ */
  /* TTS (Web Speech API)                                               */
  /* ------------------------------------------------------------------ */

  function getRate() {
    var t = readJSON('langhub.tts', null);
    var r = t && Number(t.rate);
    return (r === 0.8) ? 0.8 : 1;
  }

  function setRate(r) {
    r = (Number(r) === 0.8) ? 0.8 : 1;
    writeJSON('langhub.tts', { rate: r });
    syncSpeedUI();
    return r;
  }

  function ttsSupported() {
    return !!(window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function');
  }

  function pickVoice(key) {
    try {
      var synth = window.speechSynthesis;
      if (!synth || typeof synth.getVoices !== 'function') return null;
      var voices = synth.getVoices() || [];
      var code = LANGS[key].code.toLowerCase();
      var pref = code.split('-')[0];
      var best = null;
      for (var i = 0; i < voices.length; i++) {
        var vLang = String(voices[i].lang || '').replace('_', '-').toLowerCase();
        if (vLang === code) return voices[i];
        if (!best && vLang.split('-')[0] === pref) best = voices[i];
      }
      return best;
    } catch (e) { return null; }
  }

  function speak(text, langOverride) {
    text = clean(text);
    if (!text) return false;
    var key = LANGS[langOverride] ? langOverride : lang;
    if (!ttsSupported()) {
      toast('이 브라우저는 발음 듣기(음성 합성)를 지원하지 않아요. Chrome·Safari·Edge에서 사용해 주세요.');
      return false;
    }
    try {
      var synth = window.speechSynthesis;
      if (synth.cancel) synth.cancel();
      var u = new window.SpeechSynthesisUtterance(text);
      u.lang = LANGS[key].code;
      u.rate = getRate();
      var voice = pickVoice(key);
      if (voice) {
        u.voice = voice;
        if (voice.lang) u.lang = voice.lang;
      }
      u.onerror = function (ev) {
        var err = ev && ev.error;
        if (err && err !== 'interrupted' && err !== 'canceled') {
          toast('발음을 재생하지 못했어요. (' + err + ')');
        }
      };
      synth.speak(u);
      if (synth.paused && synth.resume) synth.resume();
      return true;
    } catch (e) {
      toast('발음을 재생하지 못했어요.');
      return false;
    }
  }

  /* ------------------------------------------------------------------ */
  /* SRS store: langhub.srs.<lang>.<id>                                  */
  /* ------------------------------------------------------------------ */

  function srsPrefix(whichLang) { return 'langhub.srs.' + whichLang + '.'; }
  function srsKey(whichLang, id) { return srsPrefix(whichLang) + id; }
  function safeId(raw) { return String(raw).replace(/[^A-Za-z0-9_-]/g, '_'); }

  function listSrs(whichLang) {
    whichLang = whichLang || lang;
    var pre = srsPrefix(whichLang), out = [];
    lsKeys().forEach(function (k) {
      if (k.indexOf(pre) !== 0) return;
      var v = readJSON(k, null);
      if (!v || typeof v !== 'object') return;
      v.id = k.slice(pre.length);
      v.lang = whichLang;
      out.push(v);
    });
    out.sort(function (a, b) {
      return String(a.nextReviewAt || '').localeCompare(String(b.nextReviewAt || ''));
    });
    return out;
  }

  function saveSrs(whichLang, id, entry) {
    entry.lang = whichLang;
    entry.updatedAt = new Date().toISOString();
    return writeJSON(srsKey(whichLang, id), entry);
  }

  /*
   * ensureCard — create a card if no card with the same text exists.
   * Returns { id, card, created, updated } or null when text is empty.
   */
  function ensureCard(whichLang, info) {
    var text = clean(info && info.text);
    if (!text) return null;
    var norm = normText(text);
    var cards = listSrs(whichLang);
    for (var i = 0; i < cards.length; i++) {
      if (normText(cards[i].text) === norm) {
        var c = cards[i], changed = false;
        if (!c.reading && info.reading) { c.reading = clean(info.reading); changed = true; }
        if (!c.meaning && info.meaning) { c.meaning = clean(info.meaning); changed = true; }
        if (changed) { saveSrs(whichLang, c.id, c); }
        return { id: c.id, card: c, created: false, updated: changed };
      }
    }
    var cid = info.id ? safeId(info.id) : ('t' + hashText(whichLang + ':' + text));
    var existing = readJSON(srsKey(whichLang, cid), null);
    if (existing && normText(existing.text) !== norm) cid = 't' + hashText(whichLang + ':' + text);
    var card = {
      intervalDays: 0,
      nextReviewAt: todayStr(),
      reps: 0,
      text: text,
      reading: clean(info.reading),
      meaning: clean(info.meaning),
      source: info.source || 'manual',
      createdAt: new Date().toISOString()
    };
    saveSrs(whichLang, cid, card);
    return { id: cid, card: card, created: true, updated: false };
  }

  function getDueCards(whichLang) {
    whichLang = whichLang || lang;
    var t = todayStr();
    return listSrs(whichLang).filter(function (c) {
      return !c.nextReviewAt || String(c.nextReviewAt) <= t;
    });
  }

  function rateCard(id, rating, whichLang) {
    whichLang = whichLang || lang;
    var key = srsKey(whichLang, id);
    var card = readJSON(key, null);
    if (!card || typeof card !== 'object') return null;
    var reps = parseInt(card.reps, 10) || 0;
    if (rating === 'again') {
      card.intervalDays = 1;
      reps = 0;
    } else if (rating === 'hard') {
      card.intervalDays = 3;
    } else {
      reps = Math.min(reps + 1, SRS_LADDER.length);
      card.intervalDays = SRS_LADDER[Math.min(reps - 1, SRS_LADDER.length - 1)];
    }
    card.reps = reps;
    card.nextReviewAt = addDays(todayStr(), card.intervalDays);
    card.lastRating = rating;
    card.lastReviewedAt = todayStr();
    saveSrs(whichLang, id, card);
    recordActivity(whichLang, 1);
    emit('langhub:srs', { lang: whichLang, id: id, card: card });
    return card;
  }

  function addToReview(info, whichLang) {
    whichLang = (info && LANGS[info.lang]) ? info.lang : (whichLang || lang);
    var res = ensureCard(whichLang, {
      text: info && info.text,
      reading: info && info.reading,
      meaning: info && info.meaning,
      id: info && info.id,
      source: (info && info.source) || 'manual'
    });
    if (!res) return null;
    // if it already existed but was scheduled in the future, bring it to today
    if (!res.created) {
      var card = readJSON(srsKey(whichLang, res.id), null);
      if (card && card.nextReviewAt && String(card.nextReviewAt) > todayStr()) {
        card.nextReviewAt = todayStr();
        card.intervalDays = 0;
        saveSrs(whichLang, res.id, card);
      }
    }
    refreshChrome();
    return res.id;
  }

  /* ------------------------------------------------------------------ */
  /* app data accessors (jp / zh embedded JSON, es DOM harvest)          */
  /* ------------------------------------------------------------------ */

  var appDataCache;
  function appData() {
    if (appDataCache !== undefined) return appDataCache;
    var el = document.getElementById('app-data');
    if (!el) { appDataCache = false; return appDataCache; }
    try { appDataCache = JSON.parse(el.textContent || el.innerHTML || 'null'); } catch (e) { appDataCache = false; }
    if (!appDataCache || typeof appDataCache !== 'object') appDataCache = false;
    return appDataCache;
  }

  var jpIdxCache = null;
  function jpIndex() {
    if (jpIdxCache) return jpIdxCache;
    var idx = { vocabById: {}, vocabByText: {}, kanji: {} };
    var d = appData();
    if (d) {
      (d.vocab || []).forEach(function (g) {
        (g.list || []).forEach(function (v) {
          if (!v) return;
          if (v.id) idx.vocabById[v.id] = v;
          if (v.w) idx.vocabByText[normText(v.w)] = v;
        });
      });
      (d.kanji || []).forEach(function (g) {
        (g.list || []).forEach(function (k) { if (k && k.k) idx.kanji[clean(k.k)] = k; });
      });
    }
    jpIdxCache = idx;
    return idx;
  }

  var zhIdxCache = null;
  function zhIndex() {
    if (zhIdxCache) return zhIdxCache;
    var idx = { wordsById: {}, wordsByText: {} };
    var d = appData();
    if (d) {
      (d.words || []).forEach(function (w) {
        if (!w) return;
        if (w.id) idx.wordsById[w.id] = w;
        if (w.hz) idx.wordsByText[normText(w.hz)] = w;
      });
    }
    zhIdxCache = idx;
    return idx;
  }

  var enIdxCache = null;
  function enHarvest() {
    var map = {};
    try {
      var items = document.querySelectorAll('.vitem[data-id], .apx-item[data-id]');
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var id = it.getAttribute('data-id');
        if (!id || map[id]) continue;
        map[id] = {
          text: txt(it.querySelector('.word') || it.querySelector('.apx-word')),
          reading: txt(it.querySelector('.pron') || it.querySelector('.apx-ipa')).replace(/^\/|\/$/g, ''),
          meaning: txt(it.querySelector('.mean') || it.querySelector('.apx-ko'))
        };
      }
    } catch (e) {}
    return map;
  }
  function enIndex() {
    if (enIdxCache) return enIdxCache;
    var idx = { byId: {} };
    var t = window.__TOEIC;
    if (t && Array.isArray(t.VOCAB)) {
      t.VOCAB.forEach(function (v) { if (v && v.id) idx.byId[v.id] = v; });
    }
    if (!Object.keys(idx.byId).length) {
      // vocab appendix / other pages: fall back to the rendered list
      var h = enHarvest();
      Object.keys(h).forEach(function (id) {
        if (h[id] && h[id].text) idx.byId[id] = { id: id, w: h[id].text, ipa: h[id].reading, ko: h[id].meaning };
      });
    }
    enIdxCache = idx;
    return idx;
  }

  function esHarvest() {
    var map = {};
    try {
      var items = document.querySelectorAll('.vitem[data-id]');
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var id = it.getAttribute('data-id');
        if (!id || map[id]) continue;
        map[id] = {
          text: txt(it.querySelector('.word.es') || it.querySelector('.word')),
          reading: txt(it.querySelector('.pron')),
          meaning: txt(it.querySelector('.mean'))
        };
      }
    } catch (e) {}
    return map;
  }

  /* Fill in missing text for es cards seeded before the list was in the DOM */
  function fillEsFromDom() {
    if (lang !== 'es') return 0;
    var harvest = esHarvest();
    var cards = listSrs('es'), filled = 0;
    cards.forEach(function (c) {
      if (c.text) return;
      var h = harvest[c.id];
      if (!h || !h.text) return;
      c.text = h.text; c.reading = c.reading || h.reading; c.meaning = c.meaning || h.meaning;
      saveSrs('es', c.id, c);
      filled++;
    });
    return filled;
  }

  /* ------------------------------------------------------------------ */
  /* seeding from existing wrong/confusing marks                         */
  /* ------------------------------------------------------------------ */

  var seedStats = { added: 0, updated: 0 };

  function seedFromMarks(whichLang) {
    whichLang = whichLang || lang;
    var stats = { added: 0, updated: 0 };
    function add(id, info) {
      info.source = 'mark';
      if (id) info.id = id;
      var res = ensureCard(whichLang, info);
      if (!res) return;
      if (res.created) stats.added++;
      else if (res.updated) stats.updated++;
    }

    var keys = lsKeys();

    if (whichLang === 'jp') {
      var idx = jpIndex();
      keys.forEach(function (k) {
        var val;
        if (k.indexOf('jlpt.vocab.mark.') === 0) {
          val = lsGet(k);
          if (val !== 'unsure' && val !== 'unknown') return;
          var id = k.slice('jlpt.vocab.mark.'.length);
          var v = idx.vocabById[id];
          if (!v) return;
          add(id, { text: v.w, reading: v.kana, meaning: v.kr });
        } else if (k.indexOf('jlpt.kanji.mark.') === 0) {
          val = lsGet(k);
          if (val !== 'unsure' && val !== 'unknown') return;
          var ch = k.slice('jlpt.kanji.mark.'.length);
          if (!ch) return;
          var kk = idx.kanji[ch] || null;
          var kid = 'k' + ch.codePointAt(0).toString(16);
          add(kid, {
            text: ch,
            reading: kk ? [kk.on, (kk.kun && kk.kun !== '—') ? kk.kun : ''].filter(Boolean).join(' · ') : '',
            meaning: kk ? kk.kr : ''
          });
        }
      });
    } else if (whichLang === 'zh') {
      var z = zhIndex();
      keys.forEach(function (k) {
        var val = lsGet(k);
        if (val !== '1') return;
        var id = null;
        if (k.indexOf('hsk.miss.') === 0) id = k.slice('hsk.miss.'.length);
        else if (k.indexOf('chinese-hsk.review.') === 0) id = k.slice('chinese-hsk.review.'.length);
        else if (k.indexOf('hsk.review.') === 0) id = k.slice('hsk.review.'.length);
        if (!id) return;
        var w = z.wordsById[id];
        if (!w) return;
        add(id, { text: w.hz, reading: w.py, meaning: w.ko });
      });
    } else if (whichLang === 'es') {
      var harvest = esHarvest();
      keys.forEach(function (k) {
        var val = lsGet(k);
        if (val !== '1') return;
        if (k.indexOf('spanish-dele.review.') !== 0) return;
        var id = k.slice('spanish-dele.review.'.length);
        if (!id) return;
        var h = harvest[id] || { text: '', reading: '', meaning: '' };
        add(id, { text: h.text || '', reading: h.reading, meaning: h.meaning });
        // if text is empty ensureCard returns null — create a placeholder card that
        // gets filled in by fillEsFromDom() as soon as the vocab list exists
        if (!h.text) {
          var existing = readJSON(srsKey('es', safeId(id)), null);
          if (!existing) {
            saveSrs('es', safeId(id), {
              intervalDays: 0, nextReviewAt: todayStr(), reps: 0,
              text: '', reading: '', meaning: '', source: 'mark', createdAt: new Date().toISOString()
            });
            stats.added++;
          }
        }
      });
    } else if (whichLang === 'en') {
      var eidx = enIndex();
      keys.forEach(function (k) {
        if (k.indexOf('toeic.vocab.mark.') !== 0) return;
        if (lsGet(k) !== '1') return;
        var id = k.slice('toeic.vocab.mark.'.length);
        var v = eidx.byId[id];
        if (!v || !v.w) return;
        add(id, { text: v.w, reading: v.ipa || '', meaning: v.ko || '' });
      });
    }
    /* tr has no wrong-mark keys (only cv: / qz:best) */

    seedStats = stats;
    if (stats.added) emit('langhub:srs', { lang: whichLang, seeded: stats });
    refreshChrome();
    return stats.added;
  }

  /* ------------------------------------------------------------------ */
  /* DOM helpers                                                         */
  /* ------------------------------------------------------------------ */

  function txt(el) { return el ? clean(el.textContent) : ''; }
  function qs(sel, root) {
    try { return root ? root.querySelector(sel) : document.querySelector(sel); } catch (e) { return null; }
  }
  function closest(el, sel) {
    try { return (el && el.closest) ? el.closest(sel) : null; } catch (e) { return null; }
  }

  /* ------------------------------------------------------------------ */
  /* auto-attaching 🔊 buttons                                           */
  /* ------------------------------------------------------------------ */

  function jpRuleEntry(sel, opts) {
    var rule = { sel: sel };
    if (opts) {
      for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k)) rule[k] = opts[k];
    }
    rule.lookup = function (text) {
      var vv = jpIndex().vocabByText[normText(text)];
      if (!vv) return null;
      return { reading: vv.kana || '', meaning: vv.kr || '', id: vv.id || '' };
    };
    return rule;
  }

  /* vocab appendix pages (all languages): <article class="word-card" data-id>
     with .w (headword), .r (reading), .ko (meaning) */
  function appendixRule() {
    return {
      sel: '.word-card .w',
      reading: function (el) { return txt(qs('.r', closest(el, '.word-card'))); },
      meaning: function (el) { return txt(qs('.ko', closest(el, '.word-card'))); },
      appId: function (el) {
        var c = closest(el, '.word-card');
        return (c && c.getAttribute('data-id')) || '';
      },
      mount: function (el, ctrl) { el.insertAdjacentElement('afterend', ctrl); }
    };
  }

  function rulesFor(whichLang) {
    if (whichLang === 'jp') {
      return [
        jpRuleEntry('.v-w', {
          reading: function (el) { return txt(qs('.v-kana', closest(el, '.v-head'))); },
          meaning: function (el) { return txt(qs('.v-kr', closest(el, '.v-main'))); },
          appId: function (el) {
            var v = jpIndex().vocabByText[normText(txt(el))];
            return v ? v.id : '';
          }
        }),
        jpRuleEntry('.t-jp', {
          reading: function (el) { return txt(qs('.t-rd', closest(el, '.t-body'))); },
          meaning: function (el) { return txt(qs('.t-kr', closest(el, '.t-body'))); }
        }),
        jpRuleEntry('.pat-ex-jp', {
          reading: function (el) { return txt(qs('.pat-ex-kana', closest(el, '.pat-ex-item'))); },
          meaning: function (el) { return txt(qs('.pat-ex-kr', closest(el, '.pat-ex-item'))); }
        }),
        jpRuleEntry('.ex-jp', {
          meaning: function (el) { return txt(qs('.ex-kr', closest(el, '.ex-row'))); }
        }),
        jpRuleEntry('.te-ex', {}),
        jpRuleEntry('.fc-front', {}),
        jpRuleEntry('.fc-ex', {
          meaning: function (el) { return txt(qs('.fc-ex-kr', closest(el, '.fc-back'))); }
        }),
        appendixRule()
      ];
    }
    if (whichLang === 'zh') {
      return [
        {
          sel: '.word-hz',
          reading: function (el) { return txt(qs('.word-py', closest(el, '.word'))); },
          meaning: function (el) { return txt(qs('.word-ko', closest(el, '.word'))); },
          appId: function (el) {
            var b = qs('.miss-btn[data-wid]', closest(el, '.word'));
            if (b) return b.getAttribute('data-wid') || '';
            var w = zhIndex().wordsByText[normText(txt(el))];
            return w ? w.id : '';
          }
        },
        {
          sel: '.ph-hz',
          reading: function (el) { return txt(qs('.ph-py', closest(el, '.phrase'))); },
          meaning: function (el) { return txt(qs('.ph-ko', closest(el, '.phrase'))); }
        },
        {
          sel: '.review-hz',
          reading: function (el) { return txt(qs('.review-py', closest(el, '.review-item'))); },
          meaning: function (el) { return txt(qs('.review-ko', closest(el, '.review-item'))); }
        },
        {
          sel: '.trap-w',
          reading: function (el) { return txt(qs('.trap-py', closest(el, '.trap'))); },
          meaning: function (el) { return txt(qs('.trap-ko', closest(el, '.trap'))); }
        },
        appendixRule()
      ];
    }
    if (whichLang === 'es') {
      return [
        {
          sel: '.vitem .word.es',
          reading: function (el) { return txt(qs('.pron', closest(el, '.vitem'))); },
          meaning: function (el) { return txt(qs('.mean', closest(el, '.vitem'))); },
          appId: function (el) {
            var it = closest(el, '.vitem');
            return (it && it.getAttribute('data-id')) || '';
          },
          mount: function (el, ctrl) {
            var it = closest(el, '.vitem');
            if (it) {
              var flag = qs('.flag-btn', it);
              it.insertBefore(ctrl, flag || null);
            } else {
              el.insertAdjacentElement('afterend', ctrl);
            }
          }
        },
        {
          sel: '.crow .ces',
          meaning: function (el) { return txt(qs('.cko', closest(el, '.crow'))); }
        },
        appendixRule()
      ];
    }
    if (whichLang === 'tr') {
      return [
        {
          sel: '.prow .tr',
          text: function (el) {
            var c = el.cloneNode(true);
            var n = qs('.n', c);
            if (n && n.parentNode) n.parentNode.removeChild(n);
            return clean(c.textContent);
          },
          reading: function (el) {
            var p = closest(el, '.phrase');
            return txt(qs('.pp', p)).replace(/^\[|\]$/g, '');
          },
          meaning: function (el) { return txt(qs('.pk', closest(el, '.phrase'))); },
          mount: function (el, ctrl) {
            var row = closest(el, '.prow');
            if (row) {
              var mem = qs('.mem', row);
              row.insertBefore(ctrl, mem || null);
            } else {
              el.insertAdjacentElement('afterend', ctrl);
            }
          }
        },
        {
          sel: '.words .word b',
          reading: function (el) {
            return txt(qs('.pr', closest(el, '.word'))).replace(/^\[|\]$/g, '');
          },
          meaning: function (el) { return txt(qs('.ko', closest(el, '.word'))); }
        },
        appendixRule()
      ];
    }
    if (whichLang === 'en') {
      return [
        {
          sel: '.vitem .word',
          reading: function (el) { return txt(qs('.pron', closest(el, '.vitem'))).replace(/^\/|\/$/g, ''); },
          meaning: function (el) { return txt(qs('.mean', closest(el, '.vitem'))); },
          appId: function (el) {
            var it = closest(el, '.vitem');
            return (it && it.getAttribute('data-id')) || '';
          }
        },
        {
          sel: '.apx-item .apx-word',
          reading: function (el) { return txt(qs('.apx-ipa', closest(el, '.apx-item'))).replace(/^\/|\/$/g, ''); },
          meaning: function (el) { return txt(qs('.apx-ko', closest(el, '.apx-item'))); },
          appId: function (el) {
            var it = closest(el, '.apx-item');
            return (it && it.getAttribute('data-id')) || '';
          },
          mount: function (el, ctrl) { el.insertAdjacentElement('afterend', ctrl); }
        },
        appendixRule()
      ];
    }
    return [];
  }

  var countedSession = {};

  function handleSpeak(info) {
    speak(info.text, lang);
    var res = ensureCard(lang, {
      id: info.appId || undefined,
      text: info.text,
      reading: info.reading,
      meaning: info.meaning,
      source: 'tts'
    });
    if (res && res.created) refreshChrome();
    var key = normText(info.text);
    if (key && !countedSession[key]) {
      countedSession[key] = true;
      recordActivity(lang, 1);
    }
  }

  function isInteractiveAncestor(el) {
    try { return !!(el && el.parentElement && el.parentElement.closest('button, a')); } catch (e) { return false; }
  }

  function makeCtrl(info) {
    var ctrl = document.createElement('button');
    ctrl.type = 'button';
    ctrl.className = 'se-tts-btn';
    ctrl.setAttribute('aria-label', LANGS[lang].name + ' 발음 듣기: ' + info.text);
    ctrl.title = '발음 듣기';
    ctrl.textContent = '🔊';
    ctrl.setAttribute('data-se-tts-ctrl', '1');
    return ctrl;
  }

  function makeNestedSpan(fromBtn) {
    var s = document.createElement('span');
    s.className = fromBtn.className;
    s.setAttribute('role', 'button');
    s.tabIndex = 0;
    s.setAttribute('aria-label', fromBtn.getAttribute('aria-label') || '발음 듣기');
    s.title = fromBtn.title || '발음 듣기';
    s.textContent = fromBtn.textContent;
    s.setAttribute('data-se-tts-ctrl', '1');
    return s;
  }

  function bindCtrl(ctrl, info) {
    function fire(ev) {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      handleSpeak(info);
    }
    ctrl.addEventListener('click', fire);
    ctrl.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') fire(ev);
    });
  }

  function attachControl(el, rule, info) {
    var ctrl = makeCtrl(info);
    var mounted = false;
    if (rule && typeof rule.mount === 'function') {
      try { rule.mount(el, ctrl); mounted = !!ctrl.parentNode; } catch (e) { mounted = false; }
    }
    if (!mounted) {
      // default: place the 🔊 right beside the text, inside the text element
      try { el.appendChild(ctrl); mounted = !!ctrl.parentNode; } catch (e) { mounted = false; }
    }
    if (!mounted) return null;
    if (ctrl.tagName === 'BUTTON' && isInteractiveAncestor(ctrl)) {
      var span = makeNestedSpan(ctrl);
      ctrl.parentNode.replaceChild(span, ctrl);
      ctrl = span;
    }
    bindCtrl(ctrl, info);
    return ctrl;
  }

  function scanAndAttach() {
    if (!document.body) return;
    var rules = rulesFor(lang);
    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r];
      var nodes;
      try { nodes = document.querySelectorAll(rule.sel); } catch (e) { continue; }
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (el.getAttribute('data-se-tts') === '1') continue;
        if (closest(el, '.se-modal, #se-dock, #se-toast')) continue;
        var text = rule.text ? rule.text(el) : txt(el);
        text = speechText(text);
        if (!text || text.length > 200) continue;
        // skip conjugation-strip strings like "買う→買って · 待つ→待って" (not natural speech)
        if (/[→⇒]/.test(text)) continue;
        if (rule.skip && rule.skip(el, text)) continue;
        el.setAttribute('data-se-tts', '1');
        var reading = clean(rule.reading ? rule.reading(el) : '');
        var meaning = clean(rule.meaning ? rule.meaning(el) : '');
        var appId = clean(rule.appId ? rule.appId(el) : '');
        if (rule.lookup) {
          var lk = rule.lookup(text);
          if (lk) {
            reading = reading || lk.reading || '';
            meaning = meaning || lk.meaning || '';
            if (!appId) appId = lk.id || '';
          }
        }
        attachControl(el, rule, { text: text, reading: reading, meaning: meaning, appId: appId });
      }
    }
    /* generic opt-in targets: [data-study-tts] */
    var generic;
    try { generic = document.querySelectorAll('[data-study-tts]:not([data-se-tts="1"])'); } catch (e) { generic = []; }
    for (var g = 0; g < generic.length; g++) {
      var gel = generic[g];
      if (closest(gel, '.se-modal, #se-dock, #se-toast')) continue;
      var gtext = clean(gel.getAttribute('data-tts-text') || txt(gel));
      if (!gtext || gtext.length > 200) continue;
      gel.setAttribute('data-se-tts', '1');
      var info = {
        text: gtext,
        reading: clean(gel.getAttribute('data-reading') || ''),
        meaning: clean(gel.getAttribute('data-meaning') || ''),
        appId: clean(gel.getAttribute('data-app-id') || '')
      };
      var gRule = null;
      if (gel.tagName === 'BUTTON' || gel.tagName === 'A') {
        gRule = { mount: function (target, ctrl) { target.insertAdjacentElement('afterend', ctrl); } };
      }
      attachControl(gel, gRule, info);
    }
  }

  var scanScheduled = false;
  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(function () { scanScheduled = false; try { scanAndAttach(); } catch (e) {} }, 80);
  }

  function startObserver() {
    if (!('MutationObserver' in window) || !document.body) return;
    var obs = new MutationObserver(function (muts) {
      var relevant = false;
      for (var i = 0; i < muts.length && !relevant; i++) {
        var m = muts[i];
        if (m.target && m.target.nodeType === 1 && m.target.closest && m.target.closest('.se-modal, #se-dock, #se-toast')) continue;
        if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            if (n.nodeType === 1 && !(n.classList && n.classList.contains('se-tts-btn'))) { relevant = true; break; }
          }
        }
      }
      if (relevant) scheduleScan();
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  /* ------------------------------------------------------------------ */
  /* floating dock, speed toggle, toast, review modal                    */
  /* ------------------------------------------------------------------ */

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('se-toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2800);
  }

  function syncSpeedUI() {
    var rate = getRate();
    var btns = document.querySelectorAll('#se-dock [data-se-speed]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var on = Number(b.getAttribute('data-se-speed')) === rate;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function buildDock() {
    if (document.getElementById('se-dock')) return;
    var dock = document.createElement('div');
    dock.id = 'se-dock';
    dock.innerHTML =
      '<button type="button" id="se-review-btn" class="se-fab" aria-haspopup="dialog" aria-controls="se-modal">🧠 오늘의 복습 <span class="se-fab-n" id="se-review-n">0</span></button>' +
      '<div class="se-speed" role="group" aria-label="발음 속도">' +
        '<span class="se-speed-lab" aria-hidden="true">🔊</span>' +
        '<button type="button" class="se-speed-btn" data-se-speed="1" aria-pressed="true">1.0x</button>' +
        '<button type="button" class="se-speed-btn" data-se-speed="0.8" aria-pressed="false">0.8x</button>' +
      '</div>';
    document.body.appendChild(dock);

    var rev = document.getElementById('se-review-btn');
    if (rev) rev.addEventListener('click', function () { openReviewModal(); });

    var speedBtns = dock.querySelectorAll('[data-se-speed]');
    for (var i = 0; i < speedBtns.length; i++) {
      speedBtns[i].addEventListener('click', function (ev) {
        var r = setRate(Number(this.getAttribute('data-se-speed')));
        toast('발음 속도 ' + r.toFixed(1) + 'x' + (r === 0.8 ? ' (천천히)' : ''));
        ev.stopPropagation();
      });
    }
    syncSpeedUI();
  }

  function buildToast() {
    if (document.getElementById('se-toast')) return;
    var t = document.createElement('div');
    t.id = 'se-toast';
    t.className = 'se-toast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    t.hidden = true;
    document.body.appendChild(t);
  }

  var state = {
    open: false, queue: [], index: 0, flipped: false,
    graded: { again: 0, hard: 0, easy: 0 }, gradedTotal: 0, showAdd: false
  };

  function modalEl() { return document.getElementById('se-modal'); }

  function buildModal() {
    if (modalEl()) return;
    var m = document.createElement('div');
    m.id = 'se-modal';
    m.className = 'se-modal';
    m.hidden = true;
    m.innerHTML =
      '<div class="se-backdrop" data-se-close="1"></div>' +
      '<div class="se-sheet" role="dialog" aria-modal="true" aria-labelledby="se-modal-title">' +
        '<div class="se-head">' +
          '<h2 id="se-modal-title">🧠 오늘의 복습 <small id="se-modal-sub"></small></h2>' +
          '<button type="button" class="se-x" data-se-close="1" aria-label="닫기">✕</button>' +
        '</div>' +
        '<div class="se-body" id="se-body"></div>' +
      '</div>';
    document.body.appendChild(m);

    m.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t && t.getAttribute && t.getAttribute('data-se-close') === '1') {
        ev.preventDefault();
        closeReviewModal();
      }
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && state.open) closeReviewModal();
    });
  }

  function openReviewModal() {
    seedFromMarks(lang);
    fillEsFromDom();
    state.open = true;
    state.queue = getDueCards(lang);
    state.index = 0;
    state.flipped = false;
    state.graded = { again: 0, hard: 0, easy: 0 };
    state.gradedTotal = 0;
    state.showAdd = false;
    var m = modalEl();
    if (m) m.hidden = false;
    document.documentElement.classList.add('se-modal-open');
    renderModal();
  }

  function closeReviewModal() {
    state.open = false;
    var m = modalEl();
    if (m) m.hidden = true;
    document.documentElement.classList.remove('se-modal-open');
    refreshChrome();
  }

  function nextEasyInterval(reps) {
    var r = Math.min((parseInt(reps, 10) || 0) + 1, SRS_LADDER.length);
    return SRS_LADDER[Math.min(r - 1, SRS_LADDER.length - 1)];
  }

  function nextReviewSummary() {
    var all = listSrs(lang).filter(function (c) { return c.text; });
    var t = todayStr();
    var future = all.filter(function (c) { return c.nextReviewAt && String(c.nextReviewAt) > t; });
    if (!future.length) return '';
    var earliest = future[0].nextReviewAt;
    var n = future.filter(function (c) { return c.nextReviewAt === earliest; }).length;
    return '다음 복습: ' + earliest + ' (' + n + '장)';
  }

  function renderModal() {
    var body = document.getElementById('se-body');
    if (!body) return;
    var sub = document.getElementById('se-modal-sub');
    if (sub) sub.textContent = '— ' + LANGS[lang].name;

    if (state.showAdd) {
      body.innerHTML =
        '<form class="se-addform" id="se-addform" autocomplete="off">' +
          '<label>원문 (필수)<input name="text" type="text" maxlength="80" required placeholder="' + escHtml(LANGS[lang].name) + ' 단어·문장"></label>' +
          '<label>읽기 (선택)<input name="reading" type="text" maxlength="80" placeholder="읽기 / 병음 / 발음"></label>' +
          '<label>뜻 (선택)<input name="meaning" type="text" maxlength="120" placeholder="한국어 뜻"></label>' +
          '<div class="se-add-actions">' +
            '<button type="button" class="se-btn" id="se-add-cancel">취소</button>' +
            '<button type="submit" class="se-btn key">복습 카드 추가</button>' +
          '</div>' +
        '</form>';
      var cancel = document.getElementById('se-add-cancel');
      if (cancel) cancel.addEventListener('click', function () { state.showAdd = false; renderModal(); });
      var form = document.getElementById('se-addform');
      if (form) form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        var text = clean(fd.get('text'));
        if (!text) return;
        var id = addToReview({ text: text, reading: clean(fd.get('reading')), meaning: clean(fd.get('meaning')), source: 'manual' });
        state.showAdd = false;
        if (id) {
          state.queue = getDueCards(lang);
          state.index = 0;
          state.flipped = false;
          if (!state.gradedTotal) state.graded = { again: 0, hard: 0, easy: 0 };
        }
        renderModal();
      });
      var first = form && form.querySelector('input[name="text"]');
      if (first && first.focus) { try { first.focus(); } catch (e) {} }
      return;
    }

    if (state.index < state.queue.length) {
      var card = state.queue[state.index];
      var code = LANGS[lang].code;
      var wordCls = clean(card.text).length > 10 ? ' se-small' : '';
      var pct = Math.round((state.index / state.queue.length) * 100);
      var easyDays = nextEasyInterval(card.reps);
      body.innerHTML =
        '<div class="se-top">' +
          '<span class="se-count">' + (state.index + 1) + ' / ' + state.queue.length + '</span>' +
          '<div class="se-pbar"><i style="width:' + pct + '%"></i></div>' +
          '<button type="button" class="se-link" id="se-add-open">＋ 직접 추가</button>' +
        '</div>' +
        '<div class="se-card' + (state.flipped ? ' is-flipped' : '') + '" id="se-card" role="button" tabindex="0" aria-label="카드 뒤집기" aria-pressed="' + (state.flipped ? 'true' : 'false') + '">' +
          '<div class="se-face se-front">' +
            '<span class="se-tag">' + escHtml(LANGS[lang].name) + '</span>' +
            '<div class="se-word-row">' +
              '<span class="se-word' + wordCls + '" lang="' + code + '">' + escHtml(state.flipped ? '' : card.text) + '</span>' +
              (state.flipped ? '' : '<button type="button" class="se-speak-inline se-round" id="se-card-speak" aria-label="발음 듣기" title="발음 듣기">🔊</button>') +
            '</div>' +
            '<span class="se-hint">탭해서 뜻 보기</span>' +
          '</div>' +
          '<div class="se-face se-back">' +
            '<span class="se-reading" lang="' + code + '">' + escHtml(card.reading || '—') + '</span>' +
            '<span class="se-meaning">' + escHtml(card.meaning || '뜻 없음') + '</span>' +
            '<span class="se-hint">기억났나요? 아래에서 평가하세요</span>' +
          '</div>' +
        '</div>' +
        '<div class="se-rates"' + (state.flipped ? '' : ' hidden') + '>' +
          '<button type="button" class="se-rate again" data-se-grade="again"><b>다시</b><span>1일 후</span></button>' +
          '<button type="button" class="se-rate hard" data-se-grade="hard"><b>애매</b><span>3일 후</span></button>' +
          '<button type="button" class="se-rate easy" data-se-grade="easy"><b>완벽</b><span>' + easyDays + '일 후</span></button>' +
        '</div>' +
        (state.flipped ? '' : '<p class="se-tip">카드를 눌러 뜻을 확인한 뒤 평가해 주세요.</p>');

      var cardEl = document.getElementById('se-card');
      if (cardEl) {
        var flip = function () { state.flipped = !state.flipped; renderModal(); };
        cardEl.addEventListener('click', function (ev) {
          if (ev.target && ev.target.closest && ev.target.closest('#se-card-speak')) return;
          flip();
        });
        cardEl.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
            if (ev.target && ev.target.id === 'se-card-speak') return;
            ev.preventDefault();
            flip();
          }
        });
      }
      var speakBtn = document.getElementById('se-card-speak');
      if (speakBtn) {
        speakBtn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          handleSpeak({ text: card.text, reading: card.reading, meaning: card.meaning, appId: '' });
        });
      }
      var addOpen = document.getElementById('se-add-open');
      if (addOpen) addOpen.addEventListener('click', function () { state.showAdd = true; renderModal(); });

      var gradeBtns = body.querySelectorAll('[data-se-grade]');
      for (var i = 0; i < gradeBtns.length; i++) {
        gradeBtns[i].addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          onGrade(this.getAttribute('data-se-grade'));
        });
      }
      return;
    }

    /* done / empty */
    var st = getStreak();
    var g = getDailyGoal();
    var nextTxt = nextReviewSummary();
    var title = state.gradedTotal > 0 ? '오늘의 복습을 모두 마쳤어요!' : '오늘 복습할 카드가 없어요.';
    var subTxt = state.gradedTotal > 0
      ? (state.gradedTotal + '장 완료 · 다시 ' + state.graded.again + ' · 애매 ' + state.graded.hard + ' · 완벽 ' + state.graded.easy)
      : '단어·문장 옆의 🔊를 누르면 복습 카드로 담겨요.';
    body.innerHTML =
      '<div class="se-done">' +
        '<div class="se-done-emoji" aria-hidden="true">' + (state.gradedTotal > 0 ? '🎉' : '🧠') + '</div>' +
        '<p class="se-done-title">' + title + '</p>' +
        '<p class="se-done-sub">' + escHtml(subTxt) + '</p>' +
        '<p class="se-done-meta">🔥 ' + st.current + '일 연속 · 오늘 ' + LANGS[lang].name + ' ' + (g.counts[lang] || 0) + ' / ' + g.goals[lang] + '개</p>' +
        (nextTxt ? '<p class="se-next">' + escHtml(nextTxt) + '</p>' : '<p class="se-next">예약된 복습이 없어요.</p>') +
      '</div>' +
      '<div class="se-foot">' +
        '<button type="button" class="se-btn" id="se-add-open">＋ 복습 카드 직접 추가</button>' +
        '<button type="button" class="se-btn key" data-se-close="1">닫기</button>' +
      '</div>';
    var addOpen2 = document.getElementById('se-add-open');
    if (addOpen2) addOpen2.addEventListener('click', function () { state.showAdd = true; renderModal(); });
  }

  function onGrade(rating) {
    var card = state.queue[state.index];
    if (!card) return;
    rateCard(card.id, rating, lang);
    state.graded[rating] = (state.graded[rating] || 0) + 1;
    state.gradedTotal++;
    state.index++;
    state.flipped = false;
    refreshChrome();
    renderModal();
  }

  function refreshChrome() {
    var n = document.getElementById('se-review-n');
    if (n) n.textContent = String(getDueCards(lang).length);
    var btn = document.getElementById('se-review-btn');
    if (btn) btn.classList.toggle('se-has-due', getDueCards(lang).length > 0);
  }

  /* ------------------------------------------------------------------ */
  /* lifecycle                                                           */
  /* ------------------------------------------------------------------ */

  var booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    var style = document.getElementById('se-style-link');
    if (!style) {
      // convenience: if the host page loaded only the script, pull in the CSS
      var href = null;
      var scripts = document.querySelectorAll('script[src*="study-enhancer.js"]');
      for (var i = 0; i < scripts.length; i++) {
        var src = scripts[i].getAttribute('src') || '';
        href = src.replace(/study-enhancer\.js(\?.*)?$/, 'study-enhancer.css');
        if (href) break;
      }
      if (href) {
        var link = document.querySelector('link[rel="stylesheet"][href*="study-enhancer.css"]');
        if (!link) {
          link = document.createElement('link');
          link.id = 'se-style-link';
          link.rel = 'stylesheet';
          link.href = href;
          document.head.appendChild(link);
        }
      }
    }

    buildDock();
    buildToast();
    buildModal();

    seedFromMarks(lang);
    fillEsFromDom();
    try { scanAndAttach(); } catch (e) {}
    startObserver();
    refreshChrome();

    window.addEventListener('langhub:updated', refreshChrome);
    window.addEventListener('storage', function (ev) {
      if (!ev || !ev.key || ev.key.indexOf('langhub.') === 0 || ev.key.indexOf('.mark.') >= 0 ||
          ev.key.indexOf('miss.') >= 0 || ev.key.indexOf('review.') >= 0) {
        seedFromMarks(lang);
        fillEsFromDom();
        refreshChrome();
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        seedFromMarks(lang);
        fillEsFromDom();
        scheduleScan();
        refreshChrome();
      }
    });
    // keep the badge fresh even when another tab writes while this one is hidden
    setInterval(function () { refreshChrome(); }, 15000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  /* ------------------------------------------------------------------ */
  /* public API                                                          */
  /* ------------------------------------------------------------------ */

  window.StudyEnhancer = {
    version: VERSION,
    get lang() { return lang; },
    get locale() { return LANGS[lang].code; },
    setLang: setLang,
    LANGS: LANGS,
    speak: speak,
    getRate: getRate,
    setRate: setRate,
    ttsSupported: ttsSupported,
    attach: function (el, info) {
      if (!el || el.getAttribute('data-se-tts') === '1') return null;
      var t = clean((info && info.text) || txt(el));
      if (!t) return null;
      el.setAttribute('data-se-tts', '1');
      var rule = null;
      if (el.tagName === 'BUTTON' || el.tagName === 'A') {
        rule = { mount: function (target, ctrl) { target.insertAdjacentElement('afterend', ctrl); } };
      }
      return attachControl(el, rule, {
        text: t,
        reading: clean(info && info.reading),
        meaning: clean(info && info.meaning),
        appId: clean(info && info.appId)
      });
    },
    addToReview: addToReview,
    rateCard: rateCard,
    listSrs: listSrs,
    getDueCards: getDueCards,
    seedFromMarks: seedFromMarks,
    recordActivity: recordActivity,
    getStreak: getStreak,
    getDailyGoal: getDailyGoal,
    openReview: openReviewModal,
    closeReview: closeReviewModal,
    rescan: scanAndAttach,
    toast: toast
  };
})();
