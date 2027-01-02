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
  const destinationGrid = document.getElementById('destination-grid');
  const destinationEmpty = document.getElementById('destination-empty');
  const destinationSearch = document.getElementById('destination-search');
  const startInput = document.getElementById('travel-start');
  const endInput = document.getElementById('travel-end');
  const duration = document.getElementById('trip-duration');
  const dateError = document.getElementById('date-error');
  const submitButton = document.getElementById('enquiry-submit');
  const status = document.getElementById('enquiry-status');
  const phone = document.getElementById('customer-phone');
  let destinations = [];
  let destinationsLoaded = false;
  let destinationsFailed = false;
  let requestId = crypto.randomUUID();
  let submitting = false;
  let submitted = false;

  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata'}).format(new Date());
  startInput.min = today;
  endInput.min = today;
  states.forEach(name => stateSelect.add(new Option(name, name)));

  const getSelectedDestination = () => destinations.find(place => place.id === form.elements.destinationId?.value);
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
    form.querySelectorAll('input[name="destinationId"]').forEach(input => { input.checked = false; });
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
    destinationSearch.value = '';
    datesStep.hidden = true;
    contactStep.hidden = true;
    status.textContent = '';
    status.className = 'enquiry-status';
    updateProgress();
  }

  function renderDestinationChoices() {
    const state = stateSelect.value;
    if (!destinationsLoaded) {
      destinationEmpty.hidden = true;
      destinationGrid.hidden = false;
      destinationGrid.setAttribute('aria-busy', 'true');
      destinationGrid.innerHTML = '<span class="destination-skeleton" aria-hidden="true"></span>'.repeat(2);
      return;
    }
    destinationGrid.removeAttribute('aria-busy');
    if (destinationsFailed) {
      destinationGrid.hidden = true;
      destinationEmpty.hidden = false;
      destinationEmpty.innerHTML = 'Destinations could not be loaded. Please call <a href="tel:+919135839746">9135839746</a> and our team can discuss your trip.';
      return;
    }
    const selectedId = form.elements.destinationId?.value;
    const query = destinationSearch.value.trim().toLocaleLowerCase();
    const matches = destinations.filter(place => place.state === state &&
      [place.name, ...(place.aliases || []), ...(place.categories || []), ...(place.tags || []), place.description].filter(Boolean).join(' ').toLocaleLowerCase().includes(query));
    destinationGrid.innerHTML = matches.map(place => {
      const image = place.image_url
        ? `<img src="${escapeHTML(place.image_url)}" alt="${escapeHTML(place.image_alt || `Scenery at ${place.name}`)}" width="128" height="142" loading="lazy" decoding="async">`
        : '<span class="destination-placeholder" aria-hidden="true"><i class="fas fa-map-marked-alt"></i></span>';
      const category = (place.categories || []).slice(0, 2).map(value => `<span class="destination-category">${escapeHTML(value.replace(/[-_]/g, ' '))}</span>`).join('');
      return `<label class="destination-choice"><input type="radio" name="destinationId" value="${escapeHTML(place.id)}" required><span class="destination-choice-card">${image}<span class="destination-choice-copy"><strong>${escapeHTML(place.name)}</strong><span class="destination-choice-location">${escapeHTML([place.city, place.district, place.state].filter(Boolean).join(', '))}</span><span class="destination-choice-description">${escapeHTML(place.description)}</span><span class="destination-categories">${category}</span></span></span></label>`;
    }).join('');
    if (selectedId) {
      const restore = destinationGrid.querySelector(`input[name="destinationId"][value="${CSS.escape(selectedId)}"]`);
      if (restore) restore.checked = true;
    }
    destinationEmpty.hidden = matches.length > 0;
    destinationGrid.hidden = matches.length === 0;
    if (!matches.length) destinationEmpty.innerHTML = destinations.some(place => place.state === state)
      ? 'No matching destination. Try another name or alias.'
      : `We don’t have a verified destination for ${state} yet. Please call <a href="tel:+919135839746">9135839746</a> and our team can discuss your trip.`;
  }

  stateSelect.addEventListener('change', () => {
    clearDependentFields();
    destinationGrid.innerHTML = '';
    destinationStep.hidden = !stateSelect.value;
    if (stateSelect.value) renderDestinationChoices();
  });
  let searchTimer;
  destinationSearch.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderDestinationChoices, 150);
  });
  destinationGrid.addEventListener('change', event => {
    if (event.target.name !== 'destinationId') return;
    startInput.value = '';
    endInput.value = '';
    duration.textContent = '';
    dateError.textContent = '';
    datesStep.hidden = false;
    contactStep.hidden = true;
    datesStep.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    updateProgress();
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
      destinationId: place.id,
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
    otherBtn.textContent = 'Other (25 se zyada)'; otherBtn.dataset.value = 'other';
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

  fetch('/data/destinations.published.json', { signal: AbortSignal.timeout(10000) })
    .then(response => { if (!response.ok) throw new Error('Destination data unavailable'); return response.json(); })
    .then(data => { destinations = Array.isArray(data) ? data.filter(place => place.verification_status === 'verified') : []; })
    .catch(() => { destinations = []; destinationsFailed = true; })
    .finally(() => { destinationsLoaded = true; if (stateSelect.value) renderDestinationChoices(); });
});
