/* P-001. Decorate the public entry without replacing its React form or event handlers. */
(() => {
  const copy = {
    ru: {
      lead: 'Единая рабочая среда для управления поставками, перевозками и документами.',
      partner: 'Стать партнёром', loginTitle: 'Вход в кабинет', login: 'Войти в кабинет', loginSub: 'Войдите в свою рабочую среду',
      loginLabel: 'Логин', passLabel: 'Пароль', loginPH: 'Введите логин', passPH: 'Введите пароль',
      show: 'Показать', hide: 'Скрыть', forgot: 'Забыли пароль?', reset: 'Запросить сброс пароля',
      resetHelp: 'Укажите логин. Администратор получит запрос и передаст вам новый пароль. После трёх неверных попыток запрос создаётся автоматически.',
      faq: 'Как работать в портале · Помощь / FAQ', languages: 'Язык интерфейса',
      roles: [
        ['Поставщики', 'Заказы, готовность товаров и документы.'],
        ['Перевозчики', 'Запросы ставок и сопровождение перевозок.'],
        ['Внутренние отделы', 'Согласования, тендеры и контроль поставок.']
      ]
    },
    en: {
      lead: 'A single workspace for managing supplies, freight and documents.',
      partner: 'Become a partner', loginTitle: 'Sign in', login: 'Sign in', loginSub: 'Sign in to your workspace',
      loginLabel: 'Username', passLabel: 'Password', loginPH: 'Enter username', passPH: 'Enter password',
      show: 'Show', hide: 'Hide', forgot: 'Forgot password?', reset: 'Request a password reset',
      resetHelp: 'Enter your username. The administrator will receive your request and give you a new password. A request is created automatically after three failed attempts.',
      faq: 'Portal guide · Help / FAQ', languages: 'Interface language',
      roles: [
        ['Suppliers', 'Orders, cargo readiness and documents.'],
        ['Carriers', 'Rate requests and shipment coordination.'],
        ['Internal teams', 'Approvals, tenders and supply oversight.']
      ]
    },
    zh: {
      lead: '集中管理供应、运输与文件的统一工作空间。',
      partner: '成为合作伙伴', loginTitle: '登录工作台', login: '登录工作台', loginSub: '登录您的工作空间',
      loginLabel: '用户名', passLabel: '密码', loginPH: '请输入用户名', passPH: '请输入密码',
      show: '显示', hide: '隐藏', forgot: '忘记密码？', reset: '申请重置密码',
      resetHelp: '请输入用户名。管理员收到申请后会向您提供新密码。连续三次登录失败后会自动提交申请。',
      support: '技术支持', faq: '使用指南 · 帮助 / FAQ', languages: '界面语言',
      roles: [
        ['供应商', '订单、货物准备及文件。'],
        ['承运商', '运价询价与运输协调。'],
        ['内部部门', '审批、招标与供应跟踪。']
      ]
    }
  };

  const root = document.getElementById('root');
  const mobile = matchMedia('(max-width: 760px)');
  const locale = () => copy[document.documentElement.lang.slice(0, 2)] || copy.ru;
  function text(node, value) {
    if (node && node.textContent !== value) node.textContent = value;
  }

  function header(landing, words) {
    const bar = root.querySelector('.language-bar');
    const languages = bar.querySelector('.language-control');
    if (!bar.querySelector('.p001-brand')) {
      const brand = document.createElement('a');
      brand.className = 'p001-brand';
      brand.href = landing.querySelector('.cycle-brand').getAttribute('href');
      brand.textContent = 'Freight Quotes';
      bar.prepend(brand);
      const english = languages.querySelector('[lang="en"]');
      languages.insertBefore(english, languages.querySelector('[lang="zh-CN"]'));
    }
    if (languages.getAttribute('aria-label') !== words.languages) languages.setAttribute('aria-label', words.languages);
    const header = landing.querySelector('.cycle-header');
    const footer = landing.querySelector('.cycle-footer');
    if (header.nextElementSibling !== footer) footer.before(header);
  }

  function intro(landing, words) {
    const hero = landing.querySelector('.cycle-hero');
    const title = hero.querySelector('h1');
    text(title, 'Logistics Workspace');
    text(hero.querySelector('.cycle-lead'), words.lead);

    const links = hero.querySelector('.cycle-hero-links');
    const container = mobile.matches ? hero : hero.querySelector('.cycle-intro');
    if (links.parentElement !== container) {
      if (mobile.matches) hero.querySelector('.cycle-login').after(links);
      else container.append(links);
    }
    let partner = links.querySelector('.lw-partner-cta');
    if (!partner) {
      partner = document.createElement('a');
      partner.className = 'lw-partner-cta';
      partner.href = '#lw-partners';
      links.append(partner);
    }
    text(partner, words.partner);
    if (!landing.querySelector('#lw-partners')) {
      const section = document.createElement('section');
      section.id = 'lw-partners';
      section.className = 'lw-partners';
      section.tabIndex = -1;
      hero.after(section);
    }

    const roles = hero.querySelectorAll('.cycle-stage-strip > div');
    [roles[0], roles[1], roles[3]].forEach((role, index) => {
      const [name, description] = words.roles[index];
      text(role.querySelector('b'), name);
      let detail = role.querySelector('.p001-description');
      if (!detail) {
        detail = document.createElement('p');
        detail.className = 'p001-description';
        role.append(detail);
      }
      text(detail, description);
    });
    text(landing.querySelector('.cycle-footer span'), '© Freight Quotes');
  }

  function passwordToggle(password) {
    const label = password.closest('label');
    let toggle = label.nextElementSibling;
    if (!toggle?.classList.contains('p001-reveal')) {
      toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'p001-reveal';
      password.id = 'p001-password';
      toggle.setAttribute('aria-controls', password.id);
      label.after(toggle);
      toggle.onclick = () => {
        password.type = password.type === 'password' ? 'text' : 'password';
        text(toggle, password.type === 'password' ? locale().show : locale().hide);
      };
    }
    text(toggle, password.type === 'password' ? locale().show : locale().hide);
  }

  function loginCard(login, words) {
    const card = login.querySelector('.auth-card');
    const username = card.querySelector('input[name="login"]');
    const password = card.querySelector('input[name="password"]');
    text(card.querySelector('h2'), words.loginTitle);
    text(card.querySelector(':scope > .small'), words.loginSub);
    for (const [field, label, placeholder] of [
      [username, words.loginLabel, words.loginPH], [password, words.passLabel, words.passPH]
    ]) {
      const caption = field.closest('label').firstChild;
      if (caption.nodeValue !== label) caption.nodeValue = label;
      if (field.placeholder !== placeholder) field.placeholder = placeholder;
    }
    passwordToggle(password);
    const submit = card.querySelector('form > .btn');
    if (!submit.disabled) text(submit, words.login + ' →');

    // Expand the instructions first. Only the original reset button sends a request.
    const help = card.querySelector('.auth-reset-help');
    const reset = card.querySelector('.section .btn');
    text(help.querySelector('summary'), words.forgot);
    text(help.querySelector('p'), words.resetHelp);
    text(reset, words.reset);
    if (help.nextElementSibling !== reset) help.after(reset);
    const faq = login.querySelector('.help-login');
    text(faq.querySelector('a'), words.faq);
    const support = login.querySelector('#public-support-entry');
    if (support) {
      if (support.nextElementSibling !== faq) faq.before(support);
      if (words.support) support.setAttribute('aria-label', words.support);
      else support.removeAttribute('aria-label');
    }
  }

  function sync() {
    const landing = root.querySelector('.cycle-landing');
    const login = landing?.querySelector('.cycle-login');
    if (!login?.querySelector('[autocomplete="current-password"]')) {
      root.querySelector('.p001-brand')?.remove();
      return;
    }
    const words = locale();
    header(landing, words);
    intro(landing, words);
    loginCard(login, words);
    if (!landing.hasAttribute('data-p001')) {
      landing.dataset.lwPublic = '20261108';
      landing.dataset.p001 = '';
    }
  }

  // The two public roles share a four-position keyboard handler in the application.
  root.addEventListener('keydown', event => {
    const tab = event.target.closest('[data-p001] .cycle-role-tabs [role="tab"]');
    if (!tab) return;
    const tabs = [...tab.parentElement.querySelectorAll('[role="tab"]')];
    const index = tabs.indexOf(tab);
    const destination = {
      Home: 0, End: tabs.length - 1,
      ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length
    }[event.key];
    if (destination === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    tabs[destination].click();
    tabs[destination].focus();
  }, true);

  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      sync();
    });
  }
  mobile.addEventListener('change', schedule);
  new MutationObserver(schedule).observe(root, { childList: true, subtree: true });
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  schedule();
})();
