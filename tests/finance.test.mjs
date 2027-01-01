import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  billingStartMonth,
  cardsTotals,
  emptyState,
  occurrencesForMonth,
  parseMoneyToCents,
  processRollover,
  purchaseFinalMonth,
  splitInstallments,
  statsForMonths,
  windowMonths,
} from '../src/lib/finance.js';

test('janela tem 13 meses: atual + próximos 12', () => {
  const months = windowMonths('2027-01');
  assert.equal(months.length, 13);
  assert.equal(months[0], '2027-01');
  assert.equal(months[12], '2028-01');
});

test('parcelas dividem o total e fecham nos centavos', () => {
  assert.deepEqual(splitInstallments(60000, 6), [10000, 10000, 10000, 10000, 10000, 10000]);
  const parts = splitInstallments(10000, 3);
  assert.deepEqual(parts, [3334, 3333, 3333]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 10000);
});

test('crédito depois do dia 1 cai na fatura do mês seguinte', () => {
  assert.equal(billingStartMonth('2027-03-01', 'credit_installments'), '2027-03');
  assert.equal(billingStartMonth('2027-03-10', 'credit_installments'), '2027-04');
  assert.equal(billingStartMonth('2027-03-10', 'credit_once'), '2027-04');
  assert.equal(billingStartMonth('2027-03-10', 'cash'), '2027-03');
});

test('compra parcelada é cadastrada uma vez e distribui as parcelas', () => {
  const state = emptyState('2027-01');
  const purchase = {
    id: 'p1',
    kind: 'purchase',
    name: 'Compra',
    totalCents: 60000,
    purchaseDate: '2027-01-10',
    payment: 'credit_installments',
    cardId: 'c1',
    installments: 6,
  };
  state.entries.push(purchase);
  assert.equal(purchaseFinalMonth(purchase), '2027-07');
  assert.equal(occurrencesForMonth(state, '2027-01').length, 0);
  const feb = occurrencesForMonth(state, '2027-02');
  assert.equal(feb.length, 1);
  assert.equal(feb[0].amountCents, 10000);
  assert.equal(feb[0].installmentIndex, 1);
  assert.equal(occurrencesForMonth(state, '2027-07')[0].installmentIndex, 6);
});

test('valores fixo, pontual e por N meses', () => {
  const state = emptyState('2027-01');
  state.entries.push(
    { id: 'fixo', kind: 'value', name: 'Aluguel', direction: 'out', amountCents: 100000, day: 5, startMonth: '2027-01', recurrence: 'fixed' },
    { id: 'pontual', kind: 'value', name: 'Conserto', direction: 'out', amountCents: 20000, day: 6, startMonth: '2027-01', recurrence: 'once' },
    { id: 'nmeses', kind: 'value', name: 'Curso', direction: 'out', amountCents: 30000, day: 7, startMonth: '2027-01', recurrence: 'months', durationMonths: 3 },
  );
  assert.equal(occurrencesForMonth(state, '2027-01').length, 3);
  assert.equal(occurrencesForMonth(state, '2027-03').length, 2);
  assert.equal(occurrencesForMonth(state, '2027-04').length, 1);
});

test('saldo encadeia entre os meses da janela', () => {
  const state = emptyState('2027-01');
  state.entries.push(
    { id: 'salario', kind: 'value', name: 'Salário', direction: 'in', amountCents: 500000, day: 5, startMonth: '2027-01', recurrence: 'fixed' },
    { id: 'aluguel', kind: 'value', name: 'Aluguel', direction: 'out', amountCents: 150000, day: 10, startMonth: '2027-01', recurrence: 'fixed' },
  );
  const stats = statsForMonths(state, windowMonths('2027-01'));
  assert.equal(stats.get('2027-01').closingCents, 350000);
  assert.equal(stats.get('2027-02').openingCents, 350000);
  assert.equal(stats.get('2027-02').closingCents, 700000);
});

test('mês que sai transporta o saldo e não fica guardado', () => {
  const state = emptyState('2027-01');
  state.entries.push(
    { id: 'pontual', kind: 'value', name: 'Gasto', direction: 'out', amountCents: 30000, day: 6, startMonth: '2027-01', recurrence: 'once' },
  );
  const next = processRollover(state, '2027-02');
  assert.equal(next.carryoverCents, -30000);
  assert.equal(next.processedThroughMonth, '2027-01');
  assert.equal(next.entries.length, 0);
});

test('limite usado e restante por cartão e no total', () => {
  const state = emptyState('2027-01');
  state.cards.push(
    { id: 'a', name: 'Cartão A', limitCents: 500000 },
    { id: 'b', name: 'Cartão B', limitCents: 300000 },
  );
  state.entries.push(
    { id: 'p1', kind: 'purchase', name: 'Compra A', totalCents: 180000, purchaseDate: '2027-01-10', payment: 'credit_once', cardId: 'a', installments: 1 },
    { id: 'p2', kind: 'purchase', name: 'Compra B', totalCents: 50000, purchaseDate: '2027-01-10', payment: 'credit_once', cardId: 'b', installments: 1 },
  );
  const totals = cardsTotals(state, '2027-02');
  assert.equal(totals.limitCents, 800000);
  assert.equal(totals.usedCents, 230000);
  assert.equal(totals.remainingCents, 570000);
  assert.equal(totals.invoiceCents, 230000);

  state.done['p1|2027-02'] = true;
  const after = cardsTotals(state, '2027-02');
  assert.equal(after.usedCents, 50000);
  assert.equal(after.remainingCents, 750000);
});

test('excluir uma parcela apaga só aquele mês, sem apagar a compra', () => {
  const state = emptyState('2027-01');
  state.cards.push({ id: 'a', name: 'Cartão A', limitCents: 500000 });
  state.entries.push({
    id: 'p1',
    kind: 'purchase',
    name: 'Compra de exemplo',
    totalCents: 60000,
    purchaseDate: '2027-01-10',
    payment: 'credit_installments',
    cardId: 'a',
    installments: 6,
  });
  // Parcelas: fev, mar, abr, mai, jun, jul. Apaga só a de março.
  state.skipped['p1|2027-03'] = true;
  assert.equal(occurrencesForMonth(state, '2027-02').length, 1);
  assert.equal(occurrencesForMonth(state, '2027-03').length, 0);
  assert.equal(occurrencesForMonth(state, '2027-04').length, 1);
  assert.equal(occurrencesForMonth(state, '2027-07').length, 1);
  const totals = cardsTotals(state, '2027-03');
  assert.equal(totals.usedCents, 50000);
  assert.equal(totals.invoiceCents, 0);
});

test('excluir um mês de valor fixo apaga só aquele mês', () => {
  const state = emptyState('2027-01');
  state.entries.push({
    id: 'aluguel',
    kind: 'value',
    name: 'Aluguel',
    direction: 'out',
    amountCents: 150000,
    day: 10,
    startMonth: '2027-01',
    recurrence: 'fixed',
  });
  state.skipped['aluguel|2027-02'] = true;
  assert.equal(occurrencesForMonth(state, '2027-01').length, 1);
  assert.equal(occurrencesForMonth(state, '2027-02').length, 0);
  assert.equal(occurrencesForMonth(state, '2027-03').length, 1);
});

test('parse de valores em reais', () => {
  assert.equal(parseMoneyToCents('600'), 60000);
  assert.equal(parseMoneyToCents('1.234,56'), 123456);
  assert.equal(parseMoneyToCents('1234.56'), 123456);
  assert.equal(addMonths('2027-12', 1), '2028-01');
});
