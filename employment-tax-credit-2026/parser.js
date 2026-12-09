/* 통합고용세액공제 상시근로자 명세서(별지 제10호의10서식) PDF 파서 — 순수 자바스크립트
 * pdf.js getTextContent()의 (문자열, x, y, 폭) 좌표를 읽어 표의 열 경계에 배분한다.
 * pdf_parse.py(pymupdf)와 같은 열 경계·집계 로직을 쓴다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EmploymentPdfParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 명세 표의 열 경계(좌표, PDF 포인트)
  var EMP_COLS = [
    [52, 93], [93, 143], [143, 164], [164, 258], [258, 307], [307, 329],
    [329, 351], [351, 394], [394, 444], [444, 471], [471, 498], [498, 526],
    [526, 553], [553, 580], [580, 608], [608, 651], [651, 673], [673, 695],
    [695, 717], [717, 739], [739, 761], [761, 783]
  ];
  var SUMMARY_COLS = [
    [98.8, 186.4], [186.4, 273.9], [273.9, 350.5], [350.5, 421.7],
    [421.7, 492.8], [492.8, 564.0], [564.0, 635.1], [635.1, 717.2], [717.2, 782.8]
  ];

  function num(s) {
    if (s === undefined || s === null) return null;
    var v = String(s).replace(/,/g, '').trim();
    if (!v) return null;
    var f = parseFloat(v);
    return isNaN(f) ? null : f;
  }
  function round2(x) { return Math.round((x + 1e-9) * 100) / 100; }
  function close(a, b, tol) {
    if (a === null || a === undefined || b === null || b === undefined) return null;
    return Math.abs(a - b) <= (tol === undefined ? 0.02 : tol);
  }
  function colIndex(cx, cols) {
    for (var i = 0; i < cols.length; i++) if (cx >= cols[i][0] && cx < cols[i][1]) return i;
    return null;
  }

  // 페이지의 텍스트 아이템을 y(위에서부터) 기준 줄로 묶는다.
  function pageLines(items, tol) {
    tol = tol || 2.8;
    var list = items.slice().sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var lines = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i], found = null;
      for (var j = lines.length - 1; j >= 0; j--) {
        if (Math.abs(lines[j].y - it.y) <= tol) { found = lines[j]; break; }
      }
      if (!found) { found = { y: it.y, items: [] }; lines.push(found); }
      found.items.push(it);
    }
    lines.forEach(function (l) { l.items.sort(function (a, b) { return a.x - b.x; }); });
    lines.sort(function (a, b) { return a.y - b.y; });
    return lines;
  }

  // 한 줄의 텍스트(글자 사이 간격이 벌어지면 공백 삽입)
  function lineText(line) {
    var s = '', prev = null;
    line.items.forEach(function (it) {
      if (prev !== null && it.x - prev > 1.8) s += ' ';
      s += it.s;
      prev = it.x + (it.w || 0);
    });
    return s.replace(/\s+/g, ' ').trim();
  }

  // 한 줄을 열 경계에 배분해 {열번호: 문자열}
  function lineCells(line, cols) {
    var buckets = {};
    line.items.forEach(function (it) {
      var s = it.s;
      if (!s) return;
      var n = s.length, w = it.w || 0, cw = n ? w / n : 0;
      for (var i = 0; i < n; i++) {
        var x0 = it.x + i * cw, x1 = x0 + cw;
        var idx = colIndex((x0 + x1) / 2, cols);
        if (idx === null) continue;
        (buckets[idx] = buckets[idx] || []).push({ ch: s.charAt(i), x0: x0, x1: x1 });
      }
    });
    var cells = {};
    Object.keys(buckets).forEach(function (k) {
      var arr = buckets[k].sort(function (a, b) { return a.x0 - b.x0; });
      var out = '', prev = null;
      arr.forEach(function (c) {
        if (prev !== null && c.x0 - prev > 1.8) out += ' ';
        out += c.ch;
        prev = c.x1;
      });
      cells[k] = out.replace(/\s+/g, ' ').trim();
    });
    return cells;
  }

  function scaleX(width) {
    var sx = (Number(width) || 842) / 842.0;
    if (sx < 0.5 || sx > 2.0) return 1.0;
    return sx;
  }

  // pdf.js 문서 객체 → 1페이지 정보·요약표, 명세 행
  async function parsePdfData(pdfDoc, onProgress) {
    var pages = [];
    for (var p = 1; p <= pdfDoc.numPages; p++) {
      var page = await pdfDoc.getPage(p);
      var vp = page.getViewport({ scale: 1 });
      var tc = await page.getTextContent();
      var items = [];
      for (var i = 0; i < tc.items.length; i++) {
        var it = tc.items[i];
        if (!it || it.str === undefined || it.str === '') continue;
        if (it.type && it.type !== 'text') continue;
        var tr = it.transform || [1, 0, 0, 1, 0, 0];
        items.push({
          s: it.str,
          x: tr[4],
          y: vp.height - tr[5],
          w: it.width || 0,
          h: it.height || Math.abs(tr[3]) || 10
        });
      }
      pages.push({ index: p, width: vp.width, height: vp.height, items: items });
      if (onProgress) onProgress(p, pdfDoc.numPages);
    }

    var p1 = pages[0];
    var p1Lines = pageLines(p1.items);
    var p1Text = p1Lines.map(lineText).join('\n');
    var flat = p1Text.replace(/\s+/g, '');

    // --- 기본 정보 ---
    var period = null, year = null;
    var pm = /(\d{4})\.(\d{2})\.(\d{2})\s*[~\-]\s*(\d{4})\.(\d{2})\.(\d{2})/.exec(p1Text);
    if (pm) {
      year = parseInt(pm[1], 10);
      period = pm[1] + '.' + pm[2] + '.' + pm[3] + ' ~ ' + pm[4] + '.' + pm[5] + '.' + pm[6];
    }
    if (year === null) {
      var ym = /(\d{4})년/.exec(flat);
      if (ym) year = parseInt(ym[1], 10);
    }
    var corp = null;
    var cm = /법인종류별구분\s*(중소|중견|대기업)/.exec(p1Text);
    if (cm) corp = cm[1];
    if (!corp) {
      var cm2 = /법인종류별구분(중소|중견|대기업)/.exec(flat);
      if (cm2) corp = cm2[1];
    }
    var bizno = null;
    var bm = /(\d{3}-\d{2}-\d{5})/.exec(p1Text);
    if (bm) bizno = bm[1];

    var company = null;
    var compLine = null;
    for (var li = 0; li < p1Lines.length; li++) {
      if (lineText(p1Lines[li]).indexOf('상호또는법인명') >= 0) { compLine = lineText(p1Lines[li]); break; }
    }
    if (compLine) {
      var m2 = /상호또는법인명\s*(.*?)\s*사업자등록번호/.exec(compLine);
      if (m2) company = m2[1].trim();
      if (!company) {
        var m3 = /상호또는법인명\s*(.+)$/.exec(compLine);
        if (m3) company = m3[1].replace(/사업자등록번호.*$/, '').trim();
      }
    }
    if (!company) {
      var k = flat.indexOf('상호또는법인명');
      if (k >= 0) {
        company = flat.slice(k + '상호또는법인명'.length);
        var cut = company.indexOf('사업자등록번호');
        if (cut >= 0) company = company.slice(0, cut);
        company = company.slice(0, 60).replace(/(사업자등록번호|법인명|상호)$/, '').trim();
      }
    }

    // --- 요약표: 1. 상시근로자 수 계산 ---
    var sx1 = scaleX(p1.width);
    var scols = SUMMARY_COLS.map(function (c) { return [c[0] * sx1, c[1] * sx1]; });
    var summary = {};
    p1Lines.forEach(function (line) {
      var t = lineText(line).replace(/\s+/g, '');
      var key = null;
      if (t.indexOf('해당과세연도') === 0) key = 'cur';
      else if (t.indexOf('직전과세연도') === 0) key = 'prev';
      if (!key) return;
      if (summary[key]) return;
      var cells = lineCells(line, scols);
      summary[key] = {
        months: num(cells[0]),
        total: num(cells[1]),
        youth: num(cells[2]) || 0,
        disabled: num(cells[3]) || 0,
        elderly: num(cells[4]) || 0,
        careerBreak: num(cells[5]) || 0,
        northKorean: num(cells[6]) || 0,
        youthEtc: num(cells[7]) || 0,
        nonYouth: num(cells[8]) || 0
      };
    });

    // --- 상시근로자별 명세 (2~8p 해당 / 10~16p 직전) ---
    var employees = { cur: [], prev: [] };
    for (var pi = 0; pi < pages.length; pi++) {
      var pg = pages[pi];
      var pgFlat = pg.items.map(function (x) { return x.s; }).join('').replace(/\s+/g, '');
      var sec = null;
      if (pgFlat.indexOf('직전과세연도상시근로자별명세') >= 0) sec = 'prev';
      else if (pgFlat.indexOf('해당과세연도상시근로자별명세') >= 0) sec = 'cur';
      if (!sec) continue;
      var sx = scaleX(pg.width);
      var cols = EMP_COLS.map(function (c) { return [c[0] * sx, c[1] * sx]; });
      var plines = pageLines(pg.items);
      for (var lj = 0; lj < plines.length; lj++) {
        var cells = lineCells(plines[lj], cols);
        var bd = cells[0] || '';
        if (!/^\d{8}$/.test(bd)) continue;
        var nm = cells[1] || '';
        if (!nm) continue;
        var periodTxt = (cells[8] || '').replace(/\s+/g, '');
        var prm = /^(\d{2})[~\-](\d{2})/.exec(periodTxt);
        var ptxt = cells[4] || '';
        var pt = null;
        if (ptxt.indexOf('0.75') >= 0) pt = '0.75';
        else if (ptxt.indexOf('0.5') >= 0) pt = '0.5';
        var flags = [];
        [[16, '장애인'], [17, '고령자'], [18, '경력단절'], [19, '북한이탈'], [20, '정규직전환'], [21, '육아휴직복귀']].forEach(function (kv) {
          if ((cells[kv[0]] || '') === 'Y') flags.push(kv[1]);
        });
        var emp = {
          nm: nm,
          bd: bd,
          sw: cells[2] || '',
          ex: cells[3] || '',
          pt: pt,
          dc: cells[5] || '',
          mt: cells[6] || '',
          cd: cells[7] || '',
          pr: prm ? (prm[1] + '~' + prm[2]) : '',
          mo: (cells[9] !== undefined && cells[9] !== '' && cells[9] !== '-') ? num(cells[9]) : null,
          vl: num(cells[10]),
          ym: num(cells[11]),
          yv: num(cells[12]),
          y1: cells[13] || '',
          y2: cells[14] || '',
          fl: flags.join(',')
        };
        emp.isYouth = !!(emp.yv > 0 || emp.y1 === 'Y' || emp.y2 === 'Y');
        employees[sec].push(emp);
      }
    }

    function agg(list) {
      var total = 0, youth = 0;
      list.forEach(function (e) { total += (e.vl || 0); youth += (e.yv || 0); });
      return { count: list.length, total: round2(total), youthEtc: round2(youth) };
    }
    var aCur = agg(employees.cur), aPrev = agg(employees.prev);

    var metroY = 0, metroN = 0;
    employees.cur.concat(employees.prev).forEach(function (e) {
      if (e.mt === 'Y') metroY++;
      else if (e.mt === 'N') metroN++;
    });
    var scale;
    if (corp === '중소') scale = metroY > metroN ? 'sme_metro' : 'sme_non';
    else if (corp === '중견') scale = 'mid';
    else if (corp === '대기업') scale = 'large';
    else scale = metroY > metroN ? 'sme_metro' : 'sme_non';

    var curS = summary.cur || {}, prevS = summary.prev || {};
    var checks = {
      cur_total_from_rows: aCur.total,
      cur_total_from_table: curS.total,
      cur_youthEtc_from_rows: aCur.youthEtc,
      cur_youthEtc_from_table: curS.youthEtc,
      prev_total_from_rows: aPrev.total,
      prev_total_from_table: prevS.total,
      prev_youthEtc_from_rows: aPrev.youthEtc,
      prev_youthEtc_from_table: prevS.youthEtc
    };
    checks.cur_total_match = close(checks.cur_total_from_rows, checks.cur_total_from_table);
    checks.prev_total_match = close(checks.prev_total_from_rows, checks.prev_total_from_table);
    checks.cur_youthEtc_match = close(checks.cur_youthEtc_from_rows, checks.cur_youthEtc_from_table);
    checks.prev_youthEtc_match = close(checks.prev_youthEtc_from_rows, checks.prev_youthEtc_from_table);

    return {
      ok: true,
      basic: { year: year, period: period, corpType: corp, company: company, bizNo: bizno },
      summary: { cur: curS, prev: prevS },
      region: {
        scaleKey: scale,
        metroY: metroY,
        metroN: metroN,
        metroRatio: (metroY + metroN) ? Math.round((metroY / (metroY + metroN)) * 1000) / 1000 : null
      },
      aggregate: { cur: aCur, prev: aPrev },
      checks: checks,
      employees: employees,
      pageCount: pdfDoc.numPages
    };
  }

  return { parsePdfData: parsePdfData };
});
