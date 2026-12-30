(function () {
  'use strict';

  var PLANS_ENDPOINT = '/api/cloud/plans/public';
  var rupiahFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

  function formatRupiah(amount) {
    return 'Rp ' + rupiahFormatter.format(Math.round(amount));
  }

  function isPublicPlan(value) {
    if (typeof value !== 'object' || value === null) return false;

    return (
      typeof value.id === 'string' &&
      typeof value.name === 'string' &&
      typeof value.max_rooms === 'number' &&
      Number.isFinite(value.max_rooms) &&
      typeof value.price_monthly === 'number' &&
      Number.isFinite(value.price_monthly) &&
      Array.isArray(value.features) &&
      value.features.every(function (feature) {
        return typeof feature === 'string';
      })
    );
  }

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(id) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#' + id);
    svg.appendChild(use);
    return svg;
  }

  function contactLink(label) {
    var link = element('a', null, label);
    link.href = '/#kontak';
    return link;
  }

  function renderLoading(container) {
    container.replaceChildren();
    var box = element('div', 'vd-plans-state');
    box.setAttribute('role', 'status');
    box.appendChild(element('p', null, 'Memuat paket langganan...'));
    container.appendChild(box);
  }

  function renderEmpty(container) {
    container.replaceChildren();
    var box = element('div', 'vd-plans-state');
    box.setAttribute('role', 'status');
    box.appendChild(element('p', null, 'Belum ada paket langganan yang tersedia saat ini.'));
    box.appendChild(contactLink('Hubungi kami di landing'));
    container.appendChild(box);
  }

  function renderError(container) {
    container.replaceChildren();
    var box = element('div', 'vd-plans-state vd-plans-state--error');
    box.setAttribute('role', 'alert');
    box.appendChild(element('p', null, 'Daftar paket belum dapat dimuat.'));
    var retry = element('button', null, 'Coba lagi');
    retry.type = 'button';
    retry.addEventListener('click', function () {
      loadPlans(container);
    });
    box.appendChild(retry);
    box.appendChild(contactLink('Hubungi kami di landing'));
    container.appendChild(box);
  }

  function renderPlans(container, plans) {
    container.replaceChildren();
    var grid = element('div', 'vd-plans-grid');

    plans.forEach(function (plan, index) {
      var card = element('article', 'vd-plan');
      var titleId = 'demo-plan-' + index + '-title';
      card.setAttribute('aria-labelledby', titleId);

      var title = element('h3', null, plan.name);
      title.id = titleId;
      card.appendChild(title);

      var price = element('p', 'vd-plan__price');
      price.appendChild(element('span', 'vd-plan__amount', formatRupiah(plan.price_monthly)));
      price.appendChild(element('span', 'vd-plan__period', 'per bulan'));
      card.appendChild(price);

      card.appendChild(element('p', 'vd-plan__rooms', 'Maksimal ' + plan.max_rooms + ' ruangan'));

      if (plan.features.length > 0) {
        var list = element('ul', 'vd-plan__features');
        list.setAttribute('role', 'list');
        plan.features.forEach(function (feature) {
          var item = element('li');
          item.appendChild(icon('i-check'));
          item.appendChild(element('span', null, feature));
          list.appendChild(item);
        });
        card.appendChild(list);
      }

      var footer = element('footer', 'vd-plan__cta');
      var cta = element('a', null, 'Pesan di landing');
      cta.href = '/#kontak';
      footer.appendChild(cta);
      card.appendChild(footer);

      grid.appendChild(card);
    });

    container.appendChild(grid);
  }

  function loadPlans(container) {
    renderLoading(container);

    fetch(PLANS_ENDPOINT, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
      .then(function (response) {
        if (!response.ok) {
          throw new Error('Public plans request failed with ' + response.status);
        }
        return response.json();
      })
      .then(function (payload) {
        if (!Array.isArray(payload) || !payload.every(isPublicPlan)) {
          throw new Error('Public plans response has an unexpected shape');
        }
        if (payload.length === 0) {
          renderEmpty(container);
          return;
        }
        renderPlans(container, payload);
      })
      .catch(function () {
        renderError(container);
      });
  }

  var container = document.getElementById('paket-daftar');
  if (container) {
    loadPlans(container);
  }
})();
