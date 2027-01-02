document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('travel-enquiry-form');
  if (!form) return;

  const states = [
    'Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa','Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal',
    'Andaman and Nicobar Islands','Chandigarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Jammu and Kashmir','Ladakh','Lakshadweep','Puducherry'
  ];
  const stateSelect = document.getElementById('enquiry-state');
  const destinationStep = document.getElementById('destination-step');
  const datesStep = document.getElementById('dates-step');
  const contactStep = document.getElementById('contact-step');
  const destinationWrap = document.getElementById('destination-dropdown');
  const destinationBtn = document.getElementById('destination-btn');
  const destinationPanel = document.getElementById('destination-panel');
  const destinationLabel = document.getElementById('destination-label');
  const destinationManualWrap = document.getElementById('destination-manual-wrap');
  const destinationManual = document.getElementById('destination-manual');
  const startInput = document.getElementById('travel-start');
  const endInput = document.getElementById('travel-end');
  const duration = document.getElementById('trip-duration');
  const dateError = document.getElementById('date-error');
  const submitButton = document.getElementById('enquiry-submit');
  const status = document.getElementById('enquiry-status');
  const phone = document.getElementById('customer-phone');
  let placesByState = {};
  let selectedDestination = '';
  let destinationIsManual = false;
  let requestId = crypto.randomUUID();
  let submitting = false;
  let submitted = false;

  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata'}).format(new Date());
  startInput.min = today;
  endInput.min = today;
  states.forEach(name => stateSelect.add(new Option(name, name)));

  const getSelectedDestination = () => selectedDestination ? { name: selectedDestination } : null;
  const normalizedPhone = () => phone.value.replace(/[\s().-]/g, '');
  const validPhone = () => /^\+[1-9]\d{7,14}$/.test(normalizedPhone());
  const datesValid = () => Boolean(startInput.value && endInput.value && startInput.value >= today && endInput.value >= startInput.value);
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

  function updateProgress() {
    const bar = document.getElementById('enquiry-progress-bar');
    if (bar) {
      let done = 0;
      if (document.getElementById('enquiry-state')?.value) done++;
      if (getSelectedDestination()) done++;
      if (datesValid()) done++;
      if (document.getElementById('customer-name').value.trim().length >= 2 && validPhone()) done++;
      bar.style.width = Math.max(12, done * 25) + '%';
    }
    const dateOk = datesValid();
    const rawTravelers = travellersValue();
    const travelersOk = !rawTravelers || (Number(rawTravelers) >= 1 && Number(rawTravelers) <= 100);
    const emailInput = document.getElementById('customer-email');
    const emailOk = !emailInput.value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput.value.trim());
    const valid = Boolean(getSelectedDestination() && dateOk && document.getElementById('customer-name').value.trim().length >= 2 &&
      validPhone() && emailOk &&
      travelersOk && document.getElementById('contact-consent').checked && !form.elements.website.value && !submitting && !submitted);
    submitButton.disabled = !valid;
    if (phone.value && !validPhone()) document.getElementById('phone-error').textContent = 'Enter a valid WhatsApp number with country code, such as +91 98765 43210.';
    else document.getElementById('phone-error').textContent = '';
    if (rawTravelers && !travelersOk) document.getElementById('travellers').setCustomValidity('Enter a number from 1 to 100.');
    else document.getElementById('travellers').setCustomValidity('');
    document.getElementById('travellers-error').textContent = rawTravelers && !travelersOk ? 'Enter a traveller count from 1 to 100.' : '';
    emailInput.setCustomValidity(emailOk ? '' : 'Enter a valid email address or leave it blank.');
    document.getElementById('email-error').textContent = emailInput.value && !emailOk ? 'Enter a valid email address or leave it blank.' : '';
  }

  function clearDependentFields() {
    submitted = false;
    selectedDestination = '';
    destinationIsManual = false;
    destinationLabel.textContent = 'Select a destination';
    destinationWrap.classList.remove('is-filled', 'open');
    destinationPanel.hidden = true;
    destinationBtn.setAttribute('aria-expanded', 'false');
    destinationManual.value = '';
    destinationManualWrap.hidden = true;
    startInput.value = '';
    endInput.value = '';
    duration.textContent = '';
    dateError.textContent = '';
    endInput.min = today;
    form.querySelectorAll('#customer-name, #customer-phone, #customer-email, #travellers, #requirements').forEach(input => { input.value = ''; });
    document.getElementById('contact-consent').checked = false;
    document.getElementById('phone-error').textContent = '';
    document.getElementById('email-error').textContent = '';
    document.getElementById('travellers-error').textContent = '';
    datesStep.hidden = true;
    contactStep.hidden = true;
    status.textContent = '';
    status.className = 'enquiry-status';
    updateProgress();
  }

  function closeDestinationPanel() {
    destinationPanel.hidden = true;
    destinationWrap.classList.remove('open');
    destinationBtn.setAttribute('aria-expanded', 'false');
  }
  function chooseDestination(name, manual) {
    destinationIsManual = manual;
    selectedDestination = manual ? destinationManual.value.trim() : name;
    destinationLabel.textContent = manual ? 'Type manually' : name;
    destinationManualWrap.hidden = !manual;
    destinationWrap.classList.toggle('is-filled', Boolean(selectedDestination));
    destinationPanel.querySelectorAll('button').forEach(x => x.classList.toggle('selected', x.dataset.value === (manual ? '__manual__' : name)));
    closeDestinationPanel();
    if (manual) destinationManual.focus();
    if (selectedDestination) {
      datesStep.hidden = false;
      datesStep.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    }
    updateProgress();
  }
  function renderDestinationChoices() {
    const places = placesByState[stateSelect.value] || [];
    destinationPanel.innerHTML = '';
    const manualBtn = document.createElement('button');
    manualBtn.type = 'button';
    manualBtn.className = 'destination-option destination-manual-option';
    manualBtn.dataset.value = '__manual__';
    manualBtn.textContent = '✍️ Type manually';
    destinationPanel.append(manualBtn);
    places.forEach(name => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'destination-option';
      b.dataset.value = name;
      b.textContent = name;
      destinationPanel.append(b);
    });
  }
  destinationBtn.addEventListener('click', () => {
    const willOpen = destinationPanel.hidden;
    if (willOpen) renderDestinationChoices();
    destinationPanel.hidden = !willOpen;
    destinationWrap.classList.toggle('open', willOpen);
    destinationBtn.setAttribute('aria-expanded', String(willOpen));
  });
  destinationPanel.addEventListener('click', event => {
    const btn = event.target.closest('button[data-value]');
    if (!btn) return;
    if (btn.dataset.value === '__manual__') chooseDestination('', true);
    else chooseDestination(btn.dataset.value, false);
  });
  document.addEventListener('click', event => {
    if (!destinationWrap.contains(event.target)) closeDestinationPanel();
  });
  destinationManual.addEventListener('input', () => {
    if (!destinationIsManual) return;
    selectedDestination = destinationManual.value.trim();
    destinationWrap.classList.toggle('is-filled', Boolean(selectedDestination));
    if (selectedDestination) datesStep.hidden = false;
    updateProgress();
  });
  stateSelect.addEventListener('change', () => {
    clearDependentFields();
    destinationStep.hidden = !stateSelect.value;
    if (stateSelect.value) renderDestinationChoices();
  });

  function validateDates() {
    const start = startInput.value;
    const end = endInput.value;
    endInput.min = start || today;
    if (!start || !end) {
      dateError.textContent = '';
      duration.textContent = '';
      contactStep.hidden = true;
      updateProgress();
      return;
    }
    if (start < today || end < start) {
      dateError.textContent = end < start ? 'End date cannot be earlier than the start date.' : 'Choose today or a future date.';
      duration.textContent = '';
      contactStep.hidden = true;
      updateProgress();
      return;
    }
    const dayCount = Math.round((new Date(`${end}T00:00:00`) - new Date(`${start}T00:00:00`)) / 86400000) + 1;
    dateError.textContent = '';
    duration.textContent = `${dayCount} ${dayCount === 1 ? 'day' : 'days'} trip`;
    contactStep.hidden = false;
    updateProgress();
  }
  startInput.addEventListener('change', validateDates);
  endInput.addEventListener('change', validateDates);

  form.addEventListener('input', updateProgress);
  form.addEventListener('change', updateProgress);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    updateProgress();
    if (submitButton.disabled || !form.reportValidity()) return;
    const place = getSelectedDestination();
    if (!place) return;
    submitting = true;
    status.textContent = 'Submitting your enquiry…';
    const btnIcon = submitButton.querySelector('i');
    submitButton.setAttribute('aria-busy', 'true');
    if (submitButton.firstChild) submitButton.firstChild.textContent = 'Submitting your enquiry… ';
    if (btnIcon) btnIcon.className = 'fas fa-spinner fa-spin';
    updateProgress();
    const payload = {
      requestId,
      state: stateSelect.value,
      destinationName: place.name,
      destinationSource: destinationIsManual ? 'manual' : 'listed',
      startDate: startInput.value,
      endDate: endInput.value,
      name: document.getElementById('customer-name').value.trim(),
      phone: normalizedPhone(),
      email: document.getElementById('customer-email').value.trim(),
      travellers: travellersValue() ? Number(travellersValue()) : null,
      requirements: document.getElementById('requirements').value.trim(),
      consent: document.getElementById('contact-consent').checked,
      website: form.elements.website.value
    };
    try {
      const response = await fetch('/api/enquiries', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (result.fields?.phone) document.getElementById('phone-error').textContent = result.fields.phone;
        if (result.fields?.startDate || result.fields?.endDate) dateError.textContent = result.fields.startDate || result.fields.endDate;
        const failure = new Error(result.error || 'We could not submit your enquiry. Please try again.');
        failure.status = response.status;
        throw failure;
      }
      requestId = crypto.randomUUID();
      submitted = true;
      status.className = 'enquiry-status success';
      status.textContent = `Thank you for choosing Kailashpati Tour & Travels! Your travel enquiry has been submitted successfully. Our team will contact you to discuss your trip details and quotation. Reference: ${result.reference}.`;
      // Always offer one-tap WhatsApp confirmation with the full trip summary,
      // so the customer can confirm instantly instead of waiting for a callback.
      const summary = [
        '🙏 Hello Kailashpati Tour & Travels, I just submitted a travel enquiry.',
        `🧾 Reference: ${result.reference}`,
        `👤 Name: ${payload.name}`,
        `📍 Destination: ${place.name}, ${payload.state}`,
        `📅 Dates: ${payload.startDate} to ${payload.endDate}`,
        payload.travellers ? `👥 Travellers: ${payload.travellers}` : null,
        payload.requirements ? `📝 Requirements: ${payload.requirements}` : null,
        '✅ Please confirm my booking and share the quotation.'
      ].filter(Boolean).join('\n');
      const confirm = document.createElement('a');
      confirm.className = 'btn btn-whatsapp fallback-whatsapp whatsapp-confirm';
      confirm.href = (result.whatsappFallbackUrl || '').startsWith('https://wa.me/') ? result.whatsappFallbackUrl : `https://wa.me/919973513731?text=${encodeURIComponent(summary)}`;
      confirm.target = '_blank';
      confirm.rel = 'noopener noreferrer';
      confirm.textContent = 'Confirm on WhatsApp';
      const note = document.createElement('p');
      note.className = 'field-help';
      note.textContent = 'Tap the button to open WhatsApp with your trip details ready — just press Send there and our team will confirm your booking faster.';
      status.append(note, confirm);
      confirm.scrollIntoView({behavior:'smooth',block:'center'});
      submitButton.disabled = true;
    } catch (error) {
      status.className = 'enquiry-status error';
      const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
      status.textContent = `${timedOut ? 'Connection is slow.' : error.message} Your details are still here; you can retry.`;
      // Circuit-breaker-lite fallback: server/platform outage still converts
      // to a WhatsApp enquiry instead of a dead end (not for validation 400s).
      if (timedOut || !error.status || error.status >= 500) {
        const summary = [
          '🙏 Hello Kailashpati Tour & Travels, I want to submit a travel enquiry.',
          `👤 Name: ${payload.name}`,
          `📍 Destination: ${place.name}, ${payload.state}`,
          `📅 Dates: ${payload.startDate} to ${payload.endDate}`,
          payload.travellers ? `👥 Travellers: ${payload.travellers}` : null,
          payload.requirements ? `📝 Requirements: ${payload.requirements}` : null,
          '✅ Please confirm my booking and share the quotation.'
        ].filter(Boolean).join('\n');
        const confirm = document.createElement('a');
        confirm.className = 'btn btn-whatsapp fallback-whatsapp whatsapp-confirm';
        confirm.href = `https://wa.me/919973513731?text=${encodeURIComponent(summary)}`;
        confirm.target = '_blank';
        confirm.rel = 'noopener noreferrer';
        confirm.textContent = 'Send on WhatsApp instead';
        status.append(document.createElement('br'), confirm);
      }
    } finally {
      submitting = false;
      submitButton.removeAttribute('aria-busy');
      if (submitButton.firstChild) submitButton.firstChild.textContent = submitted ? 'Enquiry Submitted ' : 'Submit Travel Enquiry ';
      const btnIcon = submitButton.querySelector('i');
      if (btnIcon) btnIcon.className = submitted ? 'fas fa-check' : 'fas fa-arrow-right';
      updateProgress();
    }
  });

  // Travellers premium dropdown: 1-25 grid + Other box
  const travellersSelect = document.getElementById('travellers');
  const travellersOther = document.getElementById('travellers-other');
  const travellersBtn = document.getElementById('travellers-btn');
  const travellersPanel = document.getElementById('travellers-panel');
  const travellersLabel = document.getElementById('travellers-label');
  const travellersWrap = document.getElementById('travellers-dropdown');
  if (travellersBtn && travellersPanel) {
    const grid = document.createElement('div');
    grid.className = 'travellers-grid';
    for (let i = 1; i <= 25; i++) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'travellers-option'; b.textContent = i;
      b.dataset.value = i;
      grid.append(b);
    }
    const otherBtn = document.createElement('button');
    otherBtn.type = 'button'; otherBtn.className = 'travellers-other-option';
    otherBtn.textContent = 'Other (more than 25)'; otherBtn.dataset.value = 'other';
    travellersPanel.append(grid, otherBtn);
    const closePanel = () => {
      travellersPanel.hidden = true;
      travellersWrap.classList.remove('open');
      travellersBtn.setAttribute('aria-expanded', 'false');
    };
    travellersBtn.addEventListener('click', () => {
      const willOpen = travellersPanel.hidden;
      travellersPanel.hidden = !willOpen;
      travellersWrap.classList.toggle('open', willOpen);
      travellersBtn.setAttribute('aria-expanded', String(willOpen));
    });
    travellersPanel.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-value]');
      if (!btn) return;
      travellersSelect.value = btn.dataset.value;
      travellersLabel.textContent = btn.dataset.value === 'other' ? 'Other' : btn.dataset.value + (btn.dataset.value === '1' ? ' traveller' : ' travellers');
      travellersPanel.querySelectorAll('button').forEach((x) => x.classList.toggle('selected', x === btn));
      const isOther = btn.dataset.value === 'other';
      if (travellersOther) {
        travellersOther.hidden = !isOther;
        if (isOther) travellersOther.focus();
      }
      travellersSelect.dispatchEvent(new Event('change', { bubbles: true }));
      closePanel();
    });
    document.addEventListener('click', (event) => {
      if (!travellersWrap.contains(event.target)) closePanel();
    });
  }
  const travellersValue = () => {
    if (!travellersSelect || !travellersSelect.value) return '';
    if (travellersSelect.value === 'other') return travellersOther ? travellersOther.value : '';
    return travellersSelect.value;
  };

  // Fill graphic: mark filled fields with a green tick
  document.querySelectorAll('#destinations input, #destinations select, #destinations textarea').forEach((field) => {
    const mark = () => {
      const filled = field.type === 'checkbox' ? field.checked : field.value.trim() !== '';
      const wrap = field.closest('.form-field');
      if (wrap) wrap.classList.toggle('is-filled', filled);
      else field.classList.toggle('is-filled', filled);
    };
    field.addEventListener('input', mark);
    field.addEventListener('change', mark);
    mark();
  });

  fetch('/data/places.json', { signal: AbortSignal.timeout(10000) })
    .then(response => { if (!response.ok) throw new Error('Places data unavailable'); return response.json(); })
    .then(data => { placesByState = data && typeof data === 'object' ? data : {}; })
    .catch(() => { placesByState = {}; })
    .finally(() => { if (stateSelect.value) renderDestinationChoices(); });
});
