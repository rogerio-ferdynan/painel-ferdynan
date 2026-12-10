import { dailyOperations } from './tour-model.mjs';
import { money, topFive, validDailySnapshot } from './daily-model.mjs';

/**
 * Daily view — núcleo 08 (Centro de Controle), OMNI LEGACY.
 *
 * Renders into the #daily-view container that lives inside
 * modules.centro.body in web/index.html. Uses ONLY classes that already
 * exist in the panel (tour-section-head, tour-daily-group, tool-btn):
 * no new CSS, no new visual identity, no second panel.
 *
 * Data comes from two sources, both already inside the panel:
 *  - the internal decision queue (dailyOperations, same source as the
 *    overview's "Central de Decisões") for the 5 things of today;
 *  - GET /api/daily for the aggregated Asaas / Zoho Mail snapshot,
 *    produced OUTSIDE the panel by the official connectors (see
 *    scripts/sync-daily.mjs). No credentials ever reach the browser.
 * If there is no snapshot yet, the cards say so instead of showing numbers.
 */
let lastSignature = null;
let snapshot = null;
let snapshotLoaded = false;

function initDaily() {
  const render = () => {
    const host = document.getElementById('daily-view');
    if (!host) return;
    const daily = dailyOperations(state.agenda ?? [], state.inbox);
    const five = topFive(daily, snapshot);
    const signature = JSON.stringify({ five, snapshot });
    if (signature === lastSignature && host.dataset.rendered) return;
    lastSignature = signature;
    host.replaceChildren();
    host.dataset.rendered = '1';

    const head = document.createElement('div');
    head.className = 'tour-section-head';
    head.innerHTML =
      '<div><span class="tour-kicker">VISÃO DO DIA</span><h2>As 5 coisas de hoje</h2></div><span>Horário de Brasília</span>';
    host.append(head);

    const fiveSection = document.createElement('section');
    fiveSection.className = 'tour-daily-group';
    const fiveTitle = document.createElement('h3');
    fiveTitle.textContent = 'Rogério, quais são as cinco coisas que realmente merecem sua atenção hoje?';
    fiveSection.append(fiveTitle);
    const list = document.createElement('ol');
    if (!five.length) {
      const li = document.createElement('li');
      li.textContent = 'Nenhum item urgente na fila de decisões. Confira a agenda e as tarefas.';
      list.append(li);
    }
    for (const item of five) {
      const li = document.createElement('li');
      li.textContent = item.title + (item.detail ? ' · ' + item.detail : '') + ' — ' + item.source;
      list.append(li);
    }
    fiveSection.append(list);
    host.append(fiveSection);

    const grid = document.createElement('div');
    grid.id = 'tour-daily-list';
    host.append(grid);

    const card = (title, lines, updatedAt, source) => {
      const section = document.createElement('section');
      section.className = 'tour-daily-group';
      const h = document.createElement('h3');
      h.textContent = title;
      section.append(h);
      const ul = document.createElement('ul');
      for (const line of lines) {
        const li = document.createElement('li');
        li.textContent = line;
        ul.append(li);
      }
      section.append(ul);
      const p = document.createElement('p');
      p.textContent = updatedAt ? 'Atualizado em ' + updatedAt + ' · fonte: ' + source : 'Sem dados — ' + source;
      section.append(p);
      return section;
    };
    const updated = snapshot
      ? new Intl.DateTimeFormat('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          dateStyle: 'short',
          timeStyle: 'short',
        }).format(new Date(snapshot.updatedAt))
      : '';

    if (snapshot) {
      const f = snapshot.finance;
      const overdue = f.overdue.length
        ? f.overdue.map((o) => o.label + ' · ' + money(o.amountCents) + ' · vence ' + o.due)
        : ['Nenhuma cobrança vencida registrada.'];
      grid.append(
        card(
          'Financeiro — Asaas',
          [
            'Saldo: ' + money(f.balanceCents),
            'Entradas (' + f.periodDays + ' dias): ' + money(f.inCents),
            'Saídas (' + f.periodDays + ' dias): ' + money(f.outCents),
            'Resultado: ' + money(f.inCents - f.outCents),
            ...overdue,
          ],
          updated,
          'Asaas (via sincronização externa)'
        )
      );
      const m = snapshot.mail;
      grid.append(
        card(
          'E-mails — Zoho Mail',
          [
            'Caixa de entrada: ' + m.inbox,
            'Pagamentos: ' + m.payments + ' · Contratos: ' + m.contracts,
            'Shows confirmados: ' + m.shows + ' · Governo e justiça: ' + m.govJustice,
            'Lixeira: ' + m.trash,
          ],
          updated,
          'Zoho Mail (via sincronização externa)'
        )
      );
      if (snapshot.manual.instagram) {
        grid.append(
          card('Instagram & Meta', [snapshot.manual.instagram], updated, 'Anotação manual')
        );
      }
    } else {
      grid.append(
        card(
          'Financeiro — Asaas',
          ['Ainda não há instantâneo do dia.'],
          '',
          'rode scripts/sync-daily.mjs para enviar o primeiro instantâneo'
        )
      );
      grid.append(
        card(
          'E-mails — Zoho Mail',
          ['Ainda não há instantâneo do dia.'],
          '',
          'rode scripts/sync-daily.mjs para enviar o primeiro instantâneo'
        )
      );
    }
  };

  const load = async () => {
    if (snapshotLoaded) return;
    snapshotLoaded = true;
    try {
      const r = await fetch('/api/daily', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (r.ok) {
        const data = await r.json();
        if (data.snapshot && validDailySnapshot(data.snapshot)) snapshot = data.snapshot;
      }
    } catch {
      // Offline or not yet synced: the view still renders from internal data.
    }
    render();
  };

  document.addEventListener('ferdynan:data', render);
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-module="centro"]')) setTimeout(render, 0);
  });
  setInterval(() => {
    if (!document.hidden) render();
  }, 30000);
  load();
}

if (document.readyState === 'complete') initDaily();
else document.addEventListener('DOMContentLoaded', initDaily);
