/**
 * Mobile Field Collection & Farmer Intake App (LankaPOS Collection App)
 *
 * Dedicated phone-sized interface connected live to the main POS database (Firebase Firestore + Offline Queue).
 * Features:
 *  - Credit Customers: search, view balance, collect payments (reduce credit), add manual credit, view mini-ledger & today's collection summary.
 *  - Farmer Intake: select/add farmer, add item + weight (kg) with OPTIONAL price ("Price Pending / මිල පසුව දමන්න"), auto-update stock safely without zeroing costPrice.
 *  - Pending Price Queue: list all unpriced farmer slips and set/update prices later with live total calculation & exact delta balance sync.
 */

const CollectionApp = {
  activeTab: 'credit',          // 'credit' | 'farmer'
  creditSearch: '',
  farmerSubTab: 'intake',       // 'intake' | 'pending' | 'list'
  farmerListSearch: '',

  // In-progress farmer intake batch on mobile
  intakeItems: [],
  selectedFarmer: null,
  selectedProduct: null,
  cachedFarmers: [],
  cachedProducts: [],

  // Active customer for collect / add-credit modals
  activeCustomerId: null,
  activeCustomerBal: 0,
  activeCustomerDailySummary: null,

  _isInitialized: false,

  async init() {
    this._isInitialized = true;
    this.updateHeader();
    this.switchTab(this.activeTab || 'credit');
    await Promise.allSettled([
      this.loadCaches(),
      this.renderCreditTab(),
      this.renderFarmerBadges()
    ]);
  },

  async loadCaches() {
    try {
      if (typeof db !== 'undefined' && db.farmers) {
        if (typeof db.farmers.ensureReady === 'function') {
          try { await db.farmers.ensureReady(); } catch (e) {}
        }
        this.cachedFarmers = await db.farmers.toArray();
      } else {
        this.cachedFarmers = [];
      }
    } catch (e) {
      this.cachedFarmers = [];
    }
    try {
      if (typeof db !== 'undefined' && db.products) {
        if (typeof db.products.ensureReady === 'function') {
          try { await db.products.ensureReady(); } catch (e) {}
        }
        this.cachedProducts = await db.products.toArray();
      } else {
        this.cachedProducts = [];
      }
    } catch (e) {
      this.cachedProducts = [];
    }
    this.populateFarmerSelect();
    this.populateVegSelect();
  },

  populateFarmerSelect() {
    const sel = document.getElementById('colFarmerSelect');
    if (!sel) return;
    const list = (this.cachedFarmers || []).slice().sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    const curVal = this.selectedFarmer ? String(this.selectedFarmer.id) : sel.value;
    sel.innerHTML = `<option value="">-- ගොවියා තෝරන්න (${list.length} Farmers) --</option>` +
      list.map(f => {
        const bal = Number(f.outstandingBalance || 0);
        const balTxt = bal > 0 ? ` • හිඟ: ${this.fmt(bal)}` : '';
        return `<option value="${this.esc(f.id)}">${f.farmerCode ? '[' + this.esc(f.farmerCode) + '] ' : ''}${this.esc(f.name)}${f.phone ? ' (' + this.esc(f.phone) + ')' : ''}${balTxt}</option>`;
      }).join('');
    if (curVal && list.some(f => String(f.id) === String(curVal))) sel.value = curVal;
  },

  onFarmerSelectDropdown(val) {
    if (!val) {
      this.clearSelectedFarmer();
      return;
    }
    this.selectFarmer(val);
  },

  populateVegSelect() {
    const sel = document.getElementById('colVegSelect');
    if (!sel) return;
    const list = (this.cachedProducts || []).slice().sort((a, b) => (a.nameSi || a.name || '').localeCompare(b.nameSi || b.name || ''));
    sel.innerHTML = `<option value="">-- අයිතමය තෝරන්න (${list.length} Items) --</option>` +
      list.map(p => {
        const label = p.nameSi && p.nameSi !== p.name ? `${p.nameSi} (${p.name})` : (p.name || p.nameSi || '');
        const stk = Number(p.currentStock || 0).toFixed(1);
        return `<option value="${this.esc(p.id)}">${this.esc(label)} • Stock: ${stk} ${this.esc(p.unit || 'kg')}</option>`;
      }).join('');
  },

  onVegSelectDropdown(val) {
    if (!val) return;
    this.selectProduct(val);
  },

  toggleNewFarmerBox() {
    const box = document.getElementById('colNewFarmerBox');
    if (!box) return;
    box.classList.toggle('hidden');
    if (!box.classList.contains('hidden')) {
      this.clearSelectedFarmer();
      document.getElementById('colNewFarmerName')?.focus();
    }
  },

  async saveQuickNewFarmer() {
    const name = (document.getElementById('colNewFarmerName')?.value || '').trim();
    const phone = (document.getElementById('colNewFarmerPhone')?.value || '').trim();
    const address = (document.getElementById('colNewFarmerAddress')?.value || '').trim();
    if (!name) {
      this.showToast('ගොවියාගේ නම ඇතුළත් කරන්න', 'error');
      document.getElementById('colNewFarmerName')?.focus();
      return;
    }
    const code = window.FarmerManager && typeof FarmerManager.generateFarmerCode === 'function'
      ? FarmerManager.generateFarmerCode()
      : `G-${String((this.cachedFarmers.length || 0) + 1).padStart(2, '0')}`;
    const newId = await db.farmers.add({
      farmerCode: code,
      name,
      phone,
      address,
      openingBalance: 0,
      outstandingBalance: 0,
      totalSupplied: 0,
      totalPaid: 0,
      createdAt: new Date().toISOString()
    });
    const newObj = { id: newId, farmerCode: code, name, phone, address, outstandingBalance: 0, totalSupplied: 0, totalPaid: 0 };
    await this.loadCaches();
    this.selectedFarmer = newObj;
    this._renderSelectedFarmerBadge();
    const box = document.getElementById('colNewFarmerBox');
    if (box) box.classList.add('hidden');
    ['colNewFarmerName', 'colNewFarmerPhone', 'colNewFarmerAddress'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    if (window.SoundManager) { try { SoundManager.playSuccessChime(); } catch (e) {} }
    this.showToast(`✅ නව ගොවියා "${name}" [${code}] එක් කරන ලදී!`);
    if (window.FarmerManager) FarmerManager.renderAll().catch(() => {});
  },

  updateHeader() {
    const user = window.AuthManager ? AuthManager.currentUser : null;
    const userEl = document.getElementById('colHeaderUser');
    const backBtn = document.getElementById('colBackToPosBtn');
    const role = user ? user.role : '';

    if (userEl) {
      userEl.textContent = user ? (user.fullName || user.username || 'Collection') : 'Collection';
    }

    // Show "Back to POS" button only for non-collector roles (Admin / Manager / Cashier)
    if (backBtn) {
      if (role && role !== 'collector') {
        backBtn.classList.remove('hidden');
        backBtn.style.display = 'inline-flex';
      } else {
        backBtn.classList.add('hidden');
        backBtn.style.display = 'none';
      }
    }

    // Online/offline + pending queue status indicator
    const dot = document.getElementById('colSyncDot');
    const syncText = document.getElementById('colSyncText');
    const isOnline = navigator.onLine;
    const pendingOps = (typeof window.OfflineQueueManager !== 'undefined' && OfflineQueueManager.pendingCount) || 0;
    if (dot) {
      dot.className = !isOnline
        ? 'w-2 h-2 rounded-full bg-rose-400'
        : pendingOps > 0
        ? 'w-2 h-2 rounded-full bg-amber-400 animate-pulse'
        : 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
    }
    if (syncText) {
      syncText.textContent = !isOnline ? 'Offline' : (pendingOps > 0 ? `Syncing (${pendingOps})` : 'Live Sync');
    }
  },

  async forceSyncNow() {
    this.showToast('🔄 Live data refresh කරමින්...', 'warning');
    try {
      if (typeof window.db !== 'undefined' && typeof db.reconnect === 'function') {
        db.reconnect();
      }
      await new Promise(r => setTimeout(r, 900));
      await this.refreshActiveView();
      const pendingOps = (typeof window.OfflineQueueManager !== 'undefined' && OfflineQueueManager.pendingCount) || 0;
      this.showToast(
        pendingOps > 0 ? `⚠️ Pending sync: ${pendingOps}` : '✅ Live data updated!',
        pendingOps > 0 ? 'warning' : 'success'
      );
    } catch (e) {
      this.showToast('Sync error. Check internet connection.', 'error');
    }
  },

  switchTab(tab) {
    this.activeTab = tab === 'farmer' ? 'farmer' : 'credit';

    const creditView = document.getElementById('colView_credit');
    const farmerView = document.getElementById('colView_farmer');
    const btnCredit = document.getElementById('colNav_credit');
    const btnFarmer = document.getElementById('colNav_farmer');

    if (this.activeTab === 'credit') {
      if (creditView) creditView.classList.remove('hidden');
      if (farmerView) farmerView.classList.add('hidden');
      if (btnCredit) {
        btnCredit.className = 'flex-1 py-2 flex flex-col items-center justify-center gap-0.5 text-emerald-400 font-black transition cursor-pointer';
      }
      if (btnFarmer) {
        btnFarmer.className = 'flex-1 py-2 flex flex-col items-center justify-center gap-0.5 text-slate-400 hover:text-slate-200 font-semibold transition cursor-pointer';
      }
      this.renderCreditTab();
    } else {
      if (creditView) creditView.classList.add('hidden');
      if (farmerView) farmerView.classList.remove('hidden');
      if (btnFarmer) {
        btnFarmer.className = 'flex-1 py-2 flex flex-col items-center justify-center gap-0.5 text-amber-400 font-black transition cursor-pointer';
      }
      if (btnCredit) {
        btnCredit.className = 'flex-1 py-2 flex flex-col items-center justify-center gap-0.5 text-slate-400 hover:text-slate-200 font-semibold transition cursor-pointer';
      }
      this.loadCaches().then(() => {
        this.switchFarmerSubTab(this.farmerSubTab || 'intake');
      });
    }
  },

  async refreshActiveView() {
    this.updateHeader();
    try {
      await this.renderFarmerBadges();
      if (this.activeTab === 'credit') {
        await this.renderCreditTab();
      } else {
        await this.loadCaches();
        if (this.farmerSubTab === 'pending') await this.renderPendingIntakes();
        else if (this.farmerSubTab === 'list') await this.renderFarmersList();
      }
    } catch (e) {
      console.warn('[CollectionApp] Refresh notice:', e);
    }
  },

  // Helper: get local YYYY-MM-DD
  todayStr() {
    if (typeof window.getLocalDateStr === 'function') return getLocalDateStr(new Date());
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },

  // Escape HTML safely
  esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  // Format currency safely
  fmt(val) {
    if (typeof window.formatLKR === 'function') return formatLKR(Number(val || 0));
    return `Rs. ${Number(val || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  },

  // Toast notification (non-blocking for mobile)
  showToast(msg, type = 'success') {
    let el = document.getElementById('colToast');
    if (!el) return;
    const bg = type === 'error'
      ? 'bg-rose-600 text-white'
      : type === 'warning'
      ? 'bg-amber-500 text-slate-950'
      : 'bg-emerald-600 text-white';
    el.className = `fixed top-16 left-1/2 -translate-x-1/2 z-[120] px-4 py-2.5 rounded-2xl shadow-2xl text-xs font-extrabold flex items-center gap-2 max-w-[92vw] text-center transition-all ${bg}`;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 3200);
  },

  // Back to main POS/Dashboard (for Admin / Manager / Cashier)
  backToMainApp() {
    if (window.App && typeof App.closeCollectionApp === 'function') {
      App.closeCollectionApp();
      // On mobile phone, land directly on POS Cashier terminal so billing is 1 tap away!
      if (window.innerWidth < 768 && typeof App.switchTab === 'function') {
        setTimeout(() => App.switchTab('pos'), 30);
      }
    }
  },

  // =========================================================================
  // CREDIT CUSTOMERS TAB (Shows ALL Customer Directory customers cleanly)
  // =========================================================================
  onCreditSearchInput(val) {
    this.creditSearch = (val || '').trim();
    this.renderCreditTab();
  },

  async renderCreditTab() {
    const listEl = document.getElementById('colCreditList');
    if (!listEl) return;

    let customers = [];
    let payments = [];

    try {
      if (typeof db !== 'undefined' && db.customers) {
        if (typeof db.customers.ensureReady === 'function') {
          try { await db.customers.ensureReady(); } catch (e) {}
        }
        customers = await db.customers.toArray();
      }
    } catch (e) {}
    try { if (typeof db !== 'undefined' && db.creditPayments) payments = await db.creditPayments.toArray(); } catch (e) {}

    const today = this.todayStr();
    const toLocalDate = (d) => {
      if (!d) return '';
      if (typeof window.getLocalDateStr === 'function') return getLocalDateStr(d);
      return String(d).slice(0, 10);
    };

    const totalDue = customers.reduce((s, c) => s + (Number(c.creditBalance) || 0), 0);
    const todayPayments = payments.filter(p => toLocalDate(p.date) === today);
    const todayCollected = todayPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0);

    const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
    setTxt('colStatTotalDue', this.fmt(totalDue));
    setTxt('colStatDebtorsCount', `මුළු පාරිභෝගිකයින්: ${customers.length}`);
    setTxt('colStatTodayCollected', this.fmt(todayCollected));

    if (window.DashboardManager && typeof DashboardManager.updateCollectionAppBadges === 'function') {
      DashboardManager.updateCollectionAppBadges().catch(() => {});
    }

    // Show ALL customers from Customer Directory (db.customers), filtered only by search query
    let filtered = customers.slice();
    if (this.creditSearch) {
      const q = this.creditSearch.toLowerCase();
      const digits = q.replace(/[^0-9]/g, '');
      filtered = filtered.filter(c => {
        const name = (c.name || '').toLowerCase();
        const phone = (c.phone || '').toLowerCase();
        const cleanP = (c.phone || '').replace(/[^0-9]/g, '');
        const email = (c.email || '').toLowerCase();
        const addr = (c.address || '').toLowerCase();
        return name.includes(q) ||
          phone.includes(q) ||
          (digits && cleanP.includes(digits)) ||
          email.includes(q) ||
          addr.includes(q);
      });
    }

    // Sort: credit customers first (highest balance), then alphabetically so every customer is easy to find
    filtered.sort((a, b) => (Number(b.creditBalance) || 0) - (Number(a.creditBalance) || 0) || (a.name || '').localeCompare(b.name || ''));

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="p-8 bg-slate-900 border border-slate-800 rounded-2xl text-center space-y-1.5">
          <div class="text-3xl">👥</div>
          <div class="text-sm font-bold text-slate-300">පාරිභෝගිකයින් හමු නොවීය</div>
          <div class="text-[11px] text-slate-500">Customer Directory එකේ ගැලපෙන පාරිභෝගිකයින් නැත.</div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered.map(c => {
      const bal = Number(c.creditBalance || 0);
      const phoneDigits = String(c.phone || '').replace(/[^0-9+]/g, '');

      return `
        <div class="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl shadow-sm space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="font-extrabold text-[15px] text-slate-100 leading-tight truncate">${this.esc(c.name)}</div>
              <div class="flex items-center gap-2 mt-1 text-[11px] text-slate-400 font-mono">
                ${c.phone ? `
                  <a href="tel:${this.esc(phoneDigits)}" class="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-bold">
                    <span>📞</span> <span>${this.esc(c.phone)}</span>
                  </a>
                ` : `<span class="text-slate-500 font-sans">දුරකථන නැත</span>`}
              </div>
            </div>
            <div class="text-right shrink-0">
              <div class="text-[9px] uppercase tracking-wider font-bold ${bal > 0 ? 'text-rose-400' : 'text-emerald-400'}">ණය ශේෂය</div>
              <div class="text-lg font-black font-mono leading-tight ${bal > 0 ? 'text-rose-400' : 'text-emerald-400'}">${this.fmt(bal)}</div>
            </div>
          </div>

          <div class="grid grid-cols-12 gap-1.5">
            <button type="button" onclick="CollectionApp.openCollectModal('${this.esc(c.id)}')"
                    class="col-span-4 py-2.5 px-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-[0.98] text-white rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 shadow-md shadow-emerald-600/25 cursor-pointer whitespace-nowrap">
              <span>💰</span> <span>අයවීම</span>
            </button>
            <button type="button" onclick="CollectionApp.openAddCreditModal('${this.esc(c.id)}')"
                    class="col-span-4 py-2.5 px-1.5 bg-amber-950/90 hover:bg-amber-900 active:scale-[0.98] border border-amber-700/80 text-amber-300 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap">
              <span>➕</span> <span>ණය</span>
            </button>
            <button type="button" onclick="CollectionApp.openCustomerSms('${this.esc(c.id)}')"
                    class="col-span-2 py-2.5 bg-indigo-700 hover:bg-indigo-600 active:scale-[0.98] text-white rounded-xl text-sm font-bold flex items-center justify-center cursor-pointer shadow-sm" title="SMS / WhatsApp යවන්න">
              📲
            </button>
            <button type="button" onclick="CollectionApp.openCustomerHistory('${this.esc(c.id)}')"
                    class="col-span-2 py-2.5 bg-slate-800 hover:bg-slate-700 active:scale-[0.98] text-slate-200 rounded-xl text-sm font-bold flex items-center justify-center cursor-pointer" title="ඉතිහාසය">
              📋
            </button>
          </div>
        </div>
      `;
    }).join('');
  },

  async findCustomer(id) {
    let c = await db.customers.get(id);
    if (!c && !isNaN(Number(id))) c = await db.customers.get(Number(id));
    if (!c) {
      const all = await db.customers.toArray();
      c = all.find(x => String(x.id) === String(id));
    }
    return c;
  },

  // --- Collect Credit Payment (Mobile Bottom Sheet) ---
  async openCollectModal(custId) {
    const cust = await this.findCustomer(custId);
    if (!cust) return;

    this.activeCustomerId = cust.id;
    this.activeCustomerBal = Number(cust.creditBalance || 0);

    document.getElementById('colCollectCustName').textContent = cust.name;
    document.getElementById('colCollectCustPhone').textContent = cust.phone || 'දුරකථන නැත';
    document.getElementById('colCollectCurrentBal').textContent = this.fmt(this.activeCustomerBal);

    const amtInput = document.getElementById('colCollectAmount');
    if (amtInput) {
      amtInput.value = this.activeCustomerBal > 0 ? this.activeCustomerBal : '';
    }
    const methodEl = document.getElementById('colCollectMethod');
    if (methodEl) methodEl.value = 'cash';
    const noteEl = document.getElementById('colCollectNotes');
    if (noteEl) noteEl.value = '';

    this.updateCollectPreview();
    document.getElementById('colCollectModal').classList.remove('hidden');
    setTimeout(() => { if (amtInput) { amtInput.focus(); amtInput.select(); } }, 80);
  },

  setQuickCollectAmount(val) {
    const amtInput = document.getElementById('colCollectAmount');
    if (!amtInput) return;
    amtInput.value = val === 'full' ? this.activeCustomerBal : val;
    this.updateCollectPreview();
  },

  updateCollectPreview() {
    const amt = parseFloat(document.getElementById('colCollectAmount')?.value) || 0;
    const rem = Math.max(0, Math.round((this.activeCustomerBal - amt) * 100) / 100);
    const el = document.getElementById('colCollectNewBalPreview');
    if (el) {
      el.textContent = this.fmt(rem);
      el.className = rem > 0 ? 'font-mono font-black text-rose-400 text-base' : 'font-mono font-black text-emerald-400 text-base';
    }
  },

  async submitCollectPayment(event) {
    if (event) event.preventDefault();
    const cust = await this.findCustomer(this.activeCustomerId);
    if (!cust) return;

    const amount = parseFloat(document.getElementById('colCollectAmount')?.value) || 0;
    if (amount <= 0) {
      this.showToast('කරුණාකර වලංගු මුදලක් ඇතුළත් කරන්න', 'error');
      return;
    }

    const prevBalance = Number(cust.creditBalance || 0);
    const remainingBalance = Math.max(0, Math.round((prevBalance - amount) * 100) / 100);
    const method = document.getElementById('colCollectMethod')?.value || 'cash';
    const notes = (document.getElementById('colCollectNotes')?.value || '').trim();
    const cashier = (window.AuthManager && AuthManager.currentUser) ? AuthManager.currentUser : { id: 'col', fullName: 'Collection Officer', username: 'collection' };
    const receiptNo = typeof window.generateCreditReceiptNo === 'function'
      ? await generateCreditReceiptNo()
      : ('CRE-' + Date.now().toString().slice(-6));
    const dateStr = new Date().toISOString();

    const paymentRecord = {
      receiptNo,
      customerId: cust.id,
      customerName: cust.name,
      customerPhone: cust.phone || '',
      date: dateStr,
      amount: Math.round(amount * 100) / 100,
      paymentMethod: method,
      prevBalance,
      remainingBalance,
      cashierId: cashier.id || 'col',
      cashierName: cashier.fullName || cashier.username || 'Collection',
      source: 'mobile_collection',
      notes: notes || 'මාර්ගයේදී ණය එකතු කිරීම (Mobile Collection)'
    };

    if (db.creditPayments) await db.creditPayments.add(paymentRecord);
    await db.customers.update(cust.id, { creditBalance: remainingBalance });

    document.getElementById('colCollectModal').classList.add('hidden');
    if (window.SoundManager) { try { SoundManager.playSuccessChime(); } catch (e) {} }
    this.showToast(`✅ ${this.fmt(amount)} අයකර ගත්තා! ඉතිරි: ${this.fmt(remainingBalance)}`);

    await this.renderCreditTab();
    if (window.CustomerManager) {
      CustomerManager.renderCustomerTable().catch(() => {});
      CustomerManager.renderCreditTab().catch(() => {});
    }

    // Offer 1-tap Payment Receipt SMS / WhatsApp right after saving collection
    if (window.SMSManager && typeof SMSManager.openCreditPaymentSmsModal === 'function') {
      const sendSms = confirm(
        `✅ ${cust.name} ගෙන් ${this.fmt(amount)} ලැබුණි!\n` +
        `පෙර ණය: ${this.fmt(prevBalance)}\n` +
        `නව ශේෂය: ${this.fmt(remainingBalance)}\n` +
        `රිසිට්පත: ${receiptNo}\n\n` +
        `පාරිභෝගිකයාට SMS / WhatsApp රිසිට්පත යැවීමට අවශ්‍යද?`
      );
      if (sendSms) {
        try {
          if (typeof SMSManager.currentReceiptContext !== 'undefined') {
            SMSManager.currentReceiptContext = { type: 'credit_payment', record: paymentRecord };
          }
          await SMSManager.openCreditPaymentSmsModal(paymentRecord);
        } catch (e) {}
      }
    }
  },

  // --- Add Manual Credit (Mobile Bottom Sheet) ---
  async openAddCreditModal(custId) {
    const cust = await this.findCustomer(custId);
    if (!cust) return;

    this.activeCustomerId = cust.id;
    this.activeCustomerBal = Number(cust.creditBalance || 0);

    document.getElementById('colAddCreditCustName').textContent = cust.name;
    document.getElementById('colAddCreditCustPhone').textContent = cust.phone || 'දුරකථන නැත';
    document.getElementById('colAddCreditCurrentBal').textContent = this.fmt(this.activeCustomerBal);

    const amtInput = document.getElementById('colAddCreditAmount');
    if (amtInput) amtInput.value = '';
    const dateInput = document.getElementById('colAddCreditDate');
    if (dateInput) dateInput.value = this.todayStr();
    const noteInput = document.getElementById('colAddCreditNotes');
    if (noteInput) noteInput.value = '';

    this.updateAddCreditPreview();
    document.getElementById('colAddCreditModal').classList.remove('hidden');
    setTimeout(() => { if (amtInput) amtInput.focus(); }, 80);
  },

  updateAddCreditPreview() {
    const amt = parseFloat(document.getElementById('colAddCreditAmount')?.value) || 0;
    const next = Math.round((this.activeCustomerBal + amt) * 100) / 100;
    const el = document.getElementById('colAddCreditNewBalPreview');
    if (el) el.textContent = this.fmt(next);
  },

  async submitAddCredit(event) {
    if (event) event.preventDefault();
    const cust = await this.findCustomer(this.activeCustomerId);
    if (!cust) return;

    const amount = parseFloat(document.getElementById('colAddCreditAmount')?.value) || 0;
    if (amount <= 0) {
      this.showToast('කරුණාකර වලංගු ණය මුදලක් ඇතුළත් කරන්න', 'error');
      return;
    }

    const date = document.getElementById('colAddCreditDate')?.value || this.todayStr();
    const notes = (document.getElementById('colAddCreditNotes')?.value || '').trim() || 'මාර්ගයේදී දැමූ ණය (Mobile Credit)';
    const refNo = 'CR-' + Date.now().toString().slice(-6);
    const user = (window.AuthManager && AuthManager.currentUser) ? AuthManager.currentUser.username : 'collection';

    const creditRecord = {
      customerId: cust.id,
      customerName: cust.name,
      amount: Math.round(amount * 100) / 100,
      date,
      time: new Date().toTimeString().slice(0, 5),
      refNo,
      notes,
      recordedBy: user,
      type: 'manual_credit',
      source: 'mobile_collection',
      timestamp: new Date().toISOString()
    };

    if (db.manualCredits) await db.manualCredits.add(creditRecord);

    const prevBal = Number(cust.creditBalance || 0);
    const newBal = Math.round((prevBal + amount) * 100) / 100;
    await db.customers.update(cust.id, {
      creditBalance: newBal,
      totalSpent: Math.round(((Number(cust.totalSpent) || 0) + amount) * 100) / 100
    });

    document.getElementById('colAddCreditModal').classList.add('hidden');
    if (window.SoundManager) { try { SoundManager.playSuccessChime(); } catch (e) {} }
    this.showToast(`✅ ${this.fmt(amount)} ණය එකතු කළා! නව ශේෂය: ${this.fmt(newBal)}`);

    await this.renderCreditTab();
    if (window.CustomerManager) {
      CustomerManager.renderCustomerTable().catch(() => {});
      CustomerManager.renderCreditTab().catch(() => {});
    }

    // Offer 1-tap Direct Credit SMS / WhatsApp right after adding credit
    if (window.SMSManager && typeof SMSManager.openDirectCreditSmsModal === 'function') {
      const sendSms = confirm(
        `✅ ${cust.name} ගිණුමට ${this.fmt(amount)} ණය එකතු කළා!\n` +
        `පෙර ණය: ${this.fmt(prevBal)}\n` +
        `නව ශේෂය: ${this.fmt(newBal)}\n\n` +
        `පාරිභෝගිකයාට SMS / WhatsApp පණිවිඩයක් යැවීමට අවශ්‍යද?`
      );
      if (sendSms) {
        try {
          await SMSManager.openDirectCreditSmsModal({
            customerId: cust.id,
            customerName: cust.name,
            phone: cust.phone || '',
            prevBalance: prevBal,
            addedAmount: amount,
            newBalance: newBal,
            date,
            refNo,
            notes
          });
        } catch (e) {}
      }
    }
  },

  // --- Quick Add New Customer from Mobile ---
  openNewCustomerModal() {
    document.getElementById('colNewCustomerForm')?.reset();
    document.getElementById('colNewCustomerModal').classList.remove('hidden');
    setTimeout(() => document.getElementById('colNewCustName')?.focus(), 80);
  },

  async saveNewCustomer(event) {
    if (event) event.preventDefault();
    const name = (document.getElementById('colNewCustName')?.value || '').trim();
    const phone = (document.getElementById('colNewCustPhone')?.value || '').trim();
    const address = (document.getElementById('colNewCustAddress')?.value || '').trim();
    const openingBalance = parseFloat(document.getElementById('colNewCustOpening')?.value) || 0;

    if (!name) {
      this.showToast('පාරිභෝගික නම ඇතුළත් කරන්න', 'error');
      return;
    }

    if (phone) {
      const all = await db.customers.toArray();
      if (all.some(c => c.phone && c.phone.trim() === phone)) {
        this.showToast('මෙම දුරකථන අංකය දැනටමත් පවතී!', 'error');
        return;
      }
    }

    await db.customers.add({
      name,
      phone,
      address,
      openingBalance,
      creditBalance: openingBalance,
      totalSpent: 0,
      createdAt: new Date().toISOString()
    });

    document.getElementById('colNewCustomerModal').classList.add('hidden');
    if (window.SoundManager) { try { SoundManager.playSuccessChime(); } catch (e) {} }
    this.showToast(`✅ ${name} එක් කරන ලදී!`);
    await this.renderCreditTab();
    if (window.CustomerManager) {
      CustomerManager.renderCustomerTable().catch(() => {});
      CustomerManager.renderCreditTab().catch(() => {});
    }
  },

  // --- Full Customer Receipts & Payments History Ledger (ලැබීම් / ගෙවීම් සම්පූර්ණ ඉතිහාසය) ---
  async openCustomerHistory(custId) {
    const cust = await this.findCustomer(custId);
    if (!cust) return;

    this._histCustomerId = cust.id;
    document.getElementById('colHistCustName').textContent = cust.name;
    document.getElementById('colHistCustDue').textContent = this.fmt(cust.creditBalance || 0);
    const totalDebitEl = document.getElementById('colHistTotalDebit');
    const totalCreditEl = document.getElementById('colHistTotalCredit');
    const body = document.getElementById('colHistList');
    if (totalDebitEl) totalDebitEl.textContent = '...';
    if (totalCreditEl) totalCreditEl.textContent = '...';
    body.innerHTML = `<div class="text-center py-6 text-slate-400 text-xs">Loading ledger...</div>`;
    document.getElementById('colCustomerHistoryModal').classList.remove('hidden');

    const entries = [];
    if (Number(cust.openingBalance || 0) > 0) {
      entries.push({
        date: cust.createdAt ? cust.createdAt.slice(0, 10) : 'Opening',
        sortTs: 0,
        label: 'ආරම්භක ණය (Opening Balance)',
        ref: 'START',
        debit: Number(cust.openingBalance),
        credit: 0
      });
    }

    try {
      const sales = await db.sales.toArray();
      sales.filter(s => String(s.customerId) === String(cust.id) || (cust.phone && s.customerPhone && s.customerPhone === cust.phone)).forEach(s => {
        const m = (s.paymentMethod || 'cash').toLowerCase();
        const creditPart = m === 'credit' ? Number(s.grandTotal || 0) : (m === 'split' ? Number(s.creditAmount || 0) : 0);
        if (creditPart > 0) {
          entries.push({
            date: s.timestamp ? s.timestamp.slice(0, 10) : (s.date || ''),
            sortTs: new Date(s.timestamp || s.date || 0).getTime(),
            label: `ණය බිල (${m.toUpperCase()}) • ${(s.items || []).length} items`,
            ref: s.invoiceNo || '',
            debit: creditPart,
            credit: 0
          });
        }
      });
    } catch (e) {}

    try {
      if (db.manualCredits) {
        const mc = await db.manualCredits.toArray();
        mc.filter(m => String(m.customerId) === String(cust.id)).forEach(m => {
          entries.push({
            date: m.date || '',
            sortTs: new Date(m.timestamp || m.date || 0).getTime(),
            label: m.notes || 'දෛනික ණය (Credit)',
            ref: m.refNo || 'CR',
            debit: Number(m.amount || 0),
            credit: 0
          });
        });
      }
    } catch (e) {}

    try {
      if (db.creditPayments) {
        const cp = await db.creditPayments.toArray();
        cp.filter(p => String(p.customerId) === String(cust.id)).forEach(p => {
          entries.push({
            date: p.date ? p.date.slice(0, 10) : '',
            sortTs: new Date(p.date || 0).getTime(),
            label: `ගෙවීම / ලැබීම (${String(p.paymentMethod || 'cash').toUpperCase()})${p.notes ? ' • ' + p.notes : ''}`,
            ref: p.receiptNo || 'REC',
            debit: 0,
            credit: Number(p.amount || 0)
          });
        });
      }
    } catch (e) {}

    // Sort chronologically first to compute exact running balance
    entries.sort((a, b) => a.sortTs - b.sortTs);
    let running = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    entries.forEach(e => {
      totalDebit += e.debit;
      totalCredit += e.credit;
      running = Math.round((running + e.debit - e.credit) * 100) / 100;
      e.balanceAfter = running;
    });

    if (totalDebitEl) totalDebitEl.textContent = this.fmt(totalDebit);
    if (totalCreditEl) totalCreditEl.textContent = this.fmt(totalCredit);
    document.getElementById('colHistCustDue').textContent = this.fmt(Math.max(0, running));

    if (entries.length === 0) {
      body.innerHTML = `<div class="text-center py-6 text-slate-500 text-xs">ගනුදෙනු ඉතිහාසයක් නැත (No records yet).</div>`;
      return;
    }

    // Show newest first so collector immediately sees latest transactions
    body.innerHTML = entries.slice().reverse().map(e => `
      <div class="p-3 bg-slate-950 border ${e.credit > 0 ? 'border-emerald-900/60' : 'border-slate-800'} rounded-xl flex items-start justify-between gap-2">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-1.5 py-0.5 rounded text-[9px] font-black ${e.credit > 0 ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-amber-950 text-amber-300 border border-amber-800'}">${e.credit > 0 ? 'ගෙවීම' : 'ණය'}</span>
            <span class="text-xs font-bold text-slate-200">${this.esc(e.label)}</span>
          </div>
          <div class="text-[10px] text-slate-500 font-mono mt-0.5">${this.esc(e.date)} • ${this.esc(e.ref)}</div>
        </div>
        <div class="text-right font-mono shrink-0">
          <div class="font-black text-sm ${e.credit > 0 ? 'text-emerald-400' : 'text-amber-400'}">
            ${e.credit > 0 ? '-' + this.fmt(e.credit) : '+' + this.fmt(e.debit)}
          </div>
          <div class="text-[10px] text-slate-400">ශේෂය: ${this.fmt(e.balanceAfter)}</div>
        </div>
      </div>
    `).join('');
  },

  async openCustomerSms(custId) {
    const cust = await this.findCustomer(custId);
    if (!cust) return;
    if (window.SMSManager && typeof SMSManager.openCustomerBalanceSmsModal === 'function') {
      await SMSManager.openCustomerBalanceSmsModal(cust.id);
    } else {
      this.showToast('SMS module not ready', 'error');
    }
  },

  async openFarmerSms(farmerId) {
    let farmer = await db.farmers.get(farmerId);
    if (!farmer && !isNaN(Number(farmerId))) farmer = await db.farmers.get(Number(farmerId));
    if (!farmer) {
      const all = await db.farmers.toArray();
      farmer = all.find(f => String(f.id) === String(farmerId));
    }
    if (!farmer) return;
    if (!window.SMSManager || typeof SMSManager._openModal !== 'function') {
      this.showToast('SMS module not ready', 'error');
      return;
    }
    const cfg = await SMSManager.getConfig();
    const bal = Number(farmer.outstandingBalance || 0);
    const biz = SMSManager.cleanText(cfg.businessName);
    const today = this.todayStr();
    SMSManager._openModal({
      title: `Farmer SMS (${farmer.farmerCode || ''})`,
      customerId: null,
      customerName: farmer.name || 'Farmer',
      phone: farmer.phone || '',
      lang: cfg.lang || 'si',
      buildMessage: (lang) => lang === 'si'
        ? `[${biz}]\nදිනය: ${today}\nගොවියා: ${farmer.name}\nගෙවීමට ඇති මුළු මුදල: ${this.fmt(bal)}\n${cfg.storePhone ? 'Tel: ' + cfg.storePhone : 'ස්තූතියි!'}`
        : `[${biz}]\nDate: ${today}\nFarmer: ${farmer.name}\nPending Balance: ${this.fmt(bal)}\n${cfg.storePhone ? 'Tel: ' + cfg.storePhone : 'Thank you!'}`
    });
  },

  sendSmsFromHistoryModal() {
    if (!this._histCustomerId) return;
    if (window.SMSManager && typeof SMSManager.openCustomerBalanceSmsModal === 'function') {
      SMSManager.openCustomerBalanceSmsModal(this._histCustomerId);
    }
  },

  // =========================================================================
  // FARMER TAB (Mobile Intake + Pending Prices + Farmer List)
  // =========================================================================
  switchFarmerSubTab(sub) {
    this.farmerSubTab = sub;
    ['intake', 'pending', 'list'].forEach(t => {
      const btn = document.getElementById(`colFarmerSubTab_${t}`);
      const view = document.getElementById(`colFarmerView_${t}`);
      if (btn) {
        if (t === sub) {
          btn.className = 'flex-1 py-2 px-2 rounded-xl text-[11px] font-black transition bg-amber-600 text-white shadow-md cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap';
        } else {
          btn.className = 'flex-1 py-2 px-2 rounded-xl text-[11px] font-bold transition text-slate-400 hover:text-white cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap';
        }
      }
      if (view) {
        if (t === sub) view.classList.remove('hidden');
        else view.classList.add('hidden');
      }
    });

    if (sub === 'pending') this.renderPendingIntakes();
    else if (sub === 'list') this.renderFarmersList();
    else this.renderIntakeItems();
    this.renderFarmerBadges();
  },

  async renderFarmerBadges() {
    let pendingCount = 0;
    try {
      const intakes = await db.farmerIntakes.toArray();
      pendingCount = intakes.filter(i => this.isIntakePricePending(i)).length;
    } catch (e) {}

    ['colFarmerPendingBadge', 'colNavFarmerBadge'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      if (pendingCount > 0) {
        el.textContent = pendingCount;
        el.classList.remove('hidden');
      } else {
        el.classList.add('hidden');
      }
    });
  },

  isIntakePricePending(intake) {
    if (!intake) return false;
    if (intake.pricePending === true || intake.paymentStatus === 'price_pending') return true;
    const items = intake.items || [];
    return items.some(it => it.pricePending === true);
  },

  // --- Farmer Picker (Mobile) ---
  onFarmerSearchInput(query) {
    const q = (query || '').trim().toLowerCase();
    const dropdown = document.getElementById('colFarmerSearchResults');
    if (!dropdown) return;

    if (!q) {
      dropdown.classList.add('hidden');
      return;
    }

    const digits = q.replace(/[^0-9]/g, '');
    const matches = (this.cachedFarmers || []).filter(f => {
      const name = (f.name || '').toLowerCase();
      const code = (f.farmerCode || '').toLowerCase();
      const phone = (f.phone || '').toLowerCase();
      const cleanP = (f.phone || '').replace(/[^0-9]/g, '');
      return name.includes(q) || code.includes(q) || phone.includes(q) || (digits && cleanP.includes(digits));
    }).slice(0, 8);

    let html = matches.map(f => `
      <button type="button" onclick="CollectionApp.selectFarmer('${this.esc(f.id)}')"
              class="w-full text-left px-3 py-2.5 hover:bg-slate-800 border-b border-slate-800/70 flex items-center justify-between gap-2 cursor-pointer">
        <div class="min-w-0">
          <div class="text-xs font-extrabold text-slate-100 truncate">
            <span class="text-emerald-400 font-mono mr-1">${this.esc(f.farmerCode || '')}</span>${this.esc(f.name)}
          </div>
          <div class="text-[10px] text-slate-400 font-mono">${this.esc(f.phone || '-')}</div>
        </div>
        <div class="text-[10px] font-mono font-bold text-amber-400 shrink-0">${this.fmt(f.outstandingBalance || 0)}</div>
      </button>
    `).join('');

    html += `
      <button type="button" onclick="CollectionApp.useNewFarmerName('${this.esc(query.trim())}')"
              class="w-full text-left px-3 py-2.5 bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
        <span>➕</span> <span>නව ගොවියා: "${this.esc(query.trim())}"</span>
      </button>
    `;

    dropdown.innerHTML = html;
    dropdown.classList.remove('hidden');
  },

  selectFarmer(farmerId) {
    const f = (this.cachedFarmers || []).find(x => String(x.id) === String(farmerId));
    if (!f) return;
    this.selectedFarmer = f;
    this._renderSelectedFarmerBadge();
    document.getElementById('colFarmerSearchResults')?.classList.add('hidden');
    document.getElementById('colNewFarmerBox')?.classList.add('hidden');
  },

  useNewFarmerName(name) {
    this.selectedFarmer = null;
    document.getElementById('colFarmerSearchResults')?.classList.add('hidden');
    const box = document.getElementById('colNewFarmerBox');
    const nameInput = document.getElementById('colNewFarmerName');
    if (box) box.classList.remove('hidden');
    if (nameInput) nameInput.value = name;
    document.getElementById('colNewFarmerPhone')?.focus();
  },

  clearSelectedFarmer() {
    this.selectedFarmer = null;
    document.getElementById('colSelectedFarmerBadge')?.classList.add('hidden');
    const search = document.getElementById('colFarmerSearchInput');
    if (search) { search.classList.remove('hidden'); search.value = ''; }
  },

  _renderSelectedFarmerBadge() {
    const badge = document.getElementById('colSelectedFarmerBadge');
    const search = document.getElementById('colFarmerSearchInput');
    if (!badge || !this.selectedFarmer) return;
    document.getElementById('colSelFarmerName').textContent = `${this.selectedFarmer.farmerCode ? '[' + this.selectedFarmer.farmerCode + '] ' : ''}${this.selectedFarmer.name}`;
    document.getElementById('colSelFarmerPhone').textContent = `${this.selectedFarmer.phone || 'දුරකථන නැත'} • හිඟ: ${this.fmt(this.selectedFarmer.outstandingBalance || 0)}`;
    badge.classList.remove('hidden');
    if (search) search.classList.add('hidden');
  },

  // --- Vegetable / Item Picker (Mobile) ---
  onVegSearchInput(query) {
    const q = (query || '').trim().toLowerCase();
    const dropdown = document.getElementById('colVegSearchResults');
    if (!dropdown) return;

    if (!q) {
      dropdown.classList.add('hidden');
      this.selectedProduct = null;
      return;
    }

    const matches = (this.cachedProducts || []).filter(p => {
      const name = (p.name || '').toLowerCase();
      const nameSi = (p.nameSi || '').toLowerCase();
      const sku = (p.sku || '').toLowerCase();
      const cat = (p.category || '').toLowerCase();
      return name.includes(q) || nameSi.includes(q) || sku.includes(q) || cat.includes(q);
    }).slice(0, 8);

    let html = matches.map(p => `
      <button type="button" onclick="CollectionApp.selectProduct('${this.esc(p.id)}')"
              class="w-full text-left px-3 py-2.5 hover:bg-slate-800 border-b border-slate-800/70 flex items-center justify-between gap-2 cursor-pointer">
        <div class="min-w-0">
          <div class="text-xs font-extrabold text-slate-100 truncate">🥕 ${this.esc(p.nameSi || p.name)}</div>
          <div class="text-[10px] text-slate-400 truncate">${this.esc(p.name)} • Stock: ${Number(p.currentStock || 0).toFixed(1)} ${this.esc(p.unit || 'kg')}</div>
        </div>
        <div class="text-[10px] font-mono text-sky-400 shrink-0">${p.costPrice ? this.fmt(p.costPrice) : ''}</div>
      </button>
    `).join('');

    html += `
      <button type="button" onclick="CollectionApp.useCustomVegName('${this.esc(query.trim())}')"
              class="w-full text-left px-3 py-2.5 bg-amber-950/40 hover:bg-amber-900/50 text-amber-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
        <span>➕</span> <span>අලුත් අයිතමයක්: "${this.esc(query.trim())}"</span>
      </button>
    `;

    dropdown.innerHTML = html;
    dropdown.classList.remove('hidden');
  },

  selectProduct(prodId) {
    const p = (this.cachedProducts || []).find(x => String(x.id) === String(prodId));
    if (!p) return;
    this.selectedProduct = p;
    const input = document.getElementById('colVegSearchInput');
    if (input) input.value = p.nameSi && p.nameSi !== p.name ? `${p.nameSi} (${p.name})` : p.name;
    document.getElementById('colVegSearchResults')?.classList.add('hidden');
    document.getElementById('colVegWeightInput')?.focus();
  },

  useCustomVegName(name) {
    this.selectedProduct = null;
    const input = document.getElementById('colVegSearchInput');
    if (input) input.value = name;
    document.getElementById('colVegSearchResults')?.classList.add('hidden');
    document.getElementById('colVegWeightInput')?.focus();
  },

  addIntakeItem(silentIfEmpty = false) {
    const vegInput = document.getElementById('colVegSearchInput');
    const weightInput = document.getElementById('colVegWeightInput');
    const priceInput = document.getElementById('colVegPriceInput');

    const rawName = this.selectedProduct
      ? (this.selectedProduct.name || this.selectedProduct.nameSi)
      : (vegInput?.value || '').trim();

    const weightKg = parseFloat(weightInput?.value) || 0;
    const rawPrice = (priceInput?.value || '').trim();
    const unitPrice = rawPrice !== '' ? (parseFloat(rawPrice) || 0) : 0;
    const isPending = rawPrice === '' || unitPrice <= 0;

    if (!rawName || weightKg <= 0) {
      if (!silentIfEmpty) {
        if (!rawName) this.showToast('අයිතමයේ නම තෝරන්න හෝ ටයිප් කරන්න', 'error');
        else this.showToast('වලංගු බරක් (KG) ඇතුළත් කරන්න', 'error');
      }
      return false;
    }

    this.intakeItems.push({
      productId: this.selectedProduct ? this.selectedProduct.id : null,
      name: rawName,
      weightKg: Math.round(weightKg * 100) / 100,
      unitPrice: isPending ? 0 : Math.round(unitPrice * 100) / 100,
      lineTotal: isPending ? 0 : Math.round(weightKg * unitPrice * 100) / 100,
      pricePending: isPending,
      retailPrice: null,
      wholesalePrice: null
    });

    this.selectedProduct = null;
    if (vegInput) vegInput.value = '';
    if (weightInput) weightInput.value = '';
    if (priceInput) priceInput.value = '';
    this.renderIntakeItems();
    if (window.SoundManager) { try { SoundManager.playBeep(); } catch (e) {} }
    return true;
  },

  removeIntakeItem(idx) {
    this.intakeItems.splice(idx, 1);
    this.renderIntakeItems();
  },

  renderIntakeItems() {
    const container = document.getElementById('colIntakeItemsList');
    const summaryEl = document.getElementById('colIntakeSummaryBar');
    if (!container) return;

    if (this.intakeItems.length === 0) {
      container.innerHTML = `<div class="text-center py-4 text-[11px] text-slate-500">තවම අයිතම එකතු කර නැත. අයිතමය + බර (kg) දමා "➕ එක් කරන්න" ඔබන්න.</div>`;
      if (summaryEl) summaryEl.classList.add('hidden');
      return;
    }

    let totalW = 0;
    let totalVal = 0;
    let anyPending = false;

    container.innerHTML = this.intakeItems.map((it, i) => {
      totalW += Number(it.weightKg || 0);
      totalVal += Number(it.lineTotal || 0);
      if (it.pricePending) anyPending = true;
      return `
        <div class="p-2.5 bg-slate-950 border ${it.pricePending ? 'border-amber-700/60' : 'border-slate-800'} rounded-xl flex items-center justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="text-xs font-extrabold text-slate-100 truncate">🥕 ${this.esc(it.name)}</div>
            <div class="text-[11px] font-mono mt-0.5 flex items-center gap-2 flex-wrap">
              <span class="text-sky-400 font-bold">${Number(it.weightKg).toFixed(2)} kg</span>
              ${it.pricePending
                ? `<span class="px-1.5 py-0.5 bg-amber-950 text-amber-300 border border-amber-700/80 rounded text-[9px] font-sans font-bold">⏳ මිල පසුවට</span>`
                : `<span class="text-slate-400">× ${this.fmt(it.unitPrice)}</span> <span class="text-emerald-400 font-bold">= ${this.fmt(it.lineTotal)}</span>`
              }
            </div>
          </div>
          <button type="button" onclick="CollectionApp.removeIntakeItem(${i})" class="p-2 text-rose-400 hover:bg-rose-950/60 rounded-lg cursor-pointer" title="Remove">
            ✕
          </button>
        </div>
      `;
    }).join('');

    if (summaryEl) {
      summaryEl.classList.remove('hidden');
      summaryEl.innerHTML = `
        <div class="flex items-center justify-between text-xs">
          <span class="text-slate-400 font-semibold">මුළු බර: <strong class="text-sky-400 font-mono text-sm">${totalW.toFixed(2)} kg</strong></span>
          <span class="font-mono font-black ${anyPending ? 'text-amber-300' : 'text-emerald-400'}">
            ${anyPending ? '⏳ මිල පසුවට' : this.fmt(totalVal)}
          </span>
        </div>
      `;
    }
  },

  async saveFarmerIntake() {
    // Auto-add currently typed item if user pressed Save directly without clicking Add
    this.addIntakeItem(true);

    if (this.intakeItems.length === 0) {
      this.showToast('අවම වශයෙන් එක් අයිතමයක් + බර (kg) ඇතුළත් කරන්න', 'error');
      return;
    }

    let farmerId = this.selectedFarmer ? this.selectedFarmer.id : null;
    let farmerName = this.selectedFarmer ? this.selectedFarmer.name : '';
    let farmerPhone = this.selectedFarmer ? (this.selectedFarmer.phone || '') : '';

    if (!farmerId) {
      const newName = (document.getElementById('colNewFarmerName')?.value || '').trim();
      const newPhone = (document.getElementById('colNewFarmerPhone')?.value || '').trim();
      const typedName = (document.getElementById('colFarmerSearchInput')?.value || '').trim();
      const finalName = newName || typedName;

      if (!finalName) {
        this.showToast('කරුණාකර ගොවියා තෝරන්න හෝ නම ඇතුළත් කරන්න', 'error');
        document.getElementById('colFarmerSearchInput')?.focus();
        return;
      }

      // Check existing by exact name first
      const match = (this.cachedFarmers || []).find(f => (f.name || '').trim().toLowerCase() === finalName.toLowerCase());
      if (match) {
        farmerId = match.id;
        farmerName = match.name;
        farmerPhone = match.phone || '';
      } else {
        const code = window.FarmerManager && typeof FarmerManager.generateFarmerCode === 'function'
          ? FarmerManager.generateFarmerCode()
          : `G-${String((this.cachedFarmers.length || 0) + 1).padStart(2, '0')}`;
        farmerId = await db.farmers.add({
          farmerCode: code,
          name: finalName,
          phone: newPhone,
          address: '',
          openingBalance: 0,
          outstandingBalance: 0,
          totalSupplied: 0,
          totalPaid: 0,
          createdAt: new Date().toISOString()
        });
        farmerName = finalName;
        farmerPhone = newPhone;
      }
    }

    const updateStock = document.getElementById('colFarmerUpdateStock')?.checked !== false;
    const notes = (document.getElementById('colFarmerNotes')?.value || '').trim();
    const now = new Date();
    const date = this.todayStr();
    const time = now.toTimeString().slice(0, 5);
    const slipNo = `FVR-${now.getFullYear().toString().slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${Math.floor(100 + Math.random() * 900)}`;

    let totalWeight = 0;
    let grandTotal = 0;
    let hasPendingPrice = false;
    this.intakeItems.forEach(i => {
      totalWeight += Number(i.weightKg || 0);
      if (i.pricePending || !(Number(i.unitPrice) > 0)) {
        hasPendingPrice = true;
      } else {
        grandTotal += Number(i.lineTotal || 0);
      }
    });

    const paymentStatus = hasPendingPrice ? 'price_pending' : 'unpaid';
    const balanceAmount = hasPendingPrice ? 0 : Math.round(grandTotal * 100) / 100;
    const currentUser = (window.AuthManager && AuthManager.currentUser) ? AuthManager.currentUser.username : 'collection';

    const intakeRecord = {
      slipNo,
      farmerId,
      farmerName,
      farmerPhone,
      date,
      time,
      items: this.intakeItems.map(x => ({ ...x })),
      totalWeight: Math.round(totalWeight * 100) / 100,
      grandTotal: Math.round(grandTotal * 100) / 100,
      paidAmount: 0,
      balanceAmount,
      paymentStatus,
      paymentMode: hasPendingPrice ? 'price_pending' : 'credit',
      pricePending: hasPendingPrice,
      stockUpdated: updateStock,
      source: 'mobile_collection',
      notes: notes || (hasPendingPrice ? 'මිල පසුව දැමීමට සුරකින ලදී' : ''),
      receivedBy: currentUser,
      createdAt: now.toISOString()
    };

    await db.farmerIntakes.add(intakeRecord);

    // Only update farmer payable balance once priced!
    if (!hasPendingPrice && balanceAmount > 0) {
      const farmer = await db.farmers.get(farmerId);
      if (farmer) {
        await db.farmers.update(farmerId, {
          outstandingBalance: Math.round(((Number(farmer.outstandingBalance) || 0) + balanceAmount) * 100) / 100,
          totalSupplied: Math.round(((Number(farmer.totalSupplied) || 0) + grandTotal) * 100) / 100
        });
      }
    }

    // Update stock weight in KG immediately — NEVER overwrite costPrice with 0 if pricePending!
    if (updateStock) {
      for (const item of this.intakeItems) {
        const hasValidPrice = !item.pricePending && Number(item.unitPrice) > 0;
        const updates = {};
        if (hasValidPrice) updates.costPrice = item.unitPrice;

        if (item.productId) {
          const prod = await db.products.get(item.productId);
          if (prod) {
            await db.products.update(item.productId, {
              currentStock: Math.round(((Number(prod.currentStock) || 0) + Number(item.weightKg || 0)) * 100) / 100,
              ...updates
            });
          }
        } else {
          const allProds = await db.products.toArray();
          const clean = (item.name || '').trim().toLowerCase();
          const existing = allProds.find(p =>
            (p.name || '').trim().toLowerCase() === clean ||
            (p.nameSi || '').trim().toLowerCase() === clean
          );
          if (existing) {
            await db.products.update(existing.id, {
              currentStock: Math.round(((Number(existing.currentStock) || 0) + Number(item.weightKg || 0)) * 100) / 100,
              ...updates
            });
          } else {
            const autoRetail = hasValidPrice ? Math.round(item.unitPrice * 1.25) : 0;
            const autoWholesale = hasValidPrice ? Math.round(item.unitPrice * 1.15) : 0;
            await db.products.add({
              name: item.name,
              nameSi: item.name,
              category: 'Fresh Produce (එළවළු සහ පලතුරු)',
              costPrice: hasValidPrice ? item.unitPrice : 0,
              markedPrice: 0,
              sellingPrice: autoRetail,
              wholesalePrice: autoWholesale,
              unit: 'kg',
              currentStock: item.weightKg,
              minStock: 0,
              barcodes: []
            });
          }
        }
      }
    }

    // Reset form
    this.intakeItems = [];
    this.selectedFarmer = null;
    this.selectedProduct = null;
    document.getElementById('colSelectedFarmerBadge')?.classList.add('hidden');
    const fs = document.getElementById('colFarmerSearchInput');
    if (fs) { fs.classList.remove('hidden'); fs.value = ''; }
    document.getElementById('colNewFarmerBox')?.classList.add('hidden');
    const nfn = document.getElementById('colNewFarmerName'); if (nfn) nfn.value = '';
    const nfp = document.getElementById('colNewFarmerPhone'); if (nfp) nfp.value = '';
    const notesEl = document.getElementById('colFarmerNotes'); if (notesEl) notesEl.value = '';
    this.renderIntakeItems();

    if (window.SoundManager) { try { SoundManager.playSuccessChime(); } catch (e) {} }
    this.showToast(
      hasPendingPrice
        ? `⏳ සුරකින ලදී! (${totalWeight.toFixed(2)}kg) — මිල පසුව දමන්න`
        : `✅ සුරකින ලදී! ${farmerName} • ${this.fmt(grandTotal)}`,
      hasPendingPrice ? 'warning' : 'success'
    );

    await this.loadCaches();
    await this.renderFarmerBadges();
    if (window.FarmerManager) FarmerManager.renderAll().catch(() => {});
    if (window.InventoryManager) InventoryManager.renderInventoryTable().catch(() => {});
    if (window.POSManager) POSManager.renderProductGrid().catch(() => {});
    if (window.DashboardManager && typeof DashboardManager.updateCollectionAppBadges === 'function') {
      DashboardManager.updateCollectionAppBadges().catch(() => {});
    }

    if (hasPendingPrice) {
      this.switchFarmerSubTab('pending');
    }
  },

  // --- Pending Prices List (Mobile) ---
  async renderPendingIntakes() {
    const el = document.getElementById('colFarmerPendingList');
    if (!el) return;

    let intakes = [];
    try { intakes = await db.farmerIntakes.toArray(); } catch (e) {}
    const pending = intakes
      .filter(i => this.isIntakePricePending(i))
      .sort((a, b) => new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime());

    await this.renderFarmerBadges();

    if (pending.length === 0) {
      el.innerHTML = `
        <div class="p-8 bg-slate-900 border border-slate-800 rounded-2xl text-center space-y-1.5">
          <div class="text-3xl">✅</div>
          <div class="text-sm font-bold text-slate-300">මිල දැමීමට ඉතිරි බිල් නැත!</div>
          <div class="text-[11px] text-slate-500">All farmer intakes have prices assigned.</div>
        </div>
      `;
      return;
    }

    el.innerHTML = pending.map(i => `
      <div class="p-3.5 bg-slate-900 border border-amber-700/60 rounded-2xl space-y-2.5 shadow-sm">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-1.5 py-0.5 bg-amber-950 text-amber-300 border border-amber-700 rounded text-[9px] font-black">⏳ මිල පසුවට</span>
              <span class="font-extrabold text-sm text-slate-100">${this.esc(i.farmerName)}</span>
            </div>
            <div class="text-[10px] text-slate-400 font-mono mt-0.5">${this.esc(i.slipNo)} • ${this.esc(i.date)} ${this.esc(i.time || '')}</div>
          </div>
          <div class="text-right shrink-0 font-mono text-xs font-bold text-sky-400">
            ${Number(i.totalWeight || 0).toFixed(2)} kg
          </div>
        </div>

        <div class="space-y-1">
          ${(i.items || []).map(it => `
            <div class="flex items-center justify-between text-xs bg-slate-950/80 px-2.5 py-1.5 rounded-xl border border-slate-800">
              <span class="font-bold text-slate-200 truncate">🥕 ${this.esc(it.name)}</span>
              <span class="font-mono text-sky-400 font-bold shrink-0 ml-2">${Number(it.weightKg || 0).toFixed(2)} kg</span>
            </div>
          `).join('')}
        </div>

        <div class="flex items-center gap-2">
          <button type="button" onclick="FarmerManager.openSetPriceModal('${this.esc(i.id)}')"
                  class="flex-1 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 rounded-xl text-xs font-black shadow-md flex items-center justify-center gap-1.5 cursor-pointer">
            <span>💰</span> <span>මිල දමන්න (Set Price)</span>
          </button>
          <button type="button" onclick="CollectionApp.deletePendingIntake('${this.esc(i.id)}')"
                  class="px-3 py-2.5 bg-rose-950/70 hover:bg-rose-900 border border-rose-800/70 text-rose-300 rounded-xl text-xs font-bold cursor-pointer" title="මකන්න">
            🗑️
          </button>
        </div>
      </div>
    `).join('');
  },

  async deletePendingIntake(intakeId) {
    if (window.FarmerManager && typeof FarmerManager.deleteIntakeSlip === 'function') {
      await FarmerManager.deleteIntakeSlip(intakeId);
      await this.renderPendingIntakes();
    }
  },

  // --- Farmers List (Mobile) ---
  async renderFarmersList() {
    const el = document.getElementById('colFarmerDirectoryList');
    if (!el) return;

    let farmers = [];
    try {
      if (typeof db !== 'undefined' && db.farmers) {
        if (typeof db.farmers.ensureReady === 'function') {
          try { await db.farmers.ensureReady(); } catch (e) {}
        }
        farmers = await db.farmers.toArray();
      }
    } catch (e) {}

    if (this.farmerListSearch) {
      const q = this.farmerListSearch.toLowerCase().trim();
      farmers = farmers.filter(f =>
        (f.name || '').toLowerCase().includes(q) ||
        (f.farmerCode || '').toLowerCase().includes(q) ||
        (f.phone || '').includes(q)
      );
    }

    farmers.sort((a, b) => (Number(b.outstandingBalance) || 0) - (Number(a.outstandingBalance) || 0) || (a.name || '').localeCompare(b.name || ''));

    if (farmers.length === 0) {
      el.innerHTML = `<div class="p-8 bg-slate-900 border border-slate-800 rounded-2xl text-center text-slate-500 text-xs">ගොවියන් හමු නොවීය (No farmers found).</div>`;
      return;
    }

    el.innerHTML = farmers.map(f => {
      const bal = Number(f.outstandingBalance || 0);
      const phoneDigits = String(f.phone || '').replace(/[^0-9+]/g, '');
      return `
        <div class="p-3.5 bg-slate-900 border border-slate-800 rounded-2xl space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="font-extrabold text-sm text-slate-100 truncate">
                <span class="text-emerald-400 font-mono text-xs mr-1">${this.esc(f.farmerCode || '')}</span>${this.esc(f.name)}
              </div>
              <div class="flex items-center gap-2 mt-0.5 text-[11px] font-mono">
                ${f.phone ? `<a href="tel:${this.esc(phoneDigits)}" class="text-sky-400 font-bold">📞 ${this.esc(f.phone)}</a>` : `<span class="text-slate-500 font-sans">දුරකථන නැත</span>`}
              </div>
            </div>
            <div class="text-right shrink-0">
              <div class="text-[9px] text-slate-400 uppercase font-bold">ගෙවීමට ඇති</div>
              <div class="text-base font-black font-mono ${bal > 0 ? 'text-amber-400' : 'text-emerald-400'}">${this.fmt(bal)}</div>
            </div>
          </div>
          <div class="grid grid-cols-12 gap-1.5">
            <button type="button" onclick="CollectionApp.quickIntakeForFarmer('${this.esc(f.id)}')"
                    class="col-span-6 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-[11px] font-extrabold cursor-pointer">
              ➕ බාරගැනීම
            </button>
            <button type="button" onclick="CollectionApp.openFarmerSms('${this.esc(f.id)}')"
                    class="col-span-2 py-2 bg-indigo-700 hover:bg-indigo-600 text-white rounded-xl text-sm font-bold flex items-center justify-center cursor-pointer" title="SMS / WhatsApp යවන්න">
              📲
            </button>
            <button type="button" onclick="CollectionApp.openFarmerHistory('${this.esc(f.id)}')"
                    class="col-span-4 py-2 bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 rounded-xl text-[11px] font-bold cursor-pointer">
              📋 ඉතිහාසය
            </button>
          </div>
        </div>
      `;
    }).join('');
  },

  // --- Full Farmer Receipts & Payments History Ledger (ගොවියාගේ සම්පූර්ණ ඉතිහාසය) ---
  async openFarmerHistory(farmerId) {
    let farmer = await db.farmers.get(farmerId);
    if (!farmer && !isNaN(Number(farmerId))) farmer = await db.farmers.get(Number(farmerId));
    if (!farmer) {
      const all = await db.farmers.toArray();
      farmer = all.find(f => String(f.id) === String(farmerId));
    }
    if (!farmer) return;

    document.getElementById('colFarmerHistName').textContent = `${farmer.farmerCode ? '[' + farmer.farmerCode + '] ' : ''}${farmer.name}`;
    document.getElementById('colFarmerHistPhone').textContent = farmer.phone || 'දුරකථන නැත';
    document.getElementById('colFarmerHistDue').textContent = this.fmt(farmer.outstandingBalance || 0);
    document.getElementById('colFarmerHistSupplied').textContent = '...';
    document.getElementById('colFarmerHistPaid').textContent = '...';
    const listEl = document.getElementById('colFarmerHistList');
    listEl.innerHTML = `<div class="text-center py-6 text-slate-400 text-xs">Loading ledger...</div>`;
    document.getElementById('colFarmerHistoryModal').classList.remove('hidden');

    const entries = [];
    if (Number(farmer.openingBalance || 0) > 0) {
      entries.push({
        kind: 'opening',
        date: farmer.createdAt ? farmer.createdAt.slice(0, 10) : 'Opening',
        sortTs: 0,
        ref: 'START',
        title: 'ආරම්භක ගෙවීමට ඇති මුදල',
        sub: '',
        amount: Number(farmer.openingBalance),
        credit: Number(farmer.openingBalance),
        debit: 0
      });
    }

    try {
      const allIntakes = await db.farmerIntakes.toArray();
      allIntakes.filter(i => String(i.farmerId) === String(farmer.id)).forEach(i => {
        const isPending = this.isIntakePricePending(i);
        const itemsTxt = (i.items || []).map(it => `${it.name} ${Number(it.weightKg || 0).toFixed(1)}kg${it.pricePending ? ' (මිල පසුව)' : ' @' + Number(it.unitPrice || 0)}`).join(', ');
        entries.push({
          kind: 'intake',
          intakeId: i.id,
          isPending,
          date: i.date || '',
          time: i.time || '',
          sortTs: new Date(i.createdAt || i.date || 0).getTime(),
          ref: i.slipNo || '',
          title: isPending ? '⏳ බාරගත් එළවළු (මිල නැත)' : '🥕 බාරගත් එළවළු',
          sub: itemsTxt,
          amount: Number(i.grandTotal || 0),
          credit: isPending ? 0 : Number(i.grandTotal || 0),
          debit: 0
        });
      });
    } catch (e) {}

    try {
      if (db.farmerPayments) {
        const allPay = await db.farmerPayments.toArray();
        allPay.filter(p => String(p.farmerId) === String(farmer.id)).forEach(p => {
          entries.push({
            kind: 'payment',
            date: p.paymentDate || '',
            sortTs: new Date(p.createdAt || p.paymentDate || 0).getTime(),
            ref: p.paymentNo || 'FPAY',
            title: `💵 ගෙවීම (${String(p.paymentMethod || 'cash').toUpperCase()})`,
            sub: p.notes || '',
            amount: Number(p.amount || 0),
            credit: 0,
            debit: Number(p.amount || 0)
          });
        });
      }
    } catch (e) {}

    try {
      if (db.farmerReturns) {
        const allRet = await db.farmerReturns.toArray();
        allRet.filter(r => String(r.farmerId) === String(farmer.id)).forEach(r => {
          entries.push({
            kind: 'return',
            date: r.date || '',
            sortTs: new Date(r.createdAt || r.date || 0).getTime(),
            ref: r.returnNo || 'FRET',
            title: `🔄 ආපසු බාරදීම`,
            sub: `${r.itemName || r.vegetableName || ''} ${r.weightKg ? Number(r.weightKg).toFixed(1) + 'kg' : ''}`,
            amount: Number(r.totalAmount || r.returnTotal || 0),
            credit: 0,
            debit: Number(r.totalAmount || r.returnTotal || 0)
          });
        });
      }
    } catch (e) {}

    entries.sort((a, b) => a.sortTs - b.sortTs);
    let totalSupplied = 0;
    let totalPaid = 0;
    let running = 0;
    entries.forEach(e => {
      totalSupplied += e.credit;
      totalPaid += e.debit;
      running = Math.round((running + e.credit - e.debit) * 100) / 100;
      e.balanceAfter = running;
    });

    document.getElementById('colFarmerHistSupplied').textContent = this.fmt(totalSupplied);
    document.getElementById('colFarmerHistPaid').textContent = this.fmt(totalPaid);
    document.getElementById('colFarmerHistDue').textContent = this.fmt(Math.max(0, running));

    if (entries.length === 0) {
      listEl.innerHTML = `<div class="text-center py-6 text-slate-500 text-xs">ගනුදෙනු ඉතිහාසයක් නැත (No records yet).</div>`;
      return;
    }

    listEl.innerHTML = entries.slice().reverse().map(e => `
      <div class="p-3 bg-slate-950 border ${e.isPending ? 'border-amber-600/70' : e.kind === 'payment' ? 'border-emerald-900/60' : 'border-slate-800'} rounded-xl space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="text-xs font-extrabold ${e.isPending ? 'text-amber-300' : e.kind === 'payment' ? 'text-emerald-300' : 'text-slate-100'}">${this.esc(e.title)}</div>
            ${e.sub ? `<div class="text-[11px] text-slate-300 mt-0.5">${this.esc(e.sub)}</div>` : ''}
            <div class="text-[10px] text-slate-500 font-mono mt-0.5">${this.esc(e.date)} ${this.esc(e.time || '')} • ${this.esc(e.ref)}</div>
          </div>
          <div class="text-right font-mono shrink-0">
            <div class="font-black text-sm ${e.isPending ? 'text-amber-300' : e.kind === 'payment' || e.kind === 'return' ? 'text-emerald-400' : 'text-sky-300'}">
              ${e.isPending ? 'මිල නැත' : (e.kind === 'payment' || e.kind === 'return' ? '-' + this.fmt(e.debit) : '+' + this.fmt(e.credit))}
            </div>
            <div class="text-[10px] text-slate-400">ශේෂය: ${this.fmt(e.balanceAfter)}</div>
          </div>
        </div>
        ${e.isPending ? `
          <button type="button" onclick="document.getElementById('colFarmerHistoryModal').classList.add('hidden'); FarmerManager.openSetPriceModal('${this.esc(e.intakeId)}');"
                  class="w-full py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-[11px] font-black cursor-pointer">
            💰 අද මිල දමන්න (Set Price)
          </button>
        ` : ''}
      </div>
    `).join('');
  },

  async quickIntakeForFarmer(farmerId) {
    await this.loadCaches();
    this.selectFarmer(farmerId);
    this.switchFarmerSubTab('intake');
    setTimeout(() => document.getElementById('colVegSearchInput')?.focus(), 80);
  }
};

// Close dropdowns when tapping outside
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const fd = document.getElementById('colFarmerSearchResults');
    const fi = document.getElementById('colFarmerSearchInput');
    if (fd && !fd.classList.contains('hidden') && !fd.contains(e.target) && e.target !== fi) {
      fd.classList.add('hidden');
    }
    const vd = document.getElementById('colVegSearchResults');
    const vi = document.getElementById('colVegSearchInput');
    if (vd && !vd.classList.contains('hidden') && !vd.contains(e.target) && e.target !== vi) {
      vd.classList.add('hidden');
    }
  });
}

window.CollectionApp = CollectionApp;
