/* 2026 통합고용증대세액공제 계산기 — 화면 로직 (순수 클라이언트 사이드)
 *  · 2026년 신규 증가분: 신법 A + B (+C) 점증 단가
 *  · 2025년 증가분: 구법 2차년도 공제 / 감소 추징 (경과조치)
 *  · 2024년 증가분: 구법 3차년도 공제 / 감소 추징 (경과조치)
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
    scale: 'sme_metro',
    src: { y23: '', y24: '', y25: '', y26: '', y26o: '' },
    pdf10: null,
    pdf9: null,
    scaleFrom: '',
    forced: false,
    // 두 서류의 회사가 다를 때 사용자가 '참고용으로 계산 보기'를 눌렀는지
    overrideCompany: false
  };

  var IDS = ['y23', 'o23', 'y24', 'o24', 'y25', 'o25', 'y26', 'o26', 'y26o', 'o26o'];

  function scaleLabel(key) { return (NEW_RATES[key] || OLD_RATES[key] || {}).name || key; }

  // ─────────── 규모 선택 ───────────
  document.querySelectorAll('#scaleGroup .seg-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('#scaleGroup .seg-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      state.scale = btn.getAttribute('data-scale');
      state.scaleFrom = 'user';
      var m = NEW_RATES[state.scale].minInc;
      $('minRulePill').textContent = m > 0 ? '최소고용증가인원 ' + m + '명 초과 요건' : '최소고용증가인원 제한 없음';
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
  }

  // ─────────── 입력 ───────────
  ['y23', 'o23', 'y24', 'o24', 'y25', 'o25', 'y26', 'o26', 'y26o', 'o26o'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      state.forced = false;
      var key = id.replace(/^[yo]/, '');
      state.src['y' + key] = 'user';
      state.src['o' + key] = 'user';
      calculate();
    });
  });

  $('oldToggle').addEventListener('change', function () {
    var on = $('oldToggle').checked;
    $('y26o').disabled = !on;
    $('o26o').disabled = !on;
    if (!on) { $('y26o').value = ''; $('o26o').value = ''; }
    calculate();
  });

  function readNum(id) {
    var v = $(id).value.trim();
    if (v === '') return null;
    var n = Number(v);
    if (!isFinite(n) || n < 0) return 0;
    return n;
  }

  function countsFromInputs() {
    var c = {};
    [['y2023', 'y23', 'o23'], ['y2024', 'y24', 'o24'], ['y2025', 'y25', 'o25'], ['y2026', 'y26', 'o26'], ['y2026old', 'y26o', 'o26o']]
      .forEach(function (row) {
        var y = readNum(row[1]), o = readNum(row[2]);
        var has = (y !== null || o !== null);
        c[row[0]] = has ? { youth: y || 0, nonYouth: o || 0, total: trunc2((y || 0) + (o || 0)), has: true } : null;
      });
    return c;
  }

  function clearInputs() {
    IDS.forEach(function (id) { $(id).value = ''; });
    state.src = { y23: '', y24: '', y25: '', y26: '', y26o: '' };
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
    $('y26o').disabled = $('o26o').disabled = true;
    $('srcPill').textContent = '직접 입력';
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
    var any = false;
    Object.keys(c).forEach(function (k) {
      if (c[k] && (c[k].youth || c[k].nonYouth)) any = true;
      if (!any && c[k] && c[k].has) any = true;
    });
    var show = any || state.forced;

    // 두 서류가 다른 회사면 결과를 잠근다(사용자가 참고용으로 열기 전까지)
    var cmp = companyGuard();
    var mismatch = !!(cmp && cmp.same === false);
    var locked = mismatch && !state.overrideCompany;
    renderCompanyGuard(show ? cmp : null, locked);

    $('idleState').hidden = show;
    $('calcResult').hidden = !(show && !locked);
    if (!show) {
      ['t23', 't24', 't25', 't26', 't26o'].forEach(function (id) { $(id).textContent = '-'; });
      renderBaseInfo(null, c);
      return;
    }

    // 합계 표시
    [['t23', c.y2023], ['t24', c.y2024], ['t25', c.y2025], ['t26', c.y2026], ['t26o', c.y2026old]].forEach(function (row) {
      $(row[0]).textContent = row[1] ? f2(row[1].total) : '-';
    });

    var r = C.computeAll(c, { scale: state.scale, useOldCounts: $('oldToggle').checked });
    renderBaseInfo(r, c);
    if (!locked) renderResult(r);
  }

  function renderBaseInfo(r, c) {
    var box = $('creditBaseInfo');
    var lines = [];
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

  function changeLine(cur, base, label) {
    var parts = [];
    parts.push('전체 ' + f2(base.total) + ' → ' + f2(cur.total) + '명 (' + sgn(cur.total - base.total) + ')');
    parts.push('청년등 ' + f2(base.youth) + ' → ' + f2(cur.youth) + '명 (' + sgn(cur.youth - base.youth) + ')');
    return parts.join(' · ');
  }

  function renderResult(r) {
    var nr = r.nr, or = r.or;

    $('finalNet').textContent = won(r.net);
    $('finalNet').className = 'amount-big' + (r.net < 0 ? ' minus' : '');
    $('sumPlus').textContent = won(r.plus);
    $('sumMinus').textContent = won(r.minus);
    $('netFoot').innerHTML = (r.net < 0
      ? '추징이 더 커서 <b>순 납부액 ' + won(-r.net) + '</b>이 됩니다. '
      : '') + '농어촌특별세 20% 차감 후 &nbsp;<b>' + won(Math.max(0, r.net) * 0.8) + '</b>';
    $('amountLbl').textContent = r.net < 0 ? '2026년 귀속 순 추징(납부)액' : '2026년 귀속 최종 순 세액공제액';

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
      notices.push('<div class="warn-box">⚠️ ' + esc(nr.name) + '은(는) 최소고용증가인원 <b>' + nr.minInc +
        '명을 초과</b>해야 신규 공제가 됩니다. (최대 증가 ' + f2(Math.max(r.newParts.a ? r.newParts.a.tInc : 0, r.newParts.b ? r.newParts.b.tInc : 0)) + '명)</div>');
    }
    if (!r.c24) {
      notices.push('<div class="warn-box">2024년 인원이 없어 <b>2024년 증가분 3차 공제</b>와 신규 B 계산을 하지 못했어요. 2025년 계산서를 올리거나 2024년 인원을 넣어 주세요.</div>');
    }
    if (!r.c25) {
      notices.push('<div class="warn-box">2025년 인원이 없어 <b>2025년 증가분 2차 공제·추징</b>을 계산하지 못했어요. 2025년 인원을 넣어 주세요.</div>');
    }
    if (r.scale === 'large') {
      notices.push('<div class="warn-box">대기업은 구법상 <b>2년(1·2차)</b>만 공제합니다. 2024년 증가분의 3차년도(2026년) 공제는 없습니다.</div>');
    }
    $('resultNotices').innerHTML = notices.join('');

    // 흐름 3단
    var blocks = [];

    // ① 신규
    var a = r.newParts.a, b = r.newParts.b;
    var head1 = '<details class="flow-item"' + (r.newTotal > 0 ? ' open' : '') + '><summary class="flow-head">' +
      '<span class="flow-no">①</span>' +
      '<span class="flow-t">2026년 신규 증가분<small>신법 A+B · ' + esc(nr.name) + '</small></span>' +
      '<span class="flow-amt' + (r.newTotal > 0 ? '' : ' zero') + '">' + (r.newTotal > 0 ? '+' : '') + won(r.newTotal) + '</span>' +
      '</summary><div class="flow-body">' +
      '<table><thead><tr><th>구분</th><th>청년등</th><th>청년등 외</th><th>공제액</th></tr></thead><tbody>' +
      '<tr><td>A · 직전(2025) 대비</td><td class="mono">' + (a ? f2(a.yInc) : '-') + '</td><td class="mono">' + (a ? f2(a.nInc) : '-') + '</td><td class="mono">' + (a ? won(a.amount) : '-') + '</td></tr>' +
      '<tr><td>B · 전전(2024) 대비</td><td class="mono">' + (b ? f2(b.yInc) : '-') + '</td><td class="mono">' + (b ? f2(b.nInc) : '-') + '</td><td class="mono">' + (b ? won(b.amount) : '-') + '</td></tr>' +
      '</tbody></table>' +
      '<div class="flow-note">2026년에는 전전전(2023) 비교(C)가 없습니다(2024.12.31. 이전 개시 과세연도 제외). 단가: 청년등 ' +
      nr.y[0] + '만(A)·' + nr.y[1] + '만(B), 청년등 외 ' + nr.o[0] + '만(A)·' + nr.o[1] + '만(B).' +
      (r.deduction.note ? '<br>' + esc(r.deduction.note) + ' −' + won(r.deduction.amount) : '') + '</div>' +
      '</div></details>';
    blocks.push(head1);

    // ② 2025년분 2차
    blocks.push(oldBlockHtml({
      no: '②',
      title: '2025년 증가분 · 2차년도',
      sub: '구법 · 2026년 vs 2025년',
      first: r.first2025,
      stage: r.block2,
      cur: r.c26o,
      base: r.c25,
      rates: or,
      missing: !r.c25 || !r.first2025,
      missingMsg: '2025년 인원(또는 2024년 인원)이 없어 계산할 수 없어요.'
    }));

    // ③ 2024년분 3차
    blocks.push(oldBlockHtml({
      no: '③',
      title: '2024년 증가분 · 3차년도',
      sub: '구법 · 2026년 vs 2024년',
      first: r.first2024,
      stage: r.block3,
      cur: r.c26o,
      base: r.c24,
      rates: or,
      missing: r.scale === 'large' ? false : (!r.c24 || !r.first2024),
      missingMsg: '2024년 인원(또는 2023년 인원)이 없어 계산할 수 없어요.',
      largeSkip: r.scale === 'large'
    }));

    $('flowBlocks').innerHTML = blocks.join('');

    // 계산 근거
    $('basisBody').innerHTML =
      '<p><b>① 2026년 신규</b> — 조특법 §29의8(2025.12.23. 개정). 직전(2025)·전전(2024) 대비 증가분에 점증 단가를 적용하고, ' +
      '중소기업이 아닌 경우 최소고용증가인원(중견 5명·대기업 10명) 초과 요건과 차감을 반영합니다. 청년등 증가 인원은 전체 증가 인원을 한도로 합니다.</p>' +
      '<p><b>② 2025년 증가분 2차 / ③ 2024년 증가분 3차</b> — 같은 법 부칙 §34 경과조치로 종전 규정을 따릅니다. 인원이 최초 공제연도(각 2025·2024년)보다 ' +
      '줄지 않으면 1차년도와 같은 금액을 다시 공제하고, 전체 인원이 줄면 그 해 공제를 받지 못하며, 청년등만 줄면 청년등 부분 공제가 멈춥니다. ' +
      '이미 받은 세액은 구 시행령 §26조의8 ④ 산식으로 계산해 납부합니다(한도: 직전 1년·2년 공제세액).</p>' +
      '<p><b>손으로 확인할 때</b> — 2026년 상시근로자 수는 신법(실제 근무기간 1년 미만 제외)과 구법(근로계약기간 1년 미만 제외)이 다를 수 있어, ' +
      '구법 판정용 인원을 따로 넣을 수 있습니다. 두 값이 같으면 2026년(구법) 칸은 비워 두세요.</p>' +
      '<p><b>반영하지 않은 것</b> — 정규직 전환·육아휴직 복귀자 추가공제, 최저한세·이월공제, 중복배제(§127), 감면 한도는 별도 검토가 필요합니다.</p>';
  }

  function oldBlockHtml(o) {
    if (o.largeSkip) {
      return '<details class="flow-item"><summary class="flow-head">' +
        '<span class="flow-no">' + o.no + '</span>' +
        '<span class="flow-t">' + esc(o.title) + '<small>' + esc(o.sub) + '</small></span>' +
        '<span class="flow-amt zero">해당 없음</span></summary>' +
        '<div class="flow-body"><div class="flow-note">대기업은 구법상 2년(1·2차)만 공제합니다.</div></div></details>';
    }
    if (!o.stage) {
      return '<details class="flow-item"><summary class="flow-head">' +
        '<span class="flow-no">' + o.no + '</span>' +
        '<span class="flow-t">' + esc(o.title) + '<small>' + esc(o.sub) + '</small></span>' +
        '<span class="flow-amt zero">—</span></summary>' +
        '<div class="flow-body"><div class="flow-note">' + esc(o.missingMsg) + '</div></div></details>';
    }
    var s = o.stage, f = o.first;
    var net = s.net;
    var cls = net > 0 ? '' : (net < 0 ? ' minus' : ' zero');
    var amtTxt = net > 0 ? '+' + won(net) : (net < 0 ? won(net) : '0원');

    var state2;
    if (s.kind === 'keep') state2 = '<b style="color:var(--ok-ink)">인원 유지 → 2·3차 공제 그대로</b>';
    else if (s.kind === 'youthDown') state2 = '<b style="color:var(--warn-ink)">청년등만 감소 → 청년등 공제 중단 + 차액 추징</b>';
    else state2 = '<b style="color:var(--danger-ink)">전체 인원 감소 → 이 해 공제 중단 + 추징</b>';

    var body =
      '<div style="margin-bottom:6px">' + state2 + '</div>' +
      '<div class="flow-note" style="margin-top:0">' + changeLine(o.cur, o.base) + '</div>' +
      '<table style="margin-top:6px"><tbody>' +
      '<tr><td>1차년도 공제액</td><td class="mono">' + won(f.total) + '</td></tr>' +
      '<tr><td>유지 시 공제액</td><td class="mono">' + (s.credit > 0 ? '+' : '') + won(s.credit) +
      (s.kind === 'youthDown' ? ' <span class="muted">(청년등 ' + won(f.youth) + ' 제외)</span>' : '') + '</td></tr>' +
      (s.claw > 0 ? '<tr><td>추징액</td><td class="mono neg">-' + won(s.claw) + '</td></tr>' : '') +
      '<tr><td><b>이 해 반영액</b></td><td class="mono"><b>' + (net > 0 ? '+' : '') + won(net) + '</b></td></tr>' +
      '</tbody></table>' +
      (s.claw > 0 ? '<div class="flow-note">추징 = ' + esc(s.clawFormula) + (s.clawCapped ? ' (한도 적용)' : '') +
        ' · 한도 ' + won(s.limit) + '</div>' : '');
    if (o.cur.total < o.base.total) {
      body += '<div class="flow-note" style="color:var(--danger-ink)">※ 전체 인원이 최초 공제연도보다 줄었으므로, 다음 과세연도에도 같은 사유로 공제가 제한될 수 있습니다.</div>';
    }

    return '<details class="flow-item"' + (net !== 0 ? ' open' : '') + '><summary class="flow-head">' +
      '<span class="flow-no">' + o.no + '</span>' +
      '<span class="flow-t">' + esc(o.title) + '<small>' + esc(o.sub) + '</small></span>' +
      '<span class="flow-amt' + cls + '">' + amtTxt + '</span></summary>' +
      '<div class="flow-body">' + body + '</div></details>';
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
    var year = b.year || '';

    // 2026년(신법) 인원
    $('y26').value = (cur.youthEtc === null || cur.youthEtc === undefined) ? '' : Number(cur.youthEtc).toFixed(2);
    $('o26').value = (cur.nonYouth === null || cur.nonYouth === undefined) ? '' : Number(cur.nonYouth).toFixed(2);
    state.src.y26 = 'form10';
    // 2025년(직전) 인원 — 계산서가 이미 넣었으면 그대로 둔다
    if (state.src.y25 !== 'form9') {
      $('y25').value = (prev.youthEtc === null || prev.youthEtc === undefined) ? '' : Number(prev.youthEtc).toFixed(2);
      $('o25').value = (prev.nonYouth === null || prev.nonYouth === undefined) ? '' : Number(prev.nonYouth).toFixed(2);
      state.src.y25 = 'form10';
    }
    if (d.region && d.region.scaleKey && state.scaleFrom !== 'user') setScale(d.region.scaleKey, 'form10');

    var dTot = (cur.total || 0) - (prev.total || 0);
    var dY = (cur.youthEtc || 0) - (prev.youthEtc || 0);
    var badges = '<div class="badges">' +
      '<span class="badge key">' + esc(b.company || '법인명 미확인') + '</span>' +
      '<span class="badge">사업자 ' + esc(b.bizNo || '-') + '</span>' +
      '<span class="badge gold">' + (year ? esc(year) + '년 귀속' : '과세연도 미확인') + '</span>' +
      '<span class="badge">' + esc(scaleLabel(state.scale)) + '</span>' +
      '<span class="badge ' + (dTot < 0 ? 'no' : 'ok') + '">직전 대비 ' + (dTot > 0 ? '+' : '') + dTot.toFixed(2) + '명</span>' +
      '<span class="badge ' + (dY < 0 ? 'no' : 'ok') + '">청년등 ' + (dY > 0 ? '+' : '') + dY.toFixed(2) + '명</span>' +
      '</div>';

    var kv = '<div class="kv">' +
      '<div><span>2026년 상시근로자 (신법)</span><strong>' + f2(cur.total) + '</strong><em>청년등 ' + f2(cur.youthEtc) + ' / 청년등 외 ' + f2(cur.nonYouth) + '</em></div>' +
      '<div><span>직전 ' + (year ? Number(year) - 1 : '') + '년 상시근로자</span><strong>' + f2(prev.total) + '</strong><em>청년등 ' + f2(prev.youthEtc) + ' / 청년등 외 ' + f2(prev.nonYouth) + '</em></div>' +
      '</div>';

    var warn = '';
    if (year && Number(year) !== 2026) {
      warn = '<div class="warn-box">이 명세서는 ' + esc(year) + '년 귀속입니다. 이 계산기는 <b>2026년 귀속</b>용이라 연도가 다르면 결과를 참고용으로만 봐 주세요.</div>';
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
    function put(id, v) { $(id).value = (v === null || v === undefined) ? '' : Number(v).toFixed(2); }
    if (t.y2023) { put('y23', t.y2023.youth); put('o23', t.y2023.nonYouth); state.src.y23 = 'form9'; }
    if (t.y2024) { put('y24', t.y2024.youth); put('o24', t.y2024.nonYouth); state.src.y24 = 'form9'; }
    if (t.y2025) { put('y25', t.y2025.youth); put('o25', t.y2025.nonYouth); state.src.y25 = 'form9'; }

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
    var years = [2024, 2025, 2026];
    var sumY = { 2024: 0, 2025: 0, 2026: 0 };
    var sumO = { 2024: 0, 2025: 0, 2026: 0 };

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
    var val = function (n) { return n ? Number(n).toFixed(2) : '0'; };
    if (t.sumY[2024] || t.sumO[2024]) { $('y24').value = val(trunc2(t.sumY[2024])); $('o24').value = val(trunc2(t.sumO[2024])); }
    $('y25').value = val(trunc2(t.sumY[2025]));
    $('o25').value = val(trunc2(t.sumO[2025]));
    $('y26').value = val(trunc2(t.sumY[2026]));
    $('o26').value = val(trunc2(t.sumO[2026]));
    state.forced = false;
    calculate();
    $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast('명부 수치(2024·2025·2026)를 계산기에 반영했어요.');
  });

  $('exportCsvBtn').addEventListener('click', function () {
    var years = [2024, 2025, 2026];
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
    $('y23').value = '60'; $('o23').value = '30';
    $('y24').value = '63'; $('o24').value = '31';
    $('y25').value = '70'; $('o25').value = '32';
    $('y26').value = '68'; $('o26').value = '37';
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
  $('y26o').disabled = $('o26o').disabled = true;
  calculate();
})();
