#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
v2.4 · 근로소득 간이세액표(2026.2.27. 개정) + 기납부세액·간이 결정세액 추정 검증 (v2.5 보완: 자녀세액공제 월·연 분리 포함)
실행: python3 test/withholding_test.py

- 이 환경에는 Node가 없어 QuickJS(Python quickjs 패키지)로 withholding-table.js를 그대로 실행해 검증한다.
  (pip install quickjs 필요)
- 기대값 출처
  · 표 세액: 소득세법 시행령 [별표 2] <개정 2026. 2. 27.> 원문 PDF에서 옮긴 646구간 × 11명 값
  · 월 원천징수 예시: 국세청 안내 사례(월 3,500천원·공제대상가족 4명 표 세액 49,340원),
    2026.3.1. 이후 자녀 2명 차감 45,830원 → 소득세 3,510원 · 지방소득세 350원
  · 80%·120% 처리: 국세청 예시(20,180 → 80% 16,140 · 120% 24,210)와 같은 10원 미만 절사
    (국고금 관리법 §47①), 1천원 미만 소액부징수(소득세법 §86 1호)
  · 간이 예상 결정세액: 아래 각 케이스 주석에 손계산 과정을 적음.
  · v2.5 보완 회귀: 연간 자녀세액공제 대상(2026 귀속 9세 이상, 2017년생 제외)은 월 원천징수
    8~20세 자녀 수(opts.children)와 별개 입력(opts.creditChildren)만 쓴다.
"""
import json
import os
import sys

try:
    import quickjs
except ImportError:  # pragma: no cover
    print("quickjs가 필요합니다: pip install quickjs")
    sys.exit(2)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CTX = quickjs.Context()
CTX.eval("var module = { exports: {} }; var exports = module.exports;")
CTX.eval(open(os.path.join(ROOT, "withholding-table.js"), encoding="utf-8").read())
W = "module.exports"

passed = 0
failed = 0


def j(expr):
    return json.loads(CTX.eval("JSON.stringify(" + expr + ")"))


def eq(label, actual, expected):
    global passed, failed
    if actual == expected:
        passed += 1
        try:
            shown = f"{actual:,}"
        except (TypeError, ValueError):
            shown = str(actual)
        print(f"  ✓ {label}: {shown}")
    else:
        failed += 1
        print(f"  ✗ {label}: 실제 {actual!r} / 기대 {expected!r}")


def section(t):
    print(f"\n[{t}]")


# ───────────────────────────── 0. 데이터·출처 메타 ─────────────────────────────
section("0 · 데이터 구조 (646구간 × 11명) · 기준 시행 연월")
meta = j(f"{W}.META")
eq("개정일", meta["amended"], "2026-02-27")
eq("시행일", meta["effective"], "2026-03-01")
eq("개정 대통령령", meta["decree"], "대통령령 제36129호")

rows = j(f"{W}.ROWS")
eq("구간 수", len(rows), 646)
eq("첫 구간 시작(천원)", rows[0][0], 770)
eq("마지막 구간 시작(천원)", rows[-1][0], 9980)
eq("각 행 열 수(시작값+11명)", sorted(set(len(r) for r in rows)), [12])
eq("구간 연속성(끊김 수)", sum(1 for i in range(1, len(rows)) if rows[i][0] <= rows[i - 1][0]), 0)
steps = {}
for i in range(1, len(rows)):
    d = rows[i][0] - rows[i - 1][0]
    steps[d] = steps.get(d, 0) + 1
eq("구간 간격 분포(5천원 146·10천원 150·20천원 349 — 마지막 행 9,980~10,000천원은 표 끝)",
   (steps.get(5), steps.get(10), steps.get(20)), (146, 150, 349))
eq("모든 칸 음수 없음", all(v >= 0 for r in rows for v in r[1:]), True)

base10 = j(f"{W}.BASE_10M")
# 10,000천원인 경우의 세액(원) — 별표 2 표 끝
eq("10,000천원 1명", base10[0] * 10, 1507400)
eq("10,000천원 2명", base10[1] * 10, 1431570)
eq("10,000천원 3명", base10[2] * 10, 1200840)
eq("10,000천원 11명", base10[10] * 10, 960840)


# ───────────────────────────── 1. 표 조회 경계값 ─────────────────────────────
section("1 · 간이세액표 조회 (최저·중간·경계)")
eq("770천원(표 첫 구간, 세액 없음) · 1명", j(f"{W}.tableAmount(770000, 1)"), 0)
eq("1,055천원(세액 0원 마지막 구간) · 1명", j(f"{W}.tableAmount(1055000, 1)"), 0)
eq("1,060천원(첫 유상 구간) · 1명", j(f"{W}.tableAmount(1060000, 1)"), 1040)
eq("3,000천원 · 1명", j(f"{W}.tableAmount(3000000, 1)"), 74350)
eq("3,000천원 · 2명", j(f"{W}.tableAmount(3000000, 2)"), 56850)
eq("3,000천원 · 3명", j(f"{W}.tableAmount(3000000, 3)"), 31940)
eq("3,000천원 · 11명(세액 없음)", j(f"{W}.tableAmount(3000000, 11)"), 0)
eq("3,500천원 · 4명(국세청 사례)", j(f"{W}.tableAmount(3500000, 4)"), 49340)
eq("3,500천원 · 6명(국세청 조견표)", j(f"{W}.tableAmount(3500000, 6)"), 32380)
eq("3,500천원 · 11명", j(f"{W}.tableAmount(3500000, 11)"), 10640)
eq("3,800천원 · 1명", j(f"{W}.tableAmount(3800000, 1)"), 169260)
eq("4,000천원 · 1명", j(f"{W}.tableAmount(4000000, 1)"), 195960)
eq("4,000천원 · 4명", j(f"{W}.tableAmount(4000000, 4)"), 91670)
eq("4,000천원 · 11명", j(f"{W}.tableAmount(4000000, 11)"), 23070)
eq("4,200천원 · 3명", j(f"{W}.tableAmount(4200000, 3)"), 134040)
eq("8,000천원 · 11명", j(f"{W}.tableAmount(8000000, 11)"), 528550)
eq("9,999,999원(표 마지막 구간 9,980~10,000천원) · 1명", j(f"{W}.tableAmount(9999999, 1)"), 1503990)
eq("9,999,999원 · 11명", j(f"{W}.tableAmount(9999999, 11)"), 958650)

section("2 · 1,000만 원 경계와 초과 구간 산식 (별표 2 표 끝)")
eq("10,000,000원(1,000만원 칸) · 1명", j(f"{W}.tableAmount(10000000, 1)"), 1507400)
eq("10,000,000원 · 2명", j(f"{W}.tableAmount(10000000, 2)"), 1431570)
eq("10,000,000원 · 11명", j(f"{W}.tableAmount(10000000, 11)"), 960840)
# 1,000만 초과~1,400만 이하: 1,000만 칸 + 25,000 + (초과 × 98% × 35%)
eq("12,000,000원 · 1명 (1,507,400 + 25,000 + 2,000,000×0.98×0.35)",
   j(f"{W}.tableAmount(12000000, 1)"), 2218400)
eq("12,000,000원 · 2명 (1,431,570 + 25,000 + 686,000)",
   j(f"{W}.tableAmount(12000000, 2)"), 2142570)
eq("14,000,000원 · 1명 (1,397,000 구간 고정액과 연속)",
   j(f"{W}.tableAmount(14000000, 1)"), 2904400)
eq("14,000,001원 · 1명 (원 단위 초과분, 10원 미만 절사)",
   j(f"{W}.tableAmount(14000001, 1)"), 2904400)
eq("14,100,000원 · 1명 (2,904,400 + 100,000×0.98×0.38 = 37,240)",
   j(f"{W}.tableAmount(14100000, 1)"), 2941640)
# 1,400만 초과~2,800만 이하: 1,000만 칸 + 1,397,000 + (초과 × 98% × 38%)
eq("28,000,000원 · 1명 (1,507,400 + 1,397,000 + 14,000,000×0.98×0.38)",
   j(f"{W}.tableAmount(28000000, 1)"), 8118000)
# 2,800만 초과~3,000만 이하: 1,000만 칸 + 6,610,600 + (초과 × 98% × 40%)
eq("30,000,000원 · 1명 (1,507,400 + 7,394,600)",
   j(f"{W}.tableAmount(30000000, 1)"), 8902000)
# 3,000만 초과~4,500만 이하: 1,000만 칸 + 7,394,600 + (초과 × 40%)
eq("45,000,000원 · 1명 (1,507,400 + 13,394,600)",
   j(f"{W}.tableAmount(45000000, 1)"), 14902000)
# 4,500만 초과~8,700만 이하: 1,000만 칸 + 13,394,600 + (초과 × 42%)
eq("87,000,000원 · 1명 (1,507,400 + 31,034,600)",
   j(f"{W}.tableAmount(87000000, 1)"), 32542000)
# 8,700만 초과: 1,000만 칸 + 31,034,600 + (초과 × 45%)
eq("90,000,000원 · 1명 (32,542,000 + 3,000,000×45%)",
   j(f"{W}.tableAmount(90000000, 1)"), 33892000)


# ───────────────────────────── 3. 자녀 차감·비율·절사 ─────────────────────────────
section("3 · 자녀 차감(2026.3.1. 개정) · 선택비율 80/100/120% · 소액부징수")
cd = {n: j(f"{W}.childDeduction({n})") for n in range(0, 5)}
eq("자녀 0명 차감", cd[0], 0)
eq("자녀 1명 차감", cd[1], 20830)
eq("자녀 2명 차감", cd[2], 45830)
eq("자녀 3명 차감", cd[3], 79160)
eq("자녀 4명 차감", cd[4], 112490)

# 국세청 사례: 3,500천원 · 공제대상가족 4명 · 자녀 2명 → 49,340 − 45,830 = 3,510원, 지방 350원
m = j(f"{W}.monthlyWithholding({{wage:3500000,family:4,children:2,ratioPct:100}})")
eq("3,500천원·4명·자녀2명 100% 국세", m["incomeTax"], 3510)
eq("3,500천원·4명·자녀2명 100% 지방(10%, 10원 절사)", m["localTax"], 350)
eq("3,500천원·4명·자녀2명 100% 합계", m["totalTax"], 3860)

m = j(f"{W}.monthlyWithholding({{wage:3500000,family:4,children:2,ratioPct:80}})")
eq("같은 조건 80% 국세(3,510×0.8=2,808→2,800)", m["incomeTax"], 2800)
eq("같은 조건 80% 지방(280)", m["localTax"], 280)
m = j(f"{W}.monthlyWithholding({{wage:3500000,family:4,children:2,ratioPct:120}})")
eq("같은 조건 120% 국세(3,510×1.2=4,212→4,210)", m["incomeTax"], 4210)
eq("같은 조건 120% 지방(420)", m["localTax"], 420)

# 4,000천원 · 1명: 100% 195,960 / 80% 156,760 / 120% 235,150 (10원 미만 절사)
for pct, inc, loc in ((80, 156760, 15670), (100, 195960, 19590), (120, 235150, 23510)):
    m = j(f"{W}.monthlyWithholding({{wage:4000000,family:1,children:0,ratioPct:{pct}}})")
    eq(f"4,000천원·1명 {pct}% 국세", m["incomeTax"], inc)
    eq(f"4,000천원·1명 {pct}% 지방", m["localTax"], loc)

a = j(f"{W}.annualEstimate({{wage:4000000,family:1,children:0,ratioPct:80}})")
eq("4,000천원·1명 80% 연간 국세(×12)", a["annualIncomeTax"], 1881120)
eq("4,000천원·1명 80% 연간 지방(×12)", a["annualLocalTax"], 188040)
a = j(f"{W}.annualEstimate({{wage:4000000,family:1,children:0,ratioPct:120}})")
eq("4,000천원·1명 120% 연간 국세(×12)", a["annualIncomeTax"], 2821800)
eq("4,000천원·1명 120% 연간 지방(×12)", a["annualLocalTax"], 282120)
# 자동 추정의 연간 지방소득세와 settlement의 기납부 지방소득세가 같은 규칙인지 확인
s_chk = j(f"{W}.settlement(2821800, {W}.decisionEstimate({{grossSalary:48000000,family:1,creditChildren:0,growthDeduction:0,incomeCredits:{{}}}}))")
eq("자동 추정 연간 지방 = 정산 계산 기납부 지방(일치)", a["annualLocalTax"], s_chk["prepaidLocal"])

# 음수 방지 0원: 1,340천원·공제대상가족 2명·자녀 1명 → 표 1,060 − 20,830 < 0 → 0원
m = j(f"{W}.monthlyWithholding({{wage:1340000,family:2,children:1,ratioPct:100}})")
eq("다자녀 차감 후 음수 → 국세 0원", m["incomeTax"], 0)
eq("다자녀 차감 후 음수 → 지방 0원", m["localTax"], 0)
# 1,720천원·공제대상가족 3명·자녀 2명 → 표 1,040 − 45,830 < 0 → 0원
m = j(f"{W}.monthlyWithholding({{wage:1720000,family:3,children:2,ratioPct:100}})")
eq("자녀 2명 차감 후 음수 → 국세 0원", m["incomeTax"], 0)
# 소액부징수: 1,060천원 1명 80% → 1,040×0.8 = 832 → 10원 절사 830 < 1,000 → 0원
m = j(f"{W}.monthlyWithholding({{wage:1060000,family:1,children:0,ratioPct:80}})")
eq("소액부징수(1천원 미만) → 국세 0원", m["incomeTax"], 0)
eq("소액부징수 → 지방 0원", m["localTax"], 0)


# ───────────────────────────── 4. 간이 예상 결정세액 ─────────────────────────────
section("4 · 간이 예상 결정세액 (기본공제 가족수·근로소득세액공제·표준세액공제·자녀세액공제)")
# 케이스 A: 총급여 4,800만 · 가족 1명 · 자녀 0 · 세액공제 0
#   근로소득공제 12,150,000 (12,000,000 + 3,000,000×5%)
#   4대보험 4,664,352 (국민연금 2,280,000 + 건강 1,725,600 + 장기요양 226,752 + 고용 432,000)
#   기본공제 1,500,000 → 과세표준 29,685,648
#   산출세액 3,192,847 (×15% − 1,260,000) → 근로소득세액공제 660,000(한도: 74만−1,500만×0.008=62만 → 66만)
#   표준세액공제 130,000 → 결정 국세 2,402,847 · 지방 240,280
d = j(f"{W}.decisionEstimate({{grossSalary:48000000,family:1,creditChildren:0,growthDeduction:0,incomeCredits:{{}}}})")
eq("A 근로소득공제", d["earnedIncomeDeduction"], 12150000)
eq("A 4대보험료(개략)", d["socialInsurance"], 4664352)
eq("A 기본공제(1명×150만)", d["basicDeduction"], 1500000)
eq("A 과세표준", d["taxBase"], 29685648)
eq("A 산출세액", d["computedTax"], 3192847)
eq("A 근로소득세액공제(한도 66만)", d["earnedTaxCredit"], 660000)
eq("A 표준세액공제", d["standardCredit"], 130000)
eq("A 결정세액 국세", d["decisionIncomeTax"], 2402847)
eq("A 결정세액 지방(10%, 10원 절사)", d["decisionLocalTax"], 240280)
eq("A 결정세액 합계", d["decisionTotalTax"], 2643127)

# 케이스 B: 총급여 6,000만 · 가족 2명 · 자녀세액공제 대상 1명 (creditChildren — 월 children 아님)
#   근로소득공제 12,750,000 · 4대보험 5,830,440 · 기본공제 3,000,000
#   과세표준 38,419,560 → 산출세액 4,502,934 · 근로소득세액공제 660,000(한도 66만)
#   표준 130,000 · 자녀세액공제 250,000(1명) → 결정 국세 3,462,934 · 지방 346,290
d = j(f"{W}.decisionEstimate({{grossSalary:60000000,family:2,creditChildren:1,growthDeduction:0,incomeCredits:{{}}}})")
eq("B 기본공제(2명×150만)", d["basicDeduction"], 3000000)
eq("B 과세표준", d["taxBase"], 38419560)
eq("B 산출세액", d["computedTax"], 4502934)
eq("B 근로소득세액공제", d["earnedTaxCredit"], 660000)
eq("B 자녀세액공제(1명 25만)", d["childTaxCredit"], 250000)
eq("B 결정세액 국세", d["decisionIncomeTax"], 3462934)
eq("B 결정세액 지방", d["decisionLocalTax"], 346290)

# 케이스 C: 총급여 3,000만 · 가족 1명 — 산출세액 130만 원 이하 구간(55%)
#   근로소득공제 9,750,000 · 4대보험 2,915,220 · 기본공제 1,500,000 → 과세표준 15,834,780
#   산출세액 1,115,217(×6%) · 근로소득세액공제 1,115,217×55% = 613,369 (한도 74만 이내)
d = j(f"{W}.decisionEstimate({{grossSalary:30000000,family:1,creditChildren:0,growthDeduction:0,incomeCredits:{{}}}})")
eq("C 산출세액(130만 이하)", d["computedTax"], 1115217)
eq("C 근로소득세액공제(55%)", d["earnedTaxCredit"], 613369)
eq("C 결정세액 국세", d["decisionIncomeTax"], 371848)
eq("C 결정세액 지방", d["decisionLocalTax"], 37180)

# 케이스 D: 세액공제가 산출세액을 넘으면 0원 (음수 방지)
#   총급여 2,000만 · 가족 2명 · 자녀세액공제 대상 1명 · 연금 200만·고향 99,999·출산 30만·혼인 50만
d = j(f"{W}.decisionEstimate({{grossSalary:20000000,family:2,creditChildren:1,growthDeduction:0,"
      f"incomeCredits:{{pension:2000000,hometown:99999,birth:300000,marriage:500000}}}})")
eq("D 세액공제 합계가 산출세액 초과", d["creditsTotal"] > d["computedTax"], True)
eq("D 결정세액 국세 0원", d["decisionIncomeTax"], 0)
eq("D 결정세액 지방 0원", d["decisionLocalTax"], 0)

section("5 · 근로소득세액공제 한도·산식 경계 (소득세법 §59)")
eq("한도: 총급여 3,300만", j(f"{W}.earnedTaxCreditLimit(33000000)"), 740000)
eq("한도: 총급여 4,000만 (74만−700만×0.008)", j(f"{W}.earnedTaxCreditLimit(40000000)"), 684000)
eq("한도: 총급여 6,000만 (66만 하한)", j(f"{W}.earnedTaxCreditLimit(60000000)"), 660000)
eq("한도: 총급여 1억 (50만 하한)", j(f"{W}.earnedTaxCreditLimit(100000000)"), 500000)
eq("한도: 총급여 1억 3,000만 (20만 하한)", j(f"{W}.earnedTaxCreditLimit(130000000)"), 200000)
eq("산출세액 130만 원 → 55% = 715,000원", j(f"{W}.earnedTaxCredit(1300000, 33000000)"), 715000)
eq("산출세액 200만·총급여 6,000만 → 한도 66만 (국세청 사례 ②)",
   j(f"{W}.earnedTaxCredit(2000000, 60000000)"), 660000)
eq("자녀세액공제 1명 25만", j(f"{W}.childTaxCredit(1)"), 250000)
eq("자녀세액공제 2명 55만", j(f"{W}.childTaxCredit(2)"), 550000)
eq("자녀세액공제 3명 95만", j(f"{W}.childTaxCredit(3)"), 950000)
eq("자녀세액공제 4명 135만", j(f"{W}.childTaxCredit(4)"), 1350000)


# ───────────────────────────── 6. 기납부 vs 결정세액 → 환급/추가납부 ─────────────────────────────
section("6 · 기납부세액(국세)과 간이 예상 결정세액 비교 (국세/지방 구분)")
d48 = j(f"{W}.decisionEstimate({{grossSalary:48000000,family:1,creditChildren:0,growthDeduction:0,incomeCredits:{{}}}})")
s = j(f"{W}.settlement(2351520, {W}.decisionEstimate({{grossSalary:48000000,family:1,creditChildren:0,growthDeduction:0,incomeCredits:{{}}}}))")
eq("기납부 지방 = 12 × floor10(월 환산 국세×10%) (2,351,520→235,080)", s["prepaidLocal"], 235080)
eq("차이 국세 (기납부 2,351,520 − 결정 2,402,847)", s["incomeDelta"], -51327)
eq("차이 지방 (235,080 − 240,280)", s["localDelta"], -5200)
eq("합계 차이", s["totalDelta"], -56527)
eq("부호 규약: 음수 = 추가납부", s["result"], "due")

s = j(f"{W}.settlement(3000000, {W}.decisionEstimate({{grossSalary:48000000,family:1,creditChildren:0,growthDeduction:0,incomeCredits:{{}}}}))")
eq("환급 케이스 국세 차이", s["incomeDelta"], 597153)
eq("환급 케이스 지방 차이", s["localDelta"], 59720)
eq("환급 케이스 합계", s["totalDelta"], 656873)
eq("부호 규약: 양수 = 환급", s["result"], "refund")

s = j(f"{W}.settlement(2400000, {{decisionIncomeTax:2400000, decisionLocalTax:240000}})")
eq("기납부 지방(2,400,000→240,000) = 결정 지방", s["prepaidLocal"], 240000)
eq("기납부 = 결정세액이면 차이 0", s["totalDelta"], 0)
eq("결과 zero", s["result"], "zero")


# ───────────────────────────── 7. 기존 계산 로직과 상수 일치(회귀) ─────────────────────────────
section("7 · 기존 calculator.js 상수·산식과 일치 확인(회귀)")
CTX2 = quickjs.Context()
CTX2.eval("var module = { exports: {} }; var exports = module.exports;")
CTX2.eval(open(os.path.join(ROOT, "calculator.js"), encoding="utf-8").read())
for sal in (0, 10000000, 30000000, 48000000, 65000000, 100000000, 130000000):
    a = j(f"{W}.earnedIncomeDeduction({sal})")
    b = json.loads(CTX2.eval(f"JSON.stringify(module.exports.earnedIncomeDeduction({sal}))"))
    eq(f"근로소득공제 일치 ({sal:,})", a, b)
    a = j(f"{W}.socialInsurance({sal})")
    b = json.loads(CTX2.eval(f"JSON.stringify(module.exports.socialInsurance({sal}).total)"))
    eq(f"4대보험료 개략치 일치 ({sal:,})", a, b)
    a = j(f"{W}.incomeTax({sal})")
    b = json.loads(CTX2.eval(f"JSON.stringify(module.exports.incomeTax({sal}))"))
    eq(f"산출세액 일치 ({sal:,})", a, b)

# 고향사랑기부금 44% 구간·원 미만 절사 안내(20만 원 → 143,999원)가 기존 그대로인지 계산기 상수로 확인
h = json.loads(CTX2.eval("JSON.stringify(module.exports.hometownCredit({amount:200000}))"))
eq("기존 고향사랑 20만 원 세액공제(지방 포함) 143,999원 유지", h["credit"], 143999)


# ───────────────────────────── 8. 자녀세액공제 월·연 분리 (2026 귀속 9세 이상 · 2017년생 제외) ─────────────────────────────
section("8 · 자녀세액공제 월 원천징수(8~20세) ≠ 연간 세액공제(9세 이상) 분리 — 2017년생 과다공제 회귀")
# 공통 조건: 총급여 6,000만 원 · 기본공제 2명(family=2) · 기납부 국세 300만 원(지방 300,000 자동) · 기타 0
#   근로소득공제 12,750,000 · 4대보험 5,830,440 · 기본공제 3,000,000 → 과세표준 38,419,560
#   산출세액 4,502,934 · 근로소득세액공제 660,000 · 표준세액공제 130,000
#
# ① 2017년생 케이스 (월 자녀 1명 / 연 자녀세액공제 0명): 자녀세액공제 0원
#    결정 국세 4,502,934 − 790,000 = 3,712,934 · 지방 371,290 → 결정 합계 4,084,224
#    기납부 합계 3,300,000 → 차이 −784,224 = 추가납부 784,224원
d_2017 = j(f"{W}.decisionEstimate({{grossSalary:60000000,family:2,creditChildren:0,growthDeduction:0,incomeCredits:{{}}}})")
eq("2017년생(연 0명) 자녀세액공제 0원", d_2017["childTaxCredit"], 0)
eq("2017년생(연 0명) 결정 국세", d_2017["decisionIncomeTax"], 3712934)
eq("2017년생(연 0명) 결정 지방(10%, 10원 절사)", d_2017["decisionLocalTax"], 371290)
eq("2017년생(연 0명) 결정 합계", d_2017["decisionTotalTax"], 4084224)
s_2017 = j(f"{W}.settlement(3000000, {W}.decisionEstimate({{grossSalary:60000000,family:2,creditChildren:0,growthDeduction:0,incomeCredits:{{}}}}))")
eq("2017년생(연 0명) 기납부 지방", s_2017["prepaidLocal"], 300000)
eq("2017년생(연 0명) 차이 합계", s_2017["totalDelta"], -784224)
eq("2017년생(연 0명) 결과 = 추가납부(due)", s_2017["result"], "due")
eq("2017년생(연 0명) 화면 표시 추가납부액", -s_2017["totalDelta"], 784224)
#    월 원천징수는 자녀 1명 차감 유지: 월 500만·가족 2명 표 306,710 − 20,830 = 285,880 (국세), 지방 28,580
mw = j(f"{W}.monthlyWithholding({{wage:5000000,family:2,children:1,ratioPct:100}})")
eq("월 원천징수 5,000천원·2명 표 세액", mw["tableAmount"], 306710)
eq("월 원천징수 자녀 1명 차감액", mw["childDeduction"], 20830)
eq("월 원천징수 자녀 1명 차감 후 국세", mw["incomeTax"], 285880)
eq("월 원천징수 지방", mw["localTax"], 28580)

# ② 2016년생 적격 케이스 (월 자녀 1명 / 연 1명): 자녀세액공제 250,000 (지방 포함 275,000)
#    결정 국세 4,502,934 − 1,040,000 = 3,462,934 · 지방 346,290 → 결정 합계 3,809,224 → 추가납부 509,224원
d_2016 = j(f"{W}.decisionEstimate({{grossSalary:60000000,family:2,creditChildren:1,growthDeduction:0,incomeCredits:{{}}}})")
eq("2016년생(연 1명) 자녀세액공제 25만", d_2016["childTaxCredit"], 250000)
eq("2016년생(연 1명) 결정 국세", d_2016["decisionIncomeTax"], 3462934)
eq("2016년생(연 1명) 결정 지방", d_2016["decisionLocalTax"], 346290)
eq("2016년생(연 1명) 결정 합계", d_2016["decisionTotalTax"], 3809224)
s_2016 = j(f"{W}.settlement(3000000, {W}.decisionEstimate({{grossSalary:60000000,family:2,creditChildren:1,growthDeduction:0,incomeCredits:{{}}}}))")
eq("2016년생(연 1명) 차이 합계", s_2016["totalDelta"], -509224)
eq("2016년생(연 1명) 화면 표시 추가납부액", -s_2016["totalDelta"], 509224)
eq("두 케이스 차이 = 자녀세액공제 25만 + 지방 2.5만", s_2016["totalDelta"] - s_2017["totalDelta"], 275000)
eq("2016년생(연 1명) creditChildren 반환", d_2016["creditChildren"], 1)
eq("2017년생(연 0명) creditChildren 반환", d_2017["creditChildren"], 0)

# ③ 월자녀(opts.children)는 연간 자녀세액공제에 절대 쓰이지 않는다 (섞임 방지)
d_mix = j(f"{W}.decisionEstimate({{grossSalary:60000000,family:2,children:1,growthDeduction:0,incomeCredits:{{}}}})")
eq("children(월 8~20세)만 넘기면 자녀세액공제 0원", d_mix["childTaxCredit"], 0)
eq("children만 넘기면 creditChildren 0", d_mix["creditChildren"], 0)
eq("children만 넘기면 결정 국세 3,712,934 (과다공제 없음)", d_mix["decisionIncomeTax"], 3712934)
#   반대로 creditChildren은 월 원천징수 차감에 쓰이지 않는다
mw2 = j(f"{W}.monthlyWithholding({{wage:5000000,family:2,children:0,creditChildren:1,ratioPct:100}})")
eq("creditChildren은 월 차감에 미사용(차감 0)", mw2["childDeduction"], 0)
eq("월 국세 = 표 세액 306,710 그대로", mw2["incomeTax"], 306710)

# ④ 상한: 자녀세액공제 대상은 기본공제 대상 자녀(가족 수−1)를 넘을 수 없다
d_clamp = j(f"{W}.decisionEstimate({{grossSalary:60000000,family:2,creditChildren:3,growthDeduction:0,incomeCredits:{{}}}})")
eq("creditChildren 상한(가족 2명 → 1명) 클램프", d_clamp["creditChildren"], 1)
eq("클램프 후 자녀세액공제 25만", d_clamp["childTaxCredit"], 250000)

print(f"\n결과: {passed} 통과 · {failed} 실패")
sys.exit(0 if failed == 0 else 1)
