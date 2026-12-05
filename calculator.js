/*!
 * 2026년 귀속 연말정산 미리보기 계산 로직
 * @tax_save_ai (연말정산·카드 절약노트)
 *
 * 근거 법령
 *  - 조세특례제한법 제126조의2(신용카드 등 사용금액에 대한 소득공제)
 *    [시행 2026.1.1., 법률 제21223호, 2025.12.23. 일부개정]
 *    2026년 1월 1일 이후 사용분부터 적용(부칙)
 *  - 소득세법 제47조(근로소득공제), 제55조(기본세율), 제59조의3(연금계좌 세액공제)
 *  - 고향사랑 기부금에 관한 법률 / 고향사랑e음 안내(2026년 기부금부터 44% 구간 신설)
 *
 * 금액 단위: 원(정수). 화면에서는 만 원 단위로 입력받는다.
 * 이 파일은 브라우저(window.Calculator)와 Node(module.exports) 양쪽에서 쓸 수 있다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calculator = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAN = 10000; // 1만 원

  /* ─────────────────────────── 세율·한도 상수 ─────────────────────────── */

  // 2026년 귀속 기본세율 (소득세법 제55조①) — 과세표준 상한, 세율, 누진공제
  var TAX_BRACKETS = [
    { upTo: 14000000, rate: 0.06, progressive: 0 },
    { upTo: 50000000, rate: 0.15, progressive: 1260000 },
    { upTo: 88000000, rate: 0.24, progressive: 5760000 },
    { upTo: 150000000, rate: 0.35, progressive: 15440000 },
    { upTo: 300000000, rate: 0.38, progressive: 19940000 },
    { upTo: 500000000, rate: 0.40, progressive: 25940000 },
    { upTo: 1000000000, rate: 0.42, progressive: 35940000 },
    { upTo: Infinity, rate: 0.45, progressive: 65940000 }
  ];

  var LOCAL_TAX_RATE = 0.1;        // 개인지방소득세 = 소득세의 10%
  var BASIC_DEDUCTION_PER_HEAD = 1500000; // 기본공제 1명당 150만 원

  // 2026년 근로자 부담 4대보험료율(개략)
  var NPS_RATE = 0.0475;           // 국민연금 (2026년 9.5% 중 근로자 절반)
  var NPS_MONTHLY_CAP = 6590000;   // 기준소득월액 상한(2026.7~2027.6)
  var HEALTH_RATE = 0.03595;       // 건강보험 (7.19% 중 근로자 절반)
  var LTC_RATIO = 9448 / 71900;    // 장기요양 = 건강보험료 × 0.9448/7.19
  var EMPLOYMENT_RATE = 0.009;     // 고용보험(실업급여) 근로자 0.9%

  var CARD = {
    creditRate: 0.15,      // 신용카드
    debitRate: 0.30,       // 체크카드·현금영수증·직불
    cultureRate: 0.30,     // 도서·공연·박물관·미술관·영화·수영장·헬스장
    marketRate: 0.40,      // 전통시장
    transitRate: 0.40,     // 대중교통
    thresholdRate: 0.25,   // 최저사용금액 = 총급여 × 25%
    cultureSalaryCeiling: 70000000 // 문화체육 30% 별도 항목은 총급여 7천만 원 이하만
  };

  var PENSION = {
    pensionCap: 6000000,   // 연금저축 단독 한도
    combinedCap: 9000000,  // 연금저축 + IRP 합산 한도
    highRate: 0.165,       // 총급여 5,500만 원 이하 (지방소득세 포함)
    lowRate: 0.132         // 총급여 5,500만 원 초과 (지방소득세 포함)
  };

  var HOMETOWN = {
    cap: 20000000,    // 개인 연간 2,000만 원
    band1: 100000,    // 10만 원까지 100%
    band2: 100000,    // 10만 초과 ~ 20만 원 44%
    band1Rate: 100 / 110, // 소득세분 100/110 + 지방소득세 10%
    band2Rate: 0.40,  // 소득세 40% + 지방소득세 10% = 44%
    band3Rate: 0.15,  // 소득세 15% + 지방소득세 10% = 16.5%
    giftRate: 0.30    // 답례품(기부 포인트) 한도 = 기부액의 30%
  };

  /* ─────────────────────────── 도우미 ─────────────────────────── */

  function n(v) {
    var x = Number(v);
    return isFinite(x) && x > 0 ? x : 0;
  }
  function won(v) { return Math.round(n(v)); }
  function clamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }

  /* ─────────────────── 1. 신용카드 등 소득공제 (조특법 §126의2) ─────────────────── */

  /**
   * @param {object} p
   *  salary   총급여액(원)
   *  credit   신용카드 사용액(원)          — 전통시장·대중교통·문화체육 사용분 제외
   *  debit    체크카드·현금영수증 사용액(원) — 전통시장·대중교통·문화체육 사용분 제외
   *  market   전통시장 사용액(원)           — 결제수단 무관
   *  transit  대중교통 사용액(원)           — 결제수단 무관
   *  culture  도서·공연·박물관·미술관·영화·수영장·헬스장 사용액(원)
   *  children 자녀등 수(0 / 1 / 2 이상)
   */
  function cardDeduction(p) {
    p = p || {};
    var salary = won(p.salary);
    var credit = won(p.credit);
    var debit = won(p.debit);
    var market = won(p.market);
    var transit = won(p.transit);
    var cultureIn = won(p.culture);
    var children = Math.max(0, Math.floor(n(p.children)));

    var cultureEligible = salary > 0 && salary <= CARD.cultureSalaryCeiling;
    // 총급여 7천만 원 초과자는 문화체육 사용분이라는 별도 항목이 없다.
    // (편의상 받은 값은 결제수단을 알 수 없으므로 신용카드 사용분으로 본다)
    var culture = cultureEligible ? cultureIn : 0;
    var creditAdj = credit + (cultureEligible ? 0 : cultureIn);

    var threshold = Math.round(salary * CARD.thresholdRate); // 최저사용금액(25%)
    var totalUsage = creditAdj + debit + market + transit + culture;

    var basicLimit = basicCardLimit(salary, children);
    var extraCap = extraCardCap(salary);

    var result = {
      salary: salary,
      threshold: threshold,
      totalUsage: totalUsage,
      cultureEligible: cultureEligible,
      basicLimit: basicLimit,
      extraCap: extraCap,
      maxDeduction: basicLimit + extraCap,
      baseAmount: 0,
      thresholdDeduction: 0,
      calculated: 0,
      basicApplied: 0,
      extraApplied: 0,
      additionBase: 0,      // §126의2⑪1호 금액(한도 적용 전)
      deduction: 0,
      eligible: false,
      remainingToThreshold: 0,
      remainingRoom: 0      // 한도까지 남은 여유(계산 공제액 기준)
    };

    // 1) 연간 합계가 총급여의 25%를 넘지 않으면 공제 0
    if (totalUsage <= threshold) {
      result.remainingToThreshold = threshold - totalUsage;
      result.remainingRoom = basicLimit;
      return result;
    }
    result.eligible = true;

    // 2) 사용 수단별 공제액 합계 (제2항 제1~5호)
    //    문화체육(30%)은 총급여 7천만 원 이하일 때만 별도 항목
    var base = creditAdj * CARD.creditRate
      + (debit + culture) * CARD.debitRate
      + (market + transit) * CARD.marketRate;
    base = Math.round(base);

    // 3) 최저사용금액에 해당하는 공제액 빼기 (제2항 제6호)
    //    공제율이 낮은 신용카드(15%) → 직불·문화체육(30%) → 전통시장·대중교통(40%) 순으로 채운다.
    var thresholdDeduction;
    if (threshold <= creditAdj) {
      thresholdDeduction = creditAdj > 0
        ? Math.round(threshold * CARD.creditRate)
        : 0;
    } else if (threshold <= creditAdj + debit + culture) {
      thresholdDeduction = Math.round(creditAdj * CARD.creditRate
        + (threshold - creditAdj) * CARD.debitRate);
    } else {
      thresholdDeduction = Math.round(creditAdj * CARD.creditRate
        + (debit + culture) * CARD.debitRate
        + (threshold - creditAdj - debit - culture) * CARD.marketRate);
    }

    var calculated = Math.max(0, base - thresholdDeduction);

    // 4) 기본한도 (§126의2⑩) + 전통시장·대중교통·문화체육 추가공제 (§126의2⑪)
    var additionBase = Math.round(market * CARD.marketRate + transit * CARD.transitRate
      + (cultureEligible ? culture * CARD.cultureRate : 0));
    var additionBaseCapped = Math.min(additionBase, extraCap);

    var basicApplied = Math.min(calculated, basicLimit);
    var extraApplied = calculated > basicLimit
      ? Math.min(calculated - basicLimit, additionBaseCapped)
      : 0;
    var deduction = basicApplied + extraApplied;

    result.baseAmount = base;
    result.thresholdDeduction = thresholdDeduction;
    result.calculated = calculated;
    result.basicApplied = basicApplied;
    result.extraApplied = extraApplied;
    result.additionBase = additionBase;
    result.additionBaseCapped = additionBaseCapped;
    result.deduction = deduction;
    result.remainingRoom = Math.max(0, result.maxDeduction - deduction);
    return result;
  }

  /** 기본한도 — 2026년 사용분부터 자녀등 수에 따라 확대 (조특법 §126의2⑩) */
  function basicCardLimit(salary, children) {
    var low = salary <= CARD.cultureSalaryCeiling; // 7천만 원 이하
    var c = Math.floor(n(children));
    if (c >= 2) return low ? 4000000 : 3000000;
    if (c === 1) return low ? 3500000 : 2750000;
    return low ? 3000000 : 2500000;
  }

  /** 추가공제 한도 (조특법 §126의2⑪1호) — 7천만 이하 300만 / 초과 200만 */
  function extraCardCap(salary) {
    return salary <= CARD.cultureSalaryCeiling ? 3000000 : 2000000;
  }

  /* ─────────────────── 2. 소득공제 → 실제 세금 절감액 ─────────────────── */

  /** 근로소득공제 (소득세법 §47①, 한도 2,000만 원) */
  function earnedIncomeDeduction(salary) {
    salary = won(salary);
    var d;
    if (salary <= 5000000) d = salary * 0.70;
    else if (salary <= 15000000) d = 3500000 + (salary - 5000000) * 0.40;
    else if (salary <= 45000000) d = 7500000 + (salary - 15000000) * 0.15;
    else if (salary <= 100000000) d = 12000000 + (salary - 45000000) * 0.05;
    else d = 14750000 + (salary - 100000000) * 0.02;
    d = Math.min(d, 20000000);
    return Math.round(Math.min(d, salary));
  }

  /** 4대보험료 근로자 부담 개략치 (2026년 요율) */
  function socialInsurance(salary) {
    salary = won(salary);
    var nps = Math.round(Math.min(salary, NPS_MONTHLY_CAP * 12) * NPS_RATE);
    var health = Math.round(salary * HEALTH_RATE);
    var ltc = Math.round(health * LTC_RATIO);
    var employment = Math.round(salary * EMPLOYMENT_RATE);
    var total = nps + health + ltc + employment;
    return { nps: nps, health: health, ltc: ltc, employment: employment, total: total };
  }

  /** 산출세액 (소득세법 §55①) */
  function incomeTax(taxBase) {
    var t = Math.max(0, won(taxBase));
    for (var i = 0; i < TAX_BRACKETS.length; i++) {
      var b = TAX_BRACKETS[i];
      if (t <= b.upTo) return Math.max(0, Math.round(t * b.rate - b.progressive));
    }
    return 0;
  }

  /** 과세표준이 속한 구간의 한계세율(지방소득세 포함) */
  function marginalRate(taxBase) {
    var t = Math.max(0, won(taxBase));
    for (var i = 0; i < TAX_BRACKETS.length; i++) {
      if (t <= TAX_BRACKETS[i].upTo) return TAX_BRACKETS[i].rate * (1 + LOCAL_TAX_RATE);
    }
    return 0.495;
  }

  /**
   * 카드 소득공제 1원이 늘 때 실제로 줄어드는 세금(지방소득세 포함)을
   * 소득공제 전후 산출세액을 각각 계산해 구한다.
   */
  function taxSaving(p) {
    p = p || {};
    var salary = won(p.salary);
    var deduction = won(p.deduction);
    var heads = 1 + Math.max(0, Math.floor(n(p.dependents))); // 본인 포함
    var earned = earnedIncomeDeduction(salary);
    var si = socialInsurance(salary).total;
    var personal = BASIC_DEDUCTION_PER_HEAD * heads;

    var incomeBase = Math.max(0, salary - earned - si - personal); // 카드 공제 전 과세표준
    var taxBaseBefore = incomeBase;
    var taxBaseAfter = Math.max(0, incomeBase - deduction);

    var taxBefore = incomeTax(taxBaseBefore);
    var taxAfter = incomeTax(taxBaseAfter);
    var saving = Math.round((taxBefore - taxAfter) * (1 + LOCAL_TAX_RATE));

    return {
      salary: salary,
      earnedDeduction: earned,
      socialInsurance: si,
      personalDeduction: personal,
      incomeBase: incomeBase,
      taxBaseBefore: taxBaseBefore,
      taxBaseAfter: taxBaseAfter,
      taxBefore: taxBefore,
      taxAfter: taxAfter,
      saving: saving,
      marginalRate: marginalRate(taxBaseAfter),
      effectiveRate: deduction > 0 ? saving / deduction : 0
    };
  }

  /* ─────────────────── 3. 연금계좌·고향사랑기부금 세액공제 ─────────────────── */

  /** 연금저축·IRP 세액공제 (소득세법 §59의3) */
  function pensionCredit(p) {
    p = p || {};
    var salary = won(p.salary);
    var pensionIn = won(p.pension);
    var irpIn = won(p.irp);

    var pension = Math.min(pensionIn, PENSION.pensionCap);
    var irp = Math.min(irpIn, PENSION.combinedCap);
    var base = Math.min(pension + irp, PENSION.combinedCap);
    var isHigh = salary <= 55000000;
    var rate = isHigh ? PENSION.highRate : PENSION.lowRate;

    return {
      pensionApplied: pension,
      irpApplied: irp,
      base: base,
      rate: rate,
      credit: Math.round(base * rate),
      remaining: PENSION.combinedCap - base
    };
  }

  /** 고향사랑기부금 세액공제 (2026년 기부금부터 10만~20만 원 구간 44%) */
  function hometownCredit(p) {
    p = p || {};
    var amount = Math.min(won(p.amount), HOMETOWN.cap);

    var b1 = Math.min(amount, HOMETOWN.band1);
    var t1 = Math.floor(b1 * HOMETOWN.band1Rate); // 소득세분(원 단위 절사)
    var l1 = Math.floor(t1 * LOCAL_TAX_RATE);      // 지방소득세분

    var b2 = clamp(amount - HOMETOWN.band1, 0, HOMETOWN.band2);
    var t2 = Math.floor(b2 * HOMETOWN.band2Rate);
    var l2 = Math.floor(t2 * LOCAL_TAX_RATE);

    var b3 = Math.max(0, amount - HOMETOWN.band1 - HOMETOWN.band2);
    var t3 = Math.floor(b3 * HOMETOWN.band3Rate);
    var l3 = Math.floor(t3 * LOCAL_TAX_RATE);

    var credit1 = t1 + l1, credit2 = t2 + l2, credit3 = t3 + l3;

    return {
      amount: amount,
      credit1: credit1,
      credit2: credit2,
      credit3: credit3,
      credit: credit1 + credit2 + credit3,
      gift: Math.floor(amount * HOMETOWN.giftRate)
    };
  }

  /* ─────────────────── 4. 10~12월 카드 전략 ─────────────────── */

  /**
   * 남은 기간 카드 전략과 "100만 원을 더 쓸 때" 비교.
   * 모든 금액은 원 단위, child/dependents는 위 계산과 같은 조건.
   */
  function strategy(p) {
    p = p || {};
    var salary = won(p.salary);
    var children = Math.max(0, Math.floor(n(p.children)));
    var dependents = Math.max(0, Math.floor(n(p.dependents)));
    var base = {
      salary: salary,
      credit: won(p.credit), debit: won(p.debit),
      market: won(p.market), transit: won(p.transit), culture: won(p.culture)
    };

    var now = cardDeduction(Object.assign({}, base, { children: children }));
    var nowTax = taxSaving({ salary: salary, deduction: now.deduction, dependents: dependents });

    var extra = 1000000; // 100만 원
    function trial(field) {
      var q = Object.assign({}, base, { children: children });
      q[field] = q[field] + extra;
      var d = cardDeduction(q);
      var t = taxSaving({ salary: salary, deduction: d.deduction, dependents: dependents });
      return {
        deduction: d.deduction,
        addedDeduction: Math.max(0, d.deduction - now.deduction),
        saving: t.saving,
        addedSaving: Math.max(0, t.saving - nowTax.saving)
      };
    }

    var maxed = now.deduction >= now.maxDeduction;

    var caseName;
    if (!now.eligible) caseName = 'before_threshold';
    else if (maxed) caseName = 'maxed';
    else caseName = 'over_threshold';

    return {
      caseName: caseName,
      now: now,
      nowTax: nowTax,
      gapToThreshold: now.remainingToThreshold,
      room: now.remainingRoom,
      trials: {
        credit: trial('credit'),
        debit: trial('debit'),
        market: trial('market'),
        transit: trial('transit'),
        culture: trial('culture')
      }
    };
  }

  /* ─────────────────── 5. 전체 계산 묶음 ─────────────────── */

  function calculate(input) {
    input = input || {};
    var children = Math.max(0, Math.floor(n(input.children)));
    var extraHeads = Math.floor(n(input.spouse)) + Math.floor(n(input.otherDependents));
    var dependents = children + extraHeads;

    var card = cardDeduction({
      salary: input.salary, credit: input.credit, debit: input.debit,
      market: input.market, transit: input.transit, culture: input.culture,
      children: children
    });
    var tax = taxSaving({ salary: input.salary, deduction: card.deduction, dependents: dependents });
    var pension = pensionCredit({ salary: input.salary, pension: input.pension, irp: input.irp });
    var hometown = hometownCredit({ amount: input.hometown });
    var plan = strategy({
      salary: input.salary, credit: input.credit, debit: input.debit,
      market: input.market, transit: input.transit, culture: input.culture,
      children: children, dependents: dependents
    });

    var totalCredit = pension.credit + hometown.credit;
    return {
      card: card,
      tax: tax,
      pension: pension,
      hometown: hometown,
      strategy: plan,
      bonus: {
        total: totalCredit,
        // 세액공제는 그 해 산출세액까지만 쓸 수 있다
        availableTax: tax.taxAfter,
        exceedsTax: totalCredit > tax.taxAfter
      }
    };
  }

  return {
    cardDeduction: cardDeduction,
    basicCardLimit: basicCardLimit,
    extraCardCap: extraCardCap,
    earnedIncomeDeduction: earnedIncomeDeduction,
    socialInsurance: socialInsurance,
    incomeTax: incomeTax,
    marginalRate: marginalRate,
    taxSaving: taxSaving,
    pensionCredit: pensionCredit,
    hometownCredit: hometownCredit,
    strategy: strategy,
    calculate: calculate,
    constants: {
      CARD: CARD, PENSION: PENSION, HOMETOWN: HOMETOWN,
      TAX_BRACKETS: TAX_BRACKETS, MAN: MAN
    }
  };
});
