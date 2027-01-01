// Regras centrais do Monthly Bills.
// Todos os valores monetários são guardados em centavos (inteiros),
// para o controle fechar real por real, sem erro de ponto flutuante.

export const WINDOW_MONTHS = 13;

export function monthKeyFromDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function parseMonthKey(key) {
  const [year, month] = String(key).split('-').map(Number);
  return { year, month };
}

export function addMonths(key, amount) {
  const { year, month } = parseMonthKey(key);
  const total = year * 12 + (month - 1) + amount;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (total % 12) + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

export function diffMonths(fromKey, toKey) {
  const from = parseMonthKey(fromKey);
  const to = parseMonthKey(toKey);
  return (to.year - from.year) * 12 + (to.month - from.month);
}

export function compareMonths(a, b) {
  return diffMonths(b, a);
}

export function windowMonths(currentMonth = monthKeyFromDate(), count = WINDOW_MONTHS) {
  return Array.from({ length: count }, (_, index) => addMonths(currentMonth, index));
}

export function monthLabel(key, style = 'long') {
  const { year, month } = parseMonthKey(key);
  const date = new Date(year, month - 1, 1);
  const label = new Intl.DateTimeFormat('pt-BR', {
    month: style,
    year: 'numeric',
  }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function monthShortLabel(key) {
  const { year, month } = parseMonthKey(key);
  const date = new Date(year, month - 1, 1);
  const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'short' })
    .format(date)
    .replace('.', '');
  return `${monthName}/${String(year).slice(2)}`;
}

export function formatMoney(cents) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format((cents || 0) / 100);
}

export function formatSignedMoney(cents) {
  if (!cents) return formatMoney(0);
  return `${cents > 0 ? '+' : '−'} ${formatMoney(Math.abs(cents))}`;
}

// Aceita "600", "600,50", "1.234,56" e "1234.56".
export function parseMoneyToCents(value) {
  if (typeof value === 'number') return Math.round(value * 100);
  const raw = String(value ?? '').trim().replace(/\s/g, '').replace(/^R\$/, '');
  if (!raw) return NaN;
  const normalized = raw.includes(',')
    ? raw.replace(/\./g, '').replace(',', '.')
    : raw;
  const number = Number(normalized);
  if (!Number.isFinite(number)) return NaN;
  return Math.round(number * 100);
}

export function centsToInput(cents) {
  return ((cents || 0) / 100).toFixed(2).replace('.', ',');
}

// Divide um total em parcelas iguais; os centavos restantes vão
// para as primeiras parcelas, para a soma fechar exatamente.
export function splitInstallments(totalCents, count) {
  const safeCount = Math.max(1, Math.floor(count) || 1);
  const base = Math.floor(totalCents / safeCount);
  const remainder = totalCents - base * safeCount;
  return Array.from({ length: safeCount }, (_, index) =>
    base + (index < remainder ? 1 : 0),
  );
}

// Regra dos cartões: compra no crédito depois do dia 1 cai na
// fatura do mês seguinte. No dia 1, fica no próprio mês.
export function billingStartMonth(purchaseDate, payment) {
  const [year, month, day] = String(purchaseDate).split('-').map(Number);
  const purchaseMonth = `${year}-${String(month).padStart(2, '0')}`;
  if (payment === 'cash') return purchaseMonth;
  return day > 1 ? addMonths(purchaseMonth, 1) : purchaseMonth;
}

export function purchaseInstallmentCount(entry) {
  if (entry.payment === 'credit_installments') {
    return Math.max(1, Math.floor(entry.installments) || 1);
  }
  return 1;
}

export function purchaseFinalMonth(entry) {
  return addMonths(
    billingStartMonth(entry.purchaseDate, entry.payment),
    purchaseInstallmentCount(entry) - 1,
  );
}

export function occurrenceKey(entryId, month) {
  return `${entryId}|${month}`;
}

function valueOccursInMonth(entry, month) {
  const offset = diffMonths(entry.startMonth, month);
  if (offset < 0) return false;
  if (entry.recurrence === 'fixed') return true;
  if (entry.recurrence === 'once') return offset === 0;
  return offset < Math.max(1, Math.floor(entry.durationMonths) || 1);
}

function occurrenceForValue(entry, month, doneMap, skippedMap = {}) {
  const signedCents = entry.direction === 'in' ? entry.amountCents : -entry.amountCents;
  return {
    key: occurrenceKey(entry.id, month),
    entryId: entry.id,
    entry,
    kind: 'value',
    month,
    day: Math.min(31, Math.max(1, entry.day || 1)),
    name: entry.name,
    amountCents: Math.abs(entry.amountCents),
    signedCents,
    direction: entry.direction,
    done: Boolean(doneMap[occurrenceKey(entry.id, month)]),
    skipped: Boolean(skippedMap[occurrenceKey(entry.id, month)]),
  };
}

function purchaseOccurrences(entry, doneMap, skippedMap = {}) {
  const count = purchaseInstallmentCount(entry);
  const amounts = splitInstallments(entry.totalCents, count);
  const firstMonth = billingStartMonth(entry.purchaseDate, entry.payment);
  const purchaseDay = Number(String(entry.purchaseDate).split('-')[2]) || 1;
  return amounts.map((amountCents, index) => {
    const month = addMonths(firstMonth, index);
    return {
      key: occurrenceKey(entry.id, month),
      entryId: entry.id,
      entry,
      kind: 'purchase',
      month,
      day: purchaseDay,
      name: entry.name,
      amountCents,
      signedCents: -amountCents,
      direction: 'out',
      payment: entry.payment,
      cardId: entry.cardId || null,
      installmentIndex: index + 1,
      installmentCount: count,
      done: Boolean(doneMap[occurrenceKey(entry.id, month)]),
      skipped: Boolean(skippedMap[occurrenceKey(entry.id, month)]),
    };
  });
}

export function occurrencesForMonth(state, month) {
  const doneMap = state.done || {};
  const skippedMap = state.skipped || {};
  const occurrences = [];
  for (const entry of state.entries || []) {
    if (entry.kind === 'value') {
      if (valueOccursInMonth(entry, month)) {
        const occurrence = occurrenceForValue(entry, month, doneMap, skippedMap);
        if (!occurrence.skipped) occurrences.push(occurrence);
      }
    } else if (entry.kind === 'purchase') {
      for (const occurrence of purchaseOccurrences(entry, doneMap, skippedMap)) {
        if (occurrence.month === month && !occurrence.skipped) {
          occurrences.push(occurrence);
        }
      }
    }
  }
  return occurrences.sort(
    (a, b) => a.day - b.day || a.name.localeCompare(b.name, 'pt-BR'),
  );
}

export function allPurchaseOccurrences(state, entry) {
  return purchaseOccurrences(entry, state.done || {}, state.skipped || {});
}

// Estatísticas encadeadas da janela: o saldo final de um mês é o
// saldo anterior do mês seguinte.
export function statsForMonths(state, months) {
  const stats = new Map();
  let openingCents = state.carryoverCents || 0;
  for (const month of months) {
    const occurrences = occurrencesForMonth(state, month);
    const incomeCents = occurrences
      .filter((item) => item.signedCents > 0)
      .reduce((sum, item) => sum + item.signedCents, 0);
    const expenseCents = occurrences
      .filter((item) => item.signedCents < 0)
      .reduce((sum, item) => sum + Math.abs(item.signedCents), 0);
    const doneCents = occurrences
      .filter((item) => item.done)
      .reduce((sum, item) => sum + item.amountCents, 0);
    const pendingCents = occurrences
      .filter((item) => !item.done)
      .reduce((sum, item) => sum + item.amountCents, 0);
    const resultCents = incomeCents - expenseCents;
    const closingCents = openingCents + resultCents;
    stats.set(month, {
      month,
      occurrences,
      openingCents,
      incomeCents,
      expenseCents,
      resultCents,
      closingCents,
      doneCents,
      pendingCents,
    });
    openingCents = closingCents;
  }
  return stats;
}

function entryEndedBefore(entry, month, state) {
  if (entry.kind === 'value') {
    if (entry.recurrence === 'fixed') return false;
    const duration =
      entry.recurrence === 'once'
        ? 1
        : Math.max(1, Math.floor(entry.durationMonths) || 1);
    return compareMonths(addMonths(entry.startMonth, duration - 1), month) < 0;
  }
  if (entry.kind === 'purchase') {
    if (compareMonths(purchaseFinalMonth(entry), month) >= 0) return false;
    // Compra no crédito ainda não feita continua ocupando limite,
    // mesmo depois de o mês sair da janela.
    if (entry.payment !== 'cash') {
      const hasPending = allPurchaseOccurrences(state, entry).some(
        (item) => !item.done && !item.skipped,
      );
      if (hasPending) return false;
    }
    return true;
  }
  return false;
}

// Virada de mês: cada mês que saiu da janela tem seu resultado
// (positivo ou negativo) transportado para o saldo inicial do
// mês atual, e o mês passado não fica guardado.
export function processRollover(state, currentMonth = monthKeyFromDate()) {
  const next = {
    ...state,
    cards: [...(state.cards || [])],
    entries: [...(state.entries || [])],
    done: { ...(state.done || {}) },
    skipped: { ...(state.skipped || {}) },
    carryoverCents: state.carryoverCents || 0,
    processedThroughMonth:
      state.processedThroughMonth || addMonths(currentMonth, -1),
  };

  let month = addMonths(next.processedThroughMonth, 1);
  while (compareMonths(month, currentMonth) < 0) {
    const occurrences = occurrencesForMonth(next, month);
    const resultCents = occurrences.reduce(
      (sum, item) => sum + item.signedCents,
      0,
    );
    next.carryoverCents += resultCents;
    next.processedThroughMonth = month;
    month = addMonths(month, 1);
  }

  next.entries = next.entries.filter(
    (entry) => !entryEndedBefore(entry, currentMonth, next),
  );
  const keptEntryIds = new Set(next.entries.map((entry) => entry.id));
  const keepOccurrenceMark = ([key]) => {
    const [entryId, markMonth] = key.split('|');
    return keptEntryIds.has(entryId) && compareMonths(markMonth, currentMonth) >= 0;
  };
  next.done = Object.fromEntries(Object.entries(next.done).filter(keepOccurrenceMark));
  next.skipped = Object.fromEntries(
    Object.entries(next.skipped).filter(keepOccurrenceMark),
  );
  return next;
}

export function cardSummary(state, card, selectedMonth) {
  let usedCents = 0;
  let invoiceCents = 0;
  let invoicePendingCents = 0;
  for (const entry of state.entries || []) {
    if (entry.kind !== 'purchase' || entry.payment === 'cash') continue;
    if (entry.cardId !== card.id) continue;
    for (const occurrence of allPurchaseOccurrences(state, entry)) {
      if (occurrence.skipped) continue;
      if (!occurrence.done) usedCents += occurrence.amountCents;
      if (selectedMonth && occurrence.month === selectedMonth) {
        invoiceCents += occurrence.amountCents;
        if (!occurrence.done) invoicePendingCents += occurrence.amountCents;
      }
    }
  }
  return {
    card,
    limitCents: card.limitCents,
    usedCents,
    remainingCents: card.limitCents - usedCents,
    invoiceCents,
    invoicePendingCents,
  };
}

export function cardsTotals(state, selectedMonth) {
  const summaries = (state.cards || []).map((card) =>
    cardSummary(state, card, selectedMonth),
  );
  return {
    summaries,
    limitCents: summaries.reduce((sum, item) => sum + item.limitCents, 0),
    usedCents: summaries.reduce((sum, item) => sum + item.usedCents, 0),
    remainingCents: summaries.reduce(
      (sum, item) => sum + item.remainingCents,
      0,
    ),
    invoiceCents: summaries.reduce((sum, item) => sum + item.invoiceCents, 0),
  };
}

export function emptyState(currentMonth = monthKeyFromDate()) {
  return {
    version: 1,
    cards: [],
    entries: [],
    done: {},
    skipped: {},
    carryoverCents: 0,
    processedThroughMonth: addMonths(currentMonth, -1),
  };
}
