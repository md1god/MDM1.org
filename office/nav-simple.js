/* Simplified workspace navigation: three primary destinations; the rest stays available in one drawer. */
    (function () {
      var nav = document.querySelector('.nav-list');
      if (!nav || nav.dataset.simpleNav === '1') return;
      var defs = [
        { tab: 'integrations', icon: '🔌', label: 'الموصلات' },
        { tab: 'tools', icon: '🧰', label: 'الأدوات والمهارات' },
        { tab: 'projects', icon: '📋', label: 'المهام والمشاريع' }
      ];
      var primary = document.createElement('div');
      primary.className = 'office-primary-nav';
      primary.setAttribute('aria-label', 'الأقسام الرئيسية');
      defs.forEach(function (item) {
        var old = nav.querySelector('.nav-item[data-tab="' + item.tab + '"]');
        if (old) old.remove();
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'nav-item office-primary-nav-item';
        button.dataset.tab = item.tab;
        button.innerHTML = '<span class="nav-icon">' + item.icon + '</span><span>' + item.label + '</span>';
        primary.appendChild(button);
      });
      var advanced = document.createElement('details');
      advanced.className = 'office-advanced-nav';
      var summary = document.createElement('summary');
      summary.textContent = 'باقي أقسام المكتب';
      advanced.appendChild(summary);
      var contents = document.createElement('div');
      contents.className = 'office-advanced-nav-content';
      while (nav.firstChild) contents.appendChild(nav.firstChild);
      advanced.appendChild(contents);
      nav.appendChild(primary);
      nav.appendChild(advanced);
      nav.dataset.simpleNav = '1';
      var style = document.createElement('style');
      style.textContent = '.office-primary-nav{display:grid;gap:7px;padding:8px 0 12px;border-bottom:1px solid var(--border);margin-bottom:8px}.office-primary-nav-item{width:100%;min-height:43px;border:1px solid rgba(201,168,76,.32);background:linear-gradient(110deg,rgba(201,168,76,.13),rgba(255,255,255,.025));border-radius:10px;font-size:13px;font-weight:800}.office-primary-nav-item:hover,.office-primary-nav-item.active{border-color:var(--gold-bright);background:rgba(201,168,76,.2)}.office-advanced-nav{margin:4px 0 12px;border:1px solid var(--border);border-radius:10px;background:rgba(255,255,255,.025)}.office-advanced-nav>summary{cursor:pointer;list-style:none;padding:11px 12px;font-size:12px;font-weight:800;color:var(--muted)}.office-advanced-nav>summary::-webkit-details-marker{display:none}.office-advanced-nav>summary:after{content:"＋";float:left;color:var(--gold)}.office-advanced-nav[open]>summary:after{content:"－"}.office-advanced-nav-content{padding:0 5px 8px}.office-advanced-nav-content .nav-group-title{margin-top:8px}';
      var providerSetup = document.getElementById('officeOpenProviderSettings');
      if (providerSetup) providerSetup.addEventListener('click', function () {
        if (window.MDM1Office && typeof window.MDM1Office.openConnectionPanel === 'function') {
          window.MDM1Office.openConnectionPanel({ focus: 'api' });
        } else {
          var quick = document.getElementById('quickApiBtn');
          if (quick) quick.click();
          else window.alert('إعدادات النماذج لم تكتمل في هذه الجلسة. أعد تحميل المكتب وحاول مرة أخرى.');
        }
      });
      document.head.appendChild(style);
    })();
