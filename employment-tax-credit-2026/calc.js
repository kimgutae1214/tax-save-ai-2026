/* 통합고용세액공제 계산 엔진 (순수 함수 · DOM 없음)
 *  ① 2026년 신규 증가분 — 신법 A + B (+C) 점증 단가
 *  ② 2025년 증가분 — 구법 2차년도 공제 / 감소 추징
 *  ③ 2024년 증가분 — 구법 3차년도 공제 / 감소 추징
 * 근거: 조세특례제한법 §29의8(2025.12.23. 개정), 같은 법 부칙 §34, 시행령 §26조의8
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EmploymentCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 2026년 신규 증가분 단가 (만원 / 1명·1년)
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

  var E = 10000; // 만원 → 원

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

  // 신법 B: 전전 과세연도 대비 증가분 — 해당·직전 중 적은 수를 기준으로 한다(법 §29의8 ① 1호 나목)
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

  // 호환용
  function newPart(cur, base, rates, idx) {
    return idx === 1 ? newPartB(cur, base, base, rates) : newPartA(cur, base, rates);
  }

  // 중견·대기업 최소고용증가인원 차감 (법 §29의8 ① 3호)
  function minDeduction(a, b, rates) {
    if (!rates.minInc) return { amount: 0, note: '' };
    var p = (a && a.tInc > 0) ? a : ((b && b.tInc > 0) ? b : null);
    if (!p) return { amount: 0, note: '' };
    var isA = (p === a);
    var m = rates.minInc;
    var r1 = isA ? 300 : 500;
    var r2 = isA ? 500 : 900;
    var amt;
    if (m === 5) { // 중견기업
      amt = (p.nInc >= m) ? m * r1 * E : (p.nInc * r1 + (m - p.nInc) * r2) * E;
      return {
        amount: amt,
        note: '중견기업 최소고용증가인원 ' + m + '명 차감 (' + (isA ? '직전' : '전전') + ' 대비 청년등 외 증가 ' + p.nInc.toFixed(2) + '명)'
      };
    }
    if (p.nInc >= m) return { amount: 0, note: '청년등 외 증가 ' + p.nInc.toFixed(2) + '명 ≥ ' + m + '명 — 차감 없음' };
    amt = (m - p.nInc) * r1 * E;
    return { amount: amt, note: '최소고용증가인원 ' + m + '명 차감 (' + (isA ? '직전' : '전전') + ' 대비 청년등 외 증가 ' + p.nInc.toFixed(2) + '명)' };
  }

  /**
   * c: { y2023, y2024, y2025, y2026, y2026old }  각 { youth, nonYouth } 또는 null
   * opts: { scale, useOldCounts }
   */
  function computeAll(c, opts) {
    opts = opts || {};
    var scale = opts.scale || 'sme_metro';
    var nr = NEW_RATES[scale], or = OLD_RATES[scale];
    var c23 = c.y2023 || null, c24 = c.y2024 || null, c25 = c.y2025 || null, c26 = c.y2026 || null;
    var c26o = opts.useOldCounts && c.y2026old ? c.y2026old : c26;

    var first2025 = oldFirstCredit(c24, c25, or);
    var first2024 = oldFirstCredit(c23, c24, or);

    var stage2025 = (first2024 && c24 && c25) ? oldStage(first2024, or, c24, c25, first2024.total) : null;

    var block2 = (first2025 && c25 && c26o) ? oldStage(first2025, or, c25, c26o, first2025.total) : null;

    var limit3 = null;
    if (first2024) {
      var credited2025 = stage2025 ? stage2025.credit : first2024.total;
      var clawed2025 = stage2025 ? stage2025.claw : 0;
      limit3 = Math.max(0, first2024.total + credited2025 - clawed2025);
    }
    var block3 = (scale === 'large') ? null : ((first2024 && c24 && c26o) ? oldStage(first2024, or, c24, c26o, limit3) : null);

    var a = newPartA(c26, c25, nr);
    var b = newPartB(c26, c25, c24, nr);
    var maxT = Math.max(a ? a.tInc : 0, b ? b.tInc : 0);
    var eligible = (nr.minInc === 0) ? true : maxT > nr.minInc;
    var ded = minDeduction(a, b, nr);
    var newGross = (a ? a.amount : 0) + (b ? b.amount : 0);
    var newTotal = eligible ? Math.max(0, newGross - ded.amount) : 0;

    var plus = newTotal + (block2 ? Math.max(0, block2.credit) : 0) + (block3 ? Math.max(0, block3.credit) : 0);
    var minus = (block2 ? block2.claw : 0) + (block3 ? block3.claw : 0);
    var net = newTotal + (block2 ? block2.net : 0) + (block3 ? block3.net : 0);

    return {
      scale: scale, nr: nr, or: or,
      c23: c23, c24: c24, c25: c25, c26: c26, c26o: c26o,
      first2025: first2025, first2024: first2024,
      stage2025: stage2025, block2: block2, block3: block3,
      newParts: { a: a, b: b }, eligible: eligible, deduction: ded,
      newGross: newGross, newTotal: newTotal,
      plus: plus, minus: minus, net: net
    };
  }

  return {
    NEW_RATES: NEW_RATES,
    OLD_RATES: OLD_RATES,
    trunc2: trunc2,
    mk: mk,
    oldFirstCredit: oldFirstCredit,
    oldStage: oldStage,
    newPart: newPart,
    newPartA: newPartA,
    newPartB: newPartB,
    minDeduction: minDeduction,
    computeAll: computeAll
  };
});
