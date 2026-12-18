(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const API_PATH = '/.netlify/functions/admin-performance';
  const OWNER_COUNT = 4;
  const OWNER_TARGET = 5000;
  const eventFields = ['name','date','venue','status','target','attendance','onlineTickets','doorTickets','newContacts','marketingSpend','ticketRevenue','sponsorRevenue','otherRevenue','expenses','reserve'];
  const stringFields = new Set(['name','date','venue','status']);
  const usd = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD', maximumFractionDigits:2});
  const money = value => usd.format(value);
  const number = value => value.toLocaleString('en-US');
  const fmtDate = value => value ? new Date(value + 'T12:00:00').toLocaleDateString('en-US', {month:'short',day:'numeric',year:'numeric'}) : 'date not set';
  const round = n => Math.round(n * 100) / 100;
  const calculate = event => {
    const revenue = round(event.ticketRevenue + event.sponsorRevenue + event.otherRevenue);
    const profit = round(revenue - event.expenses);
    const distributable = Math.max(0, round(profit - event.reserve));
    return { revenue, profit, owner: distributable / OWNER_COUNT, tickets:event.onlineTickets + event.doorTickets };
  };
  // Kept pure so the same calculations can be verified without a browser.
  const scenario = ({tickets,price,sponsor,other,cost,reserve}) => {
    const revenue = round(tickets * price + sponsor + other);
    const profit = round(revenue - cost);
    const owner = Math.max(0, round(profit - reserve)) / OWNER_COUNT;
    const gap = round(OWNER_COUNT * OWNER_TARGET + cost + reserve - sponsor - other);
    const needed = gap <= 0 ? 0 : price > 0 ? Math.ceil(Math.round(gap * 100) / Math.round(price * 100)) : null;
    return {revenue,profit,owner,needed};
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { calculate, scenario };
    return;
  }

  let config;
  let events = [];
  let revision = null;
  let loaded = false;
  let loading = false;
  let busy = false;
  let generation = 0;
  let editing = null;
  const text = (id, value) => { $(id).textContent = value; };

  function status(id, message, error = false) {
    text(id, message);
    $(id).classList.toggle('error', error);
  }

  function setMoney(id, value) {
    text(id, value == null ? '—' : money(value));
    $(id).classList.toggle('negative', value != null && value < 0);
  }

  function orderKey(event) {
    return (event.date || event.createdAt.slice(0, 10)) + ':' + event.createdAt;
  }

  function sortedCompleted() {
    return events.filter(event => event.status === 'completed').sort((a,b) => orderKey(a).localeCompare(orderKey(b)));
  }

  function render() {
    const completed = sortedCompleted();
    const totals = completed.reduce((total,event) => {
      const value = calculate(event);
      total.revenue += value.revenue;
      total.expenses += event.expenses;
      total.profit += value.profit;
      total.attendance += event.attendance ?? 0;
      total.recorded += event.attendance == null ? 0 : 1;
      return total;
    }, {revenue:0,expenses:0,profit:0,attendance:0,recorded:0});
    text('perf-count', loaded ? number(completed.length) : '—');
    setMoney('perf-revenue', loaded ? totals.revenue : null);
    setMoney('perf-expenses', loaded ? totals.expenses : null);
    setMoney('perf-profit', loaded ? totals.profit : null);
    text('perf-attendance', loaded ? (totals.recorded ? number(totals.attendance) : '—') : '—');

    const upcoming = events.filter(event => event.status !== 'completed').sort((a,b) =>
      (a.date || '9999').localeCompare(b.date || '9999') || a.createdAt.localeCompare(b.createdAt));
    const next = upcoming[0];
    text('next-event-name', next ? next.name : 'No upcoming event');
    text('next-event-status', next ? (next.status === 'live' ? 'on sale' : 'planning') : '—');
    text('next-event-date', next ? [fmtDate(next.date),next.venue].filter(Boolean).join(' · ') : 'Add an event to track its advance sales.');
    text('next-event-sales', next ? number(next.onlineTickets) + ' / ' + number(next.target) : '—');
    $('next-event-progress').max = next?.target || 100;
    $('next-event-progress').value = next?.onlineTickets || 0;
    text('next-event-detail', next ? number(Math.max(0, next.target - next.onlineTickets)) + ' advance tickets to target' : '');
    $('next-event-edit').hidden = !next;
    $('next-event-edit').onclick = next ? () => openEditor(next) : null;

    const latest = completed.at(-1);
    const value = latest ? calculate(latest) : null;
    setMoney('target-owner', value?.owner ?? null);
    text('target-percent', value ? Math.round(value.owner / OWNER_TARGET * 100) + '%' : '—');
    $('owner-progress').value = value?.owner || 0;
    text('target-detail', value ? latest.name + ' · ' + money(Math.max(0, OWNER_TARGET - value.owner)) + ' to goal. Before personal taxes.' : 'Add your first completed event to establish the baseline.');

    text('event-count', events.length + (events.length === 1 ? ' event' : ' events'));
    $('event-empty').hidden = events.length > 0;
    text('event-empty', loaded ? 'No saved events. Add your first completed event or plan the next one.' : 'Event records have not loaded.');
    $('event-table-wrap').hidden = !events.length;
    const table = $('event-history');
    table.replaceChildren();
    const ordered = [...events].sort((a,b) => orderKey(b).localeCompare(orderKey(a)));
    const cell = (row, value, className) => {
      const td = document.createElement('td');
      if (className) td.className = className;
      td.textContent = value;
      row.append(td);
      return td;
    };
    ordered.forEach(event => {
      const calc = calculate(event);
      const row = document.createElement('tr');
      const name = cell(row,'');
      const nameText = document.createElement('strong');
      nameText.textContent = event.name;
      const detail = document.createElement('small');
      detail.textContent = [fmtDate(event.date),event.venue].filter(Boolean).join(' · ');
      name.append(nameText,detail);
      const badge = document.createElement('span');
      badge.className = 'status-pill ' + event.status;
      badge.textContent = event.status === 'live' ? 'on sale' : event.status;
      cell(row,'').append(badge);
      const tickets = cell(row,number(calc.tickets) + ' / ' + number(event.target));
      const split = document.createElement('small');
      split.textContent = number(event.onlineTickets) + ' advance · ' + number(event.doorTickets) + ' door';
      tickets.append(split);
      cell(row,event.attendance === null ? '—' : number(event.attendance));
      cell(row,number(event.newContacts));
      cell(row,calc.tickets ? money(event.marketingSpend / calc.tickets) : '—');
      cell(row,money(calc.revenue));
      cell(row,money(event.expenses));
      cell(row,money(calc.profit),calc.profit < 0 ? 'negative' : '');
      cell(row,event.status === 'completed' ? money(calc.owner) : '—');
      const action = cell(row,'');
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'tiny-button';
      edit.textContent = 'edit';
      edit.setAttribute('aria-label','Edit ' + event.name);
      edit.addEventListener('click',() => openEditor(event));
      action.append(edit);
      table.append(row);
    });

    const records = completed.filter(event => event.attendance != null).slice(-8);
    $('event-trend').hidden = !records.length;
    const trend = $('trend-rows');
    trend.replaceChildren();
    const max = Math.max(1,...records.map(event => event.attendance));
    records.forEach(event => {
      const row = document.createElement('div');
      row.className = 'trend-row';
      const label = document.createElement('span');
      label.textContent = event.name;
      const bar = document.createElement('progress');
      bar.max = max;
      bar.value = event.attendance;
      bar.setAttribute('aria-label',event.name + ' attendance');
      const count = document.createElement('strong');
      count.textContent = number(event.attendance);
      row.append(label,bar,count);
      trend.append(row);
    });
    $('event-new').disabled = !loaded || busy;
  }

  function populateForm(event = null) {
    const form = $('event-form');
    form.reset();
    editing = event?.id || null;
    if (event) eventFields.forEach(key => { form.elements[key].value = event[key] ?? ''; });
    text('event-form-heading',event ? 'Edit event' : 'New event');
    text('event-editor-mode',event ? 'editing' : 'new');
    $('event-delete').hidden = !event;
    status('event-form-status','');
  }

  function openEditor(event = null) {
    if (busy || loading || !loaded) return;
    if (!$('event-editor').hidden && !window.confirm('Discard unsaved event changes?')) return;
    populateForm(event);
    $('event-editor').hidden = false;
    $('event-form-heading').focus({preventScroll:true});
    $('event-editor').scrollIntoView({block:'start'});
  }

  function closeEditor() {
    populateForm();
    $('event-editor').hidden = true;
  }

  function formToRecord() {
    const fields = $('event-form').elements;
    const result = {};
    for (const key of eventFields) {
      if (stringFields.has(key)) result[key] = fields[key].value.trim();
      else result[key] = key === 'attendance' && fields[key].value === '' ? null : fields[key].valueAsNumber;
    }
    return result;
  }

  function setBusy(value) {
    busy = value;
    $('event-save').disabled = value;
    $('event-delete').disabled = value;
    $('event-cancel').disabled = value;
    $('event-new').disabled = value || !loaded;
    $('performance-refresh').disabled = value || loading;
  }

  async function load(force = false) {
    if (loading || busy || (!force && loaded)) return;
    loading = true;
    const requestGeneration = generation;
    $('performance-refresh').disabled = true;
    status('performance-status','Loading event records…');
    try {
      const data = await config.api(API_PATH);
      if (requestGeneration !== generation) return;
      if (!Array.isArray(data.events)) throw new Error('Unexpected event data.');
      events = data.events;
      revision = data.revision;
      loaded = true;
      closeEditor();
      render();
      status('performance-status','Event records updated.');
    } catch (error) {
      if (requestGeneration !== generation) return;
      if (error.status === 401) config.onUnauthorized();
      else status('performance-status',error.message,true);
    } finally {
      if (requestGeneration === generation) {
        loading = false;
        $('performance-refresh').disabled = busy;
      }
    }
  }

  async function mutate(action) {
    if (!loaded || busy || loading) return;
    const requestGeneration = generation;
    const body = {action, revision, id:editing};
    if (action === 'save') body.event = formToRecord();
    setBusy(true);
    status('event-form-status',action === 'save' ? 'Saving event…' : 'Deleting event…');
    try {
      const data = await config.api(API_PATH,{method:'POST',body:JSON.stringify(body)});
      if (requestGeneration !== generation) return;
      events = data.events;
      revision = data.revision;
      closeEditor();
      render();
      status('performance-status',action === 'save' ? 'Event saved.' : 'Event deleted.');
    } catch (error) {
      if (requestGeneration !== generation) return;
      if (error.status === 401) config.onUnauthorized();
      else status('event-form-status',error.message,true);
    } finally {
      if (requestGeneration === generation) setBusy(false);
    }
  }

  function renderAudience(data) {
    const available = data?.sources || {};
    const summary = data?.summary || {};
    text('audience-signups', data && available.signups ? number(summary.signedUp ?? 0) : '—');
    text('audience-paid', data && available.payments ? number(summary.paid ?? 0) : '—');
    text('audience-sms', data && available.signups ? number(summary.smsOptIn ?? 0) : '—');
    text('audience-updated',data?.generatedAt ? new Date(data.generatedAt).toLocaleString() : 'not loaded');
    text('audience-warning',data?.warnings?.length ? 'Some sources have warnings. Review the guest ledger before relying on these totals.' : '');
  }

  function runScenario() {
    const form = $('scenario-form');
    if (!form.checkValidity()) {
      ['scenario-revenue','scenario-profit','scenario-owner','scenario-needed'].forEach(id => text(id,'—'));
      return;
    }
    const values = Object.fromEntries([...form.elements].map(field => [field.name,field.valueAsNumber]));
    const result = scenario(values);
    setMoney('scenario-revenue',result.revenue);
    setMoney('scenario-profit',result.profit);
    setMoney('scenario-owner',result.owner);
    text('scenario-needed',result.needed === null ? 'No finite count' : number(result.needed));
  }

  window.ThrillPerformance = {
    init(options) {
      config = options;
      $('performance-refresh').addEventListener('click',async () => {
        if (!$('event-editor').hidden && !window.confirm('Refresh event records and discard unsaved changes?')) return;
        await Promise.all([load(true),config.refreshAudience()]);
      });
      $('event-new').addEventListener('click',() => openEditor());
      $('event-form').addEventListener('submit',event => { event.preventDefault(); mutate('save'); });
      $('event-cancel').addEventListener('click',closeEditor);
      $('event-delete').addEventListener('click',() => {
        if (editing && window.confirm('Permanently delete this event record?')) mutate('delete');
      });
      $('scenario-form').addEventListener('input',runScenario);
      $('scenario-form').addEventListener('submit',event => event.preventDefault());
      runScenario();
      render();
    },
    open() { load(); },
    renderAudience,
    reset() {
      generation += 1;
      events = [];
      revision = null;
      loaded = loading = false;
      setBusy(false);
      closeEditor();
      renderAudience(null);
      status('performance-status','');
      $('scenario-form').reset();
      runScenario();
      render();
    },
  };
})();
