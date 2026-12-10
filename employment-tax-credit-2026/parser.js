/* 통합고용세액공제 PDF 파서 — 순수 자바스크립트
 * ① 별지 제10호의10서식 「통합고용세액공제 상시근로자 명세서」
 * ② 별지 제10호의9서식 「통합고용세액공제 공제세액계산서」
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

  // 사업자등록번호: 하이픈이 빠진 10자리 숫자 표기에도 대응
  function fmtBizNo(digits) {
    return digits.slice(0, 3) + '-' + digits.slice(3, 5) + '-' + digits.slice(5);
  }
  function bizNoFromFlat(text) {
    if (!text) return null;
    var flat = String(text).replace(/[\s\u00A0]/g, '');
    var m = /사업자등록번호[\s:：]*(\d{3}[-]?\d{2}[-]?\d{5})/.exec(flat);
    if (m) {
      var d = m[1].replace(/[^0-9]/g, '');
      if (d.length === 10) return fmtBizNo(d);
    }
    return null;
  }
  // 라벨 다음에 딸려 온 군더더기를 떼어 낸 상호
  function cleanCompany(v) {
    if (v === undefined || v === null) return null;
    var s = String(v).replace(/[\u00A0]/g, ' ').trim();
    s = s.replace(/^(①|②|상호또는법인명)[\s:：]*/, '');
    s = s.replace(/[\s]*(②|사업자등록번호).*$/, '').trim();
    s = s.replace(/^[-·:：\s]+|[-·:：\s]+$/g, '').trim();
    if (!s || s.length > 80) return null;
    return s;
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

  // pdf.js 문서 객체 → 페이지별 텍스트 아이템
  async function readPages(pdfDoc, onProgress) {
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
    return pages;
  }

  // pdf.js 문서 객체 → 1페이지 정보·요약표, 명세 행
  async function parsePdfData(pdfDoc, onProgress) {
    var pages = await readPages(pdfDoc, onProgress);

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
    if (!bizno) bizno = bizNoFromFlat(flat);

    var company = null;
    var compIdx = -1;
    for (var li = 0; li < p1Lines.length; li++) {
      if (lineText(p1Lines[li]).indexOf('상호또는법인명') >= 0) { compIdx = li; break; }
    }
    if (compIdx >= 0) {
      var compLine = lineText(p1Lines[compIdx]);
      var m2 = /상호또는법인명\s*(.*?)\s*사업자등록번호/.exec(compLine);
      if (m2) company = m2[1].trim();
      if (!company) {
        var m3 = /상호또는법인명\s*(.+)$/.exec(compLine);
        if (m3) company = m3[1].replace(/사업자등록번호.*$/, '').trim();
      }
      // 라벨만 한 줄을 차지하고 값은 바로 아래 줄에 있는 서식
      if (!company && compIdx + 1 < p1Lines.length) {
        var nl = cleanCompany(lineText(p1Lines[compIdx + 1]));
        if (nl) company = nl;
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
    company = cleanCompany(company);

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

  // ─────────────────────────────────────────────────────────────
  // 별지 제10호의9서식 「통합고용세액공제 공제세액계산서」 (2025년 귀속)
  // 3쪽 고정 서식. 값 칸이 비어 있어도 라벨·좌표는 그대로이므로 라벨 기준으로 찾는다.
  // ─────────────────────────────────────────────────────────────
  var NUM_RE = /^[-0-9][0-9,.\s]*$/;

  function amountOf(s) {
    if (s === undefined || s === null) return null;
    var v = String(s).replace(/[,\s]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
    var f = parseFloat(v);
    return isNaN(f) ? null : f;
  }

  function findLine(lines, test) {
    for (var i = 0; i < lines.length; i++) {
      var t = lineText(lines[i]);
      var flat = t.replace(/\s+/g, '');
      if (test(t, flat, lines[i])) return lines[i];
    }
    return null;
  }

  // 한 줄을 "글자 사이 간격이 벌어지지 않은 덩어리"로 나눈다 (pdf.js는 글자 단위 아이템을 준다)
  function lineRuns(line) {
    var runs = [], cur = null;
    line.items.forEach(function (it) {
      var s = it.s;
      if (!s) return;
      if (/^\s+$/.test(s)) { cur = null; return; }
      var w = it.w || 0;
      var gap = cur ? it.x - (cur.x + cur.w) : 999;
      if (cur && gap <= 2.0) {
        cur.s += s;
        cur.w = it.x + w - cur.x;
      } else {
        cur = { s: s, x: it.x, w: w, y: line.y };
        runs.push(cur);
      }
    });
    return runs;
  }

  function isNumRun(s) {
    return /^-?\d[\d,]*(?:\.\d+)?$/.test(String(s).trim());
  }

  // y 구간·x 구간에 있는 숫자 덩어리를 x 순으로
  function tokensIn(lines, y0, y1, x0, x1) {
    var out = [];
    lines.forEach(function (l) {
      if (l.y < y0 || l.y > y1) return;
      lineRuns(l).forEach(function (r) {
        var cx = r.x + r.w / 2;
        if (cx < x0 || cx > x1) return;
        if (!isNumRun(r.s)) return;
        out.push({ x: r.x, y: l.y, v: amountOf(r.s), s: r.s });
      });
    });
    out.sort(function (a, b) { return a.x - b.x; });
    return out;
  }

  // 라벨 줄 아래에서 처음 나오는 "숫자 2개 이상" 줄
  function numberRowAfter(lines, labelLine, maxGap) {
    var found = null;
    lines.forEach(function (l) {
      if (l.y <= labelLine.y + 0.5) return;
      if (l.y > labelLine.y + (maxGap || 90)) return;
      if (found && l.y >= found.y) return;
      var n = lineRuns(l).filter(function (r) { return isNumRun(r.s); }).length;
      if (n >= 2) found = l;
    });
    return found;
  }

  function rowNumbers(line, bands) {
    var out = [null, null, null];
    if (!line) return out;
    lineRuns(line).forEach(function (r) {
      if (!isNumRun(r.s)) return;
      var cx = r.x + r.w / 2;
      for (var i = 0; i < bands.length; i++) {
        if (cx >= bands[i][0] && cx <= bands[i][1] && out[i] === null) out[i] = amountOf(r.s);
      }
    });
    return out;
  }

  async function parseForm9(pdfDoc, onProgress) {
    var pages = await readPages(pdfDoc, onProgress);
    var flatAll = pages.map(function (pg) {
      return pg.items.map(function (x) { return x.s; }).join('').replace(/\s+/g, '');
    }).join('\n');

    // 서식 확인
    var isForm9 = /10호의9서식/.test(flatAll) || /통합고용세액공제공제세액계산서/.test(flatAll);
    if (!isForm9) {
      return { ok: false, reason: 'not_form9' };
    }

    var sx = (Number(pages[0].width) || 595) / 595;
    if (sx < 0.7 || sx > 1.6) sx = 1;
    var S = function (v) { return v * sx; };

    var L1 = pageLines(pages[0].items);
    var L2 = pages.length > 1 ? pageLines(pages[1].items) : [];
    var L3 = pages.length > 2 ? pageLines(pages[2].items) : [];
    var text1 = L1.map(lineText).join('\n');

    // ── 기본정보 ──
    var year = null, period = null;
    var pl = findLine(L1, function (t) { return t.indexOf('부터') >= 0; });
    if (pl) {
      var pt = lineText(pl);
      var pm = /(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*부터\s*~?\s*(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(pt);
      if (pm) {
        year = parseInt(pm[1], 10);
        period = pm[1] + '-' + ('0' + pm[2]).slice(-2) + '-' + ('0' + pm[3]).slice(-2) + ' ~ ' +
          pm[4] + '-' + ('0' + pm[5]).slice(-2) + '-' + ('0' + pm[6]).slice(-2);
      }
    }
    if (year === null) {
      var ym = /과세연도\s*(\d{4})\s*년/.exec(text1.replace(/\n/g, ' '));
      if (ym) year = parseInt(ym[1], 10);
    }

    var company = null, ceo = null, bizNo = null;
    var nameLine = findLine(L1, function (t, flat) { return flat.indexOf('①상호또는법인명') >= 0 || flat.indexOf('상호또는법인명') >= 0; });
    if (nameLine) {
      var nt = lineText(nameLine);
      var nm = /①\s*상호\s*또는\s*법인명\s*(.*?)\s*②\s*사업자등록번호\s*([\d-]{10,12})/.exec(nt);
      if (nm) { company = nm[1].trim(); bizNo = nm[2].trim(); }
      if (!company) {
        var nm2 = /상호\s*또는\s*법인명\s*(.+?)\s*(?:②|$)/.exec(nt);
        if (nm2) company = nm2[1].trim();
      }
      if (!bizNo) {
        var bm = /(\d{3}-\d{2}-\d{5})/.exec(nt);
        if (bm) bizNo = bm[1];
      }
    }
    if (!company) {
      var f1 = text1.replace(/[\s\u00A0]/g, '');
      var cm3 = /①?상호또는법인명(.+?)(?:②)?사업자등록번호/.exec(f1);
      if (cm3) company = cm3[1];
    }
    company = cleanCompany(company);
    if (!bizNo) bizNo = bizNoFromFlat(text1);
    var ceoLine = findLine(L1, function (t, flat) { return flat.indexOf('③대표자') >= 0; });
    if (ceoLine) {
      var ct = lineText(ceoLine);
      var cm = /성\s*명\s*(\S+?)\s*(?:④|$)/.exec(ct);
      if (cm) ceo = cm[1].trim();
    }

    // ── 표 ⑥⑦⑧ 상시근로자 현황 (직전전 / 직전 / 해당) ──
    var bands3 = [[S(265), S(330)], [S(385), S(448)], [S(495), S(552)]];
    var table = { y2023: {}, y2024: {}, y2025: {} };
    function rowOf(labelTest) {
      var ln = findLine(L1, labelTest);
      if (!ln) return null;
      // 라벨과 값이 같은 줄 또는 바로 아래 줄
      var vals = tokensIn(L1, ln.y - 4, ln.y + 12, S(260), S(555));
      if (!vals.length) vals = tokensIn(L1, ln.y + 12, ln.y + 24, S(260), S(555));
      var v = [null, null, null];
      vals.forEach(function (o) {
        for (var i = 0; i < bands3.length; i++) {
          if (o.x >= bands3[i][0] && o.x <= bands3[i][1] && v[i] === null) v[i] = o.v;
        }
      });
      return v;
    }
    var r6 = rowOf(function (t, flat) { return flat.indexOf('⑥상시근로자수') === 0; });
    var r7 = rowOf(function (t, flat) { return flat.indexOf('⑦청년등상시근로자수') === 0; });
    var r8 = rowOf(function (t, flat) { return flat.indexOf('⑧청년등상시근로자를') === 0; });
    if (r6) { table.y2023.total = r6[0]; table.y2024.total = r6[1]; table.y2025.total = r6[2]; }
    if (r7) { table.y2023.youth = r7[0]; table.y2024.youth = r7[1]; table.y2025.youth = r7[2]; }
    if (r8) { table.y2023.nonYouth = r8[0]; table.y2024.nonYouth = r8[1]; table.y2025.nonYouth = r8[2]; }
    ['y2023', 'y2024', 'y2025'].forEach(function (k) {
      var r = table[k];
      if (r.total === undefined) r.total = null;
      if (r.youth === undefined) r.youth = null;
      if (r.nonYouth === undefined) r.nonYouth = null;
      if (r.total === null && r.youth !== null && r.nonYouth !== null) r.total = round2(r.youth + r.nonYouth);
    });

    // ── 1차년도 증가인원 (⑪⑫⑬ / ⑭⑮⑯ / ⑰⑱⑲) ──
    var bandsInc = [[S(160), S(225)], [S(325), S(390)], [S(490), S(552)]];
    function incRow(labelTest) {
      var ln = findLine(L1, labelTest);
      if (!ln) return [null, null, null];
      var row = numberRowAfter(L1, ln, 70);
      return rowNumbers(row, bandsInc);
    }
    var i1 = incRow(function (t, flat) { return flat.indexOf('1.상시근로자증가인원') >= 0; });
    var i2 = incRow(function (t, flat) { return flat.indexOf('2.청년등상시근로자증가인원') >= 0; });
    var i3 = incRow(function (t, flat) { return flat.indexOf('3.청년등상시근로자를제외한') >= 0; });

    // ── 4. 1차년도 세액공제액 계산표 (page 2) ──
    var t4 = findLine(L2, function (t, flat) { return flat.indexOf('4.1차년도세액공제액계산') >= 0; });
    var first = { scaleKey: null, region: null, increase: {}, credit: {}, rows: [] };
    if (t4) {
      var y0 = t4.y;
      var blocks = [
        { key: 'sme_metro', from: y0 + 55, to: y0 + 95 },
        { key: 'sme_non', from: y0 + 95, to: y0 + 150 },
        { key: 'mid', from: y0 + 150, to: y0 + 205 },
        { key: 'large', from: y0 + 205, to: y0 + 270 }
      ];
      var picked = null;
      blocks.forEach(function (b) {
        if (picked) return;
        var amts = [];
        L2.forEach(function (l) {
          if (l.y < b.from || l.y > b.to) return;
          lineRuns(l).forEach(function (r) {
            if (!isNumRun(r.s)) return;
            var cx = r.x + r.w / 2;
            if (cx < S(470) || cx > S(552)) return;
            amts.push({ y: l.y, x: r.x, v: amountOf(r.s) });
          });
        });
        if (!amts.length) return;
        amts.sort(function (a, b2) { return a.y - b2.y || a.x - b2.x; });
        var cnts = [];
        L2.forEach(function (l) {
          if (l.y < b.from || l.y > b.to) return;
          lineRuns(l).forEach(function (r) {
            if (!isNumRun(r.s)) return;
            var cx = r.x + r.w / 2;
            if (cx < S(260) || cx > S(330)) return;
            cnts.push({ y: l.y, v: amountOf(r.s) });
          });
        });
        cnts.sort(function (a, b2) { return a.y - b2.y; });
        picked = {
          key: b.key,
          youthCredit: amts[0] ? amts[0].v : null,
          nonCredit: amts[1] ? amts[1].v : null,
          totalCredit: amts[2] ? amts[2].v : (amts[0] && amts[1] ? (amts[0].v + amts[1].v) : (amts[0] ? amts[0].v : null)),
          youthInc: cnts[0] ? cnts[0].v : null,
          nonInc: cnts[1] ? cnts[1].v : null,
          totalInc: cnts[2] ? cnts[2].v : null
        };
      });
      if (picked) {
        first.scaleKey = picked.key;
        first.region = (picked.key === 'sme_metro') ? 'metro' : (picked.key === 'sme_non' ? 'non' : null);
        first.credit = { youth: picked.youthCredit, nonYouth: picked.nonCredit, total: picked.totalCredit };
        first.increase = {
          youth: picked.youthInc !== null ? picked.youthInc : i2[2],
          nonYouth: picked.nonInc !== null ? picked.nonInc : i3[2],
          total: picked.totalInc !== null ? picked.totalInc : i1[2]
        };
      }
    }

    // ── 나. 2차년도 / 다. 3차년도 증가인원 ──
    var bandsReq = [[S(160), S(225)], [S(325), S(390)], [S(490), S(552)]];
    var l2a = findLine(L2, function (t, flat) { return flat.indexOf('나.2차년도세제지원요건') >= 0; });
    var l2b = findLine(L2, function (t, flat) { return flat.indexOf('다.3차년도세제지원요건') >= 0; });
    var req2 = l2a ? rowNumbers(numberRowAfter(L2, l2a, 80), bandsReq) : [null, null, null];
    var req3 = l2b ? rowNumbers(numberRowAfter(L2, l2b, 80), bandsReq) : [null, null, null];

    // ── 2차년도 / 3차년도 세액공제액 계산 블록 ──
    var bandsCredit = [[S(240), S(350)], [S(385), S(455)], [S(470), S(552)]];
    function creditBlock(labelTest) {
      var ln = findLine(L2, labelTest);
      if (!ln) return null;
      var row = numberRowAfter(L2, ln, 95);
      if (!row) return null;
      var v = rowNumbers(row, bandsCredit);
      return { youth: v[0], nonYouth: v[1], total: v[2], y: row.y };
    }
    var second = creditBlock(function (t, flat) { return flat.indexOf('2.2차년도세액공제액계산') >= 0; });
    var third = creditBlock(function (t, flat) { return flat.indexOf('2.3차년도세액공제액계산') >= 0; });

    // ── 총 세액공제액 (3쪽) ──
    var grandTotal = null;
    var tl = findLine(L3, function (t, flat) { return flat.indexOf('세액공제액:') >= 0 || flat.indexOf('세액공제액：') >= 0; });
    if (tl) {
      var tn = tokensIn(L3, tl.y - 6, tl.y + 8, S(450), S(560));
      if (tn.length) grandTotal = tn[tn.length - 1].v;
    }

    var hasAny = !!(i1[2] || i2[2] || i3[2] || (table.y2025.total) || (first.credit && first.credit.total));

    return {
      ok: true,
      form: '9',
      basic: { year: year, period: period, company: company, ceo: ceo, bizNo: bizNo },
      table: table,
      first: first,
      second: second,
      third: third,
      grandTotal: grandTotal,
      hasAny: hasAny,
      pageCount: pdfDoc.numPages
    };
  }

  // ─────────────────────────────────────────────────────────────
  // 서류 간 회사 동일성 판별 — 사업자등록번호(1순위), 없으면 상호(2순위)
  // ─────────────────────────────────────────────────────────────
  // 사업자등록번호는 숫자 10자리만 비교한다.
  function normBizNo(v) {
    if (v === undefined || v === null) return null;
    var d = String(v).replace(/[^0-9]/g, '');
    return d.length === 10 ? d : null;
  }
  // 상호는 법인격 표기·공백·기호를 걷어 내고 비교한다. (주) / 주식회사 / (유) 등
  function normCompany(v) {
    if (v === undefined || v === null) return null;
    var s = String(v);
    s = s.replace(/[(（]\s*(주|유|합|자|명)\s*[)）]/g, '');
    s = s.replace(/주식회사|유한회사|유한책임회사|합자회사|합명회사/g, '');
    s = s.replace(/[\s\u00A0\u3000·.,;:_\-\/\\()\[\]{}'"‘’“”<>]/g, '');
    if (!s) return null;
    return s.toLowerCase();
  }
  function companyInfo(basic) {
    var b = basic || {};
    return {
      company: (b.company || null),
      bizNo: (b.bizNo || null),
      bizKey: normBizNo(b.bizNo),
      nameKey: normCompany(b.company)
    };
  }
  // judged=false → 두 서류에 비교할 값이 없어 판별 불가
  function compareCompany(basicA, basicB) {
    var a = companyInfo(basicA), b = companyInfo(basicB);
    if (a.bizKey && b.bizKey) {
      return { judged: true, same: a.bizKey === b.bizKey, by: 'bizno', a: a, b: b };
    }
    if (a.nameKey && b.nameKey) {
      return { judged: true, same: a.nameKey === b.nameKey, by: 'name', a: a, b: b };
    }
    return { judged: false, same: null, by: 'none', a: a, b: b };
  }

  return {
    parsePdfData: parsePdfData,
    parseForm9: parseForm9,
    compareCompany: compareCompany,
    normBizNo: normBizNo,
    normCompany: normCompany
  };
});
