// Baidyanath Dham taxi page: nearby places + destination picker + WhatsApp enquiry.
// Moved out of baidyanath-dham-taxi.html so CSP can forbid inline scripts.
(() => {
  const nearbyList = document.getElementById('nearby-all-places');
  const nearbyButton = document.getElementById('nearby-expand');
  const picker = document.getElementById('destination-picker');
  const pickerButton = document.getElementById('destination-toggle');
  const optionsPanel = document.getElementById('destination-options');
  const optionsGroups = document.getElementById('destination-options-groups');
  const searchInput = document.getElementById('destination-search');
  const emptySearch = document.getElementById('destination-empty');
  const selectedTags = document.getElementById('selected-destination-tags');
  const selectedCount = document.getElementById('destination-toggle-count');
  const selectedSummary = document.getElementById('destination-toggle-summary');
  const destinationError = document.getElementById('destination-error');
  const tripForm = document.getElementById('trip-enquiry-form');
  const mobileInput = document.getElementById('customer-mobile');
  const nameInput = document.getElementById('customer-name');
  const pickupInput = document.getElementById('pickup-location');
  const tripStatus = document.getElementById('trip-status');
  const selectedDestinations = new Set();
  const destinations = Array.from(document.querySelectorAll('[data-nearby-place]')).map((item, index) => ({
    name: item.dataset.nearbyPlace,
    region: item.closest('[data-place-region]').dataset.placeRegion,
    id: `trip-destination-${index}`
  }));

  nearbyButton.addEventListener('click', () => {
    const expanded = nearbyButton.getAttribute('aria-expanded') === 'true';
    nearbyButton.setAttribute('aria-expanded', String(!expanded));
    nearbyList.hidden = expanded;
    nearbyButton.innerHTML = expanded
      ? 'View All Nearby Places <i class="fas fa-chevron-down" aria-hidden="true"></i>'
      : 'Show Fewer Nearby Places <i class="fas fa-chevron-up" aria-hidden="true"></i>';
  });

  const regions = new Map();
  destinations.forEach((destination) => {
    if (!regions.has(destination.region)) {
      const region = document.createElement('section');
      region.className = 'destination-region';
      const heading = document.createElement('h4');
      heading.textContent = destination.region;
      region.append(heading);
      regions.set(destination.region, region);
      optionsGroups.append(region);
    }
    const label = document.createElement('label');
    label.className = 'destination-choice';
    label.dataset.destinationName = destination.name.toLocaleLowerCase();
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'destinations';
    checkbox.value = destination.name;
    checkbox.id = destination.id;
    const name = document.createElement('span');
    name.textContent = destination.name;
    label.append(checkbox, name);
    regions.get(destination.region).append(label);
  });

  const closePicker = ({ returnFocus = false } = {}) => {
    optionsPanel.hidden = true;
    pickerButton.setAttribute('aria-expanded', 'false');
    if (returnFocus) pickerButton.focus();
  };
  const openPicker = () => {
    optionsPanel.hidden = false;
    pickerButton.setAttribute('aria-expanded', 'true');
    window.requestAnimationFrame(() => searchInput.focus());
  };
  const renderSelected = () => {
    selectedTags.replaceChildren();
    selectedDestinations.forEach((destination) => {
      const tag = document.createElement('span');
      tag.className = 'selected-tag';
      const text = document.createElement('span');
      text.textContent = destination;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `Remove ${destination}`);
      remove.addEventListener('click', () => {
        selectedDestinations.delete(destination);
        const checkbox = Array.from(optionsGroups.querySelectorAll('input[type="checkbox"]')).find((item) => item.value === destination);
        if (checkbox) checkbox.checked = false;
        renderSelected();
      });
      tag.append(text, remove);
      selectedTags.append(tag);
    });
    const count = selectedDestinations.size;
    selectedCount.textContent = `${count} selected`;
    selectedSummary.textContent = count ? `${count} destination${count === 1 ? '' : 's'} selected` : 'Choose one or more destinations';
    if (count) destinationError.textContent = '';
  };

  pickerButton.addEventListener('click', () => {
    if (optionsPanel.hidden) openPicker();
    else closePicker();
  });
  optionsGroups.addEventListener('change', (event) => {
    const checkbox = event.target.closest('input[type="checkbox"]');
    if (!checkbox) return;
    if (checkbox.checked) selectedDestinations.add(checkbox.value);
    else selectedDestinations.delete(checkbox.value);
    renderSelected();
  });
  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
    const query = searchInput.value.trim().toLocaleLowerCase();
    let matches = 0;
    optionsGroups.querySelectorAll('.destination-choice').forEach((label) => {
      const visible = label.dataset.destinationName.includes(query);
      label.hidden = !visible;
      if (visible) matches += 1;
    });
    optionsGroups.querySelectorAll('.destination-region').forEach((region) => {
      region.hidden = !Array.from(region.querySelectorAll('.destination-choice')).some((label) => !label.hidden);
    });
    emptySearch.hidden = matches > 0;
    }, 150);
  });
  document.getElementById('select-all-destinations').addEventListener('click', () => {
    destinations.forEach((destination) => selectedDestinations.add(destination.name));
    optionsGroups.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => { checkbox.checked = true; });
    renderSelected();
  });
  document.getElementById('clear-all-destinations').addEventListener('click', () => {
    selectedDestinations.clear();
    optionsGroups.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => { checkbox.checked = false; });
    renderSelected();
  });
  document.addEventListener('click', (event) => {
    if (!picker.contains(event.target) && !optionsPanel.hidden) closePicker();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !optionsPanel.hidden) {
      closePicker({ returnFocus: true });
    }
  });

  const today = new Date();
  const localToday = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
  const travelDateInput = document.getElementById('travel-date');
  travelDateInput.min = localToday;
  const validIndianMobile = (value) => /^[6-9]\d{9}$/.test(value.trim());
  const validateMobile = () => {
    mobileInput.setCustomValidity(validIndianMobile(mobileInput.value) ? '' : 'Enter a valid 10-digit Indian mobile number after +91.');
  };
  const validateTextField = (input, label, minimumLength = 1) => {
    const value = input.value.trim();
    input.setCustomValidity(!value ? `Enter your ${label}.` : value.length < minimumLength ? `${label} must contain at least ${minimumLength} characters.` : '');
  };
  mobileInput.addEventListener('input', validateMobile);
  mobileInput.addEventListener('blur', validateMobile);
  nameInput.addEventListener('input', () => validateTextField(nameInput, 'name', 2));
  nameInput.addEventListener('blur', () => validateTextField(nameInput, 'name', 2));
  pickupInput.addEventListener('input', () => validateTextField(pickupInput, 'pickup location'));
  pickupInput.addEventListener('blur', () => validateTextField(pickupInput, 'pickup location'));

  tripForm.addEventListener('submit', (event) => {
    event.preventDefault();
    tripStatus.textContent = '';
    if (!selectedDestinations.size) {
      destinationError.textContent = 'Select at least one destination to continue.';
      openPicker();
      return;
    }
    validateMobile();
    validateTextField(nameInput, 'name', 2);
    validateTextField(pickupInput, 'pickup location');
    if (!tripForm.checkValidity()) {
      tripForm.reportValidity();
      return;
    }
    const formData = new FormData(tripForm);
    const dateValue = formData.get('travelDate');
    const readableDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${dateValue}T00:00:00Z`));
    const requirements = String(formData.get('additionalRequirements') || '').trim();
    const message = [
      'Namaste Kailashpati Tour & Travels,',
      '',
      'I would like to enquire about a taxi for my trip.',
      '',
      `Customer name: ${String(formData.get('customerName')).trim()}`,
      `Mobile number: +91${String(formData.get('customerMobile')).trim()}`,
      `Travel date: ${readableDate}`,
      `Pickup location: ${String(formData.get('pickupLocation')).trim()}`,
      `Preferred car: ${formData.get('preferredCar')}`,
      'Destinations:',
      ...Array.from(selectedDestinations, (destination) => `- ${destination}`),
      `Additional requirements: ${requirements || 'None'}`,
      '',
      'Please share availability and the estimated fare.',
      'This is a booking enquiry only, not a confirmed reservation.'
    ].join('\n');
    const whatsappUrl = `https://wa.me/919973513731?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    tripStatus.textContent = 'WhatsApp opened with your enquiry. Review the details there and press Send to contact us.';
  });
})();
