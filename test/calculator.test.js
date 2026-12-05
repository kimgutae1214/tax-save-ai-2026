/**
 * 계산 로직 검증 (수기 계산과 대조)
 * 실행: node test/calculator.test.js
 */
const C = require('../calculator.js');

const MAN = 10000;
let pass = 0, fail = 0;

function eq(label, actual, expected, tolerance = 0) {
  const ok = Math.abs(actual - expected) <= tolerance;
  if (ok) { pass++; console.log(`  ✓ ${label}: ${actual.toLocaleString('ko-KR')}원`); }
  else { fail++; console.log(`  ✗ ${label}: 실제 ${actual.toLocaleString('ko-KR')}원 / 기대 ${expected.toLocaleString('ko-KR')}원`); }
}
function section(t) { console.log(`\n[${t}]`); }

/* ───────────── 1. 25% 문턱 미달 ─────────────
   총급여 4,000만 → 최저사용금액 1,000만. 사용액 900만 → 공제 0 */
section('케이스 1 · 25% 문턱 미달');
{
  const r = C.cardDeduction({ salary: 4000 * MAN, credit: 800 * MAN, debit: 100 * MAN });
  eq('최저사용금액', r.threshold, 1000 * MAN);
  eq('공제액', r.deduction, 0);
  eq('문턱까지 남은 금액', r.remainingToThreshold, 100 * MAN);
  eq('자격 여부(0=미달)', r.eligible ? 1 : 0, 0);
}

/* ───────────── 2. 25% 초과 · 7천만 이하 · 자녀 없음 ─────────────
   총급여 5,000만 → 최저 1,250만
   신용 2,000만·체크 800만·전통시장 150만·대중교통 80만
   공제율 적용 : 300만 + 240만 + 60만 + 32만 = 632만
   최저 차감   : 1,250만 × 15% = 187.5만  → 444.5만
   기본한도 300만 + 추가 92만(전통시장60+대중교통32) = 392만 */
section('케이스 2 · 25% 초과 · 총급여 5,000만 · 자녀 0');
{
  const r = C.cardDeduction({
    salary: 5000 * MAN, credit: 2000 * MAN, debit: 800 * MAN,
    market: 150 * MAN, transit: 80 * MAN
  });
  eq('기본한도', r.basicLimit, 300 * MAN);
  eq('공제율 적용 합계', r.baseAmount, 632 * MAN);
  eq('최저사용금액 차감액', r.thresholdDeduction, 187.5 * MAN);
  eq('한도 전 계산액', r.calculated, 444.5 * MAN);
  eq('기본한도 적용액', r.basicApplied, 300 * MAN);
  eq('추가공제 적용액', r.extraApplied, 92 * MAN);
  eq('최종 소득공제액', r.deduction, 392 * MAN);
}

/* ───────────── 3. 총급여 7천만 초과 · 자녀 1명 ─────────────
   총급여 8,000만 → 최저 2,000만, 기본한도 275만, 추가한도 200만
   문화체육 50만은 별도 항목이 없어 신용카드 사용분에 합산 */
section('케이스 3 · 총급여 8,000만 · 자녀 1명');
{
  const r = C.cardDeduction({
    salary: 8000 * MAN, credit: 3000 * MAN, debit: 1000 * MAN,
    market: 200 * MAN, transit: 100 * MAN, culture: 50 * MAN, children: 1
  });
  eq('기본한도(자녀 1명, 7천만 초과)', r.basicLimit, 275 * MAN);
  eq('추가공제 한도', r.extraCap, 200 * MAN);
  eq('문화체육 별도 반영 여부(0=없음)', r.cultureEligible ? 1 : 0, 0);
  eq('공제율 적용 합계(457.5+300+80+40)', r.baseAmount, 877.5 * MAN);
  eq('최저 차감액', r.thresholdDeduction, 300 * MAN);
  eq('한도 전 계산액', r.calculated, 577.5 * MAN);
  eq('최종 소득공제액(275+120)', r.deduction, 395 * MAN);
}

/* ───────────── 4. 한도 초과 ─────────────
   계산액 1,292.5만 → 기본 300만 + 추가한도 300만(전통시장200+대중교통80=280) = 580만 */
section('케이스 4 · 한도 초과 (총급여 5,000만 · 자녀 0)');
{
  const r = C.cardDeduction({
    salary: 5000 * MAN, credit: 2000 * MAN, debit: 3000 * MAN,
    market: 500 * MAN, transit: 200 * MAN
  });
  eq('한도 전 계산액', r.calculated, 1292.5 * MAN);
  eq('추가공제 한도', r.extraCap, 300 * MAN);
  eq('추가공제 반영액(전통시장200+대중교통80)', r.extraApplied, 280 * MAN);
  eq('최종 소득공제액', r.deduction, 580 * MAN);
  eq('한도까지 남은 여유', r.remainingRoom, 20 * MAN);
}

/* ───────────── 5. 전통시장 포함 → 40% 구간까지 최저사용금액 차감 ─────────────
   총급여 3,000만 → 최저 750만, 신용 200만·체크 200만·전통시장 400만·대중교통 300만
   공제율 적용 : 30 + 60 + 160 + 120 = 370만
   최저 차감   : 신용 200만×15%(30) + 체크 200만×30%(60) + (750−200−200=350)×40%(140) = 230만
   공제액      : 370만 − 230만 = 140만 → 기본한도(300만) 이내이므로 140만 */
section('케이스 5 · 전통시장 포함 (40% 구간 차감)');
{
  const r = C.cardDeduction({
    salary: 3000 * MAN, credit: 200 * MAN, debit: 200 * MAN,
    market: 400 * MAN, transit: 300 * MAN
  });
  eq('최저사용금액', r.threshold, 750 * MAN);
  eq('공제율 적용 합계', r.baseAmount, 370 * MAN);
  eq('최저 차감액(30+60+140)', r.thresholdDeduction, 230 * MAN);
  eq('최종 소득공제액', r.deduction, 140 * MAN);
}

/* ───────────── 6. 자녀 2명 → 기본한도 400만, 최대 700만 ───────────── */
section('케이스 6 · 총급여 6,000만 · 자녀 2명 (한도 최대)');
{
  const r = C.cardDeduction({
    salary: 6000 * MAN, credit: 3000 * MAN, debit: 1000 * MAN,
    market: 500 * MAN, transit: 200 * MAN, culture: 100 * MAN, children: 2
  });
  eq('기본한도(자녀 2명)', r.basicLimit, 400 * MAN);
  eq('한도 전 계산액(1,060−225)', r.calculated, 835 * MAN);
  eq('추가공제 반영액(300만 한도)', r.extraApplied, 300 * MAN);
  eq('최종 소득공제액(400+300)', r.deduction, 700 * MAN);
  eq('한도까지 남은 여유', r.remainingRoom, 0);
}

/* ───────────── 7. 소득공제 → 실제 세금 절감액 ─────────────
   케이스 2 조건(총급여 5,000만, 부양가족 0, 공제 392만)
   근로소득공제 1,225만 / 4대보험 485.87만 / 기본공제 150만
   과세표준 3,139.13만 → 2,747.13만 (15% 구간)
   세금 : 344.87만 → 286.07만, 차액 58.8만 × 1.1 = 64.68만 */
section('케이스 7 · 소득공제 392만 원의 실제 세금 절감액');
{
  const r = C.taxSaving({ salary: 5000 * MAN, deduction: 392 * MAN, dependents: 0 });
  eq('근로소득공제', r.earnedDeduction, 1225 * MAN);
  eq('4대보험 개략치', r.socialInsurance, 485.87 * MAN, 100);
  eq('공제 전 과세표준', r.taxBaseBefore, 3139.13 * MAN, 100);
  eq('공제 후 과세표준', r.taxBaseAfter, 2747.13 * MAN, 100);
  eq('줄어든 세금(지방세 포함)', r.saving, 64.68 * MAN, 100);
  eq('한계세율(%)', Math.round(r.marginalRate * 1000) / 10, 16.5, 0.01);
}

/* ───────────── 8. 4대보험 상한·근로소득공제·세율 ───────────── */
section('케이스 8 · 기본 계산 단위 검증');
{
  eq('근로소득공제(총급여 500만)', C.earnedIncomeDeduction(500 * MAN), 350 * MAN);
  eq('근로소득공제(총급여 4,500만)', C.earnedIncomeDeduction(4500 * MAN), 1200 * MAN);
  eq('근로소득공제(총급여 1억)', C.earnedIncomeDeduction(10000 * MAN), 1475 * MAN);
  eq('근로소득공제 2,000만 한도', C.earnedIncomeDeduction(50000 * MAN), 2000 * MAN);
  eq('산출세액(과표 1,000만)', C.incomeTax(1000 * MAN), 60 * MAN);
  eq('산출세액(과표 3,000만)', C.incomeTax(3000 * MAN), 324 * MAN);
  eq('산출세액(과표 6,000만)', C.incomeTax(6000 * MAN), 864 * MAN);
  eq('국민연금 상한(659만×12×4.75%)', C.socialInsurance(20000 * MAN).nps, 3756300);
}

/* ───────────── 9. 연금저축·IRP ───────────── */
section('케이스 9 · 연금저축·IRP 세액공제');
{
  const a = C.pensionCredit({ salary: 5000 * MAN, pension: 600 * MAN, irp: 500 * MAN });
  eq('공제 대상 납입액(합산 900만 한도)', a.base, 900 * MAN);
  eq('세액공제(16.5%)', a.credit, 148.5 * MAN);
  const b = C.pensionCredit({ salary: 6000 * MAN, pension: 600 * MAN, irp: 300 * MAN });
  eq('세액공제(13.2%)', b.credit, 118.8 * MAN);
  const c = C.pensionCredit({ salary: 5000 * MAN, pension: 0, irp: 900 * MAN });
  eq('IRP 단독 900만', c.credit, 148.5 * MAN);
}

/* ───────────── 10. 고향사랑기부금 ───────────── */
section('케이스 10 · 고향사랑기부금 세액공제');
{
  const a = C.hometownCredit({ amount: 10 * MAN });
  eq('10만 원 → 공제(원단위 절사 99,999)', a.credit, 99999);
  eq('10만 원 답례품', a.gift, 30000);
  const b = C.hometownCredit({ amount: 20 * MAN });
  eq('20만 원 공제(10만 + 4.4만)', b.credit, 143999);
  eq('20만 원 답례품', b.gift, 60000);
  const c = C.hometownCredit({ amount: 100 * MAN });
  eq('100만 원 공제(27.6만)', c.credit, 275999);
  eq('100만 원 답례품', c.gift, 300000);
}

/* ───────────── 11. 100만 원 더 쓸 때 비교 ───────────── */
section('케이스 11 · 케이스 2에서 100만 원을 더 쓰면');
{
  const s = C.strategy({
    salary: 5000 * MAN, credit: 2000 * MAN, debit: 800 * MAN,
    market: 150 * MAN, transit: 80 * MAN, children: 0, dependents: 0
  });
  eq('현재 공제액', s.now.deduction, 392 * MAN);
  eq('체크카드 100만 추가 시 늘어난 공제(한도 도달)', s.trials.debit.addedDeduction, 0);
  eq('전통시장 100만 추가 시 늘어난 공제', s.trials.market.addedDeduction, 40 * MAN);
  eq('전통시장 100만 추가 시 늘어난 세금 절감', s.trials.market.addedSaving, 6.6 * MAN);
}

/* ───────────── 12. 아무것도 안 넣었을 때 ───────────── */
section('케이스 12 · 입력 없음');
{
  const r = C.calculate({});
  eq('공제액', r.card.deduction, 0);
  eq('세금 절감액', r.tax.saving, 0);
  eq('연금 세액공제', r.pension.credit, 0);
}

console.log(`\n─────────────────────────────`);
console.log(`통과 ${pass}건 · 실패 ${fail}건`);
process.exit(fail === 0 ? 0 : 1);
