// O campo continua a ser de texto livre. Só uma escolha explícita substitui o que foi escrito.
(() => {
  'use strict';
  const selector = 'input[data-club-search]';
  const list = document.createElement('div');
  list.id = 'club-options';
  list.className = 'club-options';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Sugestões de equipas');
  let field = null, active = -1, names = [];
  const observer = new MutationObserver(() => {
    if (field && !field.isConnected) close();
  });

  function close() {
    if (!field) return;
    observer.disconnect();
    field.setAttribute('aria-expanded', 'false');
    field.removeAttribute('aria-controls');
    field.removeAttribute('aria-activedescendant');
    field = null;
    active = -1;
    list.remove();
  }

  // A lista fica fora das zonas com deslocamento, inclusive no diálogo de sorteio.
  function position() {
    if (!field) return;
    const box = field.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop || 0, left = viewport?.offsetLeft || 0;
    const bottom = top + (viewport?.height || innerHeight);
    const width = viewport?.width || document.documentElement.clientWidth;
    if (box.bottom < top || box.top > bottom || !field.isConnected) return close();
    const parent = field.closest('.draw-list, .roster-list, dialog');
    if (parent) {
      const bounds = parent.getBoundingClientRect();
      if (box.bottom <= bounds.top || box.top >= bounds.bottom) return close();
    }
    const room = bottom - box.bottom - 12, above = box.top - top - 12;
    const up = room < 190 && above > room;
    const w = Math.min(width - 16, Math.max(236, box.width));
    list.style.width = w + 'px';
    list.style.left = Math.max(left + 8, Math.min(box.left, left + width - w - 8)) + 'px';
    list.style.maxHeight = Math.max(46, Math.min(254, up ? above : room)) + 'px';
    list.style.top = (up ? box.top - 5 - list.offsetHeight : box.bottom + 5) + 'px';
  }

  function show(input, query) {
    if (field !== input) {
      close();
      field = input;
      const dialog = field.closest('dialog');
      (dialog || document.body).append(list);
      observer.observe(dialog || document.getElementById('app'), {childList:true});
      field.setAttribute('aria-controls', list.id);
      field.setAttribute('aria-expanded', 'true');
    }
    names = Tournament.suggestClubs(query);
    const custom = !names.length && query.trim() && Tournament.validTeam(query.trim());
    if (custom) names = [query.trim()];
    if (!names.length) return close();
    active = -1;
    field.removeAttribute('aria-activedescendant');
    const options = names.map((name, i) => {
      const item = document.createElement('div');
      item.id = 'club-choice-' + i;
      item.dataset.index = i;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      item.innerHTML = icon(custom ? 'edit' : 'shirt', 17);
      const label = document.createElement('span');
      label.textContent = custom ? 'Usar «' + name + '»' : name;
      item.append(label);
      return item;
    });
    list.replaceChildren(...options);
    list.scrollTop = 0;
    position();
  }

  function pick(index) {
    if (!field || !names[index]) return;
    const input = field;
    close();
    input.value = names[index];
    input.dispatchEvent(new Event('change', {bubbles:true}));
    input.blur();
  }
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => {
    const option = e.target.closest('[role="option"]');
    if (option) pick(+option.dataset.index);
  });
  document.addEventListener('focusin', ({target}) => {
    if (target.matches(selector)) show(target, '');
  });
  document.addEventListener('focusout', ({target}) => {
    if (target === field) close();
  });
  document.addEventListener('click', ({target}) => {
    if (target.matches(selector) && target !== field) show(target, '');
  });
  document.addEventListener('input', ({target}) => {
    if (target.matches(selector) && target === document.activeElement) show(target, target.value);
  });
  document.addEventListener('keydown', e => {
    if (e.isComposing || !e.target.matches(selector)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!field) show(e.target, '');
      if (!field) return;
      e.preventDefault();
      if (active >= 0) list.children[active].setAttribute('aria-selected', 'false');
      const down = e.key === 'ArrowDown';
      active = active === -1 ? (down ? 0 : names.length - 1)
        : (active + (down ? 1 : -1) + names.length) % names.length;
      const option = list.children[active];
      option.setAttribute('aria-selected', 'true');
      field.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({block:'nearest'});
    } else if (field && (e.key === 'Escape' || e.key === 'Enter')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Enter' && active >= 0) pick(active);
      else {
        close();
        if (e.key === 'Enter') e.target.blur();
      }
    }
  }, true);
  document.addEventListener('close', close, true);
  document.addEventListener('scroll', e => { if (e.target !== list) position(); }, true);
  window.addEventListener('resize', position);
  window.visualViewport?.addEventListener('resize', position);
  window.visualViewport?.addEventListener('scroll', position);
})();
