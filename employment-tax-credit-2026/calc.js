/* 통합고용세액공제 계산 엔진 (순수 함수 · DOM 없음)
 *  ① 신법 A + B + C — 과세연도에 따라 적용 범위가 다르다.
 *     · 2026년 귀속: 직전(2025) 대비 증가분 A만 (2024.12.31. 이전 개시 과세연도는 비교 대상에서 제외)
 *     · 2027년 귀속: A + B(전전 대비)   · 2028년 귀속: A + B + C(전전전 대비)
 *  ② 2025년 증가분 — 구법 2차(2026)·3차(2027) 공제 / 감소 추징
 *  ③ 2024년 증가분 — 구법 3차(2026) 공제 / 감소 추징
 *  ④ 육아휴직 복귀자 추가공제 — 중소 1,300만·중견 900만 (복직 기한 2027.12.31. — 법률 제22152호 2026.12.22. 공포 · 2027.1.1. 시행)
 *  ※ 2027.1.1. 이후 개시 과세연도를 최초 공제연도로 신청하는 대기업은 공제 제외(법률 제22152호, §29의8① · 부칙 §11①).
 *     계산 로직은 종전 단가를 유지하며 화면 경고로 '종전 규정 참고값 · 신규 증가분(A) 0원'을 안내한다.
 * 근거: 조세특례제한법 §29의8(2025.12.23. 개정, 법률 제21223호), 같은 법 부칙 §34, 시행령 §26조의8,
 *       법률 제22152호(2026.12.22. 공포 · 2027.1.1. 시행, 부칙 §11)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EmploymentCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 신법 증가분 단가 (만원 / 1명·1년) — y: 청년등, o: 청년등 외
  var NEW_RATES = {
    sme_metro: { name: '중소기업·수도권', minInc: 0, y: [700, 1600, 1700], o: [400, 900, 1000] },
    sme_non: { name: '중소기업·수도권 밖', minInc: 0, y: [1000, 1900, 2000], o: [700, 1200, 1300] },
    mid: { name: '중견기업', minInc: 5, y: [500, 900, 900], o: [300, 500, 500] },
    large: { name: '대기업', minInc: 10, y: [300, 500, 0], o: [0, 0, 0] }
  };
  // 2024·2025년 증가분 단가 (구법, 3년간 같은 금액 / 대기업 2년)
  var OLD_RATES = {
    sme_metro: { name: '중소기업·수도권', y: 1450, o: 850 },
    sme_non: { name: '중소기업·수도권 밖', y: 1550, o: 950 },
    mid: { name: '중견기업', y: 800, o: 450 },
    large: { name: '대기업', y: 400, o: 0 }
  };
  // 육아휴직 복귀자 1인당 추가공제 (만원) — 대기업은 대상 아님
  var CARE_RATE = { sme_metro: 1300, sme_non: 1300, mid: 900, large: 0 };

  var E = 10000; // 만원 → 원

  // 과세연도별 적용 범위: 2026 A / 2027 A+B / 2028 A+B+C
  function partsFor(taxYear) {
    var y = Number(taxYear) || 2026;
    if (y >= 2028) return ['A', 'B', 'C'];
    if (y >= 2027) return ['A', 'B'];
    return ['A'];
  }

  function trunc2(n) { return Math.floor((n + 1e-9) * 100) / 100; }

  function mk(youth, nonYouth) {
    if (youth === null && nonYouth === null) return null;
    var y = youth || 0, o = nonYouth || 0;
    return { youth: y, nonYouth: o, total: trunc2(y + o) };
  }

  // 구법 1차년도 공제액: 증가분 × 단가 (청년등·청년등 외 모두 전체 증가 한도)
  function oldFirstCredit(base, cur, rates) {
    if (!base || !cur) return null;
    var tInc = trunc2(Math.max(0, cur.total - base.total));
    var yInc = trunc2(Math.min(tInc, Math.max(0, cur.youth - base.youth)));
    var nInc = trunc2(Math.min(Math.max(0, tInc - yInc), Math.max(0, cur.nonYouth - base.nonYouth)));
    var yCr = yInc * rates.y * E;
    var nCr = nInc * rates.o * E;
    return { tInc: tInc, yInc: yInc, nInc: nInc, youth: yCr, nonYouth: nCr, total: yCr + nCr };
  }

  // 구법 2·3차년도: 최초 공제연도 대비 유지 → 같은 금액, 감소 → 공제 중단 + 추징
  function oldStage(first, rates, base, cur, limit) {
    if (!first || !base || !cur) return null;
    var dT = trunc2(cur.total - base.total);
    var dY = trunc2(cur.youth - base.youth);
    var dN = trunc2(cur.nonYouth - base.nonYouth);
    var totalDown = dT < -0.0000001;
    var youthDown = dY < -0.0000001;
    var yCr = youthDown ? 0 : first.youth;
    var nCr = totalDown ? 0 : first.nonYouth;
    var credit = yCr + nCr;
    var claw = 0, formula = '', kind = 'keep';

    if (totalDown) {
      kind = 'totalDown';
      var decT = -dT, decY = Math.max(0, -dY), decN = Math.max(0, -dN);
      if (decY >= decT - 0.0000001) {
        claw = (decY - decT) * (rates.y - rates.o) * E + decT * rates.y * E;
        formula = '(청년등 감소 ' + decY.toFixed(2) + '명 − 전체 감소 ' + decT.toFixed(2) + '명) × (청년등 ' + rates.y +
          '만 − 청년등 외 ' + rates.o + '만) + 전체 감소 ' + decT.toFixed(2) + '명 × 청년등 ' + rates.y + '만';
      } else {
        claw = decY * rates.y * E + decN * rates.o * E;
        formula = '청년등 감소 ' + decY.toFixed(2) + '명 × ' + rates.y + '만 + 청년등 외 감소 ' + decN.toFixed(2) + '명 × ' + rates.o + '만';
      }
    } else if (youthDown) {
      kind = 'youthDown';
      claw = (-dY) * (rates.y - rates.o) * E;
      formula = '청년등 감소 ' + (-dY).toFixed(2) + '명 × (청년등 ' + rates.y + '만 − 청년등 외 ' + rates.o + '만)';
    }

    var capped = false;
    if (limit !== null && limit !== undefined && claw > limit) { claw = Math.max(0, limit); capped = true; }

    return {
      dT: dT, dY: dY, dN: dN, totalDown: totalDown, youthDown: youthDown, kind: kind,
      youthCredit: yCr, nonYouthCredit: nCr, credit: credit,
      claw: claw, clawFormula: formula, clawCapped: capped, limit: limit,
      net: credit - claw
    };
  }

  // 신법 A: 직전 과세연도 대비 증가분
  function newPartA(cur, prev, rates) {
    if (!cur || !prev) return null;
    var tInc = trunc2(Math.max(0, cur.total - prev.total));
    var yInc = trunc2(Math.min(tInc, Math.max(0, cur.youth - prev.youth)));
    var nInc = trunc2(Math.min(Math.max(0, tInc - yInc), Math.max(0, cur.nonYouth - prev.nonYouth)));
    return {
      tInc: tInc, yInc: yInc, nInc: nInc,
      amount: yInc * rates.y[0] * E + nInc * rates.o[0] * E
    };
  }

  // 신법 B: 전전 과세연도 대비 — 해당·직전 중 적은 수를 기준으로 한다(법 §29의8 ① 1호 나목)
  function newPartB(cur, prev, base, rates) {
    if (!cur || !prev || !base) return null;
    var tRef = Math.min(cur.total, prev.total);
    var yRef = Math.min(cur.youth, prev.youth);
    var oRef = Math.min(cur.nonYouth, prev.nonYouth);
    var tInc = trunc2(Math.max(0, tRef - base.total));
    var yInc = trunc2(Math.min(tInc, Math.max(0, yRef - base.youth)));
    var nInc = trunc2(Math.min(Math.max(0, tInc - yInc), Math.max(0, oRef - base.nonYouth)));
    return {
      tInc: tInc, yInc: yInc, nInc: nInc,
      amount: yInc * rates.y[1] * E + nInc * rates.o[1] * E
    };
  }

  // 신법 C: 전전전 과세연도 대비 — 해당·직전·전전 중 적은 수를 기준으로 한다(2028년 귀속부터)
  function newPartC(cur, prev, prev2, base, rates) {
    if (!cur || !prev || !prev2 || !base) return null;
    var tRef = Math.min(cur.total, prev.total, prev2.total);
    var yRef = Math.min(cur.youth, prev.youth, prev2.youth);
    var oRef = Math.min(cur.nonYouth, prev.nonYouth, prev2.nonYouth);
    var tInc = trunc2(Math.max(0, tRef - base.total));
    var yInc = trunc2(Math.min(tInc, Math.max(0, yRef - base.youth)));
    var nInc = trunc2(Math.min(Math.max(0, tInc - yInc), Math.max(0, oRef - base.nonYouth)));
    return {
      tInc: tInc, yInc: yInc, nInc: nInc,
      amount: yInc * rates.y[2] * E + nInc * rates.o[2] * E
    };
  }

  // 호환용
  function newPart(cur, base, rates, idx) {
    return idx === 1 ? newPartB(cur, base, base, rates) : newPartA(cur, base, rates);
  }

  // 중견·대기업 최소고용증가인원 차감 (법 §29의8 ① 3호) — 증가분(A/B/C)마다 적용
  function minDeduction(parts, rates) {
    if (!rates.minInc) return { amount: 0, note: '' };
    var m = rates.minInc, total = 0, notes = [];
    (parts || []).forEach(function (it) {
      var p = it.p, idx = it.idx || 0;
      if (!p || !(p.tInc > 0)) return;
      var r1 = rates.o[idx], r2 = rates.y[idx];
      var amt;
      if (m === 5) { // 중견기업
        amt = (p.nInc >= m) ? m * r1 : (p.nInc * r1 + (m - p.nInc) * r2);
        if (p.nInc >= m) notes.push('청년등 외 증가 ' + p.nInc.toFixed(2) + '명 ≥ ' + m + '명 — ' + (idx === 0 ? '직전' : idx === 1 ? '전전' : '전전전') + ' 대비 차감 ' + m + '명 적용');
      } else {
        if (p.nInc >= m) { notes.push('청년등 외 증가 ' + p.nInc.toFixed(2) + '명 ≥ ' + m + '명 — 차감 없음'); return; }
        amt = (m - p.nInc) * r1;
        notes.push('최소고용증가인원 ' + m + '명 차감 (' + (idx === 0 ? '직전' : idx === 1 ? '전전' : '전전전') + ' 대비 청년등 외 증가 ' + p.nInc.toFixed(2) + '명)');
      }
      amt = amt * E;
      if (amt > 0) total += amt;
    });
    return { amount: total, note: notes.join(' · ') };
  }

  // 육아휴직 복귀자 추가공제 (법 §29의8 ⑤⑥⑦)
  //  · 복직 기한: 2026.12.22. 공포된 개정법(법률 제22152호, 2027.1.1. 시행)으로 2027.12.31.까지 1년 연장
  //  · 해당 과세연도 전체 상시근로자 수가 직전보다 감소하면 공제 배제(§29의8⑤ 단서)
  function childcareCredit(count, cur, prev, scale, taxYear) {
    var rate = CARE_RATE[scale] || 0;
    var cnt = Math.max(0, Math.floor(Number(count) || 0));
    var y = Number(taxYear) || 2026;
    var deadlineOk = y <= 2027;
    var decreased = !!(cur && prev && cur.total < prev.total - 1e-9);
    var credit = (rate > 0 && deadlineOk && !decreased) ? cnt * rate * E : 0;
    return {
      rate: rate, count: cnt, credit: credit, claw: 0,
      deadlineOk: deadlineOk, decreased: decreased, isLarge: rate === 0
    };
  }

  /**
   * c: { y2023 … y2028, y2026old } 각 { youth, nonYouth } 또는 null
   * opts: { scale, taxYear, useOldCounts, childcareCount }
   */
  function computeAll(c, opts) {
    opts = opts || {};
    var scale = opts.scale || 'sme_metro';
    var taxYear = Number(opts.taxYear || 2026);
    var nr = NEW_RATES[scale], or = OLD_RATES[scale];
    function at(y) { return c['y' + y] || null; }

    var c23 = at(2023), c24 = at(2024), c25 = at(2025), c26 = at(2026), c27 = at(2027), c28 = at(2028);
    var cur = at(taxYear), prev = at(taxYear - 1), prev2 = at(taxYear - 2), prev3 = at(taxYear - 3);
    var curOld = (taxYear === 2026 && opts.useOldCounts && c.y2026old) ? c.y2026old : cur;

    var first2025 = oldFirstCredit(c24, c25, or);
    var first2024 = oldFirstCredit(c23, c24, or);
    var span = (scale === 'large') ? 2 : 3;

    // 종전 규정 코호트 — 최초 공제연도 기준 N차년도
    function cohort(first, baseCounts, firstYear) {
      var stage = taxYear - firstYear + 1;
      var out = { firstYear: firstYear, stage: stage, inWindow: false, result: null, lastYear: firstYear + span - 1 };
      if (!first || !baseCounts || !curOld) return out;
      if (stage < 2 || stage > span) return out;
      var limit = first.total;
      if (stage === 3) {
        var midCur = at(firstYear + 1);
        var mid = midCur ? oldStage(first, or, baseCounts, midCur, first.total) : null;
        limit = Math.max(0, first.total + (mid ? mid.credit - mid.claw : 0));
      }
      out.inWindow = true;
      out.result = oldStage(first, or, baseCounts, curOld, limit);
      return out;
    }

    var co25 = cohort(first2025, c25, 2025);
    var co24 = cohort(first2024, c24, 2024);

    // 신법 증가분 — 과세연도에 따라 A만 / A+B / A+B+C
    var useParts = partsFor(taxYear);
    var a = newPartA(cur, prev, nr);
    var b = (useParts.indexOf('B') >= 0) ? newPartB(cur, prev, prev2, nr) : null;
    var cc = (useParts.indexOf('C') >= 0) ? newPartC(cur, prev, prev2, prev3, nr) : null;

    var partsList = [];
    if (useParts.indexOf('A') >= 0) partsList.push({ idx: 0, p: a });
    if (useParts.indexOf('B') >= 0) partsList.push({ idx: 1, p: b });
    if (useParts.indexOf('C') >= 0) partsList.push({ idx: 2, p: cc });

    var maxT = Math.max(a ? a.tInc : 0, b ? b.tInc : 0, cc ? cc.tInc : 0);
    // 중견·대기업 요건은 직전 과세연도 대비 증가인원(A)으로 판정한다
    var eligible = (nr.minInc === 0) ? true : ((a ? a.tInc : 0) > nr.minInc);
    var ded = minDeduction(partsList, nr);
    var newGross = (a ? a.amount : 0) + (b ? b.amount : 0) + (cc ? cc.amount : 0);
    var newTotal = eligible ? Math.max(0, newGross - ded.amount) : 0;

    var care = childcareCredit(opts.childcareCount, cur, prev, scale, taxYear);

    var plus = newTotal + care.credit +
      (co25.inWindow && co25.result ? Math.max(0, co25.result.credit) : 0) +
      (co24.inWindow && co24.result ? Math.max(0, co24.result.credit) : 0);
    var minus = (co25.inWindow && co25.result ? co25.result.claw : 0) +
      (co24.inWindow && co24.result ? co24.result.claw : 0);
    var net = newTotal + care.credit +
      (co25.inWindow && co25.result ? co25.result.net : 0) +
      (co24.inWindow && co24.result ? co24.result.net : 0);

    return {
      taxYear: taxYear, useParts: useParts,
      scale: scale, nr: nr, or: or,
      c23: c23, c24: c24, c25: c25, c26: c26, c27: c27, c28: c28, c26o: curOld,
      cur: cur, prev: prev, prev2: prev2, prev3: prev3,
      first2025: first2025, first2024: first2024,
      cohort2025: co25, cohort2024: co24,
      block2: co25.result, block3: co24.result,
      newParts: { a: a, b: b, c: cc },
      eligible: eligible, deduction: ded, maxT: maxT,
      newGross: newGross, newTotal: newTotal,
      childcare: care,
      plus: plus, minus: minus, net: net
    };
  }

  return {
    NEW_RATES: NEW_RATES,
    OLD_RATES: OLD_RATES,
    CARE_RATE: CARE_RATE,
    partsFor: partsFor,
    trunc2: trunc2,
    mk: mk,
    oldFirstCredit: oldFirstCredit,
    oldStage: oldStage,
    newPart: newPart,
    newPartA: newPartA,
    newPartB: newPartB,
    newPartC: newPartC,
    minDeduction: minDeduction,
    childcareCredit: childcareCredit,
    computeAll: computeAll
  };
});
