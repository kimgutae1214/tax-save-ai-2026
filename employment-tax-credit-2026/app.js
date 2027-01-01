/* 통합고용증대세액공제 계산기 — 화면 로직 (순수 클라이언트 사이드)
 *  · 과세연도 선택: 2026년 귀속(A만) / 2027년(A+B) / 2028년(A+B+C)
 *  · 2025년 증가분: 구법 2차(2026)·3차(2027) 공제 / 감소 추징 (경과조치)
 *  · 2024년 증가분: 구법 3차(2026) 공제 / 감소 추징 (경과조치)
 *  · 육아휴직 복귀자 추가공제 · 중복배제(§127④) · 최저한세·이월 안내
 *  PDF는 pdf.js로 브라우저 안에서만 읽고, 어디로도 보내지 않는다.
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var won = function (n) {
    var v = Math.round(n || 0);
    return (v < 0 ? '-' : '') + Math.abs(v).toLocaleString('ko-KR') + '원';
  };
  var f2 = function (n) { return (n === null || n === undefined || isNaN(n)) ? '-' : Number(n).toFixed(2); };
  var sgn = function (n) { return (n > 0 ? '+' : '') + f2(n); };
  var trunc2 = function (n) { return Math.floor((n + 1e-9) * 100) / 100; };
  var esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };

  var C = window.EmploymentCalc;
  var NEW_RATES = C.NEW_RATES;
  var OLD_RATES = C.OLD_RATES;
  trunc2 = C.trunc2;

  var state = {
    taxYear: 2026,
    scale: 'sme_metro',
    // 달력 연도별 인원 { 2023: {youth, nonYouth}, ... } — 과세연도를 바꿔도 값이 남는다
    years: {},
    srcY: {},
    old: { youth: null, nonYouth: null },
    childcare: 0,
    startup: false,
    pdf10: null,
    pdf9: null,
    scaleFrom: '',
    forced: false,
    // 두 서류의 회사가 다를 때 사용자가 '참고용으로 계산 보기'를 눌렀는지
    overrideCompany: false
  };

  function scaleLabel(key) { return (NEW_RATES[key] || OLD_RATES[key] || {}).name || key; }
  function colYear(i) { return state.taxYear - (3 - i); }
  function yearList() { return [state.taxYear - 3, state.taxYear - 2, state.taxYear - 1, state.taxYear]; }

  // ─────────── 과세연도 선택 ───────────
  document.querySelectorAll('#yearGroup .seg-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('#yearGroup .seg-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      state.taxYear = Number(btn.getAttribute('data-year'));
      $('yearPill').textContent = state.taxYear + '년 귀속 · ' + (state.taxYear <= 2026 ? 'A만' : (state.taxYear === 2027 ? 'A+B' : 'A+B+C'));
      renderYearColumns();
      calculate();
    });
  });

  // ─────────── 규모 선택 ───────────
  document.querySelectorAll('#scaleGroup .seg-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('#scaleGroup .seg-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      state.scale = btn.getAttribute('data-scale');
      state.scaleFrom = 'user';
      var m = NEW_RATES[state.scale].minInc;
      $('minRulePill').textContent = m > 0 ? '최소고용증가인원 ' + m + '명 초과 요건' : '최소고용증가인원 제한 없음';
      renderChildcareInfo();
      calculate();
    });
  });

  function setScale(key, from) {
    if (!NEW_RATES[key]) return;
    var btn = document.querySelector('#scaleGroup .seg-btn[data-scale="' + key + '"]');
    if (btn && !btn.classList.contains('active')) {
      document.querySelectorAll('#scaleGroup .seg-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
    }
    state.scale = key;
    state.scaleFrom = from || state.scaleFrom;
    var m = NEW_RATES[key].minInc;
    $('minRulePill').textContent = m > 0 ? '최소고용증가인원 ' + m + '명 초과 요건' : '최소고용증가인원 제한 없음';
    renderChildcareInfo();
  }

  // ─────────── 연도별 인원 입력 ───────────
  function readNumEl(el) {
    if (!el) return null;
    var v = String(el.value).trim();
    if (v === '') return null;
    var n = Number(v);
    if (!isFinite(n) || n < 0) return 0;
    return n;
  }

  function setYearCounts(yr, youth, nonYouth, src) {
    var y = (youth === null || youth === undefined || youth === '') ? null : Number(youth);
    var o = (nonYouth === null || nonYouth === undefined || nonYouth === '') ? null : Number(nonYouth);
    if (y === null && o === null) { delete state.years[yr]; }
    else state.years[yr] = { youth: y, nonYouth: o };
    if (src) state.srcY[yr] = src;
    renderYearColumns();
  }

  function renderYearColumns() {
    var ys = yearList();
    var subs;
    if (state.taxYear <= 2026) subs = ['3차 기준', '3차 대상', '2차 대상', '당해'];
    else subs = ['전전전', '전전', '직전', '당해'];
    for (var i = 0; i < 4; i++) {
      var yr = ys[i];
      var th = $('th' + i);
      if (th) th.innerHTML = yr + '<br><span style="font-weight:600">(' + subs[i] + ')</span>';
      var v = state.years[yr];
      var yi = $('y' + i), oi = $('o' + i);
      if (yi) yi.value = (v && v.youth !== null && v.youth !== undefined) ? Number(v.youth).toFixed(2) : '';
      if (oi) oi.value = (v && v.nonYouth !== null && v.nonYouth !== undefined) ? Number(v.nonYouth).toFixed(2) : '';
      var ti = $('t' + i);
      if (ti) ti.textContent = v ? f2(trunc2((v.youth || 0) + (v.nonYouth || 0))) : '-';
    }
    // 2026년(구법) 열은 2026년 귀속에서, 그것도 토글을 켰을 때만
    var showOldWrap = state.taxYear <= 2026;
    var showOld = showOldWrap && !!($('oldToggle') && $('oldToggle').checked);
    document.querySelectorAll('.oldCol').forEach(function (el) { el.hidden = !showOld; });
    if ($('yOld')) $('yOld').value = (state.old.youth !== null && state.old.youth !== undefined) ? Number(state.old.youth).toFixed(2) : '';
    if ($('oOld')) $('oOld').value = (state.old.nonYouth !== null && state.old.nonYouth !== undefined) ? Number(state.old.nonYouth).toFixed(2) : '';
    if ($('tOld')) $('tOld').textContent = (state.old.youth !== null || state.old.nonYouth !== null)
      ? f2(trunc2((state.old.youth || 0) + (state.old.nonYouth || 0))) : '-';
    if ($('oldToggleWrap')) $('oldToggleWrap').hidden = !showOldWrap;
  }

  for (var ci = 0; ci < 4; ci++) {
    (function (i) {
      ['y' + i, 'o' + i].forEach(function (id) {
        var el = $(id);
        if (!el) return;
        el.addEventListener('input', function () {
          state.forced = false;
          var yr = colYear(i);
          var y = readNumEl($('y' + i)), o = readNumEl($('o' + i));
          if (y === null && o === null) delete state.years[yr];
          else state.years[yr] = { youth: y, nonYouth: o };
          state.srcY[yr] = 'user';
          var ti = $('t' + i);
          if (ti) ti.textContent = (y === null && o === null) ? '-' : f2(trunc2((y || 0) + (o || 0)));
          calculate();
        });
      });
    })(ci);
  }

  ['yOld', 'oOld'].forEach(function (id) {
    var el = $(id);
    if (!el) return;
    el.addEventListener('input', function () {
      state.forced = false;
      state.old = { youth: readNumEl($('yOld')), nonYouth: readNumEl($('oOld')) };
      if ($('tOld')) $('tOld').textContent = (state.old.youth === null && state.old.nonYouth === null) ? '-'
        : f2(trunc2((state.old.youth || 0) + (state.old.nonYouth || 0)));
      calculate();
    });
  });

  $('oldToggle').addEventListener('change', function () {
    var on = $('oldToggle').checked;
    $('yOld').disabled = !on;
    $('oOld').disabled = !on;
    if (!on) { $('yOld').value = ''; $('oOld').value = ''; state.old = { youth: null, nonYouth: null }; }
    renderYearColumns();
    calculate();
  });

  // ─────────── 추가공제·감면 입력 ───────────
  if ($('ccCount')) {
    $('ccCount').addEventListener('input', function () {
      state.childcare = Math.max(0, Math.floor(Number($('ccCount').value) || 0));
      renderChildcareInfo();
      calculate();
    });
  }
  if ($('startupOverlap')) {
    $('startupOverlap').addEventListener('change', function () {
      state.startup = $('startupOverlap').checked;
      renderLimitInfo();
      calculate();
    });
  }

  function renderChildcareInfo() {
    var rate = (C.CARE_RATE || {})[state.scale] || 0;
    if ($('ccRatePill')) {
      $('ccRatePill').textContent = rate > 0 ? '1인당 ' + rate.toLocaleString('ko-KR') + '만원' : '대기업 제외';
    }
    if ($('ccRateNote')) {
      $('ccRateNote').textContent = rate > 0
        ? '중소기업 1,300만원 · 중견기업 900만원 (1명·1년)'
        : '대기업은 육아휴직 복귀자 추가공제 대상이 아닙니다.';
    }
    var box = $('ccOut');
    if (!box) return;
    var cnt = state.childcare || 0;
    var msg = '';
    if (rate === 0) msg = '<div class="warn-box">⚠️ 육아휴직 복귀자 추가공제는 <b>중소·중견기업만</b> 적용됩니다.</div>';
    else if (cnt > 0) msg = '<div class="ok-box">복직 ' + cnt + '명 × ' + rate.toLocaleString('ko-KR') + '만원 = <b>' + won(cnt * rate * 10000) + '</b></div>';
    box.innerHTML = msg;
  }

  function renderLimitInfo() {
    var box = $('limitOut');
    if (!box) return;
    box.innerHTML = state.startup
      ? '<div class="danger-box"><h4>⚖️ 중복배제 — 같은 과세연도 동시 적용 불가</h4>' +
        '<div>2025.1.1. 이후 창업한 창업중소기업이 창업감면(§6)을 받는 과세연도에는 통합고용세액공제(§29의8)를 함께 받을 수 없습니다(§127④ 단서).</div>' +
        '<ul><li>창업감면은 <b>농특세 비과세</b>, 통합고용세액공제는 <b>공제액의 20%가 농특세</b> — 실효액(공제액의 80%) 기준으로 비교하세요.</li>' +
        '<li>공제를 선택하면 그해 창업감면을 포기해야 하며, 감면액이 실효 공제액보다 크면 감면이 유리합니다.</li>' +
        '<li>2024.12.31. 이전 창업기업은 기본 창업감면과 병행할 수 있습니다(고용증가 추가감면 §6⑦ 선택 시 배제).</li></ul></div>'
      : '<div class="ok-box">✅ 창업감면(§6)은 적용하지 않는 것으로 봅니다. 중소기업 특별세액감면(§7)은 통합고용세액공제와 병행할 수 있습니다.</div>';
  }

  // ─────────── 입력 → 계산 ───────────
  function countsFromInputs() {
    var c = {};
    [2023, 2024, 2025, 2026, 2027, 2028].forEach(function (yr) {
      var v = state.years[yr];
      if (!v) { c['y' + yr] = null; return; }
      var y = v.youth, o = v.nonYouth;
      c['y' + yr] = { youth: y || 0, nonYouth: o || 0, total: trunc2((y || 0) + (o || 0)), has: true };
    });
    var od = state.old;
    c.y2026old = (od && (od.youth !== null || od.nonYouth !== null))
      ? { youth: od.youth || 0, nonYouth: od.nonYouth || 0, total: trunc2((od.youth || 0) + (od.nonYouth || 0)), has: true }
      : null;
    return c;
  }

  function anyCounts(c) {
    for (var k in c) { if (c[k] && c[k].has) return true; }
    return false;
  }

  function clearInputs() {
    document.querySelectorAll('.year-inputs input').forEach(function (inp) { inp.value = ''; });
    state.years = {};
    state.srcY = {};
    state.old = { youth: null, nonYouth: null };
    state.childcare = 0;
    state.startup = false;
    if ($('ccCount')) $('ccCount').value = '0';
    if ($('startupOverlap')) $('startupOverlap').checked = false;
    state.overrideCompany = false;
    // 올린 서류도 같이 비운다 — 서류를 비우면 잠금 상태도 초기화된다
    state.pdf9 = null;
    state.pdf10 = null;
    ['res9', 'res10'].forEach(function (id) {
      $(id).hidden = true;
      $(id).innerHTML = '';
    });
    $('sheetCard').hidden = true;
    $('companyGuard').hidden = true;
    $('companyGuard').innerHTML = '';
    $('oldToggle').checked = false;
    $('yOld').disabled = $('oOld').disabled = true;
    $('srcPill').textContent = '직접 입력';
    renderYearColumns();
    renderChildcareInfo();
    renderLimitInfo();
  }

  // ─────────── 서류 회사 불일치 안전장치 ───────────
  function companyGuard() {
    if (!state.pdf9 || !state.pdf10) return null;
    var P = window.EmploymentPdfParser;
    if (!P || !P.compareCompany) return null;
    return P.compareCompany(state.pdf9.basic || {}, state.pdf10.basic || {});
  }

  function docLabel(basic) {
    var b = basic || {};
    var nm = String(b.company || '').trim() || '상호 미확인';
    var no = String(b.bizNo || '').trim();
    return nm + ' (' + (no || '사업자번호 미확인') + ')';
  }

  // cmp가 없거나 같은 회사면 박스를 감춘다. 다른 회사일 때만 경고를 띄운다.
  function renderCompanyGuard(cmp, locked) {
    var box = $('companyGuard');
    if (!cmp || cmp.same !== false) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    var byTxt = cmp.by === 'bizno' ? '사업자등록번호' : '상호';
    var rows = '<ul>' +
      '<li>계산서(별지 제10호의9): <b>' + esc(docLabel(state.pdf9 && state.pdf9.basic)) + '</b></li>' +
      '<li>명세서(별지 제10호의10): <b>' + esc(docLabel(state.pdf10 && state.pdf10.basic)) + '</b></li>' +
      '</ul>';
    box.hidden = false;
    box.innerHTML = '<div class="danger-box guard" role="alert">' +
      '<h4>⛔ 서로 다른 회사의 서류로 보입니다</h4>' +
      '<div>두 서류의 <b>' + byTxt + '</b>가 서로 다릅니다. <b>파일을 다시 확인해 주세요.</b></div>' +
      rows +
      (locked
        ? '<p style="margin-top:9px"><b>계산을 보류했어요.</b> 잘못된 숫자를 그대로 쓰지 않도록 최종 세액공제액을 숨겨 두었습니다. 회사가 같은 서류를 다시 올리면 바로 풀립니다.</p>' +
          '<div class="actions"><button class="btn small danger" id="companyUnlockBtn" type="button">다른 회사 파일이지만 참고용으로 계산 보기</button>' +
          '<button class="btn small ghost" id="companyResetBtn" type="button">서류·입력 비우기</button></div>'
        : '<p style="margin-top:9px">참고용으로 계산 결과를 표시하고 있어요. 실제 신고 숫자로 쓰지 마세요.</p>' +
          '<div class="actions"><button class="btn small ghost" id="companyRelockBtn" type="button">다시 잠그기</button></div>') +
      '</div>';
    if (locked) {
      var ub = $('companyUnlockBtn');
      if (ub) ub.addEventListener('click', function () {
        state.overrideCompany = true;
        calculate();
        toast('참고용으로 계산 결과를 열었어요. 실제 신고에는 쓰지 마세요.');
      });
      var cb = $('companyResetBtn');
      if (cb) cb.addEventListener('click', function () {
        clearInputs();
        calculate();
        toast('서류와 입력을 비웠어요. 같은 회사의 서류를 다시 올려 주세요.');
      });
    } else {
      var rb = $('companyRelockBtn');
      if (rb) rb.addEventListener('click', function () {
        state.overrideCompany = false;
        calculate();
      });
    }
  }

  // ─────────── 화면 ───────────
  function calculate() {
    var c = countsFromInputs();
    var show = anyCounts(c) || state.forced;

    // 두 서류가 다른 회사면 결과를 잠근다(사용자가 참고용으로 열기 전까지)
    var cmp = companyGuard();
    var mismatch = !!(cmp && cmp.same === false);
    var locked = mismatch && !state.overrideCompany;
    renderCompanyGuard(show ? cmp : null, locked);

    $('idleState').hidden = show;
    $('calcResult').hidden = !(show && !locked);
    if (!show) {
      for (var i = 0; i < 4; i++) { if ($('t' + i)) $('t' + i).textContent = '-'; }
      if ($('tOld')) $('tOld').textContent = '-';
      renderBaseInfo(null, c);
      return;
    }

    var r = C.computeAll(c, {
      scale: state.scale,
      taxYear: state.taxYear,
      useOldCounts: $('oldToggle').checked,
      childcareCount: state.childcare
    });
    renderBaseInfo(r, c);
    if (!locked) renderResult(r);
  }

  function renderBaseInfo(r, c) {
    var box = $('creditBaseInfo');
    var or = OLD_RATES[state.scale];
    var f25 = r ? r.first2025 : C.oldFirstCredit(c.y2024, c.y2025, or);
    var f24 = r ? r.first2024 : C.oldFirstCredit(c.y2023, c.y2024, or);

    function line(label, o) {
      if (!o) return '<div class="note">' + label + ' — <b>인원이 모자라 계산할 수 없어요.</b></div>';
      return '<div class="note">' + label + ' — <b class="mono">' + won(o.total) + '</b> ' +
        '<span style="color:var(--muted)">(청년등 ' + f2(o.yInc) + '명 × ' + or.y + '만 = ' + won(o.youth) +
        ' + 청년등 외 ' + f2(o.nInc) + '명 × ' + or.o + '만 = ' + won(o.nonYouth) + ')</span></div>';
    }
    var html = '<div style="margin-top:13px;padding:11px 12px;border-radius:12px;background:#F7F3E7;border:1px solid var(--line)">' +
      '<div style="font-size:11.5px;font-weight:800;color:var(--forest);margin-bottom:5px">구법 1차년도 공제액 (2·3차 공제의 기준)</div>' +
      line('2025년 증가분 (2025 vs 2024)', f25) +
      line('2024년 증가분 (2024 vs 2023)', f24);
    if (state.pdf9 && state.pdf9.first && state.pdf9.first.credit && state.pdf9.first.credit.total !== null && f25) {
      var d = Math.round(state.pdf9.first.credit.total - f25.total);
      html += '<div class="note" style="margin-top:6px">계산서 기재 2025년 1차 공제액 <b class="mono">' + won(state.pdf9.first.credit.total) + '</b> ' +
        (Math.abs(d) <= 1 ? '<span class="tag">일치</span>' : '<span class="tag">Δ ' + won(d) + ' · 단가·인원을 확인하세요</span>') + '</div>';
    }
    html += '</div>';
    box.innerHTML = html;
  }

  function changeLine(cur, base) {
    var parts = [];
    parts.push('전체 ' + f2(base.total) + ' → ' + f2(cur.total) + '명 (' + sgn(cur.total - base.total) + ')');
    parts.push('청년등 ' + f2(base.youth) + ' → ' + f2(cur.youth) + '명 (' + sgn(cur.youth - base.youth) + ')');
    return parts.join(' · ');
  }

  function renderResult(r) {
    var nr = r.nr, or = r.or, taxYear = r.taxYear;

    $('finalNet').textContent = won(r.net);
    $('finalNet').className = 'amount-big' + (r.net < 0 ? ' minus' : '');
    $('sumPlus').textContent = won(r.plus);
    $('sumMinus').textContent = won(r.minus);
    var afterFarm = r.net - (r.plus * 0.2);
    var farmTax = r.plus * 0.2;
    $('netFoot').innerHTML = (r.net < 0
      ? '농어촌특별세 20%(' + won(farmTax) + ')까지 반영한 <b>순 납부액 ' + won(-afterFarm) + '</b>'
      : '농어촌특별세 20%(' + won(farmTax) + ') 차감 후 &nbsp;<b>' + won(afterFarm) + '</b>');
    $('amountLbl').textContent = r.net < 0 ? taxYear + '년 귀속 순 추징(납부)액' : taxYear + '년 귀속 최종 순 세액공제액';

    // 안내
    var notices = [];
    var cmp = companyGuard();
    if (cmp && cmp.same === true) {
      notices.push('<div class="ok-box">✅ 두 서류의 ' + (cmp.by === 'bizno' ? '사업자등록번호' : '상호') +
        '가 같습니다 — 같은 회사 서류로 확인했어요.</div>');
    }
    if (state.pdf9 && state.pdf10) {
      var p9 = state.pdf9.table.y2025, p10 = state.pdf10.summary.prev;
      var diffT = (p9 && p9.total !== null && p10 && p10.total !== null) ? Math.abs(p9.total - p10.total) : null;
      var diffY = (p9 && p9.youth !== null && p10 && p10.youthEtc !== null) ? Math.abs(p9.youth - p10.youthEtc) : null;
      var bigGap = (diffT !== null && diffT >= 0.5) || (diffY !== null && diffY >= 0.5);
      if (bigGap && !(cmp && cmp.same === false)) {
        notices.push('<div class="warn-box">📎 두 서류의 2025년 상시근로자 수가 0.5명 이상 다릅니다 — 계산서 ' + f2(p9.total) +
          '명(청년등 ' + f2(p9.youth) + ') / 명세서 ' + f2(p10.total) + '명(청년등 ' + f2(p10.youthEtc) +
          '). 회사는 같지만 인원이 크게 다르니 서류를 한 번 더 확인하세요. 이 계산은 <b>계산서(별지 제10호의9)</b> 값을 씁니다.</div>');
      }
    }
    if (!r.eligible) {
      notices.push('<div class="warn-box">⚠️ ' + esc(nr.name) + '은(는) 직전(' + (taxYear - 1) + '년) 대비 상시근로자 증가분이 <b>' + nr.minInc +
        '명을 초과</b>해야 신규 공제가 됩니다. (현재 +' + f2(r.newParts.a ? r.newParts.a.tInc : 0) + '명)</div>');
    }
    if (!r.c24) {
      notices.push('<div class="warn-box">2024년 인원이 없어 <b>2024년 증가분 3차 공제</b>' + (r.taxYear >= 2027 ? '와 B(전전 대비)' : '') + '를 계산하지 못했어요. 2025년 계산서를 올리거나 2024년 인원을 넣어 주세요.</div>');
    }
    if (!r.c25) {
      notices.push('<div class="warn-box">2025년 인원이 없어 <b>2025년 증가분 공제·추징</b>을 계산하지 못했어요. 2025년 인원을 넣어 주세요.</div>');
    }
    if (r.c26o && r.prev && r.c26o.total < r.prev.total - 1e-9 && (r.childcare.rate > 0)) {
      notices.push('<div class="warn-box">📉 해당 과세연도 상시근로자 수(' + f2(r.c26o.total) + '명)가 직전(' + f2(r.prev.total) +
        '명)보다 적어 <b>육아휴직 복귀자 추가공제는 배제</b>됩니다(§29의8⑤ 단서).</div>');
    }
    if (r.scale === 'large') {
      notices.push(taxYear >= 2027
        ? '<div class="warn-box">⚠️ <b>2027년 귀속분부터 대기업 제외 — 시행 중</b> — 법률 제22152호(2026.12.22. 공포 · 2027.1.1. 시행)로 2027.1.1. 이후 시작하는 과세연도를 최초 공제연도로 하면 대기업은 공제 대상에서 제외됩니다(§29의8①, 부칙 §11①). 위 계산은 <b>종전 규정 참고값</b>이며, 대기업의 ' + taxYear + '년 <b>신규 증가분(A) 0원</b>입니다. 2026년 과세연도를 최초 공제연도로 신청한 경우에는 종전 규정에 따릅니다(부칙 §11②).</div>'
        : '<div class="warn-box">대기업은 구법상 <b>2년(1·2차)</b>만 공제합니다. 2024년 증가분의 3차년도(2026년) 공제는 없습니다.</div>');
    }
    if (state.startup) {
      notices.push('<div class="danger-box">⚖️ <b>창업감면(§6)을 받는 과세연도에는 통합고용세액공제를 함께 받을 수 없습니다(§127④).</b> 아래 계산은 비교용입니다 — 공제액의 80%(농특세 20% 차감 후)와 창업감면액을 비교해 유리한 쪽을 고르세요.</div>');
    }
    $('resultNotices').innerHTML = notices.join('');

    // 흐름 — ① 신규 ② 2025년분 ③ 2024년분 ④ 육아휴직
    var blocks = [];
    blocks.push(newBlockHtml(r, nr));

    blocks.push(oldBlockHtml({
      no: '②', year: 2025, cohort: r.cohort2025, span: (r.scale === 'large' ? 2 : 3),
      cur: r.c26o, base: r.c25, taxYear: taxYear, firstCredit: r.first2025
    }));
    blocks.push(oldBlockHtml({
      no: '③', year: 2024, cohort: r.cohort2024, span: (r.scale === 'large' ? 2 : 3),
      cur: r.c26o, base: r.c24, taxYear: taxYear, firstCredit: r.first2024
    }));
    blocks.push(careBlockHtml(r, taxYear));

    $('flowBlocks').innerHTML = blocks.join('');

    // 계산 근거
    var useTxt = r.useParts.join('+');
    $('basisBody').innerHTML =
      '<p><b>① ' + taxYear + '년 신규(' + useTxt + ')</b> — 조특법 §29의8(2025.12.23. 개정). ' +
      (taxYear <= 2026
        ? '같은 법 부칙 §34에 따라 <b>2024.12.31. 이전에 개시한 과세연도는 비교 대상에서 제외</b>되므로, 12월 결산 법인의 ' + taxYear + '년 귀속은 <b>직전(' + (taxYear - 1) + '년) 대비 증가분 A만</b> 적용합니다.'
        : taxYear === 2027
          ? '직전(' + (taxYear - 1) + ') 대비 A와 전전(' + (taxYear - 2) + ') 대비 B를 더합니다. 비교 기준은 해당·직전 중 적은 인원입니다.'
          : 'A(직전)·B(전전)에 전전전(' + (taxYear - 3) + ') 대비 C를 더합니다. 비교 기준은 해당·직전·전전 중 적은 인원입니다.') +
      ' 청년등 증가 인원은 전체 증가 인원을 한도로 하고, 중소기업이 아닌 경우 최소고용증가인원(중견 5명·대기업 10명) 초과 요건과 차감을 반영합니다.</p>' +
      '<p><b>②③ 종전 경과분</b> — 같은 법 부칙 §34 경과조치로 종전 규정을 따릅니다. 2025년 증가분은 2026년 2차·2027년 3차까지, 2024년 증가분은 2026년 3차까지 공제하며(대기업은 2년), ' +
      '인원이 최초 공제연도보다 줄지 않으면 1차년도와 같은 금액을 다시 공제하고, 전체 인원이 줄면 그 해 공제를 받지 못하며, 청년등만 줄면 청년등 부분 공제가 멈춥니다. ' +
      '이미 받은 세액은 구 시행령 §26조의8 ④ 산식으로 계산해 납부합니다(한도: 1·2차 공제세액).</p>' +
      '<p><b>④ 육아휴직 복귀자</b> — 중소기업 1,300만원·중견기업 900만원(1명·1년, 대기업 제외). 1년 이상 근무 + 육아휴직 6개월 이상 사용 + 최대주주·특수관계인 아님, 자녀 1명당 1회. ' +
      '복직일부터 2년 내 근로관계가 끝나면 공제액 상당액을 납부합니다(§29의8⑦).</p>' +
      '<p><b>손으로 확인할 때</b> — 상시근로자 수는 신법(실제 근무기간 1년 미만 제외)과 구법(근로계약기간 1년 미만 제외)이 다를 수 있어, 2026년 귀속에서는 구법 판정용 인원을 따로 넣을 수 있습니다.</p>' +
      '<p><b>아직 반영하지 않은 것</b> — 정규직 전환자 추가공제, 감면 한도(§132), 창업감면과의 실제 선택 계산은 별도 검토가 필요합니다. ' +
      '중소기업 최저한세 7%에 걸린 미공제분은 10년간 이월공제되고(§144), 농어촌특별세는 실제 공제받은 세액의 20%입니다.</p>';
  }

  function newBlockHtml(r, nr) {
    var a = r.newParts.a, b = r.newParts.b, cc = r.newParts.c;
    var hasB = r.useParts.indexOf('B') >= 0, hasC = r.useParts.indexOf('C') >= 0;
    var rows =
      '<tr><td>A · 직전(' + (r.taxYear - 1) + ') 대비</td><td class="mono">' + (a ? f2(a.yInc) : '-') + '</td><td class="mono">' + (a ? f2(a.nInc) : '-') + '</td><td class="mono">' + (a ? won(a.amount) : '-') + '</td></tr>';
    if (hasB) rows += '<tr><td>B · 전전(' + (r.taxYear - 2) + ') 대비</td><td class="mono">' + (b ? f2(b.yInc) : '-') + '</td><td class="mono">' + (b ? f2(b.nInc) : '-') + '</td><td class="mono">' + (b ? won(b.amount) : '-') + '</td></tr>';
    if (hasC) rows += '<tr><td>C · 전전전(' + (r.taxYear - 3) + ') 대비</td><td class="mono">' + (cc ? f2(cc.yInc) : '-') + '</td><td class="mono">' + (cc ? f2(cc.nInc) : '-') + '</td><td class="mono">' + (cc ? won(cc.amount) : '-') + '</td></tr>';

    var rateTxt = '청년등 ' + nr.y[0] + '만(A)' + (hasB ? '·' + nr.y[1] + '만(B)' : '') + (hasC ? '·' + nr.y[2] + '만(C)' : '') +
      ', 청년등 외 ' + nr.o[0] + '만(A)' + (hasB ? '·' + nr.o[1] + '만(B)' : '') + (hasC ? '·' + nr.o[2] + '만(C)' : '');
    var why = (r.taxYear <= 2026
      ? r.taxYear + '년 귀속은 2024.12.31. 이전 개시 과세연도가 비교 대상에서 제외되어 <b>A만</b> 적용합니다.'
      : r.taxYear === 2027
        ? r.taxYear + '년 귀속은 A에 전전(' + (r.taxYear - 2) + ') 대비 <b>B</b>를 더합니다.'
        : r.taxYear + '년 귀속은 A+B에 전전전(' + (r.taxYear - 3) + ') 대비 <b>C</b>까지 더합니다.');

    return '<details class="flow-item"' + (r.newTotal > 0 ? ' open' : '') + '><summary class="flow-head">' +
      '<span class="flow-no">①</span>' +
      '<span class="flow-t">' + r.taxYear + '년 신규 증가분<small>신법 ' + r.useParts.join('+') + ' · ' + esc(nr.name) + '</small></span>' +
      '<span class="flow-amt' + (r.newTotal > 0 ? '' : ' zero') + '">' + (r.newTotal > 0 ? '+' : '') + won(r.newTotal) + '</span>' +
      '</summary><div class="flow-body">' +
      '<table><thead><tr><th>구분</th><th>청년등</th><th>청년등 외</th><th>공제액</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="flow-note">' + why + ' 단가: ' + rateTxt + '.' +
      (r.deduction.amount > 0 ? '<br>' + esc(r.deduction.note) + ' −' + won(r.deduction.amount) : (r.deduction.note ? '<br>' + esc(r.deduction.note) : '')) +
      '</div></div></details>';
  }

  function oldBlockHtml(o) {
    var co = o.cohort;
    var title = o.year + '년 증가분';
    var sub = '구법 · ' + o.taxYear + '년 vs ' + o.year + '년';
    var stageTxt = co.stage >= 2 && co.stage <= 3 ? co.stage + '차년도' : '';

    if (!co.inWindow) {
      var reason = co.stage > o.span
        ? '종전 규정 공제 기간(' + o.year + '~' + (o.year + o.span - 1) + '년 귀속)이 끝나 ' + o.taxYear + '년에는 공제도 추징도 없습니다.'
        : (o.taxYear > o.year ? '인원이 모자라 계산할 수 없어요. ' + o.year + '년·' + o.taxYear + '년 인원을 확인해 주세요.' : '');
      return '<details class="flow-item"><summary class="flow-head">' +
        '<span class="flow-no">' + o.no + '</span>' +
        '<span class="flow-t">' + esc(title) + '<small>' + esc(sub) + '</small></span>' +
        '<span class="flow-amt zero">' + (co.stage > o.span ? '기간 종료' : '—') + '</span></summary>' +
        '<div class="flow-body"><div class="flow-note">' + esc(reason) + '</div></div></details>';
    }

    var s = co.result;
    if (!s) return '';
    var net = s.net;
    var cls = net > 0 ? '' : (net < 0 ? ' minus' : ' zero');
    var amtTxt = net > 0 ? '+' + won(net) : (net < 0 ? won(net) : '0원');

    var state2;
    if (s.kind === 'keep') state2 = '<b style="color:var(--ok-ink)">인원 유지 → ' + co.stage + '차 공제 그대로</b>';
    else if (s.kind === 'youthDown') state2 = '<b style="color:var(--warn-ink)">청년등만 감소 → 청년등 공제 중단 + 차액 추징</b>';
    else state2 = '<b style="color:var(--danger-ink)">전체 인원 감소 → 이 해 공제 중단 + 추징</b>';

    var body =
      '<div style="margin-bottom:6px">' + state2 + '</div>' +
      '<div class="flow-note" style="margin-top:0">' + changeLine(o.cur, o.base) + '</div>' +
      '<table style="margin-top:6px"><tbody>' +
      '<tr><td>1차년도 공제액</td><td class="mono">' + won(o.firstCredit.total) + '</td></tr>' +
      '<tr><td>유지 시 공제액</td><td class="mono">' + (s.credit > 0 ? '+' : '') + won(s.credit) +
      (s.kind === 'youthDown' ? ' <span class="muted">(청년등 ' + won(o.firstCredit.youth) + ' 제외)</span>' : '') + '</td></tr>' +
      (s.claw > 0 ? '<tr><td>추징액</td><td class="mono neg">-' + won(s.claw) + '</td></tr>' : '') +
      '<tr><td><b>이 해 반영액</b></td><td class="mono"><b>' + (net > 0 ? '+' : '') + won(net) + '</b></td></tr>' +
      '</tbody></table>' +
      (s.claw > 0 ? '<div class="flow-note">추징 = ' + esc(s.clawFormula) + (s.clawCapped ? ' (한도 적용)' : '') +
        ' · 한도 ' + won(s.limit) + '</div>' : '');
    if (o.cur && o.base && o.cur.total < o.base.total) {
      body += '<div class="flow-note" style="color:var(--danger-ink)">※ 전체 인원이 최초 공제연도보다 줄었으므로, 다음 과세연도에도 같은 사유로 공제가 제한될 수 있습니다.</div>';
    }

    return '<details class="flow-item"' + (net !== 0 ? ' open' : '') + '><summary class="flow-head">' +
      '<span class="flow-no">' + o.no + '</span>' +
      '<span class="flow-t">' + esc(title) + (stageTxt ? ' · ' + stageTxt : '') + '<small>' + esc(sub) + '</small></span>' +
      '<span class="flow-amt' + cls + '">' + amtTxt + '</span></summary>' +
      '<div class="flow-body">' + body + '</div></details>';
  }

  function careBlockHtml(r, taxYear) {
    var c = r.childcare;
    var cls = c.credit > 0 ? '' : ' zero';
    var body;
    if (c.isLarge) {
      body = '<div class="flow-note">대기업은 육아휴직 복귀자 추가공제 대상이 아닙니다(중소 1,300만·중견 900만).</div>';
    } else if (c.count === 0) {
      body = '<div class="flow-note">복직 인원을 <b>3번 숫자 확인·수정 → 추가공제·감면</b>에 넣으면 1인당 ' +
        c.rate.toLocaleString('ko-KR') + '만원을 더합니다.</div>';
    } else if (!c.deadlineOk) {
      body = '<div class="warn-box">⏳ 복직 기한(2027.12.31., 법률 제22152호)이 지나 ' + taxYear + '년 귀속 복직분은 공제 대상이 아닙니다.</div>';
    } else if (c.decreased) {
      body = '<div class="warn-box">⚠️ 해당 과세연도 상시근로자 수가 직전보다 감소해 육아휴직 복귀자 공제가 배제됩니다(§29의8⑤ 단서).</div>';
    } else {
      body = '<div class="ok-box">✅ 복직 ' + c.count + '명 × ' + c.rate.toLocaleString('ko-KR') + '만원 = <b>' + won(c.credit) + '</b>' +
        (taxYear === 2027 ? ' <span class="tag">법률 제22152호 반영</span>' : '') + '</div>' +
        '<div class="danger-box"><h4>⚠️ 사후관리</h4>복직일부터 <b>2년 이내</b> 해당 근로자와 근로관계를 종료하면 공제받은 세액 상당액을 납부해야 합니다(§29의8⑦).</div>' +
        '<div class="flow-note">요건: 해당 기업 1년 이상 근무 + 육아휴직 연속 6개월 이상 사용 + 최대주주·특수관계인 아님, 자녀 1명당 1회.</div>';
    }
    return '<details class="flow-item"' + (c.credit > 0 ? ' open' : '') + '><summary class="flow-head">' +
      '<span class="flow-no">④</span>' +
      '<span class="flow-t">육아휴직 복귀자 추가공제<small>중소 1,300만 · 중견 900만 · 대기업 제외</small></span>' +
      '<span class="flow-amt' + cls + '">' + (c.credit > 0 ? '+' : '') + won(c.credit) + '</span>' +
      '</summary><div class="flow-body">' + body + '</div></details>';
  }

  // ─────────── PDF 공통 ───────────
  var pdfjsPromise = null;
  function loadPdfjs() {
    if (!pdfjsPromise) {
      pdfjsPromise = import('./pdf.min.mjs').then(function (mod) {
        mod.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.mjs', document.baseURI).href;
        return mod;
      }).catch(function () {
        pdfjsPromise = null;
        throw new Error('PDF 해석 모듈을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 새로고침해 주세요.');
      });
    }
    return pdfjsPromise;
  }

  function friendlyError(err) {
    var n = (err && err.name) || '';
    if (n === 'PasswordException') return '암호가 걸린 PDF예요. 암호를 푼 파일로 다시 올려주세요.';
    if (n === 'InvalidPDFException') return 'PDF 파일이 손상되었거나 열 수 없는 형식이에요.';
    return (err && err.message) ? err.message : 'PDF를 처리하지 못했어요.';
  }

  function errorBox(msg, extra) {
    return '<div class="danger-box"><h4>⚠️ 불러오지 못했어요</h4><div>' + esc(msg) + '</div>' +
      (extra ? '<p style="margin-top:8px;font-size:11.5px">' + esc(extra) + '</p>' : '') + '</div>';
  }

  function bindDrop(dropId, inputId, handler) {
    var drop = $(dropId), input = $(inputId);
    drop.addEventListener('click', function () { input.click(); });
    drop.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
    });
    drop.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handler(f);
    });
    input.addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) handler(f);
      e.target.value = '';
    });
  }

  async function openPdf(file, progId, barId, label) {
    if (!/\.pdf$/i.test(file.name || '') && file.type !== 'application/pdf') {
      throw new Error('PDF 파일만 올릴 수 있어요.');
    }
    if (file.size > 30 * 1024 * 1024) {
      throw new Error('PDF가 너무 커요. 30MB 이하 파일로 올려주세요.');
    }
    $(progId).hidden = false;
    $(barId).style.width = '8%';
    var buf = new Uint8Array(await file.arrayBuffer());
    $(barId).style.width = '18%';
    var pdfjs = await loadPdfjs();
    var doc;
    try {
      doc = await pdfjs.getDocument({ data: buf, cMapUrl: './cmaps/', cMapPacked: true, isEvalSupported: false }).promise;
    } catch (e) {
      throw new Error(friendlyError(e));
    }
    return doc;
  }

  // ─────────── 2026년 명세서 (별지 제10호의10) ───────────
  bindDrop('pdfDrop10', 'pdfFile10', handleFile10);

  async function handleFile10(file) {
    $('res10').hidden = true;
    $('res10').innerHTML = '';
    state.overrideCompany = false;
    var doc = null;
    try {
      doc = await openPdf(file, 'prog10', 'progBar10');
      $('progT10').textContent = '명세서 읽는 중… (' + doc.numPages + '쪽)';
      $('progBar10').style.width = '25%';
      var result = await window.EmploymentPdfParser.parsePdfData(doc, function (p, n) {
        $('progT10').textContent = '명세서 읽는 중… ' + p + '/' + n + '쪽';
        $('progBar10').style.width = (25 + (p / n) * 65) + '%';
      });
      try { doc.destroy(); } catch (e2) {}
      if (!(result.employees.cur.length || result.employees.prev.length)) {
        throw new Error('명세서의 상시근로자 표를 찾지 못했어요. 별지 제10호의10서식 「통합고용세액공제 상시근로자 명세서」 PDF인지 확인해 주세요.');
      }
      $('progBar10').style.width = '98%';
      state.pdf10 = result;
      applyParsed10(result, file.name);
      $('prog10').hidden = true;
      calculate();
    } catch (err) {
      $('prog10').hidden = true;
      $('res10').hidden = false;
      $('res10').innerHTML = errorBox(friendlyError(err), '명세서 1페이지에 「통합고용세액공제 상시근로자 명세서」 표가 있는지 확인해 주세요.');
    }
  }

  function applyParsed10(d, fileName) {
    var b = d.basic || {};
    var cur = (d.summary || {}).cur || {};
    var prev = (d.summary || {}).prev || {};
    var year = Number(b.year || 2026) || 2026;

    // 명세서의 해당/직전 연도 인원 (신법 기준)
    setYearCounts(year, cur.youthEtc, cur.nonYouth, 'form10');
    if (state.srcY[year - 1] !== 'form9') {
      setYearCounts(year - 1, prev.youthEtc, prev.nonYouth, 'form10');
    }
    if (d.region && d.region.scaleKey && state.scaleFrom !== 'user') setScale(d.region.scaleKey, 'form10');

    var dTot = (cur.total || 0) - (prev.total || 0);
    var dY = (cur.youthEtc || 0) - (prev.youthEtc || 0);
    var badges = '<div class="badges">' +
      '<span class="badge key">' + esc(b.company || '법인명 미확인') + '</span>' +
      '<span class="badge">사업자 ' + esc(b.bizNo || '-') + '</span>' +
      '<span class="badge gold">' + (b.year ? esc(b.year) + '년 귀속' : '과세연도 미확인') + '</span>' +
      '<span class="badge">' + esc(scaleLabel(state.scale)) + '</span>' +
      '<span class="badge ' + (dTot < 0 ? 'no' : 'ok') + '">직전 대비 ' + (dTot > 0 ? '+' : '') + dTot.toFixed(2) + '명</span>' +
      '<span class="badge ' + (dY < 0 ? 'no' : 'ok') + '">청년등 ' + (dY > 0 ? '+' : '') + dY.toFixed(2) + '명</span>' +
      '</div>';

    var kv = '<div class="kv">' +
      '<div><span>' + (year) + '년 상시근로자 (신법)</span><strong>' + f2(cur.total) + '</strong><em>청년등 ' + f2(cur.youthEtc) + ' / 청년등 외 ' + f2(cur.nonYouth) + '</em></div>' +
      '<div><span>직전 ' + (year - 1) + '년 상시근로자</span><strong>' + f2(prev.total) + '</strong><em>청년등 ' + f2(prev.youthEtc) + ' / 청년등 외 ' + f2(prev.nonYouth) + '</em></div>' +
      '</div>';

    var warn = '';
    if (year !== state.taxYear) {
      warn = '<div class="warn-box">이 명세서는 ' + year + '년 귀속입니다. 지금 계산기는 <b>' + state.taxYear + '년 귀속</b>으로 맞춰져 있어요. 과세연도를 확인해 주세요.</div>';
    }
    var agg = d.aggregate || {};
    var aggCur = agg.cur || {};
    var verify = '<div class="verify">명세에서 읽은 직원 <b>' + (aggCur.count || 0) + '명</b> · 계산한 수 행 합계 ' + f2(aggCur.total) +
      ' vs 표 기재 ② ' + f2(cur.total) +
      ' <span class="tag">' + (Math.abs((aggCur.total || 0) - (cur.total || 0)) <= 0.02 ? '일치' : 'Δ · 표값 사용') + '</span>' +
      '<br>※ 표의 ②⑨ 값은 행별 미절사 계산값을 합산해 반올림한 값이라 행별 표시값 합계와 0.5명 이내로 차이날 수 있습니다. 계산은 <b>표에 적힌 값</b>을 씁니다.</div>';

    $('res10').hidden = false;
    $('res10').innerHTML =
      '<div style="display:flex;align-items:center;gap:6px;font-size:11.8px;color:var(--ok-ink);font-weight:700;margin-top:2px">✅ ' +
      esc(fileName || '명세서.pdf') + ' · ' + (d.pageCount || '') + '쪽 읽음</div>' + badges + kv + warn + verify +
      '<div class="actions"><button class="btn small" id="goSheetBtn" type="button">명세서 상세 보기</button>' +
      '<button class="btn ghost small" id="goInputBtn" type="button">숫자 확인 ↓</button></div>';
    var gs = $('goSheetBtn');
    if (gs) gs.addEventListener('click', function () { $('sheetCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    var gi = $('goInputBtn');
    if (gi) gi.addEventListener('click', function () { $('inputCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); });

    renderSheet(d);
    $('srcPill').textContent = '명세서에서 채움';
  }

  // ─────────── 2025년 계산서 (별지 제10호의9) ───────────
  bindDrop('pdfDrop9', 'pdfFile9', handleFile9);

  async function handleFile9(file) {
    $('res9').hidden = true;
    $('res9').innerHTML = '';
    state.overrideCompany = false;
    var doc = null;
    try {
      doc = await openPdf(file, 'prog9', 'progBar9');
      $('progT9').textContent = '계산서 읽는 중… (' + doc.numPages + '쪽)';
      $('progBar9').style.width = '30%';
      var r = await window.EmploymentPdfParser.parseForm9(doc, function (p, n) {
        $('progT9').textContent = '계산서 읽는 중… ' + p + '/' + n + '쪽';
        $('progBar9').style.width = (30 + (p / n) * 60) + '%';
      });
      try { doc.destroy(); } catch (e2) {}
      if (!r.ok) {
        throw new Error('별지 제10호의9서식 「통합고용세액공제 공제세액계산서」가 아니에요. 2025년 귀속 계산서 PDF인지 확인해 주세요.');
      }
      if (!r.hasAny) {
        throw new Error('계산서에 값이 비어 있어요. 작성이 끝난 2025년 귀속 계산서를 올려 주세요.');
      }
      $('progBar9').style.width = '98%';
      state.pdf9 = r;
      applyForm9(r, file.name);
      $('prog9').hidden = true;
      calculate();
    } catch (err) {
      $('prog9').hidden = true;
      $('res9').hidden = false;
      $('res9').innerHTML = errorBox(friendlyError(err), '2025년 귀속 「통합고용세액공제 공제세액계산서」(별지 제10호의9서식) 3쪽 PDF를 올려 주세요.');
    }
  }

  function applyForm9(r, fileName) {
    var t = r.table || {};
    if (t.y2023) setYearCounts(2023, t.y2023.youth, t.y2023.nonYouth, 'form9');
    if (t.y2024) setYearCounts(2024, t.y2024.youth, t.y2024.nonYouth, 'form9');
    if (t.y2025) setYearCounts(2025, t.y2025.youth, t.y2025.nonYouth, 'form9');

    if (r.first && r.first.scaleKey && (!state.scaleFrom || state.scaleFrom === 'form9')) setScale(r.first.scaleKey, 'form9');

    var b = r.basic || {};
    var f = r.first || {};
    var fcr = f.credit || {};
    var sec = r.second || {};
    var thi = r.third || {};

    var badges = '<div class="badges">' +
      '<span class="badge key">' + esc(b.company || '법인명 미확인') + '</span>' +
      '<span class="badge">사업자 ' + esc(b.bizNo || '-') + '</span>' +
      '<span class="badge gold">' + (b.year ? esc(b.year) + '년 귀속' : '과세연도 미확인') + '</span>' +
      '<span class="badge">' + esc(scaleLabel(f.scaleKey || state.scale)) + '</span>' +
      '</div>';

    var kv = '<div class="kv">' +
      '<div><span>2025년 1차 공제액</span><strong>' + won(fcr.total || 0) + '</strong><em>청년등 ' + won(fcr.youth || 0) + ' / 청년등 외 ' + won(fcr.nonYouth || 0) + '</em></div>' +
      '<div><span>2024년 증가분 1차 공제액</span><strong>' + won(sec.total || 0) + '</strong><em>2025년 2차 공제액과 같은 금액</em></div>' +
      '</div>';

    var table = '<div class="table-scroll" style="margin-top:11px"><table style="min-width:320px"><thead><tr><th>상시근로자</th><th>2023 (직전전)</th><th>2024 (직전)</th><th>2025 (해당)</th></tr></thead><tbody>' +
      '<tr><td>전체</td><td class="mono">' + f2(t.y2023 ? t.y2023.total : null) + '</td><td class="mono">' + f2(t.y2024 ? t.y2024.total : null) + '</td><td class="mono">' + f2(t.y2025 ? t.y2025.total : null) + '</td></tr>' +
      '<tr><td>청년등</td><td class="mono">' + f2(t.y2023 ? t.y2023.youth : null) + '</td><td class="mono">' + f2(t.y2024 ? t.y2024.youth : null) + '</td><td class="mono">' + f2(t.y2025 ? t.y2025.youth : null) + '</td></tr>' +
      '<tr><td>청년등 외</td><td class="mono">' + f2(t.y2023 ? t.y2023.nonYouth : null) + '</td><td class="mono">' + f2(t.y2024 ? t.y2024.nonYouth : null) + '</td><td class="mono">' + f2(t.y2025 ? t.y2025.nonYouth : null) + '</td></tr>' +
      '</tbody></table></div>';

    var warn = '';
    if (b.year && Number(b.year) !== 2025) {
      warn = '<div class="warn-box">이 계산서는 ' + esc(b.year) + '년 귀속입니다. 이 계산기는 <b>2025년 귀속</b> 계산서를 기준으로 2·3차를 계산합니다.</div>';
    }
    var info = '<div class="verify">계산서 3차년도(2023년 증가분) 공제액 <b>' + won(thi.total || 0) + '</b>' +
      (r.grandTotal ? ' · 총 세액공제액 ' + won(r.grandTotal) : '') +
      '<br>※ 2023년 증가분의 3차년도는 2025년으로 끝납니다. 2026년에는 2024년분 3차와 2025년분 2차만 남습니다.</div>';

    $('res9').hidden = false;
    $('res9').innerHTML =
      '<div style="display:flex;align-items:center;gap:6px;font-size:11.8px;color:var(--ok-ink);font-weight:700;margin-top:2px">✅ ' +
      esc(fileName || '계산서.pdf') + ' · ' + (r.pageCount || '') + '쪽 읽음</div>' + badges + kv + table + warn + info +
      '<div class="actions"><button class="btn ghost small" id="goInputBtn9" type="button">숫자 확인 ↓</button></div>';
    var gi = $('goInputBtn9');
    if (gi) gi.addEventListener('click', function () { $('inputCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  }

  // ─────────── 명세서 상세 ───────────
  var ymd = function (s) {
    if (!s || String(s).length !== 8) return s || '-';
    var v = String(s);
    return v.slice(0, 4) + '.' + v.slice(4, 6) + '.' + v.slice(6, 8);
  };

  function renderSheet(d) {
    var b = d.basic || {};
    var cur = (d.summary || {}).cur || {};
    var prev = (d.summary || {}).prev || {};
    $('sheetCard').hidden = false;
    $('sheetPill').textContent = (b.company || 'PDF') + ' · ' + (b.year ? b.year + '년' : '');

    var rows = [
      ['① 과세연도 개월수', cur.months, prev.months, true],
      ['② 상시근로자 수', cur.total, prev.total, false],
      ['④ 청년 상시근로자', cur.youth, prev.youth, false],
      ['⑤ 장애인 상시근로자', cur.disabled, prev.disabled, false],
      ['⑥ 고령자 상시근로자', cur.elderly, prev.elderly, false],
      ['⑦ 경력단절 상시근로자', cur.careerBreak, prev.careerBreak, false],
      ['⑧ 북한이탈 상시근로자', cur.northKorean, prev.northKorean, false],
      ['⑨ 청년등 합계 (④~⑧)', cur.youthEtc, prev.youthEtc, false],
      ['⑩ 청년등 외 (②-⑨)', cur.nonYouth, prev.nonYouth, false]
    ].map(function (row) {
      var label = row[0], c = row[1], p = row[2], isMonth = row[3];
      var dv = (c || 0) - (p || 0);
      var cls = dv > 0 ? ' style="color:var(--ok-ink)"' : (dv < 0 ? ' style="color:var(--danger-ink)"' : '');
      return '<tr><td>' + label + '</td><td class="mono">' + (isMonth ? (c === null || c === undefined ? '-' : c) : f2(c)) +
        '</td><td class="mono">' + (isMonth ? (p === null || p === undefined ? '-' : p) : f2(p)) +
        '</td><td class="mono"' + cls + '>' + (isMonth ? '-' : (dv > 0 ? '+' : '') + dv.toFixed(2)) + '</td></tr>';
    }).join('');

    $('sheetSummary').innerHTML =
      '<div class="badges">' +
      '<span class="badge key">' + esc(b.company || '-') + '</span>' +
      '<span class="badge">' + esc(b.bizNo || '-') + '</span>' +
      '<span class="badge">' + esc(b.corpType || '-') + '</span>' +
      '<span class="badge">' + esc(b.period || '-') + '</span>' +
      '<span class="badge">' + esc(scaleLabel((d.region || {}).scaleKey)) + ' (수도권 Y ' + ((d.region || {}).metroY || 0) + ' / N ' + ((d.region || {}).metroN || 0) + ')</span>' +
      '</div>' +
      '<div class="table-scroll" style="margin-top:11px">' +
      '<table style="min-width:400px"><thead><tr><th>항목</th><th>해당 ' + esc(b.year || '') + '</th><th>직전 ' + (b.year ? Number(b.year) - 1 : '') + '</th><th>증감</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '</div>';

    var emps = d.employees || {};
    $('sheetEmployees').innerHTML = ['cur', 'prev'].map(function (sec) {
      var list = emps[sec] || [];
      var lab = sec === 'cur' ? '2. 해당과세연도 상시근로자별 명세 (' + (b.year || '') + ')' : '3. 직전과세연도 상시근로자별 명세 (' + (b.year ? Number(b.year) - 1 : '') + ')';
      var sum = 0, ysum = 0;
      list.forEach(function (e) { sum += (e.vl || 0); ysum += (e.yv || 0); });
      return '<div class="sec-head"><h3>' + lab + '</h3><span class="muted">' + list.length + '명 · 계산한 수 합계 ' + f2(trunc2(sum)) + ' · 청년등 합계 ' + f2(trunc2(ysum)) + '</span></div>' +
        '<div class="filter-row"><input type="text" id="filter_' + sec + '" placeholder="성명 검색" aria-label="성명 검색"><span class="muted" id="count_' + sec + '">' + list.length + '명</span></div>' +
        '<div class="sheet-scroll"><table class="sheet-table"><thead><tr>' +
        '<th>성명</th><th>생년월일</th><th>상시</th><th>제외사유</th><th>단시간</th><th>수도권</th><th>계약체결일</th><th>근로기간</th><th>근무<br>개월</th><th>계산한 수</th><th>청년등<br>계산한 수</th><th>비고</th>' +
        '</tr></thead><tbody>' + list.map(function (e) {
          var tags = (e.isYouth ? '<span class="tag">청년등</span>' : '') + (e.fl ? '<span class="tag">' + esc(e.fl) + '</span>' : '') + (e.dc === 'N' ? '<span class="tag">외국인</span>' : '');
          return '<tr data-nm="' + esc((e.nm || '').toLowerCase()) + '">' +
            '<td><strong>' + esc(e.nm || '') + '</strong></td>' +
            '<td class="mono">' + ymd(e.bd) + '</td>' +
            '<td>' + esc(e.sw || '') + '</td>' +
            '<td>' + esc(e.ex || '-') + '</td>' +
            '<td>' + esc(e.pt || '-') + '</td>' +
            '<td>' + esc(e.mt || '') + '</td>' +
            '<td class="mono">' + ymd(e.cd) + '</td>' +
            '<td class="mono">' + esc(e.pr || '-') + '</td>' +
            '<td class="mono">' + (e.mo === null || e.mo === undefined ? '-' : e.mo) + '</td>' +
            '<td class="mono">' + (e.vl === null || e.vl === undefined ? '-' : Number(e.vl).toFixed(2)) + '</td>' +
            '<td class="mono">' + (e.yv === null || e.yv === undefined ? '-' : Number(e.yv).toFixed(2)) + '</td>' +
            '<td>' + tags + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }).join('');

    ['cur', 'prev'].forEach(function (sec) {
      var inp = $('filter_' + sec);
      if (!inp) return;
      inp.addEventListener('input', function () {
        var q = inp.value.trim().toLowerCase();
        var shown = 0;
        var card = inp.closest('.filter-row') ? inp.closest('.filter-row').nextElementSibling : null;
        if (!card) return;
        card.querySelectorAll('tbody tr[data-nm]').forEach(function (tr) {
          var hit = !q || tr.getAttribute('data-nm').indexOf(q) >= 0;
          tr.hidden = !hit;
          if (hit) shown++;
        });
        $('count_' + sec).textContent = shown + '명';
      });
    });
  }

  // ─────────── 직원 명부 계산기 (실무자용) ───────────
  var roster = [];
  var ROSTER_YEARS = [2024, 2025, 2026, 2027, 2028];

  function calcMonthsInYear(joinStr, leaveStr, yr) {
    if (!joinStr) return 0;
    var j = new Date(joinStr + 'T00:00:00');
    var l = leaveStr ? new Date(leaveStr + 'T00:00:00') : new Date('2099-12-31T00:00:00');
    var mCount = 0;
    for (var m = 0; m < 12; m++) {
      var monthEnd = new Date(yr, m + 1, 0);
      var monthStart = new Date(yr, m, 1);
      if (j <= monthEnd && l >= monthStart) mCount++;
    }
    return mCount;
  }

  function renderRoster() {
    var years = ROSTER_YEARS;
    var sumY = {}, sumO = {};
    years.forEach(function (yr) { sumY[yr] = 0; sumO[yr] = 0; });

    $('rosterBody').innerHTML = roster.map(function (emp, idx) {
      var cells = years.map(function (yr) {
        var ms = calcMonthsInYear(emp.join, emp.leave, yr);
        var eff = trunc2((ms / 12) * Number(emp.weight));
        if (emp.type === 'youth') sumY[yr] += eff; else sumO[yr] += eff;
        return '<td class="num">' + ms + '개월<br><span style="color:var(--forest);font-size:10.5px">' + eff.toFixed(2) + '</span></td>';
      }).join('');
      return '<tr>' +
        '<td><input type="text" value="' + esc(emp.name) + '" data-idx="' + idx + '" data-field="name"></td>' +
        '<td><select data-idx="' + idx + '" data-field="type"><option value="youth"' + (emp.type === 'youth' ? ' selected' : '') + '>청년등</option><option value="general"' + (emp.type === 'general' ? ' selected' : '') + '>일반</option></select></td>' +
        '<td><select data-idx="' + idx + '" data-field="weight"><option value="1"' + (String(emp.weight) === '1' ? ' selected' : '') + '>전일(1.0)</option><option value="0.5"' + (String(emp.weight) === '0.5' ? ' selected' : '') + '>단시간(0.5)</option><option value="0"' + (String(emp.weight) === '0' ? ' selected' : '') + '>제외(0)</option></select></td>' +
        '<td><input type="date" value="' + esc(emp.join) + '" data-idx="' + idx + '" data-field="join"></td>' +
        '<td><input type="date" value="' + esc(emp.leave) + '" data-idx="' + idx + '" data-field="leave"></td>' +
        cells +
        '<td><button class="btn small danger" data-del="' + idx + '" type="button">삭제</button></td>' +
        '</tr>';
    }).join('');

    $('rosterBody').querySelectorAll('input, select').forEach(function (el) {
      el.addEventListener('change', function (e) {
        var i = Number(e.target.getAttribute('data-idx'));
        roster[i][e.target.getAttribute('data-field')] = e.target.value;
        renderRoster();
      });
    });
    $('rosterBody').querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        roster.splice(Number(e.target.getAttribute('data-del')), 1);
        renderRoster();
      });
    });

    var yRow = years.map(function (yr) { return '<td class="mono">' + trunc2(sumY[yr]).toFixed(2) + '</td>'; }).join('');
    var oRow = years.map(function (yr) { return '<td class="mono">' + trunc2(sumO[yr]).toFixed(2) + '</td>'; }).join('');
    var tRow = years.map(function (yr) { return '<td class="mono">' + (trunc2(sumY[yr]) + trunc2(sumO[yr])).toFixed(2) + '</td>'; }).join('');
    $('rosterSummaryBody').innerHTML =
      '<tr><td><strong>청년등</strong></td>' + yRow + '</tr>' +
      '<tr><td><strong>일반</strong></td>' + oRow + '</tr>' +
      '<tr><td><strong>합계</strong></td>' + tRow + '</tr>';
    window._rosterTotals = { sumY: sumY, sumO: sumO };
  }

  $('addRowBtn').addEventListener('click', function () {
    roster.push({ name: '신규직원', type: 'youth', weight: '1', join: '2026-01-01', leave: '' });
    renderRoster();
  });

  $('loadSampleBtn').addEventListener('click', function () {
    roster = [
      { name: '김대표(임원제외)', type: 'general', weight: '0', join: '2022-01-01', leave: '' },
      { name: '이과장(일반)', type: 'general', weight: '1', join: '2023-03-01', leave: '' },
      { name: '박대리(청년)', type: 'youth', weight: '1', join: '2024-06-01', leave: '' },
      { name: '최사원(청년)', type: 'youth', weight: '1', join: '2026-01-01', leave: '' },
      { name: '정사원(청년)', type: 'youth', weight: '1', join: '2026-04-01', leave: '' },
      { name: '한단시간(일반)', type: 'general', weight: '0.5', join: '2026-07-01', leave: '' }
    ];
    renderRoster();
  });

  $('applyRosterBtn').addEventListener('click', function () {
    var t = window._rosterTotals;
    if (!t) return;
    ROSTER_YEARS.forEach(function (yr) {
      var y = trunc2(t.sumY[yr] || 0), o = trunc2(t.sumO[yr] || 0);
      if (!y && !o) return;
      setYearCounts(yr, y, o, 'roster');
    });
    state.forced = false;
    calculate();
    $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast('명부 수치(2024~2028년)를 계산기에 반영했어요.');
  });

  $('exportCsvBtn').addEventListener('click', function () {
    var years = ROSTER_YEARS;
    var header = '성명,유형,가중치,입사일,퇴사일,' + years.map(function (y) { return y + '년'; }).join(',') + '\n';
    var body = roster.map(function (emp) {
      var vals = years.map(function (yr) {
        return trunc2((calcMonthsInYear(emp.join, emp.leave, yr) / 12) * Number(emp.weight)).toFixed(2);
      });
      return [emp.name, emp.type === 'youth' ? '청년등' : '일반', emp.weight, emp.join, emp.leave].concat(vals).join(',');
    }).join('\n');
    var blob = new Blob(['\ufeff' + header + body], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '통합고용세액공제_직원명부.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  // ─────────── 버튼·토스트 ───────────
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  $('sampleBtn').addEventListener('click', function () {
    clearInputs();
    setScale('sme_non', 'user');
    // 2023 → 2024 → 2025 → 2026 흐름을 보여주는 예시 숫자
    setYearCounts(2023, 60, 30, 'user');
    setYearCounts(2024, 63, 31, 'user');
    setYearCounts(2025, 70, 32, 'user');
    setYearCounts(2026, 68, 37, 'user');
    state.forced = false;
    calculate();
    toast('예시 숫자로 계산했어요. 내 숫자로 바꿔 보세요.');
  });

  $('manualStartBtn').addEventListener('click', function () {
    state.forced = true;
    calculate();
  });

  $('resetCalcBtn').addEventListener('click', function () {
    clearInputs();
    state.forced = false;
    calculate();
    toast('입력을 비웠어요.');
  });

  $('shareBtn').addEventListener('click', async function (e) {
    e.preventDefault();
    var url = 'https://kimgutae1214.github.io/tax-save-ai-2026/employment-tax-credit-2026/';
    var data = { title: '2026 통합고용증대세액공제 계산기', text: '2·3차 공제·추징까지 한 번에', url: url };
    if (navigator.share) {
      try { await navigator.share(data); return; } catch (err) { if (err && err.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast('링크를 복사했어요. 카톡으로 붙여넣어 공유하세요.');
    } catch (err) {
      toast(url);
    }
  });

  // ─────────── 시작 ───────────
  $('yOld').disabled = $('oOld').disabled = true;
  renderYearColumns();
  renderChildcareInfo();
  renderLimitInfo();
  calculate();
})();
