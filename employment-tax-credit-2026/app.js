/* 2026 통합고용증대세액공제 계산기 — 화면 로직 (순수 클라이언트 사이드)
 * PDF는 pdf.js로 브라우저 안에서만 읽고, 어디로도 보내지 않는다.
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var won = function (n) { return Math.round(n).toLocaleString('ko-KR') + '원'; };
  var f2 = function (n) { return (n === null || n === undefined || isNaN(n)) ? '-' : Number(n).toFixed(2); };
  var trunc2 = function (n) { return Math.floor((n + 1e-9) * 100) / 100; };
  var esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };

  // 단가표 (단위: 만 원 / 1명·1년)
  var RATES = {
    sme_metro: { name: '중소·수도권', minInc: 0, y: [700, 1600, 1700], o: [400, 900, 1000] },
    sme_non: { name: '중소·수도권 밖', minInc: 0, y: [1000, 1900, 2000], o: [700, 1200, 1300] },
    mid: { name: '중견기업', minInc: 5, y: [500, 900, 900], o: [300, 500, 500] },
    large: { name: '대기업', minInc: 10, y: [300, 500, 0], o: [0, 0, 0] }
  };

  var scale = 'sme_metro';
  var targetYear = 2026;
  var forced = false;      // '직접 입력하기'로 빈 계산기를 연 상태
  var parsed = null;       // PDF 파싱 결과

  function scaleLabel(key) {
    return ({ sme_metro: '중소·수도권', sme_non: '중소·수도권 밖', mid: '중견기업', large: '대기업' })[key] || key;
  }

  // ─────────── 규모·연도 선택 ───────────
  document.querySelectorAll('#scaleGroup .seg-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('#scaleGroup .seg-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      scale = btn.getAttribute('data-scale');
      var m = RATES[scale].minInc;
      $('minRulePill').textContent = m > 0 ? '최소고용증가인원 ' + m + '명 초과 요건' : '최소증가인원 제한 없음';
      calculate();
    });
  });

  document.querySelectorAll('#yearGroup .seg-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('#yearGroup .seg-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      targetYear = Number(btn.getAttribute('data-year'));
      updateYearColumns();
      calculate();
    });
  });

  function updateYearColumns() {
    var yy = function (y) { return String(y).slice(-2); };
    $('thCur').textContent = yy(targetYear) + '년(당해)';
    $('thP1').textContent = yy(targetYear - 1) + '년(직전)';
    var hasP2 = (targetYear - 2) >= 2025;
    var hasP3 = (targetYear - 3) >= 2025;
    $('thP2').textContent = yy(targetYear - 2) + '년' + (hasP2 ? '(전전)' : '(제외)');
    $('thP3').textContent = yy(targetYear - 3) + '년' + (hasP3 ? '(전전전)' : '(제외)');
    $('y_p2').disabled = $('o_p2').disabled = !hasP2;
    $('y_p3').disabled = $('o_p3').disabled = !hasP3;
    $('amountLbl').textContent = targetYear + '년 귀속 예상 세액공제액';
  }

  ['y_cur', 'y_p1', 'y_p2', 'y_p3', 'o_cur', 'o_p1', 'o_p2', 'o_p3'].forEach(function (id) {
    $(id).addEventListener('input', function () { forced = false; calculate(); });
  });

  function readVal(id) {
    var v = $(id).value.trim();
    if (v === '') return null;
    var n = Number(v);
    if (!isFinite(n) || n < 0) return 0;
    return n;
  }

  function clearInputs() {
    ['y_cur', 'y_p1', 'y_p2', 'y_p3', 'o_cur', 'o_p1', 'o_p2', 'o_p3'].forEach(function (id) { $(id).value = ''; });
  }

  // ─────────── 계산 ───────────
  function calculate() {
    var v = {};
    ['y_cur', 'y_p1', 'y_p2', 'y_p3', 'o_cur', 'o_p1', 'o_p2', 'o_p3'].forEach(function (id) { v[id] = readVal(id); });
    var any = Object.keys(v).some(function (k) { return v[k] !== null; });
    var show = any || forced;

    $('idleState').hidden = show;
    $('calcResult').hidden = !show;
    if (!show) return;

    var yc = v.y_cur || 0, yp1 = v.y_p1 || 0, yp2 = v.y_p2 || 0, yp3 = v.y_p3 || 0;
    var oc = v.o_cur || 0, op1 = v.o_p1 || 0, op2 = v.o_p2 || 0, op3 = v.o_p3 || 0;
    var tc = yc + oc, tp1 = yp1 + op1, tp2 = yp2 + op2, tp3 = yp3 + op3;
    var hasP2 = (targetYear - 2) >= 2025;
    var hasP3 = (targetYear - 3) >= 2025;

    $('t_cur').textContent = any ? f2(tc) : '-';
    $('t_p1').textContent = any ? f2(tp1) : '-';
    $('t_p2').textContent = (any && hasP2) ? f2(tp2) : '-';
    $('t_p3').textContent = (any && hasP3) ? f2(tp3) : '-';

    var r = RATES[scale];
    $('rateNote').textContent = '적용 단가(' + r.name + ', 1명·1년 기준): 1년차 청년등 ' + r.y[0].toLocaleString('ko-KR') + '만·일반 ' +
      r.o[0].toLocaleString('ko-KR') + '만원 → 2년차 ' + r.y[1].toLocaleString('ko-KR') + '·' + r.o[1].toLocaleString('ko-KR') +
      '만원 → 3년차 ' + r.y[2].toLocaleString('ko-KR') + '·' + r.o[2].toLocaleString('ko-KR') + '만원';

    if (!any) {
      $('finalCredit').textContent = '—';
      $('grossCredit').textContent = '—';
      $('netCredit').textContent = '—';
      $('statusNotice').innerHTML = '<div class="warn-box">상시근로자 수를 입력하면 바로 계산됩니다. 명세서의 ②·⑨·⑩ 값을 넣어 보세요.</div>';
      $('detailBody').innerHTML = '';
      return;
    }

    // A: 당해 vs 직전
    var aTot = Math.max(0, tc - tp1);
    var aY = Math.min(aTot, Math.max(0, yc - yp1));
    var aO = Math.min(Math.max(0, aTot - aY), Math.max(0, oc - op1));

    // B: Min(당해, 직전) vs 전전
    var bTot = 0, bY = 0, bO = 0;
    if (hasP2) {
      bTot = Math.max(0, Math.min(tc, tp1) - tp2);
      bY = Math.min(bTot, Math.max(0, Math.min(yc, yp1) - yp2));
      bO = Math.min(Math.max(0, bTot - bY), Math.max(0, Math.min(oc, op1) - op2));
    }

    // C: Min(당해, 직전, 전전) vs 전전전
    var cTot = 0, cY = 0, cO = 0;
    if (hasP3) {
      cTot = Math.max(0, Math.min(tc, tp1, tp2) - tp3);
      cY = Math.min(cTot, Math.max(0, Math.min(yc, yp1, yp2) - yp3));
      cO = Math.min(Math.max(0, cTot - cY), Math.max(0, Math.min(oc, op1, op2) - op3));
    }

    var grossA = (aY * r.y[0] + aO * r.o[0]) * 10000;
    var grossB = (bY * r.y[1] + bO * r.o[1]) * 10000;
    var grossC = (cY * r.y[2] + cO * r.o[2]) * 10000;
    var grossTotal = grossA + grossB + grossC;

    // 최소고용증가인원 요건 및 차감
    var deduct = 0;
    var eligible = true;
    var maxTotInc = Math.max(aTot, bTot, cTot);
    if (r.minInc > 0) {
      if (aTot <= r.minInc) {
        eligible = false;
      } else {
        var dedAo = Math.min(r.minInc, aO);
        var dedAy = Math.max(0, r.minInc - dedAo);
        deduct += (dedAo * r.o[0] + dedAy * r.y[0]) * 10000;
        if (hasP2 && bTot > 0) {
          var dedBo = Math.min(r.minInc, bO);
          var dedBy = Math.max(0, r.minInc - dedBo);
          deduct += (dedBo * r.o[1] + dedBy * r.y[1]) * 10000;
        }
        if (hasP3 && cTot > 0 && r.y[2] > 0) {
          var dedCo = Math.min(r.minInc, cO);
          var dedCy = Math.max(0, r.minInc - dedCo);
          deduct += (dedCo * r.o[2] + dedCy * r.y[2]) * 10000;
        }
      }
    }

    var finalAmt = eligible ? Math.max(0, grossTotal - deduct) : 0;
    var netAmt = finalAmt * 0.8;

    $('finalCredit').textContent = won(finalAmt);
    $('grossCredit').textContent = won(grossTotal);
    $('netCredit').textContent = won(netAmt);

    var rows = [
      '<tr><td><strong>A</strong> <span style="color:var(--muted);font-size:11px">1년차·직전 대비</span></td><td class="mono">' + aY.toFixed(2) + '</td><td class="mono">' + aO.toFixed(2) + '</td><td class="mono">' + won(grossA) + '</td></tr>',
      '<tr><td><strong>B</strong> <span style="color:var(--muted);font-size:11px">2년차·전전 대비</span></td><td class="mono">' + (hasP2 ? bY.toFixed(2) : '-') + '</td><td class="mono">' + (hasP2 ? bO.toFixed(2) : '-') + '</td><td class="mono">' + (hasP2 ? won(grossB) : '-') + '</td></tr>',
      '<tr><td><strong>C</strong> <span style="color:var(--muted);font-size:11px">3년차·전전전 대비</span></td><td class="mono">' + (hasP3 ? cY.toFixed(2) : '-') + '</td><td class="mono">' + (hasP3 ? cO.toFixed(2) : '-') + '</td><td class="mono">' + (hasP3 ? won(grossC) : '-') + '</td></tr>'
    ];
    if (r.minInc > 0) {
      rows.push('<tr><td colspan="3"><strong>최소고용증가인원(' + r.minInc + '명) 차감</strong></td><td class="mono neg">-' + won(eligible ? deduct : grossTotal) + '</td></tr>');
    }
    rows.push('<tr><td colspan="3"><strong>합계</strong></td><td class="mono"><strong>' + won(finalAmt) + '</strong></td></tr>');
    $('detailBody').innerHTML = rows.join('');

    if (r.minInc > 0 && !eligible) {
      $('statusNotice').innerHTML = '<div class="warn-box">⚠️ ' + esc(r.name) + '은(는) 직전 연도 대비 상시근로자 증가분이 <strong>' + r.minInc + '명을 초과</strong>해야 공제됩니다. (현재 +' + aTot.toFixed(2) + '명)</div>';
    } else if (maxTotInc <= 0) {
      $('statusNotice').innerHTML = '<div class="warn-box">⚠️ 비교 과세연도 대비 상시근로자 수가 증가하지 않아 공제액이 <strong>0원</strong>입니다.</div>';
    } else {
      $('statusNotice').innerHTML = '<div class="ok-box">✅ 공제 요건 충족 — 상시근로자 증가분 <strong>+' + aTot.toFixed(2) + '명</strong> 기준으로 산출했습니다.</div>';
    }
  }

  // ─────────── PDF 자동 불러오기 ───────────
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

  function setProg(pct, text) {
    $('pdfBar').style.width = Math.max(0, Math.min(100, pct)) + '%';
    if (text) $('pdfProgT').textContent = text;
  }
  function showProgress(on) { $('pdfProgress').hidden = !on; }

  function pdfError(msg) {
    showProgress(false);
    $('pdfResult').hidden = false;
    $('pdfResult').innerHTML = '<div class="danger-box"><h4>⚠️ 불러오지 못했어요</h4><div>' + esc(msg) + '</div>' +
      '<p style="margin-top:8px;font-size:11.5px">명세서 1페이지에 「통합고용세액공제 상시근로자 명세서」 표가 있는지 확인해 주세요. 표가 없는 PDF는 읽을 수 없습니다.</p></div>';
  }

  function friendlyError(err) {
    var n = (err && err.name) || '';
    if (n === 'PasswordException') return '암호가 걸린 PDF예요. 암호를 푼 파일로 다시 올려주세요.';
    if (n === 'InvalidPDFException') return 'PDF 파일이 손상되었거나 열 수 없는 형식이에요.';
    return (err && err.message) ? err.message : 'PDF를 처리하지 못했어요.';
  }

  var drop = $('pdfDrop');
  var fileInput = $('pdfFile');

  drop.addEventListener('click', function () { fileInput.click(); });
  drop.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
  });
  drop.addEventListener('drop', function (e) {
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) handleFile(f);
  });
  fileInput.addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (f) handleFile(f);
    e.target.value = '';
  });

  async function handleFile(file) {
    var name = file.name || '명세서.pdf';
    if (!/\.pdf$/i.test(name) && file.type !== 'application/pdf') {
      return pdfError('PDF 파일만 올릴 수 있어요.');
    }
    if (file.size > 30 * 1024 * 1024) {
      return pdfError('PDF가 너무 커요. 30MB 이하 파일로 올려주세요.');
    }
    $('pdfResult').hidden = true;
    $('pdfResult').innerHTML = '';
    showProgress(true);
    setProg(4, '파일 확인 중… (' + (file.size / 1024 / 1024).toFixed(1) + 'MB)');

    try {
      var buf = new Uint8Array(await file.arrayBuffer());
      setProg(12, 'PDF 여는 중…');
      var pdfjs = await loadPdfjs();
      var doc;
      try {
        doc = await pdfjs.getDocument({
          data: buf,
          cMapUrl: './cmaps/',
          cMapPacked: true,
          isEvalSupported: false
        }).promise;
      } catch (e) {
        throw new Error(friendlyError(e));
      }

      setProg(20, '명세서 읽는 중… (' + doc.numPages + '쪽)');
      var result = await window.EmploymentPdfParser.parsePdfData(doc, function (p, n) {
        setProg(20 + (p / n) * 72, '명세서 읽는 중… ' + p + '/' + n + '쪽');
      });
      try { doc.destroy(); } catch (e2) {}

      if (!(result.employees.cur.length || result.employees.prev.length)) {
        throw new Error('명세서의 상시근로자 표를 찾지 못했어요. 별지 제10호의10서식 「통합고용세액공제 상시근로자 명세서」 PDF인지 확인해 주세요.');
      }

      setProg(96, '계산에 반영하는 중…');
      parsed = result;
      applyParsed(result, name);
      setProg(100, '완료');
      setTimeout(function () { showProgress(false); }, 450);
    } catch (err) {
      pdfError(friendlyError(err));
    }
  }

  function applyParsed(d, fileName) {
    var b = d.basic || {};
    var cur = (d.summary || {}).cur || {};
    var prev = (d.summary || {}).prev || {};
    var dTot = (cur.total || 0) - (prev.total || 0);
    var dY = (cur.youthEtc || 0) - (prev.youthEtc || 0);
    var year = b.year || '';
    var agg = d.aggregate || {};
    var aggCur = agg.cur || {}, aggPrev = agg.prev || {};

    var badges = [
      '<span class="badge key">' + esc(b.company || '법인명 미확인') + '</span>',
      '<span class="badge">사업자 ' + esc(b.bizNo || '-') + '</span>',
      '<span class="badge gold">' + (year ? esc(year) + '년 귀속' : '과세연도 미확인') + '</span>',
      '<span class="badge">' + esc(b.corpType || '-') + ' · ' + esc(scaleLabel((d.region || {}).scaleKey)) + '</span>',
      '<span class="badge ' + (dTot < 0 ? 'no' : 'ok') + '">직전 대비 ' + (dTot > 0 ? '+' : '') + dTot.toFixed(2) + '명</span>',
      '<span class="badge ' + (dY < 0 ? 'no' : 'ok') + '">청년등 ' + (dY > 0 ? '+' : '') + dY.toFixed(2) + '명</span>'
    ].join('');

    var kv =
      '<div class="kv">' +
        '<div><span>해당 ' + esc(year) + ' 상시근로자</span><strong>' + f2(cur.total) + '</strong><em>청년등 ' + f2(cur.youthEtc) + ' / 청년등 외 ' + f2(cur.nonYouth) + '</em></div>' +
        '<div><span>직전 ' + (year ? Number(year) - 1 : '') + ' 상시근로자</span><strong>' + f2(prev.total) + '</strong><em>청년등 ' + f2(prev.youthEtc) + ' / 청년등 외 ' + f2(prev.nonYouth) + '</em></div>' +
      '</div>';

    var alert;
    if (dTot < 0 || dY < 0) {
      alert =
        '<div class="danger-box">' +
          '<h4>🚨 사후관리 추징 검토 필요 — 공제액 0원</h4>' +
          '<div>직전 과세연도보다 인원이 줄었습니다. ' + esc(year) + '년 귀속에는 증가분이 없어 <strong>공제액이 0원</strong>입니다.</div>' +
          '<ul>' +
            '<li>상시근로자 ' + f2(prev.total) + ' → ' + f2(cur.total) + '명 (<strong>' + (dTot > 0 ? '+' : '') + dTot.toFixed(2) + '명</strong>)</li>' +
            '<li>청년등 ' + f2(prev.youthEtc) + ' → ' + f2(cur.youthEtc) + '명 (<strong>' + (dY > 0 ? '+' : '') + dY.toFixed(2) + '명</strong>)</li>' +
            '<li>2026년 이후 증가분은 추징이 폐지되었지만 <strong>2024·2025년 증가분에 대한 추징규정은 그대로</strong> 적용됩니다. 감소 인원이 어느 연도 증가분인지 확인해 추징 대상 여부를 세무 검토하세요.</li>' +
          '</ul>' +
        '</div>';
    } else if (dTot === 0) {
      alert = '<div class="warn-box">⚠️ 직전 과세연도와 상시근로자 수가 같아 증가분이 없습니다. 공제액 0원.</div>';
    } else {
      alert = '<div class="ok-box">✅ 직전 대비 ' + (dTot > 0 ? '+' : '') + dTot.toFixed(2) + '명 증가 — 계산기에 반영했어요.</div>';
    }

    var diffCell = function (rowSum, tableVal) {
      if (rowSum === null || rowSum === undefined || tableVal === null || tableVal === undefined) return '';
      var diff = Math.abs(rowSum - tableVal);
      return diff <= 0.02 ? ' <span class="tag">일치</span>' : ' <span class="tag">Δ' + diff.toFixed(2) + ' · 표값 사용</span>';
    };
    var verify =
      '<div class="verify">명세에서 읽은 직원 <b>' + (aggCur.count || 0) + '명</b>(해당 ' + esc(year) + ') / <b>' + (aggPrev.count || 0) + '명</b>(직전) · ' +
      '계산한 수 행 합계 ' + f2(aggCur.total) + ' vs 표 기재 ② ' + f2(cur.total) + diffCell(aggCur.total, cur.total) + ' · ' +
      '청년등 행 합계 ' + f2(aggCur.youthEtc) + ' vs 표 기재 ⑨ ' + f2(cur.youthEtc) + diffCell(aggCur.youthEtc, cur.youthEtc) +
      '<br>※ 표의 ②⑨ 값은 행별 미절사 계산값을 합산해 반올림한 값이라, 행별 표시값(절사) 합계와 0.5명 이내로 차이날 수 있습니다. 공제 계산은 <b>표에 적힌 값</b>을 사용했습니다.</div>';

    $('pdfResult').hidden = false;
    $('pdfResult').innerHTML =
      '<div class="file-ok" style="display:flex;align-items:center;gap:6px;font-size:11.8px;color:var(--ok-ink);font-weight:700;margin-top:2px">✅ ' +
      esc(fileName) + ' · ' + (d.pageCount || '') + '쪽 읽음</div>' +
      '<div class="badges">' + badges + '</div>' + kv + alert + verify +
      '<div class="actions">' +
        '<button class="btn primary small" id="goResultBtn" type="button">계산 결과 보기 ↓</button>' +
        '<button class="btn small" id="goSheetBtn" type="button">명세서 상세 보기</button>' +
        '<button class="btn small" id="reapplyBtn" type="button">↺ 다시 반영</button>' +
      '</div>';

    $('goResultBtn').addEventListener('click', function () {
      $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('goSheetBtn').addEventListener('click', function () {
      $('sheetCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('reapplyBtn').addEventListener('click', function () { fillCalculator(d); });

    fillCalculator(d);
    renderSheet(d);
  }

  function fillCalculator(d) {
    var b = d.basic || {};
    var cur = (d.summary || {}).cur || {};
    var prev = (d.summary || {}).prev || {};
    var region = d.region || {};

    var sbtn = document.querySelector('#scaleGroup .seg-btn[data-scale="' + (region.scaleKey || 'sme_metro') + '"]');
    if (sbtn) sbtn.click();

    var ybtn = document.querySelector('#yearGroup .seg-btn[data-year="' + b.year + '"]');
    if (ybtn) ybtn.click();

    var setVal = function (id, val) {
      $(id).value = (val === null || val === undefined || isNaN(val)) ? '' : Number(val).toFixed(2);
    };
    setVal('y_cur', cur.youthEtc);
    setVal('o_cur', cur.nonYouth);
    setVal('y_p1', prev.youthEtc);
    setVal('o_p1', prev.nonYouth);
    setVal('y_p2', null);
    setVal('o_p2', null);
    setVal('y_p3', null);
    setVal('o_p3', null);

    if (b.year && b.year !== 2026 && b.year !== 2027 && b.year !== 2028) {
      forced = false;
      calculate();
      $('statusNotice').insertAdjacentHTML('afterbegin',
        '<div class="warn-box">이 명세서는 ' + esc(b.year) + '년 귀속입니다. 이 계산기는 2026~2028년 귀속 단가표를 쓰므로, 연도가 다르면 결과를 참고용으로만 봐 주세요.</div>');
      return;
    }
    forced = false;
    calculate();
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
          var tags = (e.yt ? '<span class="tag">청년등</span>' : '') + (e.fl ? '<span class="tag">' + esc(e.fl) + '</span>' : '') + (e.dc === 'N' ? '<span class="tag">외국인</span>' : '');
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
        var card = inp.closest('.sec-head').nextElementSibling.nextElementSibling;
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

  // ─────────── 직원 명부 계산기 ───────────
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
    var years = [2025, 2026, 2027, 2028];
    var sumY = { 2025: 0, 2026: 0, 2027: 0, 2028: 0 };
    var sumO = { 2025: 0, 2026: 0, 2027: 0, 2028: 0 };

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
    $('y_cur').value = val(trunc2(t.sumY[targetYear] || 0));
    $('o_cur').value = val(trunc2(t.sumO[targetYear] || 0));
    $('y_p1').value = val(trunc2(t.sumY[targetYear - 1] || 0));
    $('o_p1').value = val(trunc2(t.sumO[targetYear - 1] || 0));
    if (targetYear - 2 >= 2025) {
      $('y_p2').value = val(trunc2(t.sumY[targetYear - 2] || 0));
      $('o_p2').value = val(trunc2(t.sumO[targetYear - 2] || 0));
    }
    if (targetYear - 3 >= 2025) {
      $('y_p3').value = val(trunc2(t.sumY[targetYear - 3] || 0));
      $('o_p3').value = val(trunc2(t.sumO[targetYear - 3] || 0));
    }
    forced = false;
    calculate();
    $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast('명부 수치를 계산기에 반영했어요.');
  });

  $('exportCsvBtn').addEventListener('click', function () {
    var header = '성명,유형,가중치,입사일,퇴사일,2025년,2026년,2027년,2028년\n';
    var body = roster.map(function (emp) {
      var vals = [2025, 2026, 2027, 2028].map(function (yr) {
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
    targetYear = 2026;
    document.querySelectorAll('#yearGroup .seg-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-year') === '2026'); });
    scale = 'sme_metro';
    document.querySelectorAll('#scaleGroup .seg-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-scale') === 'sme_metro'); });
    $('minRulePill').textContent = '최소증가인원 제한 없음';
    $('y_cur').value = '5'; $('o_cur').value = '6';
    $('y_p1').value = '3'; $('o_p1').value = '5';
    updateYearColumns();
    forced = false;
    calculate();
    toast('예시 숫자로 계산했어요. 내 숫자로 바꿔 보세요.');
  });

  $('manualStartBtn').addEventListener('click', function () {
    forced = true;
    calculate();
    $('manualFold').open = true;
    $('y_cur').focus();
  });

  $('resetCalcBtn').addEventListener('click', function () {
    clearInputs();
    forced = false;
    calculate();
  });

  $('shareBtn').addEventListener('click', async function (e) {
    e.preventDefault();
    var url = 'https://kimgutae1214.github.io/tax-save-ai-2026/employment-tax-credit-2026/';
    var data = { title: '2026 통합고용증대세액공제 계산기', text: '명세서 PDF만 올리면 3초 자동 계산', url: url };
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
  updateYearColumns();
  calculate();
})();
