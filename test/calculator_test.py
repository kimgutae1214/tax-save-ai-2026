#!/usr/bin/env python3
"""
계산 로직 검증 (수기 계산과 대조) — 이 환경에는 Node가 없어 Python으로 같은 케이스를 돌린다.
JS(calculator.js)와 같은 산식을 옮겨 적었으며, 기대값은 법 조문으로 손계산한 값이다.
실행: python3 test/calculator_test.py
"""
MAN = 10000
TAX = [
    (14_000_000, 0.06, 0),
    (50_000_000, 0.15, 1_260_000),
    (88_000_000, 0.24, 5_760_000),
    (150_000_000, 0.35, 15_440_000),
    (300_000_000, 0.38, 19_940_000),
    (500_000_000, 0.40, 25_940_000),
    (1_000_000_000, 0.42, 35_940_000),
    (float('inf'), 0.45, 65_940_000),
]
passed = failed = 0


def n(v):
    try:
        v = float(v or 0)
    except (TypeError, ValueError):
        return 0
    return v if v > 0 else 0


def eq(label, actual, expected, tol=0):
    global passed, failed
    if abs(actual - expected) <= tol:
        passed += 1
        print(f"  ✓ {label}: {round(actual):,}원")
    else:
        failed += 1
        print(f"  ✗ {label}: 실제 {round(actual):,}원 / 기대 {expected:,}원")


def section(t):
    print(f"\n[{t}]")


def basic_card_limit(salary, children):
    low = salary <= 70_000_000
    c = int(children)
    if c >= 2:
        return 4_000_000 if low else 3_000_000
    if c == 1:
        return 3_500_000 if low else 2_750_000
    return 3_000_000 if low else 2_500_000


def extra_card_cap(salary):
    return 3_000_000 if salary <= 70_000_000 else 2_000_000


def card_deduction(salary=0, credit=0, debit=0, market=0, transit=0, culture=0, children=0):
    salary, credit, debit = n(salary), n(credit), n(debit)
    market, transit, culture_in = n(market), n(transit), n(culture)
    culture_ok = 0 < salary <= 70_000_000
    cult = culture_in if culture_ok else 0
    credit_adj = credit + (0 if culture_ok else culture_in)

    threshold = round(salary * 0.25)
    total = credit_adj + debit + market + transit + cult
    basic, cap = basic_card_limit(salary, children), extra_card_cap(salary)
    out = dict(threshold=threshold, total=total, basic=basic, cap=cap,
               max_ded=basic + cap, base=0, thr_ded=0, calc=0,
               basic_applied=0, extra_applied=0, addition=0, deduction=0,
               eligible=False, remaining_to_threshold=0, room=basic)
    if total <= threshold:
        out['remaining_to_threshold'] = threshold - total
        return out
    out['eligible'] = True

    base = credit_adj * 0.15 + (debit + cult) * 0.30 + (market + transit) * 0.40
    if threshold <= credit_adj:
        thr = threshold * 0.15
    elif threshold <= credit_adj + debit + cult:
        thr = credit_adj * 0.15 + (threshold - credit_adj) * 0.30
    else:
        thr = (credit_adj * 0.15 + (debit + cult) * 0.30
               + (threshold - credit_adj - debit - cult) * 0.40)
    calc = max(0, round(base - thr))

    addition = round(market * 0.40 + transit * 0.40 + (cult * 0.30 if culture_ok else 0))
    addition_capped = min(addition, cap)
    basic_applied = min(calc, basic)
    extra_applied = min(calc - basic, addition_capped) if calc > basic else 0

    out.update(base=round(base), thr_ded=round(thr), calc=calc,
               basic_applied=basic_applied, extra_applied=extra_applied,
               addition=addition, deduction=basic_applied + extra_applied,
               room=max(0, basic + cap - (basic_applied + extra_applied)))
    return out


def earned_deduction(salary):
    salary = n(salary)
    if salary <= 5_000_000:
        d = salary * 0.70
    elif salary <= 15_000_000:
        d = 3_500_000 + (salary - 5_000_000) * 0.40
    elif salary <= 45_000_000:
        d = 7_500_000 + (salary - 15_000_000) * 0.15
    elif salary <= 100_000_000:
        d = 12_000_000 + (salary - 45_000_000) * 0.05
    else:
        d = 14_750_000 + (salary - 100_000_000) * 0.02
    return round(min(min(d, 20_000_000), salary))


def social_insurance(salary):
    salary = n(salary)
    nps = round(min(salary, 6_590_000 * 12) * 0.0475)
    health = round(salary * 0.03595)
    ltc = round(health * (9448 / 71900))
    emp = round(salary * 0.009)
    return dict(nps=nps, health=health, ltc=ltc, employment=emp,
                total=nps + health + ltc + emp)


def income_tax(tax_base):
    t = max(0, n(tax_base))
    for up_to, rate, prog in TAX:
        if t <= up_to:
            return max(0, round(t * rate - prog))
    return 0


def marginal_rate(tax_base):
    t = max(0, n(tax_base))
    for up_to, rate, _ in TAX:
        if t <= up_to:
            return rate * 1.1
    return 0.495


def tax_saving(salary=0, deduction=0, dependents=0):
    salary = n(salary)
    deduction = n(deduction)
    heads = 1 + int(n(dependents))
    earned = earned_deduction(salary)
    si = social_insurance(salary)['total']
    personal = 1_500_000 * heads
    income_base = max(0, salary - earned - si - personal)
    before = income_tax(income_base)
    after_base = max(0, income_base - deduction)
    after = income_tax(after_base)
    return dict(earned=earned, si=si, personal=personal, base_before=income_base,
                base_after=after_base, tax_before=before, tax_after=after,
                saving=round((before - after) * 1.1),
                rate=marginal_rate(after_base),
                eff=(round((before - after) * 1.1) / deduction) if deduction else 0)


def pension_credit(salary=0, pension=0, irp=0):
    salary = n(salary)
    p = min(n(pension), 6_000_000)
    i = min(n(irp), 9_000_000)
    base = min(p + i, 9_000_000)
    rate = 0.165 if salary <= 55_000_000 else 0.132
    return dict(base=base, rate=rate, credit=round(base * rate),
                remaining=9_000_000 - base)


def hometown_credit(amount=0):
    a = min(n(amount), 20_000_000)
    b1 = min(a, 100_000)
    t1 = int(b1 * 100 / 110); l1 = int(t1 * 0.1)
    b2 = max(0, min(a, 200_000) - 100_000)
    t2 = int(b2 * 0.40); l2 = int(t2 * 0.1)
    b3 = max(0, a - 200_000)
    t3 = int(b3 * 0.15); l3 = int(t3 * 0.1)
    return dict(credit=t1 + l1 + t2 + l2 + t3 + l3, gift=int(a * 0.30),
                c1=t1 + l1, c2=t2 + l2, c3=t3 + l3)


def strategy(salary=0, credit=0, debit=0, market=0, transit=0, culture=0,
             children=0, dependents=0):
    base_args = dict(salary=salary, credit=credit, debit=debit, market=market,
                     transit=transit, culture=culture, children=children)
    now = card_deduction(**base_args)
    now_tax = tax_saving(salary=salary, deduction=now['deduction'], dependents=dependents)

    def trial(field):
        q = dict(base_args)
        q[field] = n(q[field]) + 1_000_000
        d = card_deduction(**q)
        t = tax_saving(salary=salary, deduction=d['deduction'], dependents=dependents)
        return dict(deduction=d['deduction'],
                    added=max(0, d['deduction'] - now['deduction']),
                    saving=t['saving'], added_saving=max(0, t['saving'] - now_tax['saving']))

    case = ('before_threshold' if not now['eligible']
            else 'maxed' if now['deduction'] >= now['max_ded'] else 'over_threshold')
    return dict(case=case, now=now, now_tax=now_tax,
                trials={k: trial(k) for k in ('credit', 'debit', 'market', 'transit', 'culture')})


# ─────────────────────────── 케이스 ───────────────────────────
section('케이스 1 · 25% 문턱 미달 (총급여 4,000만)')
r = card_deduction(salary=4000 * MAN, credit=800 * MAN, debit=100 * MAN)
eq('최저사용금액', r['threshold'], 1000 * MAN)
eq('공제액', r['deduction'], 0)
eq('문턱까지 남은 금액', r['remaining_to_threshold'], 100 * MAN)

section('케이스 2 · 총급여 5,000만 · 자녀 0')
r = card_deduction(salary=5000 * MAN, credit=2000 * MAN, debit=800 * MAN,
                   market=150 * MAN, transit=80 * MAN)
eq('공제율 적용 합계', r['base'], 632 * MAN)
eq('최저 차감액', r['thr_ded'], 187.5 * MAN)
eq('한도 전 계산액', r['calc'], 444.5 * MAN)
eq('추가공제 적용', r['extra_applied'], 92 * MAN)
eq('최종 소득공제액', r['deduction'], 392 * MAN)

section('케이스 3 · 총급여 8,000만 · 자녀 1명')
r = card_deduction(salary=8000 * MAN, credit=3000 * MAN, debit=1000 * MAN,
                   market=200 * MAN, transit=100 * MAN, culture=50 * MAN, children=1)
eq('기본한도', r['basic'], 275 * MAN)
eq('공제율 적용 합계', r['base'], 877.5 * MAN)
eq('최저 차감액', r['thr_ded'], 300 * MAN)
eq('최종 소득공제액', r['deduction'], 395 * MAN)

section('케이스 4 · 한도 초과')
r = card_deduction(salary=5000 * MAN, credit=2000 * MAN, debit=3000 * MAN,
                   market=500 * MAN, transit=200 * MAN)
eq('한도 전 계산액', r['calc'], 1292.5 * MAN)
eq('추가공제 반영', r['extra_applied'], 280 * MAN)
eq('최종 소득공제액', r['deduction'], 580 * MAN)
eq('남은 여유', r['room'], 20 * MAN)

section('케이스 5 · 전통시장 포함 (40% 구간 차감)')
r = card_deduction(salary=3000 * MAN, credit=200 * MAN, debit=200 * MAN,
                   market=400 * MAN, transit=300 * MAN)
eq('공제율 적용 합계', r['base'], 370 * MAN)
eq('최저 차감액(30+60+140)', r['thr_ded'], 230 * MAN)
eq('최종 소득공제액', r['deduction'], 140 * MAN)

section('케이스 6 · 총급여 6,000만 · 자녀 2명')
r = card_deduction(salary=6000 * MAN, credit=3000 * MAN, debit=1000 * MAN,
                   market=500 * MAN, transit=200 * MAN, culture=100 * MAN, children=2)
eq('기본한도', r['basic'], 400 * MAN)
eq('한도 전 계산액(1,060−225)', r['calc'], 835 * MAN)
eq('추가공제 반영(300 한도)', r['extra_applied'], 300 * MAN)
eq('최종 소득공제액', r['deduction'], 700 * MAN)

section('케이스 7 · 공제 392만 원의 실제 세금 절감액')
t = tax_saving(salary=5000 * MAN, deduction=392 * MAN, dependents=0)
eq('근로소득공제', t['earned'], 1225 * MAN)
eq('4대보험 개략치', t['si'], 485.87 * MAN, 100)
eq('공제 전 과세표준', t['base_before'], 3139.13 * MAN, 100)
eq('공제 후 과세표준', t['base_after'], 2747.13 * MAN, 100)
eq('줄어든 세금(지방세 포함)', t['saving'], 64.68 * MAN, 100)
eq('한계세율', round(t['rate'] * 100, 2), 16.5, 0.01)

section('케이스 8 · 기본 단위')
eq('근로소득공제(500만)', earned_deduction(500 * MAN), 350 * MAN)
eq('근로소득공제(4,500만)', earned_deduction(4500 * MAN), 1200 * MAN)
eq('근로소득공제(1억)', earned_deduction(10000 * MAN), 1475 * MAN)
eq('근로소득공제 2,000만 한도', earned_deduction(50000 * MAN), 2000 * MAN)
eq('산출세액(1,000만)', income_tax(1000 * MAN), 60 * MAN)
eq('산출세액(3,000만)', income_tax(3000 * MAN), 324 * MAN)
eq('산출세액(6,000만)', income_tax(6000 * MAN), 864 * MAN)
eq('국민연금 상한(659만×12×4.75%)', social_insurance(20000 * MAN)['nps'], 3_756_300)

section('케이스 9 · 연금저축·IRP')
p = pension_credit(salary=5000 * MAN, pension=600 * MAN, irp=500 * MAN)
eq('공제 대상(900 한도)', p['base'], 900 * MAN)
eq('세액공제 16.5%', p['credit'], 148.5 * MAN)
eq('세액공제 13.2%', pension_credit(salary=6000 * MAN, pension=600 * MAN, irp=300 * MAN)['credit'], 118.8 * MAN)

section('케이스 10 · 고향사랑기부금')
eq('10만 원 공제', hometown_credit(10 * MAN)['credit'], 99_999)
eq('10만 원 답례품', hometown_credit(10 * MAN)['gift'], 30_000)
eq('20만 원 공제', hometown_credit(20 * MAN)['credit'], 143_999)
eq('100만 원 공제', hometown_credit(100 * MAN)['credit'], 275_999)

section('케이스 11 · 케이스 2에서 100만 원 더 쓸 때')
s = strategy(salary=5000 * MAN, credit=2000 * MAN, debit=800 * MAN,
             market=150 * MAN, transit=80 * MAN, children=0, dependents=0)
eq('현재 공제액', s['now']['deduction'], 392 * MAN)
eq('체크카드 +100만 → 늘어난 공제', s['trials']['debit']['added'], 0)
eq('전통시장 +100만 → 늘어난 공제', s['trials']['market']['added'], 40 * MAN)
eq('전통시장 +100만 → 늘어난 세급', s['trials']['market']['added_saving'], 6.6 * MAN, 100)

print('\n─────────────────────────────')
print(f'통과 {passed}건 · 실패 {failed}건')
raise SystemExit(0 if failed == 0 else 1)
