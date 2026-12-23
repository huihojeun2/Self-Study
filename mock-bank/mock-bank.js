/* mock-bank.js — timer, OMR sheet, auto-grading, explanations, localStorage save */
(function () {
  'use strict';

  var body = document.body;
  var EXAM = body.dataset.exam || 'mock';
  var STORE_PREFIX = 'mockbank.v1.' + EXAM + '.';
  var papers = Array.prototype.slice.call(document.querySelectorAll('.paper'));
  if (!papers.length) return;

  var LETTERS = ['A', 'B', 'C', 'D', 'E'];
  var state = {};       // paperId -> state object
  var active = null;    // active paperId
  var tickHandle = null;

  /* ---------- storage ---------- */
  function defaultState(paper) {
    var mins = parseFloat(paper.dataset.minutes || '75');
    return {
      answers: {},
      graded: false,
      remaining: Math.round(mins * 60),
      running: false,
      endAt: null,
      started: false,
      autoGraded: false,
      showAllExplain: false,
      onlyWrong: false
    };
  }
  function keyOf(pid) { return STORE_PREFIX + pid; }
  function save(pid) {
    try { localStorage.setItem(keyOf(pid), JSON.stringify(state[pid])); } catch (e) {}
    try { localStorage.setItem(STORE_PREFIX + 'active', pid); } catch (e) {}
  }
  function load(pid, paper) {
    var d = defaultState(paper);
    var raw = null;
    try { raw = localStorage.getItem(keyOf(pid)); } catch (e) {}
    if (raw) {
      try {
        var p = JSON.parse(raw);
        if (p && typeof p === 'object') {
          d.answers = (p.answers && typeof p.answers === 'object') ? p.answers : {};
          d.graded = !!p.graded;
          if (typeof p.remaining === 'number' && isFinite(p.remaining)) d.remaining = p.remaining;
          d.running = !!p.running;
          d.endAt = (typeof p.endAt === 'number') ? p.endAt : null;
          d.started = !!p.started;
          d.autoGraded = !!p.autoGraded;
          d.showAllExplain = !!p.showAllExplain;
          d.onlyWrong = !!p.onlyWrong;
        }
      } catch (e) {}
    }
    if (d.running && d.endAt) {
      var left = (d.endAt - Date.now()) / 1000;
      if (left <= 0) { d.remaining = 0; d.running = false; d.endAt = null; d.expiredWhileAway = true; }
      else d.remaining = left;
    }
    return d;
  }

  /* ---------- helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function paperById(pid) { for (var i = 0; i < papers.length; i++) if (papers[i].dataset.paper === pid) return papers[i]; return null; }
  function questionsOf(paper) { return $all('.q', paper); }
  function fmt(sec) {
    if (sec < 0) sec = 0;
    var s = Math.floor(sec);
    var m = Math.floor(s / 60);
    var ss = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (ss < 10 ? '0' : '') + ss;
  }

  /* ---------- init states ---------- */
  papers.forEach(function (paper) {
    var pid = paper.dataset.paper;
    state[pid] = load(pid, paper);
  });

  var savedActive = null;
  try { savedActive = localStorage.getItem(STORE_PREFIX + 'active'); } catch (e) {}
  if (savedActive && paperById(savedActive)) active = savedActive;
  else active = papers[0].dataset.paper;

  /* ---------- views ---------- */
  function paintQuestion(paper, q, gradedView) {
    var pid = paper.dataset.paper;
    var st = state[pid];
    var qid = q.dataset.qid;
    var ans = typeof st.answers[qid] === 'number' ? st.answers[qid] : null;
    var correctIdx = parseInt(q.dataset.answer, 10);

    $all('.opt', q).forEach(function (btn) {
      var i = parseInt(btn.dataset.i, 10);
      btn.classList.toggle('sel', ans === i);
      btn.classList.toggle('answer', gradedView && i === correctIdx);
      btn.setAttribute('aria-checked', ans === i ? 'true' : 'false');
    });

    var badge = $('.q-badge', q);
    q.classList.toggle('graded', gradedView);
    q.classList.remove('correct', 'wrong', 'unanswered');
    if (gradedView) {
      if (ans === null) {
        q.classList.add('wrong', 'unanswered');
        if (badge) badge.textContent = '미응답 · 정답 ' + LETTERS[correctIdx];
      } else if (ans === correctIdx) {
        q.classList.add('correct');
        if (badge) badge.textContent = '정답 ✓';
      } else {
        q.classList.add('wrong');
        if (badge) badge.textContent = '오답 · 정답 ' + LETTERS[correctIdx];
      }
    } else if (badge) {
      badge.textContent = '';
    }
  }

  function paintPaper(pid) {
    var paper = paperById(pid);
    var st = state[pid];
    var qs = questionsOf(paper);
    qs.forEach(function (q) {
      paintQuestion(paper, q, st.graded);
      var ex = $('.explain', q);
      if (ex) ex.hidden = !(st.graded && st.showAllExplain) && !q.dataset.manualOpen;
      var btn = $('.btn-explain', q);
      if (btn) btn.textContent = (ex && !ex.hidden) ? '해설 접기' : '해설 보기';
      q.classList.toggle('hide-q', st.graded && st.onlyWrong && !q.classList.contains('wrong'));
    });
    updateProgress();
    renderResult(pid);
    updateTimerButtons(paper);
    paintClock(paper);
    if (isOmrOpen()) buildOmr();
  }

  function updateProgress() {
    if (!active) return;
    var paper = paperById(active);
    var qs = questionsOf(paper);
    var st = state[active];
    var answered = 0;
    qs.forEach(function (q) { if (typeof st.answers[q.dataset.qid] === 'number') answered++; });
    var total = qs.length;
    var fill = document.getElementById('progressFill');
    if (fill) fill.style.width = total ? (answered / total * 100).toFixed(1) + '%' : '0%';
    var cnt = document.getElementById('answeredCount');
    if (cnt) cnt.textContent = answered + '/' + total;
    var stat = document.getElementById('omrStat');
    if (stat) stat.textContent = '응답 ' + answered + ' / ' + total;
  }

  /* ---------- timer ---------- */
  function paintClock(paper) {
    var pid = paper.dataset.paper;
    var st = state[pid];
    var clock = document.getElementById('clock');
    if (!clock) return;
    clock.textContent = fmt(st.remaining);
    clock.classList.toggle('low', !st.graded && st.remaining <= 300);
    var label = document.getElementById('timerState');
    if (label) {
      label.textContent = st.graded ? '채점 완료' : (st.running ? '진행 중' : (st.started ? '일시정지' : '시작 전'));
    }
  }
  function updateTimerButtons(paper) {
    var st = state[active];
    var btnTimer = document.getElementById('btnTimer');
    var btnPause = document.getElementById('btnPause');
    if (btnTimer) {
      btnTimer.disabled = st.graded || st.running;
      btnTimer.textContent = st.started ? '계속' : '타이머 시작';
    }
    if (btnPause) {
      btnPause.hidden = !st.running;
    }
  }
  function tick() {
    if (!active) return;
    var paper = paperById(active);
    var st = state[active];
    if (st.running && !st.graded) {
      var left = (st.endAt - Date.now()) / 1000;
      if (left <= 0) {
        st.remaining = 0;
        st.running = false;
        st.endAt = null;
        st.autoGraded = true;
        grade(active, true);
        return;
      }
      st.remaining = left;
      paintClock(paper);
      // persist periodically is unnecessary; endAt is persisted. Save on pause/unload.
    }
  }
  function startTimer() {
    var st = state[active];
    if (st.graded || st.running) return;
    st.running = true;
    st.started = true;
    st.endAt = Date.now() + st.remaining * 1000;
    save(active);
    updateTimerButtons(paperById(active));
    paintClock(paperById(active));
  }
  function pauseTimer() {
    var st = state[active];
    if (!st.running) return;
    st.remaining = Math.max(0, (st.endAt - Date.now()) / 1000);
    st.running = false;
    st.endAt = null;
    save(active);
    updateTimerButtons(paperById(active));
    paintClock(paperById(active));
  }
  function resetTimer() {
    var st = state[active];
    var paper = paperById(active);
    var mins = parseFloat(paper.dataset.minutes || '75');
    if (st.graded) return;
    st.remaining = Math.round(mins * 60);
    st.running = false;
    st.endAt = null;
    st.started = false;
    save(active);
    updateTimerButtons(paper);
    paintClock(paper);
  }

  /* ---------- grading ---------- */
  function grade(pid, auto) {
    var paper = paperById(pid);
    var st = state[pid];
    if (st.graded) return;
    st.graded = true;
    st.running = false;
    st.endAt = null;
    if (auto) st.autoGraded = true;
    // normalize remaining when manual grading: keep whatever was left (frozen)
    save(pid);
    paintPaper(pid);
    var host = $('.result-host', paper);
    if (host && host.firstElementChild) {
      host.firstElementChild.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function renderResult(pid) {
    var paper = paperById(pid);
    var st = state[pid];
    var host = $('.result-host', paper);
    if (!host) return;
    if (!st.graded) { host.innerHTML = ''; return; }

    var qs = questionsOf(paper);
    var total = qs.length;
    var correct = 0, wrong = 0, unanswered = 0;
    var parts = {};
    qs.forEach(function (q) {
      var part = q.dataset.part || '';
      if (!parts[part]) parts[part] = { n: 0, c: 0 };
      parts[part].n++;
      var a = st.answers[q.dataset.qid];
      var c = parseInt(q.dataset.answer, 10);
      if (typeof a !== 'number') { unanswered++; }
      else if (a === c) { correct++; parts[part].c++; }
      else { wrong++; }
    });
    var acc = total ? Math.round(correct / total * 1000) / 10 : 0;
    var scale = parseFloat(paper.dataset.scale || '0');
    var est = scale ? Math.round(correct / total * scale) : null;

    var rowsHtml = Object.keys(parts).map(function (p) {
      var o = parts[p];
      var pct = o.n ? (o.c / o.n * 100) : 0;
      return '<div class="bd-row"><span>' + escapeHtml(p) + '</span><span class="bar"><i style="width:' + pct.toFixed(0) + '%"></i></span><b>' + o.c + '/' + o.n + '</b></div>';
    }).join('');

    var html = '';
    html += '<div class="result" id="result-' + escapeHtml(pid) + '">';
    html += '<h2>채점 결과' + (st.autoGraded ? ' <span class="badge warn">시간 종료 · 자동 채점</span>' : '') + '</h2>';
    html += '<p class="sub">' + escapeHtml(paper.dataset.title || '') + ' · 문항별 상세 해설을 확인하세요.</p>';
    html += '<div class="score-row">';
    html += '<div class="score-big"><div class="k">정답</div><div class="v" data-testid="score-correct">' + correct + ' <small>/ ' + total + '</small></div></div>';
    if (est !== null) {
      html += '<div class="score-big"><div class="k">환산 참고 점수 (RC ' + scale + '점 만점)</div><div class="v">' + est + ' <small>점</small></div></div>';
    }
    html += '<div class="score-big"><div class="k">정답률</div><div class="v">' + acc + ' <small>%</small></div></div>';
    html += '<div class="score-big"><div class="k">오답 · 미응답</div><div class="v">' + wrong + ' <small>·</small> ' + unanswered + '</div></div>';
    html += '</div>';
    if (rowsHtml) html += '<div class="breakdown">' + rowsHtml + '</div>';
    html += '<div class="result-actions">';
    html += '<button type="button" class="btn primary js-toggle-explain-all" data-pid="' + escapeHtml(pid) + '">' + (st.showAllExplain ? '전체 해설 접기' : '전체 해설 펼치기') + '</button>';
    html += '<button type="button" class="btn js-toggle-wrong" data-pid="' + escapeHtml(pid) + '">' + (st.onlyWrong ? '전체 문제 보기' : '틀린 문제만 보기') + '</button>';
    html += '<button type="button" class="btn danger js-reset-all" data-pid="' + escapeHtml(pid) + '">다시 풀기</button>';
    html += '</div></div>';
    host.innerHTML = html;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- OMR ---------- */
  var omrOverlay = document.getElementById('omrOverlay');
  function isOmrOpen() { return !!(omrOverlay && !omrOverlay.hidden); }
  function openOmr() {
    if (!omrOverlay) return;
    omrOverlay.hidden = false;
    buildOmr();
  }
  function closeOmr() {
    if (!omrOverlay) return;
    omrOverlay.hidden = true;
  }
  function buildOmr() {
    if (!omrOverlay) return;
    var grid = $('.omr-grid', omrOverlay);
    if (!grid) return;
    var paper = paperById(active);
    var st = state[active];
    var qs = questionsOf(paper);
    var html = '';
    qs.forEach(function (q) {
      var qid = q.dataset.qid;
      var num = q.dataset.num || qid;
      var ans = typeof st.answers[qid] === 'number' ? st.answers[qid] : null;
      var c = parseInt(q.dataset.answer, 10);
      var cls = 'omr-item ' + (ans === null ? 'unanswered' : 'answered');
      html += '<div class="' + cls + '" data-qid="' + escapeHtml(qid) + '">';
      html += '<button type="button" class="omr-num" data-jump="' + escapeHtml(qid) + '" title="문제로 이동">' + escapeHtml(num) + '</button>';
      for (var i = 0; i < 4; i++) {
        var bcls = 'bub';
        if (ans === i) bcls += ' on';
        if (st.graded) {
          if (i === c) bcls += ' right';
          if (ans === i && ans !== c) bcls += ' wrong';
        }
        html += '<button type="button" class="' + bcls + '" data-qid="' + escapeHtml(qid) + '" data-i="' + i + '" aria-label="' + escapeHtml(num) + '번 ' + LETTERS[i] + '">' + LETTERS[i] + '</button>';
      }
      html += '</div>';
    });
    grid.innerHTML = html;
    // stat
    var stat = document.getElementById('omrStat');
    var answered = 0;
    qs.forEach(function (q) { if (typeof st.answers[q.dataset.qid] === 'number') answered++; });
    if (stat) stat.textContent = '응답 ' + answered + ' / ' + qs.length;
    var gbtn = document.getElementById('btnOmrGrade');
    if (gbtn) {
      gbtn.disabled = st.graded;
      gbtn.textContent = st.graded ? '채점 완료' : '채점하기';
    }
  }

  /* ---------- reset ---------- */
  var resetArmed = {};
  function resetAll(pid) {
    var paper = paperById(pid);
    state[pid] = defaultState(paper);
    // clear manual explain state on questions
    questionsOf(paper).forEach(function (q) {
      delete q.dataset.manualOpen;
      var ex = $('.explain', q);
      if (ex) ex.hidden = true;
    });
    save(pid);
    paintPaper(pid);
  }
  function armOrReset(btn, pid) {
    var now = Date.now();
    if (resetArmed[pid] && now - resetArmed[pid] < 3500) {
      delete resetArmed[pid];
      resetAll(pid);
      btn.textContent = '다시 풀기';
    } else {
      resetArmed[pid] = now;
      var prev = btn.textContent;
      btn.textContent = '한 번 더 누르면 초기화';
      setTimeout(function () { if (resetArmed[pid] && Date.now() - resetArmed[pid] >= 3400) { delete resetArmed[pid]; if (btn.isConnected) btn.textContent = prev; } }, 3600);
    }
  }

  /* ---------- switch paper ---------- */
  function switchPaper(pid) {
    if (!paperById(pid)) return;
    active = pid;
    papers.forEach(function (p) { p.hidden = p.dataset.paper !== pid; });
    $all('.settab').forEach(function (t) {
      var on = t.dataset.paperTarget === pid;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    save(pid);
    paintPaper(pid);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ---------- events ---------- */
  document.addEventListener('click', function (ev) {
    var t = ev.target;

    // option select
    var opt = t.closest ? t.closest('.opt') : null;
    if (opt) {
      var q = opt.closest('.q');
      var paper = opt.closest('.paper');
      if (!q || !paper) return;
      var pid = paper.dataset.paper;
      var st = state[pid];
      if (st.graded) return;
      var qid = q.dataset.qid;
      var i = parseInt(opt.dataset.i, 10);
      st.answers[qid] = i;
      save(pid);
      paintQuestion(paper, q, false);
      updateProgress();
      if (isOmrOpen()) buildOmr();
      return;
    }

    // per-question explanation toggle
    var exbtn = t.closest ? t.closest('.btn-explain') : null;
    if (exbtn) {
      var q2 = exbtn.closest('.q');
      if (!q2) return;
      var ex = $('.explain', q2);
      if (!ex) return;
      ex.hidden = !ex.hidden;
      q2.dataset.manualOpen = ex.hidden ? '' : '1';
      exbtn.textContent = ex.hidden ? '해설 보기' : '해설 접기';
      return;
    }

    // OMR bubble
    var bub = t.closest ? t.closest('.bub') : null;
    if (bub) {
      var st2 = state[active];
      if (st2.graded) return;
      var qid2 = bub.dataset.qid;
      var i2 = parseInt(bub.dataset.i, 10);
      st2.answers[qid2] = i2;
      save(active);
      var q3 = document.querySelector('.q[data-qid="' + cssEsc(qid2) + '"]');
      if (q3) paintQuestion(paperById(active), q3, false);
      updateProgress();
      buildOmr();
      return;
    }

    // OMR jump
    var jump = t.closest ? t.closest('.omr-num') : null;
    if (jump) {
      closeOmr();
      var target = document.querySelector('.q[data-qid="' + cssEsc(jump.dataset.jump) + '"]');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.classList.add('flash');
        setTimeout(function () { target.classList.remove('flash'); }, 1200);
      }
      return;
    }

    // set tabs
    var tab = t.closest ? t.closest('.settab') : null;
    if (tab) { switchPaper(tab.dataset.paperTarget); return; }

    // toggles
    var tg = t.closest ? t.closest('.toggle') : null;
    if (tg) {
      var kind = tg.dataset.toggle;
      if (kind === 'ruby') {
        var hide = !body.classList.contains('hide-ruby');
        body.classList.toggle('hide-ruby', hide);
        tg.setAttribute('aria-pressed', hide ? 'false' : 'true');
      } else if (kind === 'trans') {
        var show = !body.classList.contains('show-trans');
        body.classList.toggle('show-trans', show);
        tg.setAttribute('aria-pressed', show ? 'true' : 'false');
      }
      return;
    }

    // grade button (in-paper)
    var g = t.closest ? t.closest('.js-grade') : null;
    if (g) {
      var pid3 = g.dataset.pid || active;
      if (!state[pid3].graded) grade(pid3, false);
      return;
    }

    // result panel actions
    var te = t.closest ? t.closest('.js-toggle-explain-all') : null;
    if (te) {
      var pid4 = te.dataset.pid;
      var st4 = state[pid4];
      st4.showAllExplain = !st4.showAllExplain;
      save(pid4);
      paintPaper(pid4);
      return;
    }
    var tw = t.closest ? t.closest('.js-toggle-wrong') : null;
    if (tw) {
      var pid5 = tw.dataset.pid;
      var st5 = state[pid5];
      st5.onlyWrong = !st5.onlyWrong;
      save(pid5);
      paintPaper(pid5);
      return;
    }
    var ra = t.closest ? t.closest('.js-reset-all') : null;
    if (ra) { armOrReset(ra, ra.dataset.pid); return; }

    // top buttons
    var id = t.id || '';
    if (id === 'btnTimer') { startTimer(); return; }
    if (id === 'btnPause') { pauseTimer(); return; }
    if (id === 'btnResetTimer') { resetTimer(); return; }
    if (id === 'omrFab') { openOmr(); return; }
    if (id === 'btnCloseOmr' || id === 'omrBackdrop') { closeOmr(); return; }
    if (id === 'btnOmrGrade') {
      if (!state[active].graded) { closeOmr(); grade(active, false); }
      return;
    }
    if (id === 'btnGradeTop') {
      if (!state[active].graded) grade(active, false);
      return;
    }
    if (id === 'btnResetTop') {
      armOrReset(t, active);
      return;
    }
  });

  function cssEsc(s) {
    if (window.CSS && CSS.escape) return CSS.escape(s);
    return String(s).replace(/["\\]/g, '\\$&');
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && isOmrOpen()) closeOmr();
  });

  window.addEventListener('beforeunload', function () {
    if (!active) return;
    var st = state[active];
    if (st && st.running && st.endAt) {
      st.remaining = Math.max(0, (st.endAt - Date.now()) / 1000);
      // keep running=true and endAt, just persist; reload computes correctly
    }
    try { localStorage.setItem(keyOf(active), JSON.stringify(state[active])); } catch (e) {}
  });

  /* ---------- boot ---------- */
  papers.forEach(function (p) { p.hidden = p.dataset.paper !== active; });
  $all('.settab').forEach(function (t) {
    var on = t.dataset.paperTarget === active;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  paintPaper(active);
  // if a paper's timer already expired while the page was closed -> auto-grade now
  (function () {
    papers.forEach(function (paper) {
      var pid = paper.dataset.paper;
      var st = state[pid];
      if (!st.graded && st.started && (st.expiredWhileAway || (st.running && st.endAt && (st.endAt - Date.now()) <= 0))) {
        st.remaining = 0; st.running = false; st.endAt = null;
        delete st.expiredWhileAway;
        grade(pid, true);
      }
    });
  })();
  tickHandle = setInterval(tick, 250);

  // expose minimal test hooks
  window.__mockBank = {
    getState: function (pid) { return JSON.parse(JSON.stringify(state[pid || active])); },
    active: function () { return active; },
    switchPaper: switchPaper,
    grade: function () { grade(active, false); },
    openOmr: openOmr,
    closeOmr: closeOmr,
    resetAll: function () { resetAll(active); },
    setState: function (pid, patch) {
      var p = pid || active;
      Object.assign(state[p], patch);
      save(p);
      paintPaper(p);
    }
  };
})();
