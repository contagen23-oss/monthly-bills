import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addMonths,
  allPurchaseOccurrences,
  billingStartMonth,
  cardsTotals,
  centsToInput,
  emptyState,
  formatMoney,
  formatSignedMoney,
  monthKeyFromDate,
  monthLabel,
  monthShortLabel,
  parseMoneyToCents,
  processRollover,
  splitInstallments,
  statsForMonths,
  windowMonths,
} from './lib/finance.js';

const STORAGE_KEY = 'monthly-bills-v1';
const CARD_COLORS = ['#0b3d35', '#7c3aed', '#b45309', '#0369a1', '#be123c', '#15803d'];

function uid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.cards) || !Array.isArray(parsed.entries)) {
      return emptyState();
    }
    return processRollover({ ...emptyState(), ...parsed });
  } catch {
    return emptyState();
  }
}

function paymentLabel(payment) {
  if (payment === 'cash') return 'Dinheiro/à vista';
  if (payment === 'credit_once') return 'Crédito à vista';
  return 'Crédito parcelado';
}

function recurrenceLabel(entry) {
  if (entry.recurrence === 'fixed') return 'Fixo mensal';
  if (entry.recurrence === 'once') return 'Pontual';
  return `Por ${entry.durationMonths} meses`;
}

function Modal({ title, onClose, children }) {
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

function ValueForm({ initial, defaultMonth, onSave, onClose, onDelete }) {
  const [form, setForm] = useState(() =>
    initial
      ? {
          name: initial.name,
          direction: initial.direction,
          amount: centsToInput(initial.amountCents),
          day: initial.day,
          startMonth: initial.startMonth,
          recurrence: initial.recurrence,
          durationMonths: initial.durationMonths || 3,
        }
      : {
          name: '',
          direction: 'out',
          amount: '',
          day: new Date().getDate(),
          startMonth: defaultMonth,
          recurrence: 'once',
          durationMonths: 3,
        },
  );
  const [error, setError] = useState('');

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function submit(event) {
    event.preventDefault();
    const amountCents = parseMoneyToCents(form.amount);
    if (!form.name.trim()) return setError('Informe o nome do valor.');
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      return setError('Informe um valor maior que zero.');
    }
    if (!form.startMonth) return setError('Informe o mês inicial.');
    onSave({
      id: initial?.id || uid(),
      kind: 'value',
      name: form.name.trim(),
      direction: form.direction,
      amountCents,
      day: Math.min(31, Math.max(1, Number(form.day) || 1)),
      startMonth: form.startMonth,
      recurrence: form.recurrence,
      durationMonths:
        form.recurrence === 'months'
          ? Math.max(1, Number(form.durationMonths) || 1)
          : undefined,
    });
  }

  return (
    <form onSubmit={submit} className="form">
      <Field label="Nome">
        <input
          value={form.name}
          onChange={(event) => update('name', event.target.value)}
          placeholder="Ex.: Aluguel, salário, energia"
          autoFocus
        />
      </Field>
      <div className="segmented" role="group" aria-label="Tipo do valor">
        <button
          type="button"
          className={form.direction === 'out' ? 'active danger' : ''}
          onClick={() => update('direction', 'out')}
        >
          Saída
        </button>
        <button
          type="button"
          className={form.direction === 'in' ? 'active success' : ''}
          onClick={() => update('direction', 'in')}
        >
          Entrada
        </button>
      </div>
      <div className="form-grid">
        <Field label="Valor (R$)">
          <input
            value={form.amount}
            onChange={(event) => update('amount', event.target.value)}
            inputMode="decimal"
            placeholder="0,00"
          />
        </Field>
        <Field label="Dia">
          <input
            type="number"
            min="1"
            max="31"
            value={form.day}
            onChange={(event) => update('day', event.target.value)}
          />
        </Field>
      </div>
      <Field label="Mês inicial">
        <input
          type="month"
          value={form.startMonth}
          onChange={(event) => update('startMonth', event.target.value)}
        />
      </Field>
      <Field label="Repetição">
        <select
          value={form.recurrence}
          onChange={(event) => update('recurrence', event.target.value)}
        >
          <option value="once">Pontual — só neste mês</option>
          <option value="fixed">Fixo mensal — todo mês</option>
          <option value="months">Por N meses</option>
        </select>
      </Field>
      {form.recurrence === 'months' ? (
        <Field label="Quantidade de meses">
          <input
            type="number"
            min="1"
            max="60"
            value={form.durationMonths}
            onChange={(event) => update('durationMonths', event.target.value)}
          />
        </Field>
      ) : null}
      {initial ? (
        <>
          <p className="form-note">
            Editar altera este valor em todos os meses em que ele aparece. Para apagar só um mês,
            use o × daquele mês na lista.
          </p>
          <button
            type="button"
            className="button ghost danger-text"
            onClick={() => onDelete(initial)}
          >
            Excluir este valor de todos os meses
          </button>
        </>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      <div className="form-actions">
        <button type="button" className="button ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="button primary">
          Salvar valor
        </button>
      </div>
    </form>
  );
}

function PurchaseForm({ initial, cards, onSave, onClose, onCreateCard, onDelete }) {
  const [form, setForm] = useState(() =>
    initial
      ? {
          name: initial.name,
          total: centsToInput(initial.totalCents),
          purchaseDate: initial.purchaseDate,
          payment: initial.payment,
          cardId: initial.cardId || cards[0]?.id || '',
          installments: initial.installments || 2,
        }
      : {
          name: '',
          total: '',
          purchaseDate: todayIso(),
          payment: 'cash',
          cardId: cards[0]?.id || '',
          installments: 2,
        },
  );
  const [error, setError] = useState('');
  const totalCents = parseMoneyToCents(form.total);
  const installmentCount =
    form.payment === 'credit_installments'
      ? Math.max(1, Number(form.installments) || 1)
      : 1;
  const preview =
    Number.isFinite(totalCents) && totalCents > 0 && form.purchaseDate
      ? {
          firstMonth: billingStartMonth(form.purchaseDate, form.payment),
          finalMonth: addMonths(
            billingStartMonth(form.purchaseDate, form.payment),
            installmentCount - 1,
          ),
          amounts: splitInstallments(totalCents, installmentCount),
        }
      : null;

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function submit(event) {
    event.preventDefault();
    if (!form.name.trim()) return setError('Informe o nome da compra.');
    if (!Number.isFinite(totalCents) || totalCents <= 0) {
      return setError('Informe um valor total maior que zero.');
    }
    if (!form.purchaseDate) return setError('Informe a data da compra.');
    if (form.payment !== 'cash' && !form.cardId) {
      return setError('Cadastre e selecione um cartão para compra no crédito.');
    }
    onSave({
      id: initial?.id || uid(),
      kind: 'purchase',
      name: form.name.trim(),
      totalCents,
      purchaseDate: form.purchaseDate,
      payment: form.payment,
      cardId: form.payment === 'cash' ? null : form.cardId,
      installments: installmentCount,
    });
  }

  return (
    <form onSubmit={submit} className="form">
      <Field label="Nome da compra">
        <input
          value={form.name}
          onChange={(event) => update('name', event.target.value)}
          placeholder="Ex.: Celular, mercado, passagem"
          autoFocus
        />
      </Field>
      <div className="form-grid">
        <Field label="Valor total (R$)">
          <input
            value={form.total}
            onChange={(event) => update('total', event.target.value)}
            inputMode="decimal"
            placeholder="0,00"
          />
        </Field>
        <Field label="Data da compra" hint="Pode ser uma data futura.">
          <input
            type="date"
            value={form.purchaseDate}
            onChange={(event) => update('purchaseDate', event.target.value)}
          />
        </Field>
      </div>
      <Field label="Forma de pagamento">
        <select
          value={form.payment}
          onChange={(event) => update('payment', event.target.value)}
        >
          <option value="cash">Dinheiro/à vista</option>
          <option value="credit_once">Crédito à vista</option>
          <option value="credit_installments">Crédito parcelado</option>
        </select>
      </Field>
      {form.payment !== 'cash' ? (
        cards.length ? (
          <Field label="Cartão">
            <select
              value={form.cardId}
              onChange={(event) => update('cardId', event.target.value)}
            >
              {cards.map((card) => (
                <option key={card.id} value={card.id}>
                  {card.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div className="empty-inline">
            <p>Você ainda não cadastrou nenhum cartão.</p>
            <button type="button" className="button secondary" onClick={onCreateCard}>
              Cadastrar cartão
            </button>
          </div>
        )
      ) : null}
      {form.payment === 'credit_installments' ? (
        <Field label="Quantidade de parcelas">
          <input
            type="number"
            min="2"
            max="60"
            value={form.installments}
            onChange={(event) => update('installments', event.target.value)}
          />
        </Field>
      ) : null}
      {preview ? (
        <div className="preview-box">
          {form.payment === 'credit_installments' ? (
            <>
              <strong>
                {installmentCount}× de {formatMoney(preview.amounts[0])}
              </strong>
              <span>
                Primeira parcela em {monthLabel(preview.firstMonth)} · última em{' '}
                {monthLabel(preview.finalMonth)}
              </span>
            </>
          ) : form.payment === 'credit_once' ? (
            <>
              <strong>Entra na fatura de {monthLabel(preview.firstMonth)}</strong>
              <span>Compra no crédito depois do dia 1 vai para o mês seguinte.</span>
            </>
          ) : (
            <>
              <strong>Entra em {monthLabel(preview.firstMonth)}</strong>
              <span>Compra em dinheiro/à vista, em um único mês.</span>
            </>
          )}
        </div>
      ) : null}
      {initial ? (
        <>
          <p className="form-note">
            Editar recalcula todas as parcelas desta compra. Para apagar só uma parcela, use o ×
            daquele mês na lista.
          </p>
          <button
            type="button"
            className="button ghost danger-text"
            onClick={() => onDelete(initial)}
          >
            Excluir esta compra inteira
          </button>
        </>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      <div className="form-actions">
        <button type="button" className="button ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="button primary">
          Salvar compra
        </button>
      </div>
    </form>
  );
}

function CardForm({ initial, onSave, onClose }) {
  const [form, setForm] = useState(() =>
    initial
      ? { name: initial.name, limit: centsToInput(initial.limitCents), color: initial.color }
      : { name: '', limit: '', color: CARD_COLORS[0] },
  );
  const [error, setError] = useState('');

  function submit(event) {
    event.preventDefault();
    const limitCents = parseMoneyToCents(form.limit);
    if (!form.name.trim()) return setError('Informe o nome do cartão.');
    if (!Number.isFinite(limitCents) || limitCents <= 0) {
      return setError('Informe um limite maior que zero.');
    }
    onSave({
      id: initial?.id || uid(),
      name: form.name.trim(),
      limitCents,
      color: form.color || CARD_COLORS[0],
    });
  }

  return (
    <form onSubmit={submit} className="form">
      <Field label="Nome do cartão">
        <input
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
          placeholder="Ex.: Nubank, Itaú, Inter"
          autoFocus
        />
      </Field>
      <Field label="Limite total (R$)">
        <input
          value={form.limit}
          onChange={(event) => setForm({ ...form, limit: event.target.value })}
          inputMode="decimal"
          placeholder="0,00"
        />
      </Field>
      <Field label="Cor">
        <div className="color-row">
          {CARD_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={form.color === color ? 'color-dot active' : 'color-dot'}
              style={{ background: color }}
              onClick={() => setForm({ ...form, color })}
              aria-label={`Usar cor ${color}`}
            />
          ))}
        </div>
      </Field>
      {error ? <p className="error">{error}</p> : null}
      <div className="form-actions">
        <button type="button" className="button ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit" className="button primary">
          Salvar cartão
        </button>
      </div>
    </form>
  );
}

export default function App() {
  const [state, setState] = useState(loadState);
  const [tab, setTab] = useState('month');
  const currentMonth = useMemo(() => monthKeyFromDate(), []);
  const months = useMemo(() => windowMonths(currentMonth), [currentMonth]);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [modal, setModal] = useState(null);
  const importRef = useRef(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const stats = useMemo(() => statsForMonths(state, months), [state, months]);
  const selectedStats = stats.get(selectedMonth);
  const cardTotals = useMemo(
    () => cardsTotals(state, selectedMonth),
    [state, selectedMonth],
  );
  const cardById = useMemo(
    () => new Map(state.cards.map((card) => [card.id, card])),
    [state.cards],
  );
  const isEmpty = state.entries.length === 0 && state.cards.length === 0;
  const donePercent =
    selectedStats && selectedStats.doneCents + selectedStats.pendingCents > 0
      ? Math.round(
          (selectedStats.doneCents /
            (selectedStats.doneCents + selectedStats.pendingCents)) *
            100,
        )
      : 0;

  function upsertEntry(entry) {
    setState((current) => {
      const exists = current.entries.some((item) => item.id === entry.id);
      return {
        ...current,
        entries: exists
          ? current.entries.map((item) => (item.id === entry.id ? entry : item))
          : [...current.entries, entry],
      };
    });
    setModal(null);
  }

  function upsertCard(card) {
    setState((current) => {
      const exists = current.cards.some((item) => item.id === card.id);
      return {
        ...current,
        cards: exists
          ? current.cards.map((item) => (item.id === card.id ? card : item))
          : [...current.cards, card],
      };
    });
    setModal(null);
    setTab('cards');
  }

  function deleteEntry(entry) {
    if (!window.confirm(`Excluir “${entry.name}” de todos os meses?`)) return;
    setState((current) => ({
      ...current,
      entries: current.entries.filter((item) => item.id !== entry.id),
      done: Object.fromEntries(
        Object.entries(current.done || {}).filter(
          ([key]) => !key.startsWith(`${entry.id}|`),
        ),
      ),
      skipped: Object.fromEntries(
        Object.entries(current.skipped || {}).filter(
          ([key]) => !key.startsWith(`${entry.id}|`),
        ),
      ),
    }));
    setModal(null);
  }

  // Apaga só a ocorrência daquele mês (ex.: uma parcela específica),
  // sem tocar nas outras parcelas/meses do mesmo lançamento.
  function deleteOccurrence(occurrence) {
    const label =
      occurrence.kind === 'purchase' && occurrence.installmentCount > 1
        ? `a parcela ${occurrence.installmentIndex}/${occurrence.installmentCount} de “${occurrence.name}”`
        : `“${occurrence.name}”`;
    if (
      !window.confirm(
        `Excluir só ${label} em ${monthLabel(occurrence.month)}? Os outros meses continuam.`,
      )
    ) {
      return;
    }
    setState((current) => {
      const done = { ...(current.done || {}) };
      delete done[occurrence.key];
      return {
        ...current,
        done,
        skipped: { ...(current.skipped || {}), [occurrence.key]: true },
      };
    });
  }

  function deleteCard(card) {
    const linked = state.entries.some(
      (entry) => entry.kind === 'purchase' && entry.cardId === card.id,
    );
    if (linked) {
      window.alert('Este cartão tem compras cadastradas. Exclua ou edite essas compras antes de excluir o cartão.');
      return;
    }
    if (!window.confirm(`Excluir o cartão “${card.name}”?`)) return;
    setState((current) => ({
      ...current,
      cards: current.cards.filter((item) => item.id !== card.id),
    }));
  }

  function toggleDone(occurrence) {
    setState((current) => {
      const done = { ...current.done };
      if (done[occurrence.key]) delete done[occurrence.key];
      else done[occurrence.key] = true;
      return { ...current, done };
    });
  }

  function adjustCarryover() {
    const value = window.prompt(
      'Saldo transportado dos meses anteriores (use sinal negativo se for pendência):',
      centsToInput(state.carryoverCents),
    );
    if (value === null) return;
    const cents = parseMoneyToCents(value);
    if (!Number.isFinite(cents)) {
      window.alert('Valor inválido.');
      return;
    }
    setState((current) => ({ ...current, carryoverCents: cents }));
  }

  function loadExamples() {
    const cardA = { id: uid(), name: 'Cartão A', limitCents: 500000, color: CARD_COLORS[0] };
    const cardB = { id: uid(), name: 'Cartão B', limitCents: 300000, color: CARD_COLORS[1] };
    const purchaseDate = `${currentMonth}-10`;
    setState({
      ...emptyState(currentMonth),
      cards: [cardA, cardB],
      entries: [
        {
          id: uid(),
          kind: 'value',
          name: 'Salário',
          direction: 'in',
          amountCents: 500000,
          day: 5,
          startMonth: currentMonth,
          recurrence: 'fixed',
        },
        {
          id: uid(),
          kind: 'value',
          name: 'Aluguel',
          direction: 'out',
          amountCents: 150000,
          day: 10,
          startMonth: currentMonth,
          recurrence: 'fixed',
        },
        {
          id: uid(),
          kind: 'purchase',
          name: 'Compra de exemplo',
          totalCents: 60000,
          purchaseDate,
          payment: 'credit_installments',
          cardId: cardA.id,
          installments: 6,
        },
      ],
    });
  }

  function clearAll() {
    if (!window.confirm('Apagar todos os cartões, valores e compras deste navegador?')) return;
    setState(emptyState(currentMonth));
    setSelectedMonth(currentMonth);
    setTab('month');
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'monthly-bills-backup.json';
    link.click();
    URL.revokeObjectURL(url);
  }

  function importData(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    file
      .text()
      .then((text) => {
        const parsed = JSON.parse(text);
        if (!parsed || !Array.isArray(parsed.cards) || !Array.isArray(parsed.entries)) {
          throw new Error('invalid');
        }
        if (!window.confirm('Substituir os dados atuais pelos dados do backup?')) return;
        setState(processRollover({ ...emptyState(currentMonth), ...parsed }, currentMonth));
      })
      .catch(() => window.alert('Não consegui importar esse arquivo.'));
  }

  function occurrenceSubtitle(occurrence) {
    if (occurrence.kind === 'value') {
      return `${recurrenceLabel(occurrence.entry)} · dia ${occurrence.day}`;
    }
    const parts = [paymentLabel(occurrence.payment)];
    if (occurrence.cardId && cardById.has(occurrence.cardId)) {
      parts.push(cardById.get(occurrence.cardId).name);
    }
    if (occurrence.installmentCount > 1) {
      parts.push(`parcela ${occurrence.installmentIndex}/${occurrence.installmentCount}`);
    }
    return parts.join(' · ');
  }

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <p className="eyebrow">Controle mensal</p>
          <h1>Monthly Bills</h1>
        </div>
        <div className="header-actions">
          <button type="button" className="button small ghost-light" onClick={exportData}>
            Exportar
          </button>
          <button
            type="button"
            className="button small ghost-light"
            onClick={() => importRef.current?.click()}
          >
            Importar
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json"
            hidden
            onChange={importData}
          />
        </div>
      </header>

      <main className="content">
        <section className="month-strip" aria-label="Meses">
          {months.map((month) => (
            <button
              key={month}
              type="button"
              className={month === selectedMonth ? 'month-chip active' : 'month-chip'}
              onClick={() => setSelectedMonth(month)}
            >
              <span>{monthShortLabel(month)}</span>
              {month === currentMonth ? <small>atual</small> : null}
            </button>
          ))}
        </section>

        {tab === 'month' ? (
          <>
            <section className="stats-card">
              <div className="stats-title">
                <div>
                  <p>Estatística do mês</p>
                  <h2>{monthLabel(selectedMonth)}</h2>
                </div>
                <div className={selectedStats.closingCents >= 0 ? 'closing positive' : 'closing negative'}>
                  <span>Saldo final</span>
                  <strong>{formatSignedMoney(selectedStats.closingCents)}</strong>
                </div>
              </div>
              <div className="stats-grid">
                <div>
                  <span>Saldo anterior</span>
                  <strong>{formatSignedMoney(selectedStats.openingCents)}</strong>
                  {selectedMonth === currentMonth ? (
                    <button type="button" className="text-button" onClick={adjustCarryover}>
                      ajustar
                    </button>
                  ) : null}
                </div>
                <div>
                  <span>Entradas</span>
                  <strong className="positive">{formatMoney(selectedStats.incomeCents)}</strong>
                </div>
                <div>
                  <span>Saídas</span>
                  <strong className="negative">{formatMoney(selectedStats.expenseCents)}</strong>
                </div>
                <div>
                  <span>Resultado</span>
                  <strong>{formatSignedMoney(selectedStats.resultCents)}</strong>
                </div>
              </div>
              <div className="progress-row">
                <span>
                  Feito {formatMoney(selectedStats.doneCents)} · Pendente{' '}
                  {formatMoney(selectedStats.pendingCents)}
                </span>
                <strong>{donePercent}%</strong>
              </div>
              <div className="progress" aria-hidden="true">
                <div style={{ width: `${donePercent}%` }} />
              </div>
              <p className="stats-note">
                Quando este mês sair da janela de 13 meses, o saldo final dele é transportado
                para o mês seguinte.
              </p>
            </section>

            <section className="actions-row">
              <button
                type="button"
                className="button primary"
                onClick={() => setModal({ type: 'value' })}
              >
                + Novo valor
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => setModal({ type: 'purchase' })}
              >
                + Nova compra
              </button>
            </section>

            {isEmpty ? (
              <section className="empty-card">
                <h2>Comece cadastrando seus valores</h2>
                <p>
                  Cadastre entradas e saídas fixas, pontuais ou por N meses. Depois cadastre seus
                  cartões e compras à vista ou parceladas.
                </p>
                <div className="empty-actions">
                  <button type="button" className="button primary" onClick={() => setModal({ type: 'value' })}>
                    Cadastrar valor
                  </button>
                  <button type="button" className="button ghost" onClick={loadExamples}>
                    Carregar exemplos
                  </button>
                </div>
              </section>
            ) : selectedStats.occurrences.length === 0 ? (
              <section className="empty-card">
                <h2>Nada em {monthLabel(selectedMonth)}</h2>
                <p>Nenhum valor ou compra cai neste mês.</p>
              </section>
            ) : (
              <section className="list-card" aria-label={`Lançamentos de ${monthLabel(selectedMonth)}`}>
                {selectedStats.occurrences.map((occurrence) => {
                  const overdue =
                    selectedMonth === currentMonth &&
                    !occurrence.done &&
                    occurrence.direction === 'out' &&
                    occurrence.day < new Date().getDate();
                  return (
                    <article
                      key={occurrence.key}
                      className={occurrence.done ? 'occurrence done' : 'occurrence'}
                    >
                      <button
                        type="button"
                        className="check-button"
                        onClick={() => toggleDone(occurrence)}
                        aria-label={
                          occurrence.done
                            ? `Desmarcar ${occurrence.name} como feito`
                            : `Marcar ${occurrence.name} como feito`
                        }
                      >
                        {occurrence.done ? '✓' : ''}
                      </button>
                      <div className="occurrence-main">
                        <div className="occurrence-name">
                          <strong>{occurrence.name}</strong>
                          {overdue ? <span className="badge overdue">vencido</span> : null}
                          {occurrence.done ? <span className="badge done-badge">feito</span> : null}
                        </div>
                        <span>{occurrenceSubtitle(occurrence)}</span>
                      </div>
                      <strong
                        className={
                          occurrence.signedCents >= 0 ? 'amount positive' : 'amount negative'
                        }
                      >
                        {formatSignedMoney(occurrence.signedCents)}
                      </strong>
                      <div className="occurrence-actions">
                        <button
                          type="button"
                          className="icon-button small"
                          aria-label={`Editar ${occurrence.name}`}
                          onClick={() =>
                            setModal({
                              type: occurrence.kind,
                              entry: occurrence.entry,
                            })
                          }
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="icon-button small"
                          aria-label={`Excluir só ${occurrence.name} deste mês`}
                          title="Excluir só deste mês"
                          onClick={() => deleteOccurrence(occurrence)}
                        >
                          ×
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
          </>
        ) : (
          <>
            <section className="stats-card cards-summary">
              <div className="stats-title">
                <div>
                  <p>Gerenciamento de cartões</p>
                  <h2>Todos os cartões</h2>
                </div>
                <button
                  type="button"
                  className="button primary"
                  onClick={() => setModal({ type: 'card' })}
                >
                  + Cartão
                </button>
              </div>
              <div className="stats-grid">
                <div>
                  <span>Limite total</span>
                  <strong>{formatMoney(cardTotals.limitCents)}</strong>
                </div>
                <div>
                  <span>Limite usado</span>
                  <strong className="negative">{formatMoney(cardTotals.usedCents)}</strong>
                </div>
                <div>
                  <span>Limite restante</span>
                  <strong className={cardTotals.remainingCents >= 0 ? 'positive' : 'negative'}>
                    {formatMoney(cardTotals.remainingCents)}
                  </strong>
                </div>
                <div>
                  <span>Faturas em {monthShortLabel(selectedMonth)}</span>
                  <strong>{formatMoney(cardTotals.invoiceCents)}</strong>
                </div>
              </div>
              <p className="stats-note">
                O limite usado soma as compras no crédito ainda não marcadas como feitas,
                incluindo parcelas futuras cadastradas.
              </p>
            </section>

            {state.cards.length === 0 ? (
              <section className="empty-card">
                <h2>Nenhum cartão cadastrado</h2>
                <p>Cadastre todos os seus cartões para acompanhar limite usado e restante.</p>
                <button type="button" className="button primary" onClick={() => setModal({ type: 'card' })}>
                  Cadastrar cartão
                </button>
              </section>
            ) : (
              <section className="cards-grid">
                {cardTotals.summaries.map((summary) => {
                  const cardPurchases = state.entries.filter(
                    (entry) =>
                      entry.kind === 'purchase' &&
                      entry.payment !== 'cash' &&
                      entry.cardId === summary.card.id,
                  );
                  const invoiceItems = cardPurchases
                    .flatMap((entry) => allPurchaseOccurrences(state, entry))
                    .filter(
                      (occurrence) =>
                        occurrence.month === selectedMonth && !occurrence.skipped,
                    )
                    .sort((a, b) => a.day - b.day || a.name.localeCompare(b.name, 'pt-BR'));
                  const percent =
                    summary.limitCents > 0
                      ? Math.min(100, Math.max(0, (summary.usedCents / summary.limitCents) * 100))
                      : 0;
                  return (
                    <article key={summary.card.id} className="credit-card">
                      <div
                        className="credit-card-top"
                        style={{ background: summary.card.color || CARD_COLORS[0] }}
                      >
                        <strong>{summary.card.name}</strong>
                        <span>Limite {formatMoney(summary.limitCents)}</span>
                      </div>
                      <div className="credit-card-body">
                        <div className="card-numbers">
                          <div>
                            <span>Usado</span>
                            <strong className="negative">{formatMoney(summary.usedCents)}</strong>
                          </div>
                          <div>
                            <span>Restante</span>
                            <strong className={summary.remainingCents >= 0 ? 'positive' : 'negative'}>
                              {formatMoney(summary.remainingCents)}
                            </strong>
                          </div>
                        </div>
                        <div className="progress card-progress" aria-hidden="true">
                          <div style={{ width: `${percent}%` }} />
                        </div>
                        <p>
                          Fatura de {monthLabel(selectedMonth)}:{' '}
                          <strong>{formatMoney(summary.invoiceCents)}</strong>
                          {summary.invoicePendingCents !== summary.invoiceCents
                            ? ` · pendente ${formatMoney(summary.invoicePendingCents)}`
                            : ''}
                        </p>

                        <div className="invoice-list">
                          <h3>Fatura de {monthLabel(selectedMonth)}</h3>
                          {invoiceItems.length === 0 ? (
                            <p className="invoice-empty">Nenhum lançamento nesta fatura.</p>
                          ) : (
                            invoiceItems.map((occurrence) => (
                              <div key={occurrence.key} className="invoice-row">
                                <div>
                                  <strong>{occurrence.name}</strong>
                                  <span>
                                    {occurrence.installmentCount > 1
                                      ? `Parcela ${occurrence.installmentIndex}/${occurrence.installmentCount} · `
                                      : ''}
                                    {occurrence.done ? 'feito' : 'pendente'}
                                  </span>
                                </div>
                                <strong>{formatMoney(occurrence.amountCents)}</strong>
                                <button
                                  type="button"
                                  className="icon-button small"
                                  aria-label={`Excluir só ${occurrence.name} desta fatura`}
                                  title="Excluir só esta parcela"
                                  onClick={() => deleteOccurrence(occurrence)}
                                >
                                  ×
                                </button>
                              </div>
                            ))
                          )}
                        </div>

                        <div className="invoice-list">
                          <h3>Compras neste cartão</h3>
                          {cardPurchases.length === 0 ? (
                            <p className="invoice-empty">Nenhuma compra neste cartão.</p>
                          ) : (
                            cardPurchases.map((entry) => {
                              const occurrences = allPurchaseOccurrences(state, entry).filter(
                                (occurrence) => !occurrence.skipped,
                              );
                              const pendingCents = occurrences
                                .filter((occurrence) => !occurrence.done)
                                .reduce((sum, occurrence) => sum + occurrence.amountCents, 0);
                              const lastMonth = occurrences.length
                                ? occurrences[occurrences.length - 1].month
                                : null;
                              return (
                                <div key={entry.id} className="card-purchase-row">
                                  <div>
                                    <strong>{entry.name}</strong>
                                    <span>
                                      {formatMoney(entry.totalCents)}
                                      {entry.payment === 'credit_installments'
                                        ? ` em ${entry.installments}x`
                                        : ' no crédito à vista'}
                                      {lastMonth ? ` · até ${monthShortLabel(lastMonth)}` : ''}
                                      {` · pendente ${formatMoney(pendingCents)}`}
                                    </span>
                                  </div>
                                  <div className="card-purchase-actions">
                                    <button
                                      type="button"
                                      className="button small ghost"
                                      onClick={() => setModal({ type: 'purchase', entry })}
                                    >
                                      Editar
                                    </button>
                                    <button
                                      type="button"
                                      className="button small ghost danger-text"
                                      onClick={() => deleteEntry(entry)}
                                    >
                                      Excluir inteira
                                    </button>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>

                        <div className="card-actions">
                          <button
                            type="button"
                            className="button small ghost"
                            onClick={() => setModal({ type: 'card', entry: summary.card })}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="button small ghost danger-text"
                            onClick={() => deleteCard(summary.card)}
                          >
                            Excluir
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
          </>
        )}

        <footer className="app-footer">
          <p>Os dados ficam salvos neste navegador. Use Exportar para guardar um backup.</p>
          {!isEmpty ? (
            <button type="button" className="text-button danger-text" onClick={clearAll}>
              Apagar todos os dados
            </button>
          ) : null}
        </footer>
      </main>

      <nav className="bottom-nav" aria-label="Navegação principal">
        <button
          type="button"
          className={tab === 'month' ? 'active' : ''}
          onClick={() => setTab('month')}
        >
          <span>▦</span>
          Mês
        </button>
        <button
          type="button"
          className={tab === 'cards' ? 'active' : ''}
          onClick={() => setTab('cards')}
        >
          <span>▭</span>
          Cartões
        </button>
      </nav>

      {modal?.type === 'value' ? (
        <Modal title={modal.entry ? 'Editar valor' : 'Novo valor'} onClose={() => setModal(null)}>
          <ValueForm
            initial={modal.entry}
            defaultMonth={selectedMonth}
            onSave={upsertEntry}
            onClose={() => setModal(null)}
            onDelete={deleteEntry}
          />
        </Modal>
      ) : null}
      {modal?.type === 'purchase' ? (
        <Modal title={modal.entry ? 'Editar compra' : 'Nova compra'} onClose={() => setModal(null)}>
          <PurchaseForm
            initial={modal.entry}
            cards={state.cards}
            onSave={upsertEntry}
            onClose={() => setModal(null)}
            onCreateCard={() => setModal({ type: 'card', returnToPurchase: true })}
            onDelete={deleteEntry}
          />
        </Modal>
      ) : null}
      {modal?.type === 'card' ? (
        <Modal title={modal.entry ? 'Editar cartão' : 'Novo cartão'} onClose={() => setModal(null)}>
          <CardForm initial={modal.entry} onSave={upsertCard} onClose={() => setModal(null)} />
        </Modal>
      ) : null}
    </div>
  );
}
