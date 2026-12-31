(function () {
  'use strict';

  /* ─────────── 2026년 귀속 검증 세법 상수 ─────────── */
  var BRACKETS = [
    { min: 0,           max: 14000000,   rate: 0.06, ded: 0,        label: '1,400만 이하' },
    { min: 14000000,    max: 50000000,   rate: 0.15, ded: 1260000,  label: '1,400만 초과 ~ 5,000만' },
    { min: 50000000,    max: 88000000,   rate: 0.24, ded: 5760000,  label: '5,000만 초과 ~ 8,800만' },
    { min: 88000000,    max: 150000000,  rate: 0.35, ded: 15440000, label: '8,800만 초과 ~ 1.5억' },
    { min: 150000000,   max: 300000000,  rate: 0.38, ded: 19940000, label: '1.5억 초과 ~ 3억' },
    { min: 300000000,   max: 500000000,  rate: 0.40, ded: 25940000, label: '3억 초과 ~ 5억' },
    { min: 500000000,   max: 1000000000, rate: 0.42, ded: 35940000, label: '5억 초과 ~ 10억' },
    { min: 1000000000,  max: Infinity,   rate: 0.45, ded: 65940000, label: '10억 초과' }
  ];

  // 국세청고시 제2026-14호 (2025년 귀속 기준(단순)경비율.xlsx, 2026.04.29 배포 · 전체 1542개 업종)
  // 형식: [업종코드, 업종명, 단순경비율_일반(%), 단순경비율_초과(%), 기준경비율(%)]
  var NTS_META = { notice: "국세청고시 제2026-14호", year: 2025, count: 1542 };
  var NTS_CODES = [["525101","전자상거래 소매업",86,0,11.4],["552303","커피 전문점",87.5,0,15.1],["749910","시각 디자인업",78.8,0,19.1],["940100","작가",58.7,42.2,7.2],["940306","1인미디어콘텐츠창작자",64.1,49.7,12.1],["940903","학원강사,강사,과외교습자,재단사",61.7,46.4,15.4],["940909","기타자영업",64.1,49.7,17.4],["940918","퀵서비스배달원",79.4,71.2,19.8],["940926","소프트웨어프리랜서",64.4,50.2,20.9]]; // initial fallback before ./data/expense-rates.json loads
  var NTS_MAP = {};
  for (var _i = 0; _i < NTS_CODES.length; _i++) { NTS_MAP[NTS_CODES[_i][0]] = NTS_CODES[_i]; }
  var JOB_ALIASES = {
    "유튜버": ["940306"], "유튜브": ["940306"], "크리에이터": ["940306"], "유투버": ["940306"], "틱톡": ["940306"], "bj": ["940306"], "스트리머": ["940306"],
    "디자이너": ["749910", "749914", "749915", "749916", "940909"], "웹디자인": ["749910", "940909"], "그래픽": ["749910"], "인테리어": ["749914"],
    "카페": ["552303", "552310"], "커피숍": ["552303"], "커피": ["552303"], "다방": ["552303"],
    "개발자": ["940926", "722000", "940909"], "프로그래머": ["940926", "940909"], "코딩": ["940926", "722000"], "프리랜서": ["940926", "940909", "940306", "940903", "940100"],
    "배달": ["940918", "630904", "940907"], "라이더": ["940918"], "배민": ["940918"], "쿠팡이츠": ["940918"], "퀵": ["940918"],
    "강사": ["940903", "940920", "940921"], "과외": ["940903"], "학원": ["809005", "940903"], "튜터": ["940903"],
    "쇼핑몰": ["525101", "525104"], "스마트스토어": ["525101"], "온라인": ["525101", "525104"], "인스타": ["525104"], "sns": ["525104"],
    "작가": ["940100", "940306"], "웹툰": ["940100"], "소설": ["940100"], "블로거": ["940306", "940100"],
    "미용실": ["930203"], "헤어": ["930203"], "네일": ["930207"], "피부": ["930205"], "편의점": ["521992"], "식당": ["552101"]
  };
  var QUICK_JOBS = [
    { code: "940306", label: "유튜버·1인미디어" },
    { code: "940926", label: "개발자(프리)" },
    { code: "749910", label: "시각디자인" },
    { code: "552303", label: "카페·커피" },
    { code: "940918", label: "배달·퀵" },
    { code: "940903", label: "강사·과외" },
    { code: "525101", label: "전자상거래" },
    { code: "940100", label: "작가" }
  ];
  var LEGACY_JOB_MAP = { creator: "940306", dev: "940926", designer: "940909", instructor: "940903", writer: "940100", delivery: "940918" };
  function getJobCfg(key) {
    var code = LEGACY_JOB_MAP[key] || String(key || "940306");
    var row = NTS_MAP[code] || NTS_MAP["940306"] || NTS_CODES[0];
    return {
      code: row[0],
      rawName: row[1],
      name: row[1] + " (" + row[0] + ")",
      simpleBase: row[2] / 100,
      simpleExcess: row[3] > 0 ? row[3] / 100 : null,
      standard: row[4] / 100,
      simpleBasePct: row[2],
      simpleExcessPct: row[3],
      standardPct: row[4],
      threshold: 4000
    };
  }
  function searchJobs(query, limit) {
    var maxN = limit || 20;
    var q = String(query || "").trim().toLowerCase();
    if (!q) {
      var qrows = QUICK_JOBS.map(function (qj) { return NTS_MAP[qj.code]; }).filter(Boolean);
      return { total: qrows.length, items: qrows };
    }
    var seen = {};
    var out = [];
    function pushRow(row) {
      if (!row || seen[row[0]]) return;
      seen[row[0]] = true;
      out.push(row);
    }
    for (var ak in JOB_ALIASES) {
      if (ak.indexOf(q) !== -1 || q.indexOf(ak) !== -1) {
        var codes = JOB_ALIASES[ak];
        for (var ci = 0; ci < codes.length; ci++) pushRow(NTS_MAP[codes[ci]]);
      }
    }
    if (/^\d+$/.test(q)) {
      for (var i = 0; i < NTS_CODES.length; i++) {
        if (NTS_CODES[i][0].indexOf(q) === 0) pushRow(NTS_CODES[i]);
      }
    }
    for (var j = 0; j < NTS_CODES.length; j++) {
      var r = NTS_CODES[j];
      if (r[0].indexOf(q) !== -1 || r[1].toLowerCase().indexOf(q) !== -1) {
        pushRow(r);
      }
    }
    return { total: out.length, items: out.slice(0, maxN) };
  }
  var FILING_META = {
    simple_book:  { tag: '간편장부 기준', title: '💼 예상 종합소득금액 (매출 − 필요경비)', desc: '<b>간편장부 (장부 기장):</b> 예상 종합소득금액(매출 − 필요경비)을 직접 입력합니다. 간편장부 대상자가 복식부기로 신고할 때만 <b>기장세액공제(20%, 연 100만 한도)</b>가 적용됩니다.' },
    double_book:  { tag: '복식부기 기준', title: '💼 예상 종합소득금액 (장부 기준)', desc: '<b>복식부기 (의무 기장):</b> 복식부기 의무자는 <b>기장세액공제가 적용되지 않습니다</b>(토글 자동 비활성화). 기본·노란우산·연금/IRP·고향사랑·표준/자녀공제는 동일하게 반영돼요.' },
    simple_exp:   { tag: '단순경비율(추계)', title: '🧮 추정 종합소득금액 (단순경비율 자동 계산)', desc: '<b>단순경비율 (추계):</b> 연간 매출과 대표 업종 단순경비율(참고치)로 소득금액을 자동 산출합니다. 추계 신고는 <b>기장세액공제 미적용</b>이며, 실제 업종코드별 비율은 홈택스에서 확인하세요.' },
    standard_exp: { tag: '기준경비율(추계)', title: '🧮 추정 종합소득금액 (기준경비율 자동 계산)', desc: '<b>기준경비율 (추계):</b> <code>매출 − 주요경비(매입·임차료·인건비) − (매출 × 기준경비율)</code> 간이 산식입니다. 추계 신고는 <b>기장세액공제 미적용</b>이며, 기장의무자의 추계 신고 시 무기장가산세 등 불이익에 유의하세요.' }
  };

  var PENSION = { pensionCap: 6000000, combinedCap: 9000000, threshold: 45000000, highNat: 0.15, lowNat: 0.12 };
  var HOMETOWN = { cap: 20000000, band1: 100000, band2: 100000, band2Nat: 0.40, band3Nat: 0.15, giftRate: 0.30 };
  var PERSONAL_EACH = 1500000;
  var STD_CREDIT_NAT = 70000;
  var BOOKKEEPING_RATE = 0.20;
  var BOOKKEEPING_CAP_NAT = 1000000;
  var EFILING_CREDIT_NAT = 10000; // 조특령 §104조의5 (2026.2.27 개정: 2만 → 1만 원)
  var MAX_DEPS = 6;
  var MAX_CHILDREN = 6;
  var MAX_INCOME_MAN = 120000;

  var state = {
    filingType: 'simple_book', // 'simple_book' | 'double_book' | 'simple_exp' | 'standard_exp'
    incomeMan: 5500,
    revMan: 5000,
    majorExpMan: 500,
    jobKey: '940306',
    yellowMan: 500,
    pensionMan: 400,
    irpMan: 200,
    hometownMan: 20,
    selfDed: true,
    deps: 1,
    stdCredit: true,
    children: 0,
    bookkeeping: false,
    efiling: false,
    prepaidMode: 'total',
    prepaidWon: 0,
    estRevMan: 5000,
    estJob: '940306'
  };

  var $ = function (id) { return document.getElementById(id); };
  var incomeInput = $('income-input');
  var incomeRange = $('income-range');
  var revInput = $('rev-input');
    var majorExpInput = $('major-exp-input');
  var yellowEl = $('yellow');
  var pensionEl = $('pension');
  var irpEl = $('irp');
  var hometownEl = $('hometown');
  var chkSelf = $('chk-self');
  var chkStd = $('chk-std');
  var chkBook = $('chk-book');
  var chkEfiling = $('chk-efiling');
  var prepaidInput = $('prepaid-input');
  var estRevInput = $('est-rev');
  
  function safeNum(v, min, max) {
    var n = Number(v);
    if (!isFinite(n) || isNaN(n)) return min;
    return Math.max(min, Math.min(max, n));
  }
  function won(n) { return Math.floor(Math.max(0, n)).toLocaleString('ko-KR'); }
  function wonText(n) { return won(n) + '원'; }
  function manText(man) {
    var m = Math.round(safeNum(man, 0, MAX_INCOME_MAN));
    if (m === 0) return '0원';
    if (m % 10000 === 0) return (m / 10000).toLocaleString('ko-KR') + '억 원';
    if (m > 10000) {
      var eok = Math.floor(m / 10000);
      var rem = m % 10000;
      return eok + '억 ' + rem.toLocaleString('ko-KR') + '만 원';
    }
    return m.toLocaleString('ko-KR') + '만 원';
  }
  function floorLocal(nat) { return Math.floor(Math.max(0, nat) * 0.1); }

  /* ─────────── 핵심 계산 함수 ─────────── */
  function getBracket(taxBase) {
    var b = Math.max(0, taxBase);
    for (var i = 0; i < BRACKETS.length; i++) {
      if (b <= BRACKETS[i].max) return { index: i, bracket: BRACKETS[i] };
    }
    return { index: BRACKETS.length - 1, bracket: BRACKETS[BRACKETS.length - 1] };
  }

  function calcNationalTax(taxBase) {
    var b = Math.max(0, taxBase);
    if (b === 0) return 0;
    var info = getBracket(b).bracket;
    return Math.max(0, Math.floor(b * info.rate - info.ded));
  }

  function getYellowLimit(incomeWon) {
    if (incomeWon <= 40000000) return 6000000;
    if (incomeWon <= 60000000) return 5000000;
    if (incomeWon <= 100000000) return 4000000;
    return 2000000;
  }

  function calcChildCreditNat(count) {
    var c = Math.max(0, Math.floor(count));
    if (c === 0) return 0;
    if (c === 1) return 250000;
    if (c === 2) return 550000;
    return 550000 + (c - 2) * 400000;
  }

  function calcSimpleExpense(revMan, jobKey) {
    var rev = safeNum(revMan, 0, MAX_INCOME_MAN);
    var cfg = getJobCfg(jobKey);
    var expMan = 0;
    if (cfg.simpleExcess !== null && rev > cfg.threshold) {
      expMan = cfg.threshold * cfg.simpleBase + (rev - cfg.threshold) * cfg.simpleExcess;
    } else {
      expMan = rev * cfg.simpleBase;
    }
    var expRounded = Math.round(expMan);
    var estIncomeMan = Math.max(0, Math.round(rev - expRounded));
    return { revMan: rev, expenseMan: expRounded, estIncomeMan: estIncomeMan, cfg: cfg };
  }

  function calcStandardExpense(revMan, majorExpMan, jobKey) {
    var rev = safeNum(revMan, 0, MAX_INCOME_MAN);
    var major = safeNum(majorExpMan, 0, MAX_INCOME_MAN);
    var cfg = getJobCfg(jobKey);
    var stdExpMan = Math.round(rev * cfg.standard);
    var estIncomeMan = Math.max(0, Math.round(rev - major - stdExpMan));
    return { revMan: rev, majorExpMan: major, stdExpMan: stdExpMan, estIncomeMan: estIncomeMan, cfg: cfg };
  }

  function getEffectiveIncomeMan(s) {
    if (s.filingType === 'simple_exp') {
      return calcSimpleExpense(s.revMan, s.jobKey).estIncomeMan;
    }
    if (s.filingType === 'standard_exp') {
      return calcStandardExpense(s.revMan, s.majorExpMan, s.jobKey).estIncomeMan;
    }
    return safeNum(s.incomeMan, 0, MAX_INCOME_MAN);
  }

  function splitPrepaid(inputWon, mode) {
    var val = Math.floor(safeNum(inputWon, 0, 500000000));
    if (val === 0) return { nat: 0, loc: 0, total: 0 };
    if (mode === 'nat') {
      var loc = floorLocal(val);
      return { nat: val, loc: loc, total: val + loc };
    }
    var nat = Math.floor(val * 100 / 110);
    return { nat: nat, loc: val - nat, total: val };
  }

  function calculateAll(s) {
    var effIncomeMan = getEffectiveIncomeMan(s);
    var income = effIncomeMan * 10000;
    var bookkeepingAllowed = (s.filingType === 'simple_book');

    var personalCount = (s.selfDed ? 1 : 0) + safeNum(s.deps, 0, MAX_DEPS);
    var personalDed = Math.min(income, personalCount * PERSONAL_EACH);

    // 1) 기본공제
    var taxNat0 = calcNationalTax(income);
    var taxLoc0 = floorLocal(taxNat0);

    var baseAfterPersonal = Math.max(0, income - personalDed);
    var taxNatAfterPersonal = calcNationalTax(baseAfterPersonal);
    var taxLocAfterPersonal = floorLocal(taxNatAfterPersonal);

    var personalSaveNat = taxNat0 - taxNatAfterPersonal;
    var personalSaveLoc = taxLoc0 - taxLocAfterPersonal;

    // 2) 노란우산공제
    var yellowLimit = getYellowLimit(income);
    var yellowIn = safeNum(s.yellowMan, 0, 1800) * 10000;
    var yellowApplied = Math.min(yellowIn, yellowLimit, baseAfterPersonal);
    var yellowOver = Math.max(0, yellowIn - yellowLimit);

    var taxBase = Math.max(0, baseAfterPersonal - yellowApplied);
    var taxNatAfterYellow = calcNationalTax(taxBase);
    var taxLocAfterYellow = floorLocal(taxNatAfterYellow);

    var yellowSaveNat = taxNatAfterPersonal - taxNatAfterYellow;
    var yellowSaveLoc = taxLocAfterPersonal - taxLocAfterYellow;

    var bracketInfo = getBracket(taxBase);
    var margRatePct = Math.round(bracketInfo.bracket.rate * 100);
    var margTotalPct = (bracketInfo.bracket.rate * 1.1 * 100).toFixed(1).replace(/\.0$/, '');

    // 3) 연금저축·IRP
    var pensionIn = safeNum(s.pensionMan, 0, 900) * 10000;
    var irpIn = safeNum(s.irpMan, 0, 900) * 10000;
    var pensionOnlyApplied = Math.min(pensionIn, PENSION.pensionCap);
    var pensionBase = Math.min(pensionOnlyApplied + irpIn, PENSION.combinedCap);
    var pensionOnlyOver = Math.max(0, pensionIn - PENSION.pensionCap);
    var pensionCombOver = Math.max(0, pensionOnlyApplied + irpIn - PENSION.combinedCap);
    var pensionIsHigh = income > 0 && income <= PENSION.threshold;
    var pensionNatRate = pensionIsHigh ? PENSION.highNat : PENSION.lowNat;
    var pensionSaveNat = income > 0 ? Math.floor(pensionBase * pensionNatRate) : 0;
    var pensionSaveLoc = floorLocal(pensionSaveNat);

    // 4) 고향사랑기부금
    var hIn = safeNum(s.hometownMan, 0, 2000) * 10000;
    var hAmount = Math.min(hIn, HOMETOWN.cap);
    var b1 = Math.min(hAmount, HOMETOWN.band1);
    var t1 = Math.floor(b1 * 100 / 110);
    var b2 = Math.max(0, Math.min(hAmount - HOMETOWN.band1, HOMETOWN.band2));
    var t2 = Math.floor(b2 * HOMETOWN.band2Nat);
    var b3 = Math.max(0, hAmount - HOMETOWN.band1 - HOMETOWN.band2);
    var t3 = Math.floor(b3 * HOMETOWN.band3Nat);
    var hSaveNat = income > 0 ? (t1 + t2 + t3) : 0;
    var hSaveLoc = income > 0 ? (floorLocal(t1) + floorLocal(t2) + floorLocal(t3)) : 0;
    var hGift = Math.floor(hAmount * HOMETOWN.giftRate);

    // 5) 표준·자녀세액공제
    var stdNat = (s.stdCredit && income > 0) ? STD_CREDIT_NAT : 0;
    var stdLoc = floorLocal(stdNat);
    var childCount = safeNum(s.children, 0, MAX_CHILDREN);
    var childNat = income > 0 ? calcChildCreditNat(childCount) : 0;
    var childLoc = floorLocal(childNat);

    // 6) 기장세액공제 (간편장부 유형일 때만 허용!) + 전자신고 세액공제
    var bookNat = (bookkeepingAllowed && s.bookkeeping && income > 0)
      ? Math.min(BOOKKEEPING_CAP_NAT, Math.floor(taxNatAfterYellow * BOOKKEEPING_RATE))
      : 0;
    var bookLoc = floorLocal(bookNat);
    var efilingNat = (s.efiling && income > 0) ? EFILING_CREDIT_NAT : 0;
    var efilingLoc = 0;

    // 0원 하한 방어 (산출세액 초과 소멸)
    var rawCreditsNat = pensionSaveNat + hSaveNat + stdNat + childNat + bookNat + efilingNat;
    var rawCreditsLoc = pensionSaveLoc + hSaveLoc + stdLoc + childLoc + bookLoc + efilingLoc;
    var appliedCreditsNat = Math.min(taxNatAfterYellow, rawCreditsNat);
    var appliedCreditsLoc = Math.min(taxLocAfterYellow, rawCreditsLoc);
    var creditCapped = (rawCreditsNat > taxNatAfterYellow) || (rawCreditsLoc > taxLocAfterYellow);

    var finalTaxNat = Math.max(0, taxNatAfterYellow - appliedCreditsNat);
    var finalTaxLoc = Math.max(0, taxLocAfterYellow - appliedCreditsLoc);
    var finalTaxTotal = finalTaxNat + finalTaxLoc;

    var totalSaveNat = personalSaveNat + yellowSaveNat + appliedCreditsNat;
    var totalSaveLoc = personalSaveLoc + yellowSaveLoc + appliedCreditsLoc;

    // 7) 3.3% 기납부세액 비교
    var prepaid = splitPrepaid(s.prepaidWon, s.prepaidMode);

    return {
      filingType: s.filingType,
      bookkeepingAllowed: bookkeepingAllowed,
      effIncomeMan: effIncomeMan,
      income: income,
      personalDed: personalDed,
      personalSaveNat: personalSaveNat,
      personalSaveLoc: personalSaveLoc,
      yellowLimit: yellowLimit,
      yellowApplied: yellowApplied,
      yellowOver: yellowOver,
      yellowSaveNat: yellowSaveNat,
      yellowSaveLoc: yellowSaveLoc,
      taxBase: taxBase,
      bracketIndex: bracketInfo.index,
      margRatePct: margRatePct,
      margTotalPct: margTotalPct,
      pensionBase: pensionBase,
      pensionOnlyOver: pensionOnlyOver,
      pensionCombOver: pensionCombOver,
      pensionRemaining: PENSION.combinedCap - pensionBase,
      pensionRateLabel: pensionIsHigh ? '16.5%' : '13.2%',
      pensionNatRate: pensionNatRate,
      pensionSaveNat: pensionSaveNat,
      pensionSaveLoc: pensionSaveLoc,
      hAmount: hAmount,
      hSaveNat: hSaveNat,
      hSaveLoc: hSaveLoc,
      hGift: hGift,
      stdNat: stdNat,
      stdLoc: stdLoc,
      childNat: childNat,
      childLoc: childLoc,
      bookNat: bookNat,
      bookLoc: bookLoc,
      efilingNat: efilingNat,
      efilingLoc: efilingLoc,
      toggleSaveNat: personalSaveNat + stdNat + childNat + bookNat + efilingNat,
      toggleSaveLoc: personalSaveLoc + stdLoc + childLoc + bookLoc + efilingLoc,
      taxNatAfterYellow: taxNatAfterYellow,
      creditCapped: creditCapped,
      cappedDiffNat: Math.max(0, rawCreditsNat - appliedCreditsNat),
      finalTaxNat: finalTaxNat,
      finalTaxLoc: finalTaxLoc,
      finalTaxTotal: finalTaxTotal,
      totalSaveNat: totalSaveNat,
      totalSaveLoc: totalSaveLoc,
      totalSave: totalSaveNat + totalSaveLoc,
      prepaid: prepaid,
      settleNat: prepaid.nat - finalTaxNat,
      settleLoc: prepaid.loc - finalTaxLoc,
      settleTotal: prepaid.total - finalTaxTotal
    };
  }

  function buildRateTable(activeIdx) {
    var tbody = $('rate-tbody');
    if (!tbody) return;
    var html = '';
    for (var i = 0; i < BRACKETS.length; i++) {
      var b = BRACKETS[i];
      var natPct = Math.round(b.rate * 100) + '%';
      var totPct = (b.rate * 1.1 * 100).toFixed(1).replace(/\.0$/, '') + '%';
      html += '<tr class="' + (i === activeIdx ? 'is-cur' : '') + '">'
        + '<td>' + b.label + (i === activeIdx ? ' <b>(현재)</b>' : '') + '</td>'
        + '<td>' + natPct + '</td>'
        + '<td>' + totPct + '</td>'
        + '<td>' + (b.ded === 0 ? '-' : wonText(b.ded)) + '</td>'
        + '</tr>';
    }
    tbody.innerHTML = html;
  }

  function paintRange(el) {
    var min = Number(el.min), max = Number(el.max), val = Number(el.value);
    var pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--p', Math.max(0, Math.min(100, pct)).toFixed(1) + '%');
  }

  function paintStack(y, p, h, t) {
    var total = y + p + h + t;
    var sy = $('st-y'), sp = $('st-p'), sh = $('st-h'), st = $('st-t');
    if (!sy || !sp || !sh || !st) return;
    if (total <= 0) {
      sy.style.width = '0%'; sp.style.width = '0%'; sh.style.width = '0%'; st.style.width = '0%';
      return;
    }
    sy.style.width = (y / total * 100).toFixed(2) + '%';
    sp.style.width = (p / total * 100).toFixed(2) + '%';
    sh.style.width = (h / total * 100).toFixed(2) + '%';
    st.style.width = (t / total * 100).toFixed(2) + '%';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function renderJobSelected(elId, code) {
    var el = $(elId);
    if (!el) return;
    var cfg = getJobCfg(code);
    var excTxt = cfg.simpleExcessPct > 0 ? (' · 초과 ' + cfg.simpleExcessPct + '%') : '';
    el.innerHTML = '<div><span class="jsc-code">' + escapeHtml(cfg.code) + '</span><span class="jsc-name">' + escapeHtml(cfg.rawName) + '</span></div>'
      + '<div class="jsc-rates">단순 ' + cfg.simpleBasePct + '%' + excTxt + ' · 기준 ' + cfg.standardPct + '%</div>';
  }

  function renderQuickChips(containerId, activeCode, onPick) {
    var box = $(containerId);
    if (!box) return;
    var html = '';
    for (var i = 0; i < QUICK_JOBS.length; i++) {
      var q = QUICK_JOBS[i];
      var on = (q.code === activeCode) ? ' on' : '';
      html += '<button type="button" class="job-qchip' + on + '" data-qcode="' + q.code + '">' + escapeHtml(q.label) + '</button>';
    }
    box.innerHTML = html;
    Array.prototype.forEach.call(box.querySelectorAll('.job-qchip'), function (btn) {
      btn.addEventListener('click', function () {
        onPick(btn.getAttribute('data-qcode'));
      });
    });
  }

  function renderJobResults(resultsId, query, activeCode, onPick) {
    var box = $(resultsId);
    if (!box) return;
    var res = searchJobs(query, 20);
    if (!res.items.length) {
      box.innerHTML = '<div class="job-empty">일치하는 업종이 없어요. 키워드(예: 카페, 디자이너, 배달)나 6자리 코드로 검색해 보세요.</div>';
      box.hidden = false;
      return;
    }
    var head = query.trim()
      ? ('검색 결과 ' + res.total.toLocaleString('ko-KR') + '건' + (res.total > 20 ? ' 중 상위 20개 표시' : ''))
      : '자주 찾는 대표 업종 (키워드·코드 입력 시 전체 1,542개 검색)';
    var html = '<div class="job-count-bar">' + head + '</div>';
    for (var i = 0; i < res.items.length; i++) {
      var row = res.items[i];
      var cls = (row[0] === activeCode) ? ' is-active' : '';
      var exc = row[3] > 0 ? (' (초과 ' + row[3] + '%)') : '';
      html += '<button type="button" class="job-item' + cls + '" data-pick-code="' + row[0] + '">'
        + '<span class="ji-top"><span>' + escapeHtml(row[1]) + '</span><span class="ji-code">' + row[0] + '</span></span>'
        + '<span class="ji-sub">단순경비율 ' + row[2] + '%' + exc + ' · 기준경비율 ' + row[4] + '%</span>'
        + '</button>';
    }
    box.innerHTML = html;
    box.hidden = false;
    Array.prototype.forEach.call(box.querySelectorAll('.job-item'), function (btn) {
      btn.addEventListener('click', function () {
        onPick(btn.getAttribute('data-pick-code'));
        box.hidden = true;
      });
    });
  }

  function applySelectedJob(code) {
    var cfg = getJobCfg(code);
    state.jobKey = cfg.code;
    state.estJob = cfg.code;
    var jIn = $('job-search'), eIn = $('est-job-search');
    if (jIn) jIn.value = '';
    if (eIn) eIn.value = '';
    var jClr = $('job-clear'), eClr = $('est-job-clear');
    if (jClr) jClr.hidden = true;
    if (eClr) eClr.hidden = true;
    var jRes = $('job-results'), eRes = $('est-job-results');
    if (jRes) jRes.hidden = true;
    if (eRes) eRes.hidden = true;
    render();
    showToast(cfg.rawName + ' (' + cfg.code + ') 업종을 반영했어요 ✓');
  }

  function bindJobSearchWidget(inputId, clearId, resultsId) {
    var inp = $(inputId), clr = $(clearId), resBox = $(resultsId);
    if (!inp) return;
    inp.addEventListener('input', function () {
      var v = inp.value;
      if (clr) clr.hidden = !v.length;
      renderJobResults(resultsId, v, state.jobKey, applySelectedJob);
    });
    inp.addEventListener('focus', function () {
      renderJobResults(resultsId, inp.value, state.jobKey, applySelectedJob);
    });
    if (clr) {
      clr.addEventListener('click', function () {
        inp.value = '';
        clr.hidden = true;
        renderJobResults(resultsId, '', state.jobKey, applySelectedJob);
        inp.focus();
      });
    }
    document.addEventListener('click', function (ev) {
      if (!resBox || resBox.hidden) return;
      var t = ev.target;
      if (t !== inp && t !== clr && resBox.contains && !resBox.contains(t)) {
        resBox.hidden = true;
      }
    });
  }

  function renderEstimator() {
    var est = calcSimpleExpense(state.estRevMan, state.estJob);
    $('est-expense-txt').textContent = '추정 경비: ' + manText(est.expenseMan);
    $('est-income-val').textContent = manText(est.estIncomeMan);
    renderJobSelected('est-job-selected', state.estJob);
    renderQuickChips('est-job-chips', state.estJob, applySelectedJob);
  }

  var lastTotal = -1;
  function render() {
    var r = calculateAll(state);
    var meta = FILING_META[state.filingType] || FILING_META.simple_book;

    // 신고 유형 탭 및 패널 전환
    Array.prototype.forEach.call(document.querySelectorAll('.filing-btn'), function (b) {
      var on = b.getAttribute('data-filing') === state.filingType;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('res-filing-tag').textContent = meta.tag;
    $('income-title').textContent = meta.title;
    $('filing-desc').innerHTML = meta.desc;

    var isEst = (state.filingType === 'simple_exp' || state.filingType === 'standard_exp');
    $('mode-book-panel').hidden = isEst;
    $('mode-est-panel').hidden = !isEst;
    $('major-exp-wrap').hidden = (state.filingType !== 'standard_exp');

    if (state.filingType === 'simple_exp') {
      var se = calcSimpleExpense(state.revMan, state.jobKey);
      var rateTxt = (se.cfg.simpleBase * 100).toFixed(1) + '%';
      if (se.cfg.simpleExcess !== null && se.revMan > se.cfg.threshold) {
        rateTxt += ' (4천만 초과분 ' + (se.cfg.simpleExcess * 100).toFixed(1) + '%)';
      }
      $('live-est-breakdown').textContent = '단순경비율 ' + rateTxt + ' → 추정 경비 ' + manText(se.expenseMan);
      $('live-est-income').textContent = manText(se.estIncomeMan);
      $('live-est-hint').textContent = '※ ' + se.cfg.name + ' · 국세청고시 제2026-14호(2025년 귀속) 참고치입니다. 실제 신고 시 홈택스 조회 경비율을 확인하세요.';
    } else if (state.filingType === 'standard_exp') {
      var st = calcStandardExpense(state.revMan, state.majorExpMan, state.jobKey);
      $('live-est-breakdown').textContent = '기준경비율 ' + (st.cfg.standard * 100).toFixed(1) + '% (' + manText(st.stdExpMan) + ') + 주요경비 ' + manText(st.majorExpMan);
      $('live-est-income').textContent = manText(st.estIncomeMan);
      $('live-est-hint').textContent = '※ 단순경비율 배율 한도가 적용될 수 있으며, 기장의무자의 추계 신고 시 무기장가산세 등 주의가 필요합니다.';
    }

    // 기장세액공제 활성/비활성 동기화
    chkBook.disabled = !r.bookkeepingAllowed;
    $('book-row').classList.toggle('is-disabled', !r.bookkeepingAllowed);
    var bBadge = $('book-status-badge');
    if (r.bookkeepingAllowed) {
      bBadge.className = 'badge-ok';
      bBadge.textContent = '간편장부 대상';
      $('book-row-desc').textContent = '간편장부 대상자가 복식부기로 신고할 때만 적용됩니다 (소득세법 §56조의2, 단일 사업소득 간이 기준 · 지방세 10% 별도)';
    } else {
      bBadge.className = 'badge-muted';
      bBadge.textContent = '미적용';
      $('book-row-desc').textContent = state.filingType === 'double_book'
        ? '복식부기 의무자는 기장세액공제가 적용되지 않습니다.'
        : '추계(단순·기준경비율) 신고는 기장세액공제가 적용되지 않습니다.';
    }

    // 결과 카드 렌더
    var yTot = r.yellowSaveNat + r.yellowSaveLoc;
    var pTot = r.pensionSaveNat + r.pensionSaveLoc;
    var hTot = r.hSaveNat + r.hSaveLoc;
    var tTot = r.toggleSaveNat + r.toggleSaveLoc;

    $('total-save').textContent = won(r.totalSave);
    $('mini-total').textContent = wonText(r.totalSave);
    $('total-nat').textContent = wonText(r.totalSaveNat);
    $('total-loc').textContent = wonText(r.totalSaveLoc);
    $('bracket-badge').textContent = r.income === 0 ? '0%' : (r.margRatePct + '% (' + r.margTotalPct + '%)');

    $('bd-yellow').textContent = wonText(yTot);
    $('bd-yellow-sub').textContent = '국세 ' + won(r.yellowSaveNat) + ' / 지방 ' + won(r.yellowSaveLoc);
    $('bd-yellow-row').classList.toggle('zero', yTot === 0);

    $('bd-pension').textContent = wonText(pTot);
    $('bd-pension-sub').textContent = '국세 ' + won(r.pensionSaveNat) + ' / 지방 ' + won(r.pensionSaveLoc);
    $('bd-pension-row').classList.toggle('zero', pTot === 0);

    $('bd-hometown').textContent = wonText(hTot);
    $('bd-hometown-sub').textContent = '국세 ' + won(r.hSaveNat) + ' / 지방 ' + won(r.hSaveLoc);
    $('bd-hometown-row').classList.toggle('zero', hTot === 0);

    $('bd-toggle').textContent = wonText(tTot);
    $('bd-toggle-sub').textContent = '국세 ' + won(r.toggleSaveNat) + ' / 지방 ' + won(r.toggleSaveLoc);
    $('bd-toggle-row').classList.toggle('zero', tTot === 0);

    paintStack(yTot, pTot, hTot, tTot);

    var rn = $('result-num');
    if (lastTotal !== -1 && r.totalSave !== lastTotal) {
      rn.classList.remove('pop');
      void rn.offsetWidth;
      rn.classList.add('pop');
    }
    lastTotal = r.totalSave;

    $('sum-taxbase').textContent = wonText(r.taxBase);
    $('sum-rate').textContent = r.income === 0 ? '0%' : (r.margRatePct + '% (지방세 포함 ' + r.margTotalPct + '%)');
    $('sum-final-tax').textContent = wonText(r.finalTaxTotal);

    if (r.income === 0) {
      $('result-note').textContent = '종합소득금액이 0원이면 산출세액과 예상 절세액도 0원이에요.';
    } else {
      $('result-note').textContent = '반영 소득금액 ' + manText(r.effIncomeMan) + ' · 한계세율 ' + r.margRatePct + '% (지방세 포함 ' + r.margTotalPct + '%) · 연금 공제율 ' + r.pensionRateLabel;
    }

    var cw = $('cap-warn');
    if (r.income > 0 && r.creditCapped) {
      cw.hidden = false;
      cw.textContent = '⚠️ 세액공제 합계가 산출세액(' + wonText(r.taxNatAfterYellow) + ')을 넘어 국세 약 ' + wonText(r.cappedDiffNat) + '은 소멸(환급 불가)되어 합계에서 제외했어요.';
    } else {
      cw.hidden = true;
    }

    // 3.3% 기납부세액 비교 표시
    var pb = $('prepaid-banner');
    var pc = $('prepaid-out-card');
    if (r.prepaid.total > 0) {
      var isRefund = r.settleTotal > 0;
      var isOwe = r.settleTotal < 0;
      var labelTxt = isRefund ? '🎉 5월 예상 환급액' : (isOwe ? '📌 5월 예상 추가납부액' : '✨ 정산 금액 딱 맞음');
      var absVal = wonText(Math.abs(r.settleTotal));

      pb.hidden = false;
      pb.className = 'prepaid-banner' + (isRefund ? ' is-refund' : (isOwe ? ' is-owe' : ''));
      $('prepaid-banner-label').textContent = labelTxt + ' (기납부 ' + wonText(r.prepaid.total) + ' 반영)';
      $('prepaid-banner-val').textContent = absVal;

      pc.hidden = false;
      pc.className = 'prepaid-out-card' + (isRefund ? ' is-refund' : (isOwe ? ' is-owe' : ''));
      $('prepaid-out-label').textContent = labelTxt;
      $('prepaid-out-val').textContent = absVal;
      var nLbl = r.settleNat >= 0 ? ('환급 ' + wonText(r.settleNat)) : ('추가납부 ' + wonText(Math.abs(r.settleNat)));
      var lLbl = r.settleLoc >= 0 ? ('환급 ' + wonText(r.settleLoc)) : ('추가납부 ' + wonText(Math.abs(r.settleLoc)));
      $('prepaid-out-detail').textContent = '기납부 ' + wonText(r.prepaid.total) + ' (국세 ' + wonText(r.prepaid.nat) + ' + 지방 ' + wonText(r.prepaid.loc) + ') − 결정세액 ' + wonText(r.finalTaxTotal) + ' → 국세 ' + nLbl + ' · 지방 ' + lLbl;
    } else {
      pb.hidden = true;
      pc.hidden = true;
    }

    // 입력 출력값 동기화
    $('income-out').textContent = manText(r.effIncomeMan);
    incomeRange.value = Math.min(20000, state.incomeMan);
    paintRange(incomeRange);

    $('yellow-out').textContent = manText(state.yellowMan);
    paintRange(yellowEl);
    var yl = $('yellow-live');
    if (r.income === 0) {
      yl.textContent = '💡 종합소득금액을 입력하면 내 공제 한도와 예상 절세액이 계산돼요.';
    } else if (r.yellowOver > 0) {
      yl.textContent = '⚠️ 내 소득 구간 한도(' + manText(r.yellowLimit / 10000) + ')를 넘는 ' + manText(r.yellowOver / 10000) + '은 올해 소득공제에서 제외돼요.';
    } else if (r.yellowApplied < r.yellowLimit) {
      yl.textContent = '✨ 내 구간 한도 ' + manText(r.yellowLimit / 10000) + ' 중 ' + manText((r.yellowLimit - r.yellowApplied) / 10000) + ' 더 채울 수 있어요! (적용 공제액 ' + manText(r.yellowApplied / 10000) + ')';
    } else {
      yl.textContent = '🎉 내 구간 한도(' + manText(r.yellowLimit / 10000) + ')를 꽉 채웠어요! 예상 절세액 ' + wonText(yTot);
    }

    $('pension-out').textContent = manText(state.pensionMan);
    $('irp-out').textContent = manText(state.irpMan);
    paintRange(pensionEl); paintRange(irpEl);
    var pl = $('pension-live');
    if (r.pensionCombOver > 0) {
      pl.textContent = '⚠️ 합산 900만 원을 넘는 ' + manText(r.pensionCombOver / 10000) + '은 공제 대상이 아니에요.';
    } else if (r.pensionOnlyOver > 0) {
      pl.textContent = '💡 연금저축은 600만 원까지만 인정돼요. 남는 ' + manText(r.pensionOnlyOver / 10000) + '은 IRP로 채워 보세요!';
    } else if (r.pensionRemaining > 0) {
      var moreNat = r.income > 0 ? Math.floor(r.pensionRemaining * r.pensionNatRate) : 0;
      var moreTot = moreNat + floorLocal(moreNat);
      pl.textContent = '✨ 합산 한도가 ' + manText(r.pensionRemaining / 10000) + ' 남았어요 · ' + r.pensionRateLabel + ' 기준 최대 ' + wonText(moreTot) + ' 더 아낄 수 있어요.';
    } else {
      pl.textContent = '🎉 합산 900만 원 한도를 꽉 채웠어요! (' + r.pensionRateLabel + ' 적용)';
    }

    $('hometown-out').textContent = manText(state.hometownMan);
    paintRange(hometownEl);
    var hl = $('hometown-live');
    if (r.hAmount === 0) {
      hl.textContent = '💡 10만 원 이하 전액 공제, 10~20만 원 구간은 44% 공제예요.';
    } else if (r.hAmount <= 100000) {
      hl.textContent = '🏡 10만 원 이하 구간: 원 미만 절사로 국세 ' + wonText(r.hSaveNat) + ' + 지방세 ' + wonText(r.hSaveLoc) + ' 공제!';
    } else if (r.hAmount <= 200000) {
      hl.textContent = '🎉 44% 공제 구간! 답례품·포인트 최대 ' + wonText(r.hGift) + '(30%)은 별도 혜택이에요.';
    } else {
      hl.textContent = '💡 20만 원 초과분은 16.5% 적용 · 답례품 최대 ' + wonText(r.hGift) + '(30%) 별도!';
    }

    $('toggle-out').textContent = wonText(tTot);
    $('val-deps').textContent = state.deps;
    $('val-children').textContent = state.children;

    var exEl = $('extra-credit-live');
    if (exEl) {
      var bSum = r.bookNat + r.bookLoc;
      exEl.textContent = '현재 적용 — 기장세액공제: ' + wonText(bSum) + (r.bookkeepingAllowed ? (' (국세 ' + wonText(r.bookNat) + ' + 지방 ' + wonText(r.bookLoc) + ')') : ' (미적용 유형)') + ' · 전자신고: ' + wonText(r.efilingNat);
    }

    // 칩 활성 상태
    Array.prototype.forEach.call(document.querySelectorAll('.chip[data-income]'), function (c) {
      c.classList.toggle('on', Number(c.getAttribute('data-income')) === state.incomeMan);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.chip[data-yellow]'), function (c) {
      c.classList.toggle('on', Number(c.getAttribute('data-yellow')) === state.yellowMan);
    });
    $('btn-yellow-max').classList.toggle('on', state.yellowMan === r.yellowLimit / 10000);
    Array.prototype.forEach.call(document.querySelectorAll('.chip[data-hometown]'), function (c) {
      c.classList.toggle('on', Number(c.getAttribute('data-hometown')) === state.hometownMan);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.chip[data-prepaid]'), function (c) {
      c.classList.toggle('on', Number(c.getAttribute('data-prepaid')) === state.prepaidWon);
    });
    $('btn-pension-600').classList.toggle('on', state.pensionMan === 600 && state.irpMan === 0);
    $('btn-pension-full').classList.toggle('on', state.pensionMan === 600 && state.irpMan === 300);
    $('btn-pension-clear').classList.toggle('on', state.pensionMan === 0 && state.irpMan === 0);

    $('tab-prepaid-total').classList.toggle('on', state.prepaidMode === 'total');
    $('tab-prepaid-total').setAttribute('aria-selected', state.prepaidMode === 'total' ? 'true' : 'false');
    $('tab-prepaid-nat').classList.toggle('on', state.prepaidMode === 'nat');
    $('tab-prepaid-nat').setAttribute('aria-selected', state.prepaidMode === 'nat' ? 'true' : 'false');

    Array.prototype.forEach.call(document.querySelectorAll('.step-btn'), function (btn) {
      var k = btn.getAttribute('data-step'), d = Number(btn.getAttribute('data-delta'));
      var v = state[k];
      var maxV = k === 'deps' ? MAX_DEPS : MAX_CHILDREN;
      btn.disabled = (d < 0 && v <= 0) || (d > 0 && v >= maxV);
    });

    renderJobSelected('job-selected', state.jobKey);
    renderQuickChips('job-chips', state.jobKey, applySelectedJob);
    buildRateTable(r.income === 0 ? -1 : r.bracketIndex);
    renderEstimator();
  }

  /* ─────────── 이벤트 바인딩 ─────────── */
  Array.prototype.forEach.call(document.querySelectorAll('.filing-btn'), function (btn) {
    btn.addEventListener('click', function () {
      state.filingType = btn.getAttribute('data-filing');
      render();
    });
  });

  incomeInput.addEventListener('input', function () {
    state.incomeMan = incomeInput.value === '' ? 0 : Math.floor(safeNum(incomeInput.value, 0, MAX_INCOME_MAN));
    render();
  });
  incomeRange.addEventListener('input', function () {
    state.incomeMan = Number(incomeRange.value);
    incomeInput.value = state.incomeMan;
    render();
  });
  revInput.addEventListener('input', function () {
    state.revMan = revInput.value === '' ? 0 : Math.floor(safeNum(revInput.value, 0, MAX_INCOME_MAN));
    render();
  });
  bindJobSearchWidget('job-search', 'job-clear', 'job-results');
  bindJobSearchWidget('est-job-search', 'est-job-clear', 'est-job-results');
  majorExpInput.addEventListener('input', function () {
    state.majorExpMan = majorExpInput.value === '' ? 0 : Math.floor(safeNum(majorExpInput.value, 0, MAX_INCOME_MAN));
    render();
  });

  yellowEl.addEventListener('input', function () { state.yellowMan = Number(yellowEl.value); render(); });
  pensionEl.addEventListener('input', function () { state.pensionMan = Number(pensionEl.value); render(); });
  irpEl.addEventListener('input', function () { state.irpMan = Number(irpEl.value); render(); });
  hometownEl.addEventListener('input', function () { state.hometownMan = Number(hometownEl.value); render(); });
  chkSelf.addEventListener('change', function () { state.selfDed = chkSelf.checked; render(); });
  chkStd.addEventListener('change', function () { state.stdCredit = chkStd.checked; render(); });
  chkBook.addEventListener('change', function () { state.bookkeeping = chkBook.checked; render(); });
  chkEfiling.addEventListener('change', function () { state.efiling = chkEfiling.checked; render(); });

  prepaidInput.addEventListener('input', function () {
    state.prepaidWon = prepaidInput.value === '' ? 0 : Math.floor(safeNum(prepaidInput.value, 0, 500000000));
    render();
  });
  $('tab-prepaid-total').addEventListener('click', function () { state.prepaidMode = 'total'; render(); });
  $('tab-prepaid-nat').addEventListener('click', function () { state.prepaidMode = 'nat'; render(); });

  estRevInput.addEventListener('input', function () {
    state.estRevMan = estRevInput.value === '' ? 0 : Math.floor(safeNum(estRevInput.value, 0, MAX_INCOME_MAN));
    renderEstimator();
  });

  $('btn-apply-est').addEventListener('click', function () {
    var est = calcSimpleExpense(state.estRevMan, state.estJob);
    state.incomeMan = est.estIncomeMan;
    incomeInput.value = est.estIncomeMan;
    render();
    showToast('추정 소득금액 ' + manText(est.estIncomeMan) + '을 적용했어요 ✓');
  });

  Array.prototype.forEach.call(document.querySelectorAll('.chip[data-income]'), function (c) {
    c.addEventListener('click', function () {
      state.incomeMan = Number(c.getAttribute('data-income'));
      incomeInput.value = state.incomeMan;
      render();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('.chip[data-yellow]'), function (c) {
    c.addEventListener('click', function () {
      state.yellowMan = Number(c.getAttribute('data-yellow'));
      yellowEl.value = state.yellowMan;
      render();
    });
  });
  $('btn-yellow-max').addEventListener('click', function () {
    var limMan = getYellowLimit(getEffectiveIncomeMan(state) * 10000) / 10000;
    state.yellowMan = limMan;
    yellowEl.value = limMan;
    render();
  });
  Array.prototype.forEach.call(document.querySelectorAll('.chip[data-hometown]'), function (c) {
    c.addEventListener('click', function () {
      state.hometownMan = Number(c.getAttribute('data-hometown'));
      hometownEl.value = state.hometownMan;
      render();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('.chip[data-prepaid]'), function (c) {
    c.addEventListener('click', function () {
      state.prepaidWon = Number(c.getAttribute('data-prepaid'));
      prepaidInput.value = state.prepaidWon;
      render();
    });
  });
  $('btn-pension-600').addEventListener('click', function () { state.pensionMan = 600; state.irpMan = 0; pensionEl.value = 600; irpEl.value = 0; render(); });
  $('btn-pension-full').addEventListener('click', function () { state.pensionMan = 600; state.irpMan = 300; pensionEl.value = 600; irpEl.value = 300; render(); });
  $('btn-pension-clear').addEventListener('click', function () { state.pensionMan = 0; state.irpMan = 0; pensionEl.value = 0; irpEl.value = 0; render(); });

  Array.prototype.forEach.call(document.querySelectorAll('.step-btn'), function (btn) {
    btn.addEventListener('click', function () {
      var k = btn.getAttribute('data-step'), d = Number(btn.getAttribute('data-delta'));
      var maxV = k === 'deps' ? MAX_DEPS : MAX_CHILDREN;
      state[k] = Math.max(0, Math.min(maxV, state[k] + d));
      render();
    });
  });

  /* ─────────── 체크리스트 진행도 + 저장 ─────────── */
  var checkEls = Array.prototype.slice.call(document.querySelectorAll('.check-list input[data-check]'));
  function updateCheckProgress() {
    var done = checkEls.filter(function (c) { return c.checked; }).length;
    $('check-fill').style.width = (checkEls.length ? done / checkEls.length * 100 : 0) + '%';
    $('check-count').textContent = (done === checkEls.length && done > 0 ? '🎉 ' : '') + done + ' / ' + checkEls.length + ' 완료';
  }
  try {
    checkEls.forEach(function (cb) {
      var key = 'biz_tax2026_check_' + cb.getAttribute('data-check');
      try { if (localStorage.getItem(key) === '1') cb.checked = true; } catch (e) {}
      cb.addEventListener('change', function () {
        try { localStorage.setItem(key, cb.checked ? '1' : '0'); } catch (e) {}
        updateCheckProgress();
      });
    });
  } catch (e) {}
  updateCheckProgress();

  /* ─────────── 토스트 & 링크 복사 ─────────── */
  var toastTimer = null;
  function showToast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function copyText(text, done) {
    var finished = false;
    function finish(ok) { if (finished) return; finished = true; done(ok); }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { finish(true); }, function () { legacyCopy(); });
        return;
      }
    } catch (e) {}
    legacyCopy();
    function legacyCopy() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
        document.body.removeChild(ta); finish(ok);
      } catch (e) { finish(false); }
    }
  }
  Array.prototype.forEach.call(document.querySelectorAll('.copy-btn[data-copy]'), function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var url = location.href.split('#')[0] + '#' + btn.getAttribute('data-copy');
      copyText(url, function () {});
      showToast('링크를 복사했어요 ✓');
      btn.classList.add('done');
      setTimeout(function () { btn.classList.remove('done'); }, 1400);
    });
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); btn.click(); }
    });
  });

  /* ─────────── 아코디언(해시 진입 시 자동 펼침) ─────────── */
  function openForHash(scroll) {
    var id = '';
    try { id = decodeURIComponent(location.hash.replace(/^#/, '')); } catch (e) { id = location.hash.replace(/^#/, ''); }
    if (!id) return false;
    var el = document.getElementById(id);
    if (!el || el.tagName !== 'DETAILS') return false;
    if (!el.open) el.open = true;
    if (scroll) {
      setTimeout(function () { el.scrollIntoView({ behavior: 'instant', block: 'start' }); }, 40);
    }
    return true;
  }
  window.addEventListener('hashchange', function () { openForHash(true); });
  if (location.hash) openForHash(true);

  /* ─────────── 상단 번호 칩 스크롤 연동 ─────────── */
  var jumpEls = Array.prototype.slice.call(document.querySelectorAll('.jump[data-jump]'));
  var SEC_IDS = ['calc', 'checklist', 'more'];
  var topbarEl = document.querySelector('.topbar');
  function updateActive() {
    var probe = window.scrollY + (topbarEl ? topbarEl.offsetHeight : 60) + 96;
    var cur = SEC_IDS[0];
    for (var i = 0; i < SEC_IDS.length; i++) {
      var el = document.getElementById(SEC_IDS[i]);
      if (el && (el.getBoundingClientRect().top + window.scrollY) <= probe) cur = SEC_IDS[i];
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = SEC_IDS[SEC_IDS.length - 1];
    jumpEls.forEach(function (a) {
      var on = a.getAttribute('data-jump') === cur;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
  }
  var ticking = false;
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; window.requestAnimationFrame(function () { ticking = false; updateActive(); }); }
  }, { passive: true });
  window.addEventListener('resize', updateActive);

  /* ─────────── 하단 미니 합계 바 ─────────── */
  try {
    var resultEl = document.querySelector('.result');
    var miniEl = document.querySelector('.mini-total');
    if ('IntersectionObserver' in window && resultEl && miniEl) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          miniEl.classList.toggle('show', !e.isIntersecting && e.boundingClientRect.top < window.innerHeight);
        });
      }, { threshold: 0.15 }).observe(resultEl);
    }
  } catch (e) {}

  function safeBoot() {
    try { render(); } catch (e) { if (window.console) console.error("render error:", e); }
    try { updateActive(); } catch (e) {}
  }
  function loadExpenseRates() {
    if (typeof fetch !== 'function') return;
    fetch('./data/expense-rates.json')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.items) || !data.items.length) return;
        NTS_CODES = data.items;
        NTS_MAP = {};
        for (var i = 0; i < NTS_CODES.length; i++) { NTS_MAP[NTS_CODES[i][0]] = NTS_CODES[i]; }
        NTS_META.count = NTS_CODES.length;
        try { render(); } catch (e) {}
      })
      .catch(function (e) { if (window.console) console.warn('expense-rates.json load failed:', e); });
  }
  function bootAll() {
    safeBoot();
    loadExpenseRates();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootAll);
  } else {
    bootAll();
  }
})();
