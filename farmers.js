/**
 * Farmer Daily Vegetable Intake & Payables Management Module (ගොවි එළවළු හා මුදල් පාලනය)
 * 
 * Key Features:
 *  - Separate from POS customer sales (procurement/liability ledger)
 *  - Supports multiple vegetables per batch by weight (kg) with agreed buying price per kg
 *  - Allows farmers to leave produce on credit / pending payout (ණයට තබා යාම)
 *  - Cash settlement / payout ledger when farmers return to collect cash in evening or 2-3 days later
 *  - Automatic inventory stock increment in kg (optional checkbox)
 *  - Role-based cashier access control via AuthManager permissions ('farmers')
 *  - Thermal receipt printing for both Intake Slips & Payment Vouchers
 */

const FarmerManager = {
  activeIntakeItems: [],
  currentSubView: 'intake', // 'intake' | 'farmers' | 'history' | 'payments'
  selectedFarmerForPayment: null,
  farmerSearchQuery: '',
  historySearchQuery: '',
  historyFilterStatus: 'all',
  historyViewMode: 'slips', // 'slips' | 'vegetables'
  vegSearchQuery: '',
  vegFilterFarmerId: 'all',
  vegFilterFromDate: '',
  vegFilterToDate: '',
  cachedProducts: [],
  currentSearchResults: [],
  activeSearchHighlightedIndex: -1,
  selectedProduct: null,
  cachedFarmers: [],
  selectedFarmer: null,
  farmerPickerSearchResults: [],
  activeFarmerHighlightedIndex: -1,

  async init() {
    await this.cacheFarmers();
    await this.cacheProducts();
    await this.renderSummaryCards();
    await this.populateFarmerDropdown();
    await this.populateVegetableOptions();
    this.resetIntakeForm();
    await this.renderActiveSubView();
  },

  async cacheFarmers() {
    try {
      const farmers = await db.farmers.toArray();
      // Backfill farmerCode if missing for legacy farmers
      for (let i = 0; i < farmers.length; i++) {
        if (!farmers[i].farmerCode) {
          const code = `G-${(i + 1).toString().padStart(2, '0')}`;
          farmers[i].farmerCode = code;
          try {
            await db.farmers.update(farmers[i].id, { farmerCode: code });
          } catch (e) {}
        }
      }
      this.cachedFarmers = farmers;
    } catch (e) {
      console.warn('Failed to cache farmers:', e);
      this.cachedFarmers = [];
    }
  },

  generateFarmerCode() {
    const list = this.cachedFarmers || [];
    let maxNum = 0;
    list.forEach(f => {
      const code = f.farmerCode || '';
      const m = code.match(/\d+/);
      if (m) {
        const num = parseInt(m[0], 10);
        if (num > maxNum) maxNum = num;
      }
    });
    return `G-${(maxNum + 1).toString().padStart(2, '0')}`;
  },

  async cacheProducts() {
    try {
      this.cachedProducts = await db.products.toArray();
    } catch (e) {
      console.warn('Failed to cache products for farmer search:', e);
      this.cachedProducts = [];
    }
  },

  async renderAll() {
    try {
      await this.renderSummaryCards();
      await this.populateFarmerDropdown();
      await this.renderActiveSubView();
    } catch (e) {
      console.warn('[FarmerManager] renderAll error:', e);
    }
  },

  // Switch internal sub-tabs
  switchSubView(view) {
    this.currentSubView = view;

    // Toggle button styling
    ['intake', 'farmers', 'history', 'payments'].forEach(v => {
      const btn = document.getElementById(`farmerSubTab_${v}`);
      const viewEl = document.getElementById(`farmerView_${v}`);

      if (btn) {
        if (v === view) {
          btn.className = 'px-4 py-2.5 rounded-xl text-xs font-bold transition bg-emerald-600 text-white shadow-md shadow-emerald-600/30 flex items-center gap-2 cursor-pointer';
        } else {
          btn.className = 'px-4 py-2.5 rounded-xl text-xs font-bold transition bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800 flex items-center gap-2 cursor-pointer';
        }
      }

      if (viewEl) {
        if (v === view) {
          viewEl.classList.remove('hidden');
        } else {
          viewEl.classList.add('hidden');
        }
      }
    });

    this.renderActiveSubView();
  },

  async renderActiveSubView() {
    if (this.currentSubView === 'farmers') {
      await this.renderFarmersTable();
    } else if (this.currentSubView === 'history') {
      await this.renderHistoryTable();
    } else if (this.currentSubView === 'payments') {
      await this.renderPaymentsTable();
    }
  },

  // KPI Dashboard Cards
  async renderSummaryCards() {
    try {
      const farmers = await db.farmers.toArray();
      const intakes = await db.farmerIntakes.toArray();
      const payments = await db.farmerPayments.toArray();

      const todayStr = new Date().toISOString().slice(0, 10);

      let totalOutstanding = 0;
      let totalFarmers = farmers.length;
      farmers.forEach(f => {
        totalOutstanding += Number(f.outstandingBalance || 0);
      });

      let todayIntakeWeight = 0;
      let todayIntakeValue = 0;
      intakes.forEach(i => {
        if (i.date === todayStr) {
          todayIntakeWeight += Number(i.totalWeight || 0);
          todayIntakeValue += Number(i.grandTotal || 0);
        }
      });

      let todayPaidOut = 0;
      payments.forEach(p => {
        if (p.paymentDate === todayStr) {
          todayPaidOut += Number(p.amount || 0);
        }
      });

      const pendingPriceCount = intakes.filter(i => i.pricePending === true || i.paymentStatus === 'price_pending' || (i.items || []).some(it => it.pricePending === true)).length;

      const elFarmersCount = document.getElementById('farmerCard_totalCount');
      const elTodayIntake = document.getElementById('farmerCard_todayIntake');
      const elPendingPayables = document.getElementById('farmerCard_pendingPayables');
      const elTodayPaid = document.getElementById('farmerCard_todayPaid');

      if (elFarmersCount) elFarmersCount.textContent = totalFarmers;
      if (elTodayIntake) elTodayIntake.innerHTML = `${todayIntakeWeight.toFixed(1)} <span class="text-xs font-normal text-slate-400">kg</span> &bull; <span class="text-sm font-bold text-sky-400">${formatLKR(todayIntakeValue)}</span>`;
      if (elPendingPayables) elPendingPayables.textContent = formatLKR(totalOutstanding);
      if (elTodayPaid) elTodayPaid.textContent = formatLKR(todayPaidOut);

      ['farmerPendingPriceBadge', 'farmerHistoryPendingBadge'].forEach(id => {
        const badge = document.getElementById(id);
        if (!badge) return;
        if (pendingPriceCount > 0) {
          badge.textContent = pendingPriceCount;
          badge.classList.remove('hidden');
        } else {
          badge.classList.add('hidden');
        }
      });

      if (window.CollectionApp && typeof CollectionApp.renderFarmerBadges === 'function') {
        CollectionApp.renderFarmerBadges().catch(() => {});
      }
      if (window.DashboardManager && typeof DashboardManager.updateCollectionAppBadges === 'function') {
        DashboardManager.updateCollectionAppBadges().catch(() => {});
      }
    } catch (e) {
      console.warn('[FarmerManager] Error rendering summary cards:', e);
    }
  },

  // Populate Farmers Dropdown (fallback support)
  async populateFarmerDropdown() {
    const select = document.getElementById('farmerSelect');
    if (!select) return;

    const farmers = await db.farmers.toArray();
    farmers.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    const currentVal = select.value;
    select.innerHTML = `<option value="">-- ගොවියා තෝරන්න / Choose Existing Farmer --</option>` +
      farmers.map(f => {
        const bal = Number(f.outstandingBalance || 0);
        const balText = bal > 0 ? `(හිඟ: ${formatLKR(bal)})` : `(හිඟ මුදල් නැත)`;
        return `<option value="${f.id}" data-phone="${f.phone || ''}" data-balance="${bal}">${f.farmerCode ? '[' + f.farmerCode + '] ' : ''}${f.name} &bull; ${f.phone || '-'} ${balText}</option>`;
      }).join('');

    if (currentVal && farmers.some(f => String(f.id) === String(currentVal))) {
      select.value = currentVal;
    }
    this.onFarmerSelectChange();
  },

  onFarmerSelectChange() {
    const select = document.getElementById('farmerSelect');
    const infoPill = document.getElementById('farmerSelectedInfoPill');
    const newFarmerToggle = document.getElementById('newFarmerQuickInputs');

    if (!select) return;
    const selectedOpt = select.options[select.selectedIndex];

    if (selectedOpt && selectedOpt.value) {
      const phone = selectedOpt.getAttribute('data-phone') || '';
      const bal = parseFloat(selectedOpt.getAttribute('data-balance')) || 0;

      if (infoPill) {
        infoPill.innerHTML = `
          <span class="text-slate-300">දුරකථන: <strong>${phone || '-'}</strong></span>
          <span class="mx-1.5 text-slate-600">|</span>
          <span>ගෙවීමට ඇති හිඟ මුදල: <strong class="${bal > 0 ? 'text-amber-400 font-mono' : 'text-emerald-400'}">${formatLKR(bal)}</strong></span>
        `;
        infoPill.classList.remove('hidden');
      }
      if (newFarmerToggle) newFarmerToggle.classList.add('hidden');
    } else {
      if (infoPill) infoPill.classList.add('hidden');
      if (newFarmerToggle) newFarmerToggle.classList.remove('hidden');
    }
  },

  // =========================================================
  // FAST SEARCHABLE FARMER PICKER (Search by SKU / Name / Phone)
  // =========================================================
  async onFarmerPickerInput(query) {
    const q = (query || '').trim().toLowerCase();
    const cleanDigits = q.replace(/[^0-9]/g, '');
    const dropdown = document.getElementById('farmerPickerSearchResults');
    const clearBtn = document.getElementById('farmerPickerClearBtn');

    if (!q) {
      if (dropdown) dropdown.classList.add('hidden');
      if (clearBtn) clearBtn.classList.add('hidden');
      this.farmerPickerSearchResults = [];
      this.activeFarmerHighlightedIndex = -1;
      return;
    }

    if (clearBtn) clearBtn.classList.remove('hidden');

    if (!this.cachedFarmers || this.cachedFarmers.length === 0) {
      await this.cacheFarmers();
    }

    const results = (this.cachedFarmers || []).filter(f => {
      const code = (f.farmerCode || '').toLowerCase();
      const name = (f.name || '').toLowerCase();
      const phone = (f.phone || '').toLowerCase();
      const cleanPhone = (f.phone || '').replace(/[^0-9]/g, '');
      const addr = (f.address || '').toLowerCase();
      return code.includes(q) ||
        name.includes(q) ||
        phone.includes(q) ||
        (cleanDigits && cleanPhone.includes(cleanDigits)) ||
        addr.includes(q);
    });

    // Prioritize exact code match (e.g. "01" or "g-01"), then startsWith code, then name
    results.sort((a, b) => {
      const aCode = (a.farmerCode || '').toLowerCase();
      const bCode = (b.farmerCode || '').toLowerCase();
      const aExact = aCode === q || aCode === `g-${q}` ? 1 : 0;
      const bExact = bCode === q || bCode === `g-${q}` ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      const aCodeStarts = aCode.startsWith(q) ? 1 : 0;
      const bCodeStarts = bCode.startsWith(q) ? 1 : 0;
      return bCodeStarts - aCodeStarts;
    });

    this.farmerPickerSearchResults = results.slice(0, 8);
    this.activeFarmerHighlightedIndex = this.farmerPickerSearchResults.length > 0 ? 0 : -1;
    this.renderFarmerPickerResults(query);
  },

  renderFarmerPickerResults(rawQuery) {
    const dropdown = document.getElementById('farmerPickerSearchResults');
    if (!dropdown) return;

    const q = (rawQuery || '').trim();
    let html = '';

    if (this.farmerPickerSearchResults.length > 0) {
      html += this.farmerPickerSearchResults.map((f, idx) => {
        const isHighlighted = idx === this.activeFarmerHighlightedIndex;
        const bal = Number(f.outstandingBalance || 0);
        return `
          <div onclick="FarmerManager.selectFarmerById(${f.id})"
               class="p-2.5 cursor-pointer flex items-center justify-between text-xs transition ${
                 isHighlighted ? 'bg-emerald-600/30 border-l-4 border-emerald-400 text-white' : 'hover:bg-slate-800 text-slate-200'
               }" data-fidx="${idx}">
            <div class="flex items-center gap-2 overflow-hidden">
              <span class="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] font-mono font-bold text-emerald-400 shrink-0">
                ${f.farmerCode || 'G-01'}
              </span>
              <div class="truncate">
                <span class="font-bold">${f.name}</span>
                <span class="text-slate-400 text-[11px] ml-1 font-mono">${f.phone || ''}</span>
              </div>
            </div>
            <div class="text-right shrink-0 ml-2">
              <div class="font-mono font-bold text-[11px] ${bal > 0 ? 'text-amber-400' : 'text-emerald-400'}">
                ${bal > 0 ? `හිඟ: ${formatLKR(bal)}` : 'ගෙවා නිමයි'}
              </div>
              ${f.address ? `<div class="text-[10px] text-slate-400 truncate max-w-[120px]">${f.address}</div>` : ''}
            </div>
          </div>
        `;
      }).join('');
    }

    // Always offer quick registration button at the bottom of the search results
    html += `
      <div onclick="FarmerManager.openFarmerModal(null, '${q.replace(/'/g, "\\'")}')"
           class="p-2.5 cursor-pointer flex items-center gap-2 text-xs transition border-t border-slate-800/80 hover:bg-slate-800 text-emerald-400 font-semibold">
        <span class="text-sm">➕</span>
        <div>
          <span>නව ගොවියෙක් ලියාපදිංචි කරන්න: <strong>"${q}"</strong></span>
          <span class="text-[10px] text-slate-400 block font-normal">Farmer Code සහ පැරණි ණය සමඟ එක් කරන්න</span>
        </div>
      </div>
    `;

    dropdown.innerHTML = html;
    dropdown.classList.remove('hidden');
  },

  onFarmerPickerKeydown(event) {
    const dropdown = document.getElementById('farmerPickerSearchResults');
    const totalOptions = this.farmerPickerSearchResults.length;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (totalOptions > 0) {
        this.activeFarmerHighlightedIndex = (this.activeFarmerHighlightedIndex + 1) % totalOptions;
        this.updateFarmerHighlight();
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (totalOptions > 0) {
        this.activeFarmerHighlightedIndex = (this.activeFarmerHighlightedIndex - 1 + totalOptions) % totalOptions;
        this.updateFarmerHighlight();
      }
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      if (this.activeFarmerHighlightedIndex >= 0 && this.activeFarmerHighlightedIndex < this.farmerPickerSearchResults.length) {
        this.selectFarmer(this.farmerPickerSearchResults[this.activeFarmerHighlightedIndex]);
      } else if (this.farmerPickerSearchResults.length > 0) {
        this.selectFarmer(this.farmerPickerSearchResults[0]);
      } else {
        // Open modal to register new farmer
        this.openFarmerModal(null, event.target.value.trim());
      }
      return;
    }

    if (event.key === 'Escape') {
      if (dropdown) dropdown.classList.add('hidden');
      return;
    }
  },

  updateFarmerHighlight() {
    const dropdown = document.getElementById('farmerPickerSearchResults');
    if (!dropdown) return;
    const items = dropdown.querySelectorAll('[data-fidx]');
    items.forEach(item => {
      const idx = parseInt(item.getAttribute('data-fidx'));
      if (idx === this.activeFarmerHighlightedIndex) {
        item.classList.add('bg-emerald-600/30', 'border-l-4', 'border-emerald-400', 'text-white');
        item.classList.remove('hover:bg-slate-800');
        item.scrollIntoView({ block: 'nearest' });
      } else {
        item.classList.remove('bg-emerald-600/30', 'border-l-4', 'border-emerald-400', 'text-white');
      }
    });
  },

  selectFarmerById(id) {
    const f = (this.cachedFarmers || []).find(item => item.id === id);
    if (f) this.selectFarmer(f);
  },

  selectFarmer(f) {
    this.selectedFarmer = f;

    const idInput = document.getElementById('farmerSelectedId');
    const badge = document.getElementById('farmerPickerSelectedBadge');
    const badgeCode = document.getElementById('farmerPickerBadgeCode');
    const badgeName = document.getElementById('farmerPickerBadgeName');
    const badgePhone = document.getElementById('farmerPickerBadgePhone');
    const badgeBalance = document.getElementById('farmerPickerBadgeBalance');
    const searchInput = document.getElementById('farmerPickerSearchInput');
    const dropdown = document.getElementById('farmerPickerSearchResults');

    if (idInput) idInput.value = f.id;
    if (badgeCode) badgeCode.textContent = f.farmerCode || 'G-01';
    if (badgeName) badgeName.textContent = f.name;
    if (badgePhone) badgePhone.textContent = f.phone || 'දුරකථන අංකයක් නැත';
    if (badgeBalance) {
      const bal = Number(f.outstandingBalance || 0);
      badgeBalance.textContent = formatLKR(bal);
      badgeBalance.className = bal > 0 ? 'text-amber-400 font-mono font-bold' : 'text-emerald-400 font-mono font-bold';
    }

    if (badge) badge.classList.remove('hidden');
    if (searchInput) searchInput.classList.add('hidden');
    if (dropdown) dropdown.classList.add('hidden');

    // Immediately focus the vegetable search input for instant vegetable entry!
    const vegSearch = document.getElementById('farmerVegSearchInput');
    if (vegSearch) {
      vegSearch.focus();
    }
  },

  clearSelectedFarmer() {
    this.selectedFarmer = null;

    const idInput = document.getElementById('farmerSelectedId');
    const badge = document.getElementById('farmerPickerSelectedBadge');
    const searchInput = document.getElementById('farmerPickerSearchInput');
    const dropdown = document.getElementById('farmerPickerSearchResults');
    const clearBtn = document.getElementById('farmerPickerClearBtn');

    if (idInput) idInput.value = '';
    if (badge) badge.classList.add('hidden');
    if (searchInput) {
      searchInput.value = '';
      searchInput.classList.remove('hidden');
      searchInput.focus();
    }
    if (clearBtn) clearBtn.classList.add('hidden');
    if (dropdown) dropdown.classList.add('hidden');

    this.farmerPickerSearchResults = [];
    this.activeFarmerHighlightedIndex = -1;
  },

  // Populate Vegetable / Products Dropdown (fallback / legacy support)
  async populateVegetableOptions() {
    const select = document.getElementById('farmerVegProductSelect');
    if (!select) return;

    const products = await db.products.toArray();
    
    // Sort produce / kg items first
    const kgProduce = products.filter(p => p.unit === 'kg' || (p.category && p.category.includes('Produce')));
    const otherProds = products.filter(p => p.unit !== 'kg' && (!p.category || !p.category.includes('Produce')));

    const renderOpts = (list) => list.map(p => {
      const stock = Number(p.currentStock || 0);
      return `<option value="${p.id}" data-name="${p.name}" data-cost="${p.costPrice || 0}" data-unit="${p.unit || 'kg'}">${p.name} (තොගය: ${stock} ${p.unit || 'kg'})</option>`;
    }).join('');

    select.innerHTML = `<option value="">-- එළවළු වර්ගය තෝරන්න / Select Vegetable --</option>` +
      `<optgroup label="🌱 Fresh Produce / එළවළු">${renderOpts(kgProduce)}</optgroup>` +
      `<optgroup label="📦 All Other Products">${renderOpts(otherProds)}</optgroup>`;
  },

  onVegetableSelectChange() {
    const select = document.getElementById('farmerVegProductSelect');
    const customInput = document.getElementById('farmerCustomVegName');
    const costInput = document.getElementById('farmerVegPriceInput');

    if (!select) return;
    const opt = select.options[select.selectedIndex];
    if (opt && opt.value) {
      const cost = opt.getAttribute('data-cost') || 0;
      if (costInput && !costInput.value) {
        costInput.value = cost;
      }
      if (customInput) customInput.value = '';
    }
  },

  // Fast Search & SKU Scanner for Vegetables
  onVegetableSearchInput(query) {
    const q = (query || '').trim().toLowerCase();
    const dropdown = document.getElementById('farmerVegSearchResults');
    const clearBtn = document.getElementById('farmerVegClearBtn');

    if (!q) {
      if (dropdown) dropdown.classList.add('hidden');
      if (clearBtn) clearBtn.classList.add('hidden');
      this.currentSearchResults = [];
      this.activeSearchHighlightedIndex = -1;
      return;
    }

    if (clearBtn) clearBtn.classList.remove('hidden');

    if (!this.cachedProducts || this.cachedProducts.length === 0) {
      this.cacheProducts().then(() => this.onVegetableSearchInput(query));
      return;
    }

    // Filter matching products by SKU, name, Sinhala name, or Barcode
    const results = this.cachedProducts.filter(p => {
      const sku = (p.sku || '').toLowerCase();
      const name = (p.name || '').toLowerCase();
      const nameSi = (p.nameSi || '').toLowerCase();
      const barcodes = (p.barcodes || []).map(b => (b || '').toLowerCase());

      return sku.includes(q) || name.includes(q) || nameSi.includes(q) || barcodes.some(b => b.includes(q));
    });

    // Prioritize exact SKU match, then produce/kg items
    results.sort((a, b) => {
      const aSkuExact = (a.sku || '').toLowerCase() === q ? 1 : 0;
      const bSkuExact = (b.sku || '').toLowerCase() === q ? 1 : 0;
      if (aSkuExact !== bSkuExact) return bSkuExact - aSkuExact;

      const aIsProduce = a.unit === 'kg' || (a.category && a.category.toLowerCase().includes('produce')) ? 1 : 0;
      const bIsProduce = b.unit === 'kg' || (b.category && b.category.toLowerCase().includes('produce')) ? 1 : 0;
      return bIsProduce - aIsProduce;
    });

    this.currentSearchResults = results.slice(0, 10);
    this.activeSearchHighlightedIndex = this.currentSearchResults.length > 0 ? 0 : -1;
    this.renderSearchResults(query);
  },

  renderSearchResults(rawQuery) {
    const dropdown = document.getElementById('farmerVegSearchResults');
    if (!dropdown) return;

    const q = (rawQuery || '').trim();
    let html = '';

    if (this.currentSearchResults.length > 0) {
      html += this.currentSearchResults.map((p, idx) => {
        const isHighlighted = idx === this.activeSearchHighlightedIndex;
        const stock = Number(p.currentStock || 0);
        return `
          <div onclick="FarmerManager.selectProductById(${p.id})"
               class="p-2.5 cursor-pointer flex items-center justify-between text-xs transition ${
                 isHighlighted ? 'bg-sky-600/30 border-l-4 border-sky-400 text-white' : 'hover:bg-slate-800 text-slate-200'
               }" data-idx="${idx}">
            <div class="flex items-center gap-2 overflow-hidden">
              <span class="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] font-mono font-bold text-sky-400 shrink-0">
                ${p.sku || 'SKU'}
              </span>
              <div class="truncate">
                <span class="font-bold">${p.name}</span>
                ${p.nameSi && p.nameSi !== p.name ? `<span class="text-slate-400 text-[11px] ml-1">(${p.nameSi})</span>` : ''}
              </div>
            </div>
            <div class="text-right shrink-0 ml-2">
              <div class="text-emerald-400 font-mono font-bold text-[11px]">Cost: ${formatLKR(p.costPrice || 0)}</div>
              <div class="text-[10px] text-slate-400 font-mono">Stock: ${stock} ${p.unit || 'kg'}</div>
            </div>
          </div>
        `;
      }).join('');
    }

    // Always append Custom vegetable option
    if (q) {
      const isCustomHighlighted = this.activeSearchHighlightedIndex === this.currentSearchResults.length;
      html += `
        <div onclick="FarmerManager.selectCustomName('${q.replace(/'/g, "\\'")}')"
             class="p-2.5 cursor-pointer flex items-center gap-2 text-xs transition border-t border-slate-800/80 ${
               isCustomHighlighted ? 'bg-emerald-600/30 border-l-4 border-emerald-400 text-white' : 'hover:bg-slate-800 text-emerald-400'
             }" data-idx="${this.currentSearchResults.length}">
          <span class="text-sm">➕</span>
          <div>
            <span>අලුත් එළවළු නමක් ලෙස එක් කරන්න: <strong>"${q}"</strong></span>
            <span class="text-[10px] text-slate-400 block font-normal">(Add as custom produce not in inventory)</span>
          </div>
        </div>
      `;
    }

    dropdown.innerHTML = html;
    dropdown.classList.remove('hidden');
  },

  onVegetableSearchKeydown(event) {
    const dropdown = document.getElementById('farmerVegSearchResults');
    const totalOptions = this.currentSearchResults.length + (event.target.value.trim() ? 1 : 0);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (totalOptions > 0) {
        this.activeSearchHighlightedIndex = (this.activeSearchHighlightedIndex + 1) % totalOptions;
        this.updateSearchHighlight();
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (totalOptions > 0) {
        this.activeSearchHighlightedIndex = (this.activeSearchHighlightedIndex - 1 + totalOptions) % totalOptions;
        this.updateSearchHighlight();
      }
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const rawVal = event.target.value.trim();

      if (this.activeSearchHighlightedIndex >= 0 && this.activeSearchHighlightedIndex < this.currentSearchResults.length) {
        this.selectProduct(this.currentSearchResults[this.activeSearchHighlightedIndex]);
      } else if (rawVal) {
        this.selectCustomName(rawVal);
      }
      return;
    }

    if (event.key === 'Escape') {
      if (dropdown) dropdown.classList.add('hidden');
      return;
    }
  },

  updateSearchHighlight() {
    const dropdown = document.getElementById('farmerVegSearchResults');
    if (!dropdown) return;
    const items = dropdown.querySelectorAll('[data-idx]');
    items.forEach(item => {
      const idx = parseInt(item.getAttribute('data-idx'));
      if (idx === this.activeSearchHighlightedIndex) {
        item.classList.add('bg-sky-600/30', 'border-l-4', 'border-sky-400', 'text-white');
        item.classList.remove('hover:bg-slate-800');
        item.scrollIntoView({ block: 'nearest' });
      } else {
        item.classList.remove('bg-sky-600/30', 'border-l-4', 'border-sky-400', 'text-white');
      }
    });
  },

  selectProductById(id) {
    const p = this.cachedProducts.find(item => item.id === id);
    if (p) this.selectProduct(p);
  },

  selectProduct(p) {
    this.selectedProduct = p;

    const idInput = document.getElementById('farmerSelectedProdId');
    const nameInput = document.getElementById('farmerSelectedProdName');
    const badge = document.getElementById('farmerSelectedProductBadge');
    const badgeText = document.getElementById('farmerSelectedProductText');
    const searchInput = document.getElementById('farmerVegSearchInput');
    const dropdown = document.getElementById('farmerVegSearchResults');
    const priceInput = document.getElementById('farmerVegPriceInput');
    const retailPriceInput = document.getElementById('farmerVegRetailPriceInput');
    const wholesalePriceInput = document.getElementById('farmerVegWholesalePriceInput');
    const weightInput = document.getElementById('farmerVegWeightInput');

    if (idInput) idInput.value = p.id;
    if (nameInput) nameInput.value = p.name;

    if (badgeText) {
      badgeText.innerHTML = `
        <span class="font-bold text-white">${p.name}</span>
        ${p.nameSi && p.nameSi !== p.name ? `<span class="text-sky-300 font-sans text-xs">(${p.nameSi})</span>` : ''}
        <span class="font-mono text-slate-300 text-[10px] ml-1 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-700">SKU: ${p.sku}</span>
        <span class="text-emerald-400 text-[10px] font-mono ml-1">තොගය: ${p.currentStock || 0} ${p.unit || 'kg'}</span>
      `;
    }

    if (badge) badge.classList.remove('hidden');
    if (searchInput) searchInput.classList.add('hidden');
    if (dropdown) dropdown.classList.add('hidden');

    // Auto-fill cost price from product
    if (priceInput && (!priceInput.value || parseFloat(priceInput.value) === 0)) {
      if (p.costPrice && p.costPrice > 0) {
        priceInput.value = p.costPrice;
      }
    }

    // Auto-fill retail + wholesale from product's current prices
    if (retailPriceInput) {
      retailPriceInput.value = (p.sellingPrice && p.sellingPrice > 0) ? p.sellingPrice : '';
    }
    if (wholesalePriceInput) {
      wholesalePriceInput.value = (p.wholesalePrice && p.wholesalePrice > 0) ? p.wholesalePrice : '';
    }

    if (weightInput) {
      weightInput.focus();
      weightInput.select();
    }
  },

  selectCustomName(customName) {
    const trimmed = (customName || '').trim();
    if (!trimmed) return;

    this.selectedProduct = { id: null, name: trimmed, custom: true };

    const idInput = document.getElementById('farmerSelectedProdId');
    const nameInput = document.getElementById('farmerSelectedProdName');
    const badge = document.getElementById('farmerSelectedProductBadge');
    const badgeText = document.getElementById('farmerSelectedProductText');
    const searchInput = document.getElementById('farmerVegSearchInput');
    const dropdown = document.getElementById('farmerVegSearchResults');
    const weightInput = document.getElementById('farmerVegWeightInput');

    if (idInput) idInput.value = '';
    if (nameInput) nameInput.value = trimmed;

    if (badgeText) {
      badgeText.innerHTML = `
        <span class="font-bold text-white">${trimmed}</span>
        <span class="text-emerald-400 text-[10px] ml-1.5 bg-emerald-950 px-1.5 py-0.5 rounded border border-emerald-800">අලුත් එළවළු (Custom)</span>
      `;
    }

    if (badge) badge.classList.remove('hidden');
    if (searchInput) searchInput.classList.add('hidden');
    if (dropdown) dropdown.classList.add('hidden');

    if (weightInput) {
      weightInput.focus();
      weightInput.select();
    }
  },

  clearVegSelection() {
    this.selectedProduct = null;

    const idInput = document.getElementById('farmerSelectedProdId');
    const nameInput = document.getElementById('farmerSelectedProdName');
    const badge = document.getElementById('farmerSelectedProductBadge');
    const searchInput = document.getElementById('farmerVegSearchInput');
    const dropdown = document.getElementById('farmerVegSearchResults');
    const clearBtn = document.getElementById('farmerVegClearBtn');
    const select = document.getElementById('farmerVegProductSelect');
    const customInput = document.getElementById('farmerCustomVegName');

    if (idInput) idInput.value = '';
    if (nameInput) nameInput.value = '';
    if (badge) badge.classList.add('hidden');
    if (searchInput) {
      searchInput.value = '';
      searchInput.classList.remove('hidden');
      searchInput.focus();
    }
    if (clearBtn) clearBtn.classList.add('hidden');
    if (dropdown) dropdown.classList.add('hidden');
    if (select) select.value = '';
    if (customInput) customInput.value = '';

    this.currentSearchResults = [];
    this.activeSearchHighlightedIndex = -1;
  },

  // Add Item to current intake batch
  addItemToIntake() {
    const idInput = document.getElementById('farmerSelectedProdId');
    const nameInput = document.getElementById('farmerSelectedProdName');
    const searchInput = document.getElementById('farmerVegSearchInput');
    const select = document.getElementById('farmerVegProductSelect');
    const customInput = document.getElementById('farmerCustomVegName');
    const weightInput = document.getElementById('farmerVegWeightInput');
    const priceInput = document.getElementById('farmerVegPriceInput');
    const retailPriceInput = document.getElementById('farmerVegRetailPriceInput');
    const wholesalePriceInput = document.getElementById('farmerVegWholesalePriceInput');

    let prodId = null;
    let prodName = '';

    if (nameInput && nameInput.value.trim()) {
      prodName = nameInput.value.trim();
      if (idInput && idInput.value) prodId = parseInt(idInput.value);
    } else if (searchInput && searchInput.value.trim()) {
      prodName = searchInput.value.trim();
    } else if (select && select.value) {
      prodId = parseInt(select.value);
      prodName = select.options[select.selectedIndex]?.getAttribute('data-name') || '';
    } else if (customInput && customInput.value.trim()) {
      prodName = customInput.value.trim();
    }

    if (!prodName) {
      alert('කරුණාකර එළවළු වර්ගය හෝ SKU කේතය ඇතුළත් කරන්න (Please search or enter vegetable).');
      if (searchInput) searchInput.focus();
      return;
    }

    const weightKg = parseFloat(weightInput?.value) || 0;
    const rawPriceStr = (priceInput?.value || '').trim();
    const unitPrice = rawPriceStr !== '' ? (parseFloat(rawPriceStr) || 0) : 0;
    const isPricePending = rawPriceStr === '' || unitPrice <= 0;
    const retailPrice = parseFloat(retailPriceInput?.value) || null;
    const wholesalePrice = parseFloat(wholesalePriceInput?.value) || null;

    if (weightKg <= 0) {
      alert('කරුණාකර වලංගු බරක් (KG) ඇතුළත් කරන්න (Please enter valid weight in KG).');
      if (weightInput) weightInput.focus();
      return;
    }

    if (unitPrice < 0) {
      alert('කරුණාකර වලංගු මිලක් (Price per KG) ඇතුළත් කරන්න.');
      if (priceInput) priceInput.focus();
      return;
    }

    const lineTotal = isPricePending ? 0 : (weightKg * unitPrice);

    this.activeIntakeItems.push({
      productId: prodId,
      name: prodName,
      weightKg: Math.round(weightKg * 100) / 100,
      unitPrice: isPricePending ? 0 : Math.round(unitPrice * 100) / 100,
      lineTotal: Math.round(lineTotal * 100) / 100,
      pricePending: isPricePending,
      retailPrice: retailPrice !== null ? Math.round(retailPrice * 100) / 100 : null,
      wholesalePrice: wholesalePrice !== null ? Math.round(wholesalePrice * 100) / 100 : null
    });

    this.renderIntakeItemsList();

    // Reset inputs for next item and focus search
    if (weightInput) weightInput.value = '';
    if (priceInput) priceInput.value = '';
    if (retailPriceInput) retailPriceInput.value = '';
    if (wholesalePriceInput) wholesalePriceInput.value = '';
    this.clearVegSelection();

    if (window.SoundManager) SoundManager.playBeep();
  },

  removeIntakeItem(index) {
    this.activeIntakeItems.splice(index, 1);
    this.renderIntakeItemsList();
  },

  renderIntakeItemsList() {
    const tbody = document.getElementById('farmerIntakeItemsBody');
    const totalWeightEl = document.getElementById('intakeTotalWeightDisplay');
    const grandTotalEl = document.getElementById('intakeGrandTotalDisplay');
    const itemsCountEl = document.getElementById('intakeItemsCountBadge');

    if (!tbody) return;

    if (this.activeIntakeItems.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" class="py-8 text-center text-slate-500 text-xs">
            තවම එළවළු වර්ග එකතු කර නැත. ඉහතින් එළවළු තෝරා බර (KG) සහ මිල ගසා "එක් කරන්න" ක්ලික් කරන්න.
          </td>
        </tr>
      `;
      if (totalWeightEl) totalWeightEl.textContent = '0.00 kg';
      if (grandTotalEl) grandTotalEl.textContent = 'Rs. 0.00';
      if (itemsCountEl) itemsCountEl.textContent = '0 Items';
      return;
    }

    let totalWeight = 0;
    let grandTotal = 0;
    let anyPending = false;

    tbody.innerHTML = this.activeIntakeItems.map((item, idx) => {
      totalWeight += item.weightKg;
      grandTotal += item.lineTotal;
      if (item.pricePending) anyPending = true;

      return `
        <tr class="border-b border-slate-800 text-xs hover:bg-slate-800/40 transition">
          <td class="p-3 font-semibold text-slate-100">${idx + 1}</td>
          <td class="p-3 font-semibold text-slate-100 flex items-center gap-2">
            <span class="w-2 h-2 rounded-full ${item.pricePending ? 'bg-amber-400' : 'bg-emerald-400'}"></span>
            <div>
              <div class="font-bold text-slate-100">${item.name}</div>
            </div>
          </td>
          <td class="p-3 font-mono font-bold text-sky-400 text-right">${item.weightKg.toFixed(2)} kg</td>
          <td class="p-3 font-mono text-slate-300 text-right">
            ${item.pricePending ? `<span class="px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-700 text-[10px] font-sans font-bold">⏳ මිල පසුවට</span>` : formatLKR(item.unitPrice)}
          </td>
          <td class="p-3 font-mono font-bold ${item.pricePending ? 'text-amber-400' : 'text-emerald-400'} text-right">
            ${item.pricePending ? '---' : formatLKR(item.lineTotal)}
          </td>
          <td class="p-3 text-center">
            <button type="button" onclick="FarmerManager.removeIntakeItem(${idx})" class="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-950/60 rounded-lg transition" title="ඉවත් කරන්න (Remove)">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </td>
        </tr>
      `;
    }).join('');

    if (totalWeightEl) totalWeightEl.textContent = `${totalWeight.toFixed(2)} kg`;
    if (grandTotalEl) grandTotalEl.textContent = anyPending ? `${formatLKR(grandTotal)} (මිල පසුවට)` : formatLKR(grandTotal);
    if (itemsCountEl) itemsCountEl.textContent = `${this.activeIntakeItems.length} Items`;
  },

  resetIntakeForm() {
    this.activeIntakeItems = [];
    this.renderIntakeItemsList();
    this.clearVegSelection();
    this.clearSelectedFarmer();

    const form = document.getElementById('farmerIntakeForm');
    if (form) form.reset();

    const dateInput = document.getElementById('farmerIntakeDate');
    const timeInput = document.getElementById('farmerIntakeTime');
    const slipInput = document.getElementById('farmerIntakeSlipNo');

    const now = new Date();
    if (dateInput) dateInput.value = now.toISOString().slice(0, 10);
    if (timeInput) timeInput.value = now.toTimeString().slice(0, 5);
    if (slipInput) slipInput.value = `FVR-${now.getFullYear().toString().slice(-2)}${(now.getMonth() + 1).toString().padStart(2, '0')}${now.getDate().toString().padStart(2, '0')}-${Math.floor(100 + Math.random() * 900)}`;

    const payTypeSelect = document.getElementById('farmerPaymentMode');
    if (payTypeSelect) payTypeSelect.value = 'credit';
    this.onPaymentModeChange();
  },

  onPaymentModeChange() {
    const mode = document.getElementById('farmerPaymentMode')?.value || 'credit';
    const advanceContainer = document.getElementById('farmerAdvanceAmountContainer');
    if (advanceContainer) {
      if (mode === 'advance') {
        advanceContainer.classList.remove('hidden');
      } else {
        advanceContainer.classList.add('hidden');
      }
    }
  },

  // Save the full daily vegetable intake
  async saveFarmerIntake(event) {
    if (event) event.preventDefault();

    if (this.activeIntakeItems.length === 0) {
      alert('කරුණාකර අවම වශයෙන් එක් එළවළු වර්ගයක්වත් එකතු කරන්න (Please add at least one vegetable item).');
      return;
    }

    const selectedIdInput = document.getElementById('farmerSelectedId');
    const select = document.getElementById('farmerSelect');
    let farmerId = (selectedIdInput && selectedIdInput.value) ? parseInt(selectedIdInput.value) : (select && select.value ? parseInt(select.value) : null);
    let farmerName = '';
    let farmerPhone = '';

    const newNameInput = document.getElementById('newFarmerName');
    const newPhoneInput = document.getElementById('newFarmerPhone');

    if (farmerId) {
      const existingFarmer = await db.farmers.get(farmerId);
      if (existingFarmer) {
        farmerName = existingFarmer.name;
        farmerPhone = existingFarmer.phone || '';
      }
    } else if (newNameInput && newNameInput.value.trim()) {
      // Auto-register new farmer on the fly
      farmerName = newNameInput.value.trim();
      farmerPhone = newPhoneInput?.value.trim() || '';
      const code = this.generateFarmerCode();

      const newId = await db.farmers.add({
        farmerCode: code,
        name: farmerName,
        phone: farmerPhone,
        address: '',
        openingBalance: 0,
        outstandingBalance: 0,
        totalSupplied: 0,
        totalPaid: 0,
        createdAt: new Date().toISOString()
      });
      farmerId = newId;
    }

    if (!farmerName) {
      alert('කරුණාකර ගොවියා සොයා තෝරන්න හෝ නව ගොවියෙකු ලියාපදිංචි කරන්න (Please search & select Farmer).');
      const pInput = document.getElementById('farmerPickerSearchInput');
      if (pInput) pInput.focus();
      return;
    }

    const slipNo = document.getElementById('farmerIntakeSlipNo')?.value.trim() || `FVR-${Date.now().toString().slice(-6)}`;
    const date = document.getElementById('farmerIntakeDate')?.value || new Date().toISOString().slice(0, 10);
    const time = document.getElementById('farmerIntakeTime')?.value || new Date().toTimeString().slice(0, 5);
    const paymentMode = document.getElementById('farmerPaymentMode')?.value || 'credit';
    const updateStock = document.getElementById('farmerUpdateStockCheckbox')?.checked !== false;
    const notes = document.getElementById('farmerIntakeNotes')?.value.trim() || '';

    let grandTotal = 0;
    let totalWeight = 0;
    let hasPendingPrice = false;
    this.activeIntakeItems.forEach(i => {
      if (i.pricePending || !(Number(i.unitPrice) > 0)) {
        hasPendingPrice = true;
      } else {
        grandTotal += i.lineTotal;
      }
      totalWeight += i.weightKg;
    });

    let paidAmount = 0;
    if (!hasPendingPrice) {
      if (paymentMode === 'full_cash' || paymentMode === 'cash') {
        paidAmount = grandTotal;
      } else if (paymentMode === 'advance') {
        const advInput = parseFloat(document.getElementById('farmerAdvanceAmountInput')?.value) || 0;
        paidAmount = Math.min(grandTotal, advInput);
      }
    }

    const balanceAmount = hasPendingPrice ? 0 : Math.max(0, grandTotal - paidAmount);
    const paymentStatus = hasPendingPrice ? 'price_pending' : (balanceAmount === 0 ? 'paid' : (paidAmount > 0 ? 'partial' : 'unpaid'));

    const currentUser = (window.AuthManager && AuthManager.currentUser) ? AuthManager.currentUser.username : 'cashier';

    // 1. Create Farmer Intake record
    const intakeRecord = {
      slipNo,
      farmerId,
      farmerName,
      farmerPhone,
      date,
      time,
      items: [...this.activeIntakeItems],
      totalWeight: Math.round(totalWeight * 100) / 100,
      grandTotal: Math.round(grandTotal * 100) / 100,
      paidAmount: Math.round(paidAmount * 100) / 100,
      balanceAmount: Math.round(balanceAmount * 100) / 100,
      paymentStatus,
      paymentMode: hasPendingPrice ? 'price_pending' : paymentMode,
      pricePending: hasPendingPrice,
      stockUpdated: updateStock,
      notes,
      receivedBy: currentUser,
      createdAt: new Date().toISOString()
    };

    const intakeId = await db.farmerIntakes.add(intakeRecord);

    // 2. Update Farmer balance & totals (only when priced!)
    if (!hasPendingPrice) {
      const farmer = await db.farmers.get(farmerId);
      if (farmer) {
        await db.farmers.update(farmerId, {
          outstandingBalance: Math.round(((farmer.outstandingBalance || 0) + balanceAmount) * 100) / 100,
          totalSupplied: Math.round(((farmer.totalSupplied || 0) + grandTotal) * 100) / 100,
          totalPaid: Math.round(((farmer.totalPaid || 0) + paidAmount) * 100) / 100
        });
      }
    }

    // 3. Update Supermarket Inventory Stock if enabled (do NOT overwrite costPrice with 0 when pending!)
    if (updateStock) {
      for (const item of this.activeIntakeItems) {
        const hasValidPrice = !item.pricePending && Number(item.unitPrice) > 0;
        const priceUpdates = {};
        if (hasValidPrice) {
          priceUpdates.costPrice = item.unitPrice;
        }
        if (item.retailPrice && item.retailPrice > 0) {
          priceUpdates.sellingPrice = item.retailPrice;
          priceUpdates.markedPrice = item.retailPrice;
        }
        if (item.wholesalePrice && item.wholesalePrice > 0) {
          priceUpdates.wholesalePrice = item.wholesalePrice;
        }

        if (item.productId) {
          const prod = await db.products.get(item.productId);
          if (prod) {
            await db.products.update(item.productId, {
              currentStock: Math.round(((prod.currentStock || 0) + item.weightKg) * 100) / 100,
              ...priceUpdates
            });
          }
        } else {
          // Check if product with this exact name or Sinhala name exists
          const allProds = await db.products.toArray();
          const cleanItemName = (item.name || '').trim().toLowerCase();
          const existing = allProds.find(p => {
            const pName = (p.name || '').trim().toLowerCase();
            const pNameSi = (p.nameSi || '').trim().toLowerCase();
            return pName === cleanItemName || pNameSi === cleanItemName ||
                   (cleanItemName.length > 2 && (pName.includes(cleanItemName) || pNameSi.includes(cleanItemName)));
          });

          if (existing) {
            await db.products.update(existing.id, {
              currentStock: Math.round(((existing.currentStock || 0) + item.weightKg) * 100) / 100,
              ...priceUpdates
            });
          } else {
            // Auto create new fresh produce product
            const autoRetail = item.retailPrice || (hasValidPrice ? Math.round(item.unitPrice * 1.25) : 0);
            const autoWholesale = item.wholesalePrice || (hasValidPrice ? Math.round(item.unitPrice * 1.15) : 0);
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

      // Refresh inventory UI if available
      if (window.InventoryManager) {
        InventoryManager.renderInventoryTable().catch(() => {});
        InventoryManager.renderValuationCards().catch(() => {});
      }
      if (window.POSManager) {
        POSManager.renderProductGrid().catch(() => {});
      }
    }

    // 4. If cash was paid immediately (full or advance), log payout & cash drawer reconciliation
    if (paidAmount > 0) {
      await db.farmerPayments.add({
        paymentNo: `FPAY-${Date.now().toString().slice(-6)}`,
        farmerId,
        farmerName,
        intakeId,
        intakeSlipNo: slipNo,
        amount: paidAmount,
        paymentDate: date,
        paymentMethod: 'cash',
        notes: `Immediate payment at vegetable intake (${slipNo})`,
        paidBy: currentUser,
        createdAt: new Date().toISOString()
      });
    }

    if (window.SoundManager) SoundManager.playSuccessChime();

    // Show printed receipt or prompt
    const printPrompt = confirm(
      `✅ එළවළු බාරගැනීම සාර්ථකව සටහන් විය!\n\n` +
      `ගොවියා: ${farmerName}\n` +
      `මුළු බර: ${totalWeight.toFixed(2)} kg\n` +
      `වටිනාකම: ${formatLKR(grandTotal)}\n` +
      `ගෙවූ මුදල: ${formatLKR(paidAmount)}\n` +
      `ගෙවීමට ඇති හිඟ මුදල (ණය): ${formatLKR(balanceAmount)}\n\n` +
      `ගොවියා සඳහා රිසිට්පතක් (Slip) මුද්‍රණය කිරීමට අවශ්‍යද?`
    );

    if (printPrompt) {
      intakeRecord.id = intakeId;
      this.printIntakeSlip(intakeRecord);
    }

    this.resetIntakeForm();
    await this.init();
  },

  // =========================================================
  // VIEW 2: FARMERS DIRECTORY & OUTSTANDING BALANCES
  // =========================================================
  async renderFarmersTable() {
    const tbody = document.getElementById('farmersDirectoryTableBody');
    if (!tbody) return;

    let farmers = await db.farmers.toArray();

    if (this.farmerSearchQuery) {
      const q = this.farmerSearchQuery.toLowerCase().trim();
      const cleanDigits = q.replace(/[^0-9]/g, '');
      farmers = farmers.filter(f => {
        const name = (f.name || '').toLowerCase();
        const code = (f.farmerCode || '').toLowerCase();
        const phone = (f.phone || '').toLowerCase();
        const cleanPhone = (f.phone || '').replace(/[^0-9]/g, '');
        const addr = (f.address || '').toLowerCase();
        return name.includes(q) ||
          code.includes(q) ||
          phone.includes(q) ||
          (cleanDigits && cleanPhone.includes(cleanDigits)) ||
          addr.includes(q);
      });
    }

    // Sort by outstanding balance desc, then name
    farmers.sort((a, b) => (b.outstandingBalance || 0) - (a.outstandingBalance || 0));

    if (farmers.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-slate-500 text-xs">ගොවියන් හමු නොවීය (No farmers registered).</td></tr>`;
      return;
    }

    tbody.innerHTML = farmers.map(f => {
      const bal = Number(f.outstandingBalance || 0);
      const supplied = Number(f.totalSupplied || 0);
      const paid = Number(f.totalPaid || 0);
      const openBal = Number(f.openingBalance || 0);

      return `
        <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 text-xs transition">
          <td class="p-3">
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 bg-slate-800 border border-slate-700 text-emerald-400 font-mono font-bold text-xs rounded">
                ${f.farmerCode || 'G-01'}
              </span>
              <span class="font-bold text-slate-100 text-sm">${f.name}</span>
            </div>
            <div class="text-slate-400 text-[11px] mt-0.5">
              ${f.address || 'ලිපිනය සටහන් කර නැත'}
              ${openBal > 0 ? ` &bull; <span class="text-amber-400 font-mono font-semibold">පැරණි හිඟය: ${formatLKR(openBal)}</span>` : ''}
            </div>
          </td>
          <td class="p-3 font-mono text-slate-300 font-semibold">${f.phone || '-'}</td>
          <td class="p-3 text-right font-mono text-slate-300">${formatLKR(supplied)}</td>
          <td class="p-3 text-right font-mono text-slate-400">${formatLKR(paid)}</td>
          <td class="p-3 text-right font-mono font-black ${bal > 0 ? 'text-amber-400 text-sm' : 'text-emerald-400'}">
            ${formatLKR(bal)}
          </td>
          <td class="p-3 text-right space-x-1.5 whitespace-nowrap">
            ${bal > 0 ? `
              <button type="button" onclick="FarmerManager.openPaymentModal(${f.id})" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition shadow-md shadow-emerald-600/20 inline-flex items-center gap-1 cursor-pointer">
                <span>💵</span> <span>මුදල් ගෙවන්න</span>
              </button>
            ` : `
              <span class="px-2 py-1 bg-slate-800 text-emerald-400 rounded-lg text-[11px] font-bold">ගෙවා නිමයි</span>
            `}
            <button type="button" onclick="FarmerManager.openStatementModal(${f.id})" class="p-1.5 bg-slate-800 hover:bg-sky-600 text-slate-300 hover:text-white rounded-lg transition cursor-pointer" title="ගිණුම් ඉතිහාසය (Statement)">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
            </button>
            <button type="button" onclick="FarmerManager.openFarmerModal(${f.id})" class="p-1.5 bg-slate-800 hover:bg-amber-600 text-slate-300 hover:text-white rounded-lg transition cursor-pointer" title="සංස්කරණය (Edit)">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
            </button>
            <button type="button" onclick="FarmerManager.deleteFarmer(${f.id})" class="p-1.5 bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white rounded-lg transition cursor-pointer" title="මකන්න (Delete)">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </td>
        </tr>
      `;
    }).join('');
  },

  openFarmerModal(id = null, presetQuery = '') {
    const modal = document.getElementById('farmerProfileModal');
    const form = document.getElementById('farmerProfileForm');
    const title = document.getElementById('farmerModalTitle');

    if (!modal) return;
    if (form) form.reset();

    const idInput = document.getElementById('farmerModalIdInput');
    if (idInput) idInput.value = id || '';

    const codeInput = document.getElementById('farmerModalCodeInput');
    const nameInput = document.getElementById('farmerModalNameInput');
    const phoneInput = document.getElementById('farmerModalPhoneInput');
    const addressInput = document.getElementById('farmerModalAddressInput');
    const openBalInput = document.getElementById('farmerModalOpeningBalanceInput');
    const notesInput = document.getElementById('farmerModalNotesInput');

    if (id) {
      if (title) title.textContent = 'ගොවි තොරතුරු සංස්කරණය (Edit Farmer)';
      db.farmers.get(id).then(f => {
        if (!f) return;
        if (codeInput) codeInput.value = f.farmerCode || f.code || '';
        if (nameInput) nameInput.value = f.name || '';
        if (phoneInput) phoneInput.value = f.phone || '';
        if (addressInput) addressInput.value = f.address || '';
        if (openBalInput) openBalInput.value = f.openingBalance || 0;
        if (notesInput) notesInput.value = f.notes || '';
      });
    } else {
      if (title) title.textContent = 'නව ගොවියෙක් ලියාපදිංචිය (Add New Farmer)';
      if (codeInput) codeInput.value = this.generateFarmerCode();
      if (presetQuery) {
        if (/^\d{9,10}$/.test(presetQuery)) {
          if (phoneInput) phoneInput.value = presetQuery;
        } else if (/^g?-?\d+$/i.test(presetQuery)) {
          if (codeInput) codeInput.value = presetQuery.toUpperCase();
        } else {
          if (nameInput) nameInput.value = presetQuery;
        }
      }
      if (openBalInput) openBalInput.value = '';
    }

    modal.classList.remove('hidden');
    if (nameInput && !nameInput.value) nameInput.focus();
    else if (codeInput) codeInput.focus();
  },

  async saveFarmerProfile(event) {
    if (event) event.preventDefault();

    const idInput = document.getElementById('farmerModalIdInput');
    const code = document.getElementById('farmerModalCodeInput')?.value.trim().toUpperCase() || this.generateFarmerCode();
    const name = document.getElementById('farmerModalNameInput')?.value.trim();
    const phone = document.getElementById('farmerModalPhoneInput')?.value.trim() || '';
    const address = document.getElementById('farmerModalAddressInput')?.value.trim() || '';
    const openingBalance = parseFloat(document.getElementById('farmerModalOpeningBalanceInput')?.value) || 0;
    const notes = document.getElementById('farmerModalNotesInput')?.value.trim() || '';

    if (!name) {
      alert('කරුණාකර ගොවියාගේ නම ඇතුළත් කරන්න.');
      return;
    }

    const id = idInput ? idInput.value : '';

    if (id) {
      const f = await db.farmers.get(parseInt(id));
      const oldOpening = Number(f.openingBalance || 0);
      const diff = openingBalance - oldOpening;
      const newOutstanding = Math.max(0, Math.round(((f.outstandingBalance || 0) + diff) * 100) / 100);

      await db.farmers.update(parseInt(id), {
        farmerCode: code,
        name,
        phone,
        address,
        openingBalance,
        outstandingBalance: newOutstanding,
        notes
      });
    } else {
      const newId = await db.farmers.add({
        farmerCode: code,
        name,
        phone,
        address,
        notes,
        openingBalance,
        outstandingBalance: openingBalance,
        totalSupplied: 0,
        totalPaid: 0,
        createdAt: new Date().toISOString()
      });

      // If we were on the intake view, auto-select this newly created farmer
      const newlyCreated = await db.farmers.get(newId);
      if (newlyCreated && this.currentSubView === 'intake') {
        this.selectFarmer(newlyCreated);
      }
    }

    document.getElementById('farmerProfileModal')?.classList.add('hidden');
    await this.cacheFarmers();
    await this.renderSummaryCards();
    await this.renderFarmersTable();
    if (window.SoundManager) SoundManager.playSuccessChime();
  },

  async deleteFarmer(id) {
    const farmer = await db.farmers.get(id);
    if (!farmer) return;

    if ((farmer.outstandingBalance || 0) > 0) {
      if (!confirm(`අවවාදයයි: මෙම ගොවියාට තවමත් ගෙවීමට හිඟ මුදලක් (Rs. ${formatLKR(farmer.outstandingBalance)}) පවතී. මෙම ගොවියා මැකීමට ඔබට සහතිකද?`)) {
        return;
      }
    } else {
      if (!confirm(`ඔබට "${farmer.name}" ගොවි ගිණුම මැකීමට අවශ්‍ය බව තහවුරු කරන්නද?`)) {
        return;
      }
    }

    await db.farmers.delete(id);
    await this.init();
    if (window.SoundManager) SoundManager.playSuccessChime();
  },

  // =========================================================
  // VIEW 3: INTAKE HISTORY & RECALL SLIPS
  // =========================================================
  async renderHistoryTable() {
    const tbody = document.getElementById('farmerHistoryTableBody');
    if (!tbody) return;

    let intakes = await db.farmerIntakes.reverse().toArray();

    if (this.historySearchQuery) {
      const q = this.historySearchQuery.toLowerCase().trim();
      intakes = intakes.filter(i =>
        (i.slipNo && i.slipNo.toLowerCase().includes(q)) ||
        (i.farmerName && i.farmerName.toLowerCase().includes(q)) ||
        (i.farmerPhone && i.farmerPhone.includes(q))
      );
    }

    if (this.historyFilterStatus !== 'all') {
      if (this.historyFilterStatus === 'price_pending') {
        intakes = intakes.filter(i => i.pricePending === true || i.paymentStatus === 'price_pending' || (i.items || []).some(it => it.pricePending === true));
      } else {
        intakes = intakes.filter(i => i.paymentStatus === this.historyFilterStatus);
      }
    }

    if (intakes.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-8 text-slate-500 text-xs">එළවළු බාරගැනීමේ ඉතිහාසයක් නැත (No intake records found).</td></tr>`;
      return;
    }

    tbody.innerHTML = intakes.map(i => {
      const itemsSummary = (i.items || []).map(it => `${it.name} (${it.weightKg}kg)`).join(', ');
      const isPending = i.pricePending === true || i.paymentStatus === 'price_pending' || (i.items || []).some(it => it.pricePending === true);

      const statusBadge = isPending
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-600">⏳ මිල පසුවට (PENDING)</span>`
        : i.paymentStatus === 'paid'
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800">ගෙවා ඇත (PAID)</span>`
        : i.paymentStatus === 'partial'
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-800">අර්ධ (PARTIAL)</span>`
        : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-800">ණයට (UNPAID)</span>`;

      return `
        <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 text-xs transition">
          <td class="p-3 font-mono font-bold text-sky-400">${i.slipNo}</td>
          <td class="p-3">
            <div class="text-slate-200 font-mono text-[11px] font-bold">${i.date} &bull; ${i.time || ''}</div>
            <div class="text-[10px] text-slate-500">කැෂියර්: @${i.receivedBy || 'staff'}</div>
          </td>
          <td class="p-3">
            <div class="font-bold text-slate-100">${i.farmerName}</div>
            <div class="text-[11px] font-mono text-slate-400">${i.farmerPhone || '-'}</div>
          </td>
          <td class="p-3 min-w-[260px] max-w-sm">
            <div class="space-y-1">
              ${(i.items || []).map(it => {
                const itPending = it.pricePending === true;
                return `
                <div class="flex items-center justify-between gap-1 text-[11px] bg-slate-950/80 px-2 py-1 rounded border ${itPending ? 'border-amber-700/70' : 'border-slate-800'}">
                  <span class="font-bold text-slate-100 truncate max-w-[110px]" title="${it.name}">🥕 ${it.name}</span>
                  ${itPending
                    ? `<span class="text-sky-400 font-mono font-bold whitespace-nowrap">${it.weightKg || 0}kg</span>
                       <span class="px-1.5 py-0.5 bg-amber-950 text-amber-300 border border-amber-700 rounded text-[9px] font-sans font-bold">⏳ මිල පසුවට</span>`
                    : `<span class="text-amber-300 font-mono font-bold whitespace-nowrap bg-amber-950/40 px-1 rounded">${it.weightKg || 0}kg &times; Rs. ${Number(it.unitPrice || 0).toFixed(2)}</span>
                       <span class="font-bold text-emerald-400 font-mono whitespace-nowrap">= Rs. ${Number(it.lineTotal || ((it.weightKg || 0) * (it.unitPrice || 0))).toFixed(2)}</span>`
                  }
                </div>
              `;
              }).join('')}
            </div>
            <div class="mt-1 flex items-center justify-between text-[10px] text-sky-400 font-mono font-bold px-1">
              <span>එකතුව (Total Weight):</span>
              <span>${i.totalWeight ? Number(i.totalWeight).toFixed(2) : '-'} kg</span>
            </div>
          </td>
          <td class="p-3 text-right font-mono font-bold ${isPending ? 'text-amber-300' : 'text-slate-100'}">${isPending ? 'මිල නැත' : formatLKR(i.grandTotal)}</td>
          <td class="p-3 text-right font-mono font-bold ${Number(i.balanceAmount) > 0 ? 'text-amber-400' : 'text-slate-500'}">
            ${formatLKR(i.balanceAmount || 0)}
          </td>
          <td class="p-3 text-center">${statusBadge}</td>
          <td class="p-3 text-right space-x-1 whitespace-nowrap">
            ${isPending ? `
              <button type="button" onclick="FarmerManager.openSetPriceModal('${i.id}')" class="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-black transition cursor-pointer shadow-sm" title="මිල යොදන්න / සංස්කරණය (Set Price)">
                💰 මිල දමන්න
              </button>
            ` : ''}
            <button type="button" onclick="FarmerManager.viewIntakeSlipDetails('${i.id}')" class="p-1.5 bg-sky-950/80 hover:bg-sky-900 border border-sky-800 text-sky-300 rounded-lg transition cursor-pointer" title="සම්පූර්ණ විස්තරය බැලීම (View Details)">
              👁️
            </button>
            ${!isPending && Number(i.balanceAmount) > 0 ? `
              <button type="button" onclick="FarmerManager.openPaymentModal(${i.farmerId}, '${i.id}')" class="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition cursor-pointer" title="මුදල් ගෙවන්න">
                ගෙවීම
              </button>
            ` : ''}
            <button type="button" onclick="FarmerManager.openFarmerReturnModal(${i.farmerId}, '${i.id}')" class="px-2 py-1 bg-amber-950/80 hover:bg-amber-900 border border-amber-700 text-amber-300 rounded-lg text-xs font-bold transition cursor-pointer" title="එළවළු ආපසු බාරදීම (Return vegetables)">
              🔄 ආපසු
            </button>
            <button type="button" onclick="FarmerManager.printIntakeSlipById('${i.id}')" class="p-1.5 bg-slate-800 hover:bg-sky-600 text-slate-300 hover:text-white rounded-lg transition cursor-pointer" title="රිසිට්පත මුද්‍රණය (Print Slip)">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
            </button>
            <button type="button" onclick="FarmerManager.deleteIntakeSlip('${i.id}')" class="p-1.5 bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-300 rounded-lg transition cursor-pointer" title="මකා දැමීම (Delete Slip)">
              🗑️
            </button>
          </td>
        </tr>
      `;
    }).join('');
  },

  // View full intake slip details modal
  async viewIntakeSlipDetails(id) {
    const intake = await db.farmerIntakes.get(id);
    if (!intake) {
      alert('Intake slip not found.');
      return;
    }

    const modal = document.getElementById('farmerIntakeDetailModal');
    if (!modal) return;

    document.getElementById('intakeDetailSlipNo').textContent = intake.slipNo || '---';
    document.getElementById('intakeDetailDate').textContent = `${intake.date} ${intake.time || ''}`;
    document.getElementById('intakeDetailFarmer').textContent = `${intake.farmerName} (${intake.farmerPhone || '-'})`;
    document.getElementById('intakeDetailStaff').textContent = `@${intake.receivedBy || 'Staff'}`;
    document.getElementById('intakeDetailGrandTotal').textContent = formatLKR(intake.grandTotal || 0);
    document.getElementById('intakeDetailPaid').textContent = formatLKR(intake.paidAmount || 0);
    document.getElementById('intakeDetailBalance').textContent = formatLKR(intake.balanceAmount || 0);
    document.getElementById('intakeDetailPrintBtn').onclick = () => this.printIntakeSlipById(intake.id);

    const tbody = document.getElementById('intakeDetailItemsTableBody');
    if (tbody) {
      tbody.innerHTML = (intake.items || []).map((it, idx) => `
        <tr class="border-b border-slate-800 text-xs">
          <td class="p-2.5 text-slate-400 font-mono">${idx + 1}</td>
          <td class="p-2.5 font-bold text-slate-100">${it.name}</td>
          <td class="p-2.5 text-right font-mono text-sky-400 font-bold">${it.weightKg} kg</td>
          <td class="p-2.5 text-right font-mono text-amber-300 font-bold">Rs. ${Number(it.unitPrice).toFixed(2)}</td>
          <td class="p-2.5 text-right font-mono text-emerald-400 font-black">Rs. ${Number(it.lineTotal || (it.weightKg * it.unitPrice)).toFixed(2)}</td>
          <td class="p-2.5 text-right font-mono text-slate-400">${it.retailPrice ? 'Rs. ' + Number(it.retailPrice).toFixed(2) : '-'}</td>
        </tr>
      `).join('');
    }

    modal.classList.remove('hidden');
  },

  // Toggle between Slips view and Vegetable Ledger view
  switchHistoryView(mode) {
    this.historyViewMode = mode;
    const slipsView = document.getElementById('farmerHistorySlipsView');
    const vegView = document.getElementById('farmerHistoryVegView');
    const btnSlips = document.getElementById('farmerHistTab_slips');
    const btnVeg = document.getElementById('farmerHistTab_veg');

    if (mode === 'slips') {
      if (slipsView) slipsView.classList.remove('hidden');
      if (vegView) vegView.classList.add('hidden');
      if (btnSlips) {
        btnSlips.className = 'px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 bg-sky-600 text-white shadow-md shadow-sky-600/30';
      }
      if (btnVeg) {
        btnVeg.className = 'px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 text-slate-400 hover:text-white hover:bg-slate-800';
      }
      this.renderHistoryTable();
    } else {
      if (slipsView) slipsView.classList.add('hidden');
      if (vegView) vegView.classList.remove('hidden');
      if (btnSlips) {
        btnSlips.className = 'px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 text-slate-400 hover:text-white hover:bg-slate-800';
      }
      if (btnVeg) {
        btnVeg.className = 'px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 bg-sky-600 text-white shadow-md shadow-sky-600/30';
      }
      this.populateVegHistoryFarmersFilter();
      this.renderVegetablesLedgerTable();
    }
  },

  async populateVegHistoryFarmersFilter() {
    const sel = document.getElementById('vegHistoryFarmerFilter');
    if (!sel || sel.children.length > 1) return;
    const farmers = await db.farmers.toArray();
    farmers.forEach(f => {
      const opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = `${f.name} (${f.phone || ''})`;
      sel.appendChild(opt);
    });
  },

  // Vegetable-by-Vegetable History Ledger (ගොවීන්ගෙන් ගෙනාපු එළවළු වර්ග, ගත් මිල, බර සහ දිනය ඉතිහාසය)
  async renderVegetablesLedgerTable() {
    const tbody = document.getElementById('farmerVegLedgerTableBody');
    if (!tbody) return;

    let intakes = await db.farmerIntakes.reverse().toArray();

    // Flatten all items across intakes with parent metadata
    let rows = [];
    intakes.forEach(i => {
      (i.items || []).forEach(it => {
        rows.push({
          intakeId: i.id,
          slipNo: i.slipNo,
          date: i.date,
          time: i.time,
          farmerId: i.farmerId,
          farmerName: i.farmerName,
          farmerPhone: i.farmerPhone,
          receivedBy: i.receivedBy,
          name: it.name,
          weightKg: Number(it.weightKg || it.weight || 0),
          unitPrice: Number(it.unitPrice || 0),
          lineTotal: Number(it.lineTotal || ((it.weightKg || 0) * (it.unitPrice || 0))),
          retailPrice: it.retailPrice ? Number(it.retailPrice) : null,
          wholesalePrice: it.wholesalePrice ? Number(it.wholesalePrice) : null
        });
      });
    });

    // Filter by search query (e.g. vegetable name)
    const vegQuery = (this.vegSearchQuery || '').toLowerCase().trim();
    if (vegQuery) {
      rows = rows.filter(r =>
        (r.name && r.name.toLowerCase().includes(vegQuery)) ||
        (r.farmerName && r.farmerName.toLowerCase().includes(vegQuery)) ||
        (r.slipNo && r.slipNo.toLowerCase().includes(vegQuery))
      );
    }

    // Filter by Farmer
    if (this.vegFilterFarmerId && this.vegFilterFarmerId !== 'all') {
      rows = rows.filter(r => String(r.farmerId) === String(this.vegFilterFarmerId));
    }

    // Filter by From Date
    if (this.vegFilterFromDate) {
      rows = rows.filter(r => r.date >= this.vegFilterFromDate);
    }
    // Filter by To Date
    if (this.vegFilterToDate) {
      rows = rows.filter(r => r.date <= this.vegFilterToDate);
    }

    // Update KPI stats
    const totalWeight = rows.reduce((s, r) => s + r.weightKg, 0);
    const totalCost = rows.reduce((s, r) => s + r.lineTotal, 0);
    const avgPrice = totalWeight > 0 ? (totalCost / totalWeight) : 0;

    const elWeight = document.getElementById('vegLedgerTotalWeight');
    const elCost = document.getElementById('vegLedgerTotalCost');
    const elAvg = document.getElementById('vegLedgerAvgPrice');
    const elCount = document.getElementById('vegLedgerRowCount');

    if (elWeight) elWeight.textContent = `${totalWeight.toFixed(2)} kg`;
    if (elCost) elCost.textContent = formatLKR(totalCost);
    if (elAvg) elAvg.textContent = `Rs. ${avgPrice.toFixed(2)} / kg`;
    if (elCount) elCount.textContent = `${rows.length} records`;

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-8 text-slate-500 text-xs">එළවළු දත්ත කිසිවක් හමු නොවීය (No vegetable records found).</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(r => `
      <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 text-xs transition">
        <td class="p-3 font-mono text-slate-300">
          <div class="font-bold">${r.date}</div>
          <div class="text-[10px] text-slate-500">${r.time || ''}</div>
        </td>
        <td class="p-3">
          <div class="font-bold text-slate-100">${r.farmerName}</div>
          <div class="text-[10px] text-slate-400 font-mono">${r.farmerPhone || '-'}</div>
        </td>
        <td class="p-3">
          <div class="font-extrabold text-amber-300 text-sm flex items-center gap-1.5">
            <span>🥕</span> <span>${r.name}</span>
          </div>
        </td>
        <td class="p-3 text-right font-mono font-bold text-sky-400 text-sm">
          ${r.weightKg.toFixed(2)} kg
        </td>
        <td class="p-3 text-right font-mono font-black text-amber-400 text-sm bg-amber-950/20">
          Rs. ${r.unitPrice.toFixed(2)}
        </td>
        <td class="p-3 text-right font-mono font-black text-emerald-400 text-sm">
          ${formatLKR(r.lineTotal)}
        </td>
        <td class="p-3 font-mono text-sky-400 text-[11px] font-bold">
          ${r.slipNo}
        </td>
        <td class="p-3 text-right">
          <button type="button" onclick="FarmerManager.viewIntakeSlipDetails('${r.intakeId}')" class="px-2 py-1 bg-slate-800 hover:bg-sky-600 text-slate-200 hover:text-white rounded-lg text-xs font-bold transition cursor-pointer">
            👁️ ස්ලිප් එක
          </button>
        </td>
      </tr>
    `).join('');
  },

  // =========================================================
  // VIEW 4: CASH PAYOUTS / SETTLEMENT HISTORY
  // =========================================================
  async renderPaymentsTable() {
    const tbody = document.getElementById('farmerPaymentsTableBody');
    if (!tbody) return;

    const payments = await db.farmerPayments.reverse().toArray();

    if (payments.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8 text-slate-500 text-xs">තවම මුදල් ගෙවීම් වාර්තා වී නැත (No payments recorded yet).</td></tr>`;
      return;
    }

    tbody.innerHTML = payments.map(p => `
      <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 text-xs transition">
        <td class="p-3 font-mono font-bold text-emerald-400">${p.paymentNo}</td>
        <td class="p-3 font-mono text-slate-300">${p.paymentDate}</td>
        <td class="p-3 font-bold text-slate-100">${p.farmerName}</td>
        <td class="p-3 text-right font-mono font-black text-emerald-400 text-sm">${formatLKR(p.amount)}</td>
        <td class="p-3 text-center">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-sky-300 border border-slate-700">
            ${(p.paymentMethod || 'cash').toUpperCase()}
          </span>
        </td>
        <td class="p-3 text-slate-400 text-[11px]">${p.notes || (p.intakeSlipNo ? `Slip: ${p.intakeSlipNo}` : '-')}</td>
        <td class="p-3 text-right space-x-1 whitespace-nowrap">
          <span class="text-[10px] text-slate-500 font-mono mr-2">@${p.paidBy || 'staff'}</span>
          <button type="button" onclick="FarmerManager.printPaymentVoucherById('${p.id}')" class="p-1.5 bg-slate-800 hover:bg-emerald-600 text-slate-300 hover:text-white rounded-lg transition cursor-pointer" title="වවුචරය මුද්‍රණය (Print Voucher)">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
          </button>
        </td>
      </tr>
    `).join('');
  },

  // =========================================================
  // CASH SETTLEMENT / PAYOUT MODAL
  // =========================================================
  async openPaymentModal(farmerId, specificIntakeId = null) {
    const farmer = await db.farmers.get(farmerId);
    if (!farmer) return;

    this.selectedFarmerForPayment = farmer;

    const modal = document.getElementById('farmerSettlementModal');
    if (!modal) return;

    document.getElementById('settleFarmerId').value = farmer.id;
    document.getElementById('settleSpecificIntakeId').value = specificIntakeId || '';
    document.getElementById('settleFarmerName').textContent = farmer.name;
    document.getElementById('settleFarmerPhone').textContent = farmer.phone || 'දුරකථන අංකයක් නැත';
    document.getElementById('settleFarmerTotalDue').textContent = formatLKR(farmer.outstandingBalance || 0);

    const amountInput = document.getElementById('settleAmountInput');
    if (amountInput) {
      if (specificIntakeId) {
        const intake = await db.farmerIntakes.get(specificIntakeId);
        amountInput.value = intake ? intake.balanceAmount : (farmer.outstandingBalance || 0);
      } else {
        amountInput.value = farmer.outstandingBalance || 0;
      }
    }

    const dateInput = document.getElementById('settlePaymentDate');
    if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);

    const notesInput = document.getElementById('settleNotesInput');
    if (notesInput) notesInput.value = '';

    modal.classList.remove('hidden');
    setTimeout(() => { if (amountInput) amountInput.focus(); }, 50);
  },

  processPaymentSettlement(event) {
    if (event) {
      if (typeof event.preventDefault === 'function') event.preventDefault();
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
    }
    return this.processFarmerPayment(event);
  },

  async processFarmerPayment(event) {
    if (event) {
      if (typeof event.preventDefault === 'function') event.preventDefault();
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
    }

    const farmerId = parseInt(document.getElementById('settleFarmerId')?.value);
    const specificIntakeId = document.getElementById('settleSpecificIntakeId')?.value;
    const amount = parseFloat(document.getElementById('settleAmountInput')?.value) || 0;
    const paymentDate = document.getElementById('settlePaymentDate')?.value || new Date().toISOString().slice(0, 10);
    const notes = document.getElementById('settleNotesInput')?.value.trim() || '';

    if (isNaN(farmerId)) {
      alert('කරුණාකර වලංගු ගොවියෙකු තෝරන්න.');
      return false;
    }

    if (amount <= 0) {
      alert('කරුණාකර වලංගු මුදලක් ඇතුළත් කරන්න (Please enter valid payment amount).');
      return false;
    }

    const farmer = await db.farmers.get(farmerId);
    if (!farmer) {
      alert('ගොවි ගිණුම හමු නොවීය.');
      return false;
    }

    const currentUser = (window.AuthManager && AuthManager.currentUser) ? AuthManager.currentUser.username : 'cashier';
    const paymentNo = `FPAY-${Date.now().toString().slice(-6)}`;

    // 1. Deduct farmer balance
    const newBal = Math.max(0, Math.round(((farmer.outstandingBalance || 0) - amount) * 100) / 100);
    const newPaid = Math.round(((farmer.totalPaid || 0) + amount) * 100) / 100;
    await db.farmers.update(farmerId, {
      outstandingBalance: newBal,
      totalPaid: newPaid
    });

    // 2. Allocate payment to unpaid intake slips
    let remainingToAllocate = amount;
    const allIntakes = await db.farmerIntakes.where('farmerId').equals(farmerId).toArray();
    // Sort oldest first
    allIntakes.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    for (const intake of allIntakes) {
      if (remainingToAllocate <= 0) break;
      const due = Number(intake.balanceAmount || 0);
      if (due > 0) {
        const payForThis = Math.min(due, remainingToAllocate);
        const updatedPaid = (intake.paidAmount || 0) + payForThis;
        const updatedBal = Math.max(0, due - payForThis);
        const updatedStatus = updatedBal === 0 ? 'paid' : 'partial';

        await db.farmerIntakes.update(intake.id, {
          paidAmount: Math.round(updatedPaid * 100) / 100,
          balanceAmount: Math.round(updatedBal * 100) / 100,
          paymentStatus: updatedStatus
        });

        remainingToAllocate -= payForThis;
      }
    }

    // 3. Record in farmer payments ledger
    const paymentRecord = {
      paymentNo,
      farmerId,
      farmerName: farmer.name,
      amount,
      paymentDate,
      paymentMethod: 'cash',
      intakeId: specificIntakeId || 'batch',
      notes,
      paidBy: currentUser,
      createdAt: new Date().toISOString()
    };
    const paymentId = await db.farmerPayments.add(paymentRecord);

    document.getElementById('farmerSettlementModal')?.classList.add('hidden');
    if (window.SoundManager) SoundManager.playSuccessChime();

    const doPrint = confirm(
      `✅ මුදල් ගෙවීම සාර්ථකයි!\n\n` +
      `ගොවියා: ${farmer.name}\n` +
      `ගෙවූ මුදල: ${formatLKR(amount)}\n` +
      `ඉතිරි හිඟ මුදල: ${formatLKR(newBal)}\n\n` +
      `ගොවියාට ගෙවීම් වවුචරයක් (Voucher) මුද්‍රණය කිරීමට අවශ්‍යද?`
    );

    if (doPrint) {
      paymentRecord.id = paymentId;
      paymentRecord.remainingBalance = newBal;
      this.printPaymentVoucher(paymentRecord);
    }

    await this.init();
  },

  // =========================================================
  // STATEMENT MODAL (Chronological Intake + Payment History)
  // =========================================================
  async openStatementModal(farmerId) {
    const farmer = await db.farmers.get(farmerId);
    if (!farmer) return;

    const modal = document.getElementById('farmerStatementModal');
    if (!modal) return;

    document.getElementById('stmtFarmerName').textContent = farmer.name;
    document.getElementById('stmtFarmerPhone').textContent = farmer.phone || '-';
    document.getElementById('stmtFarmerAddress').textContent = farmer.address || '-';
    document.getElementById('stmtTotalSupplied').textContent = formatLKR(farmer.totalSupplied || 0);
    document.getElementById('stmtTotalPaid').textContent = formatLKR(farmer.totalPaid || 0);
    document.getElementById('stmtOutstanding').textContent = formatLKR(farmer.outstandingBalance || 0);

    const intakes = await db.farmerIntakes.where('farmerId').equals(farmerId).toArray();
    const payments = await db.farmerPayments.where('farmerId').equals(farmerId).toArray();

    // Combine into single ledger
    const ledger = [];

    if (farmer.openingBalance && Number(farmer.openingBalance) > 0) {
      ledger.push({
        date: farmer.createdAt ? farmer.createdAt.slice(0, 10) : 'Opening',
        type: 'OPENING',
        ref: 'START-BAL',
        desc: 'පැරණි හිඟ මුදල (Opening Credit Balance)',
        debit: 0,
        credit: Number(farmer.openingBalance)
      });
    }

    intakes.forEach(i => {
      ledger.push({
        date: i.date,
        type: 'INTAKE',
        ref: i.slipNo,
        desc: `එළවළු බාරගැනීම (${i.totalWeight}kg)`,
        debit: 0,
        credit: i.grandTotal // supermarket owes farmer
      });
    });

    payments.forEach(p => {
      ledger.push({
        date: p.paymentDate,
        type: 'PAYMENT',
        ref: p.paymentNo,
        desc: `මුදල් ගෙවීම (${p.paymentMethod || 'cash'})`,
        debit: p.amount, // supermarket paid farmer
        credit: 0
      });
    });

    ledger.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const tbody = document.getElementById('stmtLedgerTableBody');
    if (tbody) {
      let runningBalance = 0;
      tbody.innerHTML = ledger.map(row => {
        runningBalance = runningBalance + row.credit - row.debit;
        return `
          <tr class="border-b border-slate-800 text-xs hover:bg-slate-800/40 font-mono">
            <td class="p-2.5 text-slate-400">${row.date}</td>
            <td class="p-2.5 font-bold ${row.type === 'INTAKE' ? 'text-sky-400' : 'text-emerald-400'}">${row.type}</td>
            <td class="p-2.5 text-slate-300 font-sans">${row.desc} &bull; <span class="font-mono text-slate-500">${row.ref}</span></td>
            <td class="p-2.5 text-right font-bold text-sky-400">${row.credit > 0 ? formatLKR(row.credit) : '-'}</td>
            <td class="p-2.5 text-right font-bold text-emerald-400">${row.debit > 0 ? formatLKR(row.debit) : '-'}</td>
            <td class="p-2.5 text-right font-bold ${runningBalance > 0 ? 'text-amber-400' : 'text-slate-400'}">${formatLKR(runningBalance)}</td>
          </tr>
        `;
      }).join('');
    }

    modal.classList.remove('hidden');
  },

  // =========================================================
  // PRINTING: THERMAL SLIPS & PAYMENT VOUCHERS
  // =========================================================
  async printIntakeSlipById(id) {
    let intake = await db.farmerIntakes.get(id);
    if (!intake && !isNaN(Number(id))) {
      intake = await db.farmerIntakes.get(Number(id));
    }
    if (intake) this.printIntakeSlip(intake);
  },

  async printPaymentVoucherById(id) {
    let payment = await db.farmerPayments.get(id);
    if (!payment && !isNaN(Number(id))) {
      payment = await db.farmerPayments.get(Number(id));
    }
    if (!payment) return;
    const farmer = await db.farmers.get(payment.farmerId);
    payment.remainingBalance = farmer ? farmer.outstandingBalance : 0;
    this.printPaymentVoucher(payment);
  },

  async printIntakeSlip(intake) {
    if (!intake) return;
    const storeName = await getSetting('store_name', 'SUPERMARKET');
    const storeNameSi = await getSetting('store_name_si', '');
    const phone = await getSetting('store_phone', '');
    const address = await getSetting('store_address', '');
    const thermalWidth = await getSetting('thermal_width', '80mm');

    const isSlipPending = intake.pricePending === true || intake.paymentStatus === 'price_pending' || (intake.items || []).some(it => it.pricePending === true);
    const itemsHtml = (intake.items || []).map(i => `
      <tr style="border-bottom: 1px dashed #ccc;">
        <td style="padding: 3px 0; text-align: left; font-weight: 600;">${i.name}</td>
        <td style="padding: 3px 0; text-align: center; font-weight: 700;">${Number(i.weightKg || 0).toFixed(2)}kg</td>
        <td style="padding: 3px 0; text-align: right;">${i.pricePending ? 'Pending' : formatLKR(i.unitPrice)}</td>
        <td style="padding: 3px 0; text-align: right; font-weight: bold;">${i.pricePending ? 'Pending' : formatLKR(i.lineTotal)}</td>
      </tr>
    `).join('');

    const html = `
      <div style="text-align: center; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans Sinhala', 'Iskoola Pota', Arial, sans-serif; font-size: 11px; line-height: 1.35; color: #000; padding: 4px;">
        <h2 style="font-size: 15px; margin: 0; font-weight: 900; text-transform: uppercase;">${storeName}</h2>
        ${storeNameSi ? `<div style="font-size: 11px; font-weight: 700;">${storeNameSi}</div>` : ''}
        ${address ? `<div style="font-size: 10px;">${address}</div>` : ''}
        ${phone ? `<div style="font-size: 10px; font-weight: bold;">Tel: ${phone}</div>` : ''}
        
        <div style="border-top: 1.5px dashed #000; border-bottom: 1.5px dashed #000; margin: 6px 0; padding: 4px 0; font-weight: 900; font-size: 12px;">
          FARMER PRODUCE INTAKE SLIP${isSlipPending ? ' (PRICE PENDING)' : ''}<br>
          <span style="font-size: 10px; font-weight: bold;">(එළවළු බාරගැනීමේ රිසිට්පත)${intake.source === 'mobile_collection' ? ' [Mobile]' : ''}</span>
        </div>

        <div style="text-align: left; font-size: 10.5px; margin-bottom: 6px; line-height: 1.4;">
          <div>Slip No: <strong style="font-size: 11px;">${intake.slipNo}</strong></div>
          <div>Date/Time: <strong>${intake.date} ${intake.time || ''}</strong></div>
          <div>Farmer: <strong>${intake.farmerName}</strong> ${intake.farmerPhone ? `(${intake.farmerPhone})` : ''}</div>
          <div>Received By: @${intake.receivedBy || 'staff'}</div>
        </div>

        <table style="width: 100%; border-collapse: collapse; font-size: 10.5px; margin-bottom: 6px;">
          <thead>
            <tr style="border-bottom: 1.5px solid #000;">
              <th style="text-align: left; padding: 2px 0;">Item</th>
              <th style="text-align: center; padding: 2px 0;">KG</th>
              <th style="text-align: right; padding: 2px 0;">Rate</th>
              <th style="text-align: right; padding: 2px 0;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>

        <div style="border-top: 1.5px solid #000; padding-top: 4px; font-size: 11px;">
          <div style="display: flex; justify-content: space-between; padding: 1px 0;">
            <span>Total Weight:</span>
            <strong>${intake.totalWeight ? Number(intake.totalWeight).toFixed(2) : '-'} kg</strong>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: 900; margin: 3px 0; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; padding: 3px 0;">
            <span>GRAND TOTAL:</span>
            <span>${formatLKR(intake.grandTotal)}</span>
          </div>
          <div style="display: flex; justify-content: space-between; padding: 1px 0;">
            <span>Paid Cash Now:</span>
            <strong style="color: #000;">${formatLKR(intake.paidAmount || 0)}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 12px; font-weight: 900; border-top: 1px dashed #000; margin-top: 3px; padding-top: 3px;">
            <span>Balance Due (ණය):</span>
            <span>${formatLKR(intake.balanceAmount || 0)}</span>
          </div>
        </div>

        <div style="margin-top: 14px; border-top: 1px dashed #000; padding-top: 6px; font-size: 9.5px; text-align: center;">
          <div>Please present this slip when collecting cash payout.</div>
          <div style="margin-top: 2px; font-weight: bold;">මුදල් ලබාගැනීමට පැමිණෙන විට කරුණාකර මෙම රිසිට්පත රැගෙන එන්න.</div>
          <div style="margin-top: 6px; font-size: 8.5px; color: #333;">DSK Supermarket POS</div>
        </div>
      </div>
    `;

    this._printContent(html, thermalWidth, `Intake Slip - ${intake.slipNo}`);
  },

  async printPaymentVoucher(payment) {
    if (!payment) return;
    const storeName = await getSetting('store_name', 'SUPERMARKET');
    const phone = await getSetting('store_phone', '');
    const thermalWidth = await getSetting('thermal_width', '80mm');

    const html = `
      <div style="text-align: center; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans Sinhala', 'Iskoola Pota', Arial, sans-serif; font-size: 11px; line-height: 1.35; color: #000; padding: 4px;">
        <h2 style="font-size: 15px; margin: 0; font-weight: 900; text-transform: uppercase;">${storeName}</h2>
        ${phone ? `<div style="font-size: 10px; font-weight: bold;">Tel: ${phone}</div>` : ''}

        <div style="border-top: 1.5px dashed #000; border-bottom: 1.5px dashed #000; margin: 6px 0; padding: 4px 0; font-weight: 900; font-size: 12px;">
          FARMER CASH PAYMENT VOUCHER<br>
          <span style="font-size: 10px; font-weight: bold;">(ගොවි මුදල් ගෙවීමේ වවුචරය)</span>
        </div>

        <div style="text-align: left; font-size: 10.5px; margin-bottom: 8px; line-height: 1.4;">
          <div>Voucher No: <strong style="font-size: 11px;">${payment.paymentNo}</strong></div>
          <div>Date: <strong>${payment.paymentDate}</strong></div>
          <div>Paid To: <strong>${payment.farmerName}</strong></div>
          <div>Method: <strong>${(payment.paymentMethod || 'CASH').toUpperCase()}</strong></div>
          <div>Paid By: @${payment.paidBy || 'staff'}</div>
        </div>

        <div style="border: 2px solid #000; padding: 8px; margin-bottom: 8px; font-size: 14px; font-weight: 900;">
          AMOUNT PAID: ${formatLKR(payment.amount)}
        </div>

        ${payment.remainingBalance !== undefined ? `
          <div style="text-align: right; font-size: 11px; margin-bottom: 10px;">
            Remaining Farmer Balance Due: <strong>${formatLKR(payment.remainingBalance)}</strong>
          </div>
        ` : ''}

        <div style="margin-top: 25px; display: flex; justify-content: space-between; font-size: 9.5px;">
          <div style="border-top: 1px solid #000; width: 42%; text-align: center; padding-top: 2px;">
            Cashier Signature
          </div>
          <div style="border-top: 1px solid #000; width: 42%; text-align: center; padding-top: 2px;">
            Farmer Signature
          </div>
        </div>

        <div style="margin-top: 12px; font-size: 8.5px; color: #333; text-align: center;">
          DSK Supermarket POS
        </div>
      </div>
    `;

    this._printContent(html, thermalWidth, `Payment Voucher - ${payment.paymentNo}`);
  },

  // =========================================================
  // DELETE MISTAKEN FARMER INTAKE SLIP
  // =========================================================
  async deleteIntakeSlip(intakeId) {
    let intake = await db.farmerIntakes.get(intakeId);
    if (!intake && !isNaN(Number(intakeId))) intake = await db.farmerIntakes.get(Number(intakeId));
    if (!intake) return;

    AuthManager.requireAdminAuth({
      actionName: 'Delete Farmer Intake Slip',
      actionDesc: `Permanently delete intake slip ${intake.slipNo} for farmer ${intake.farmerName}`,
      requiredPerm: 'allowDelete',
      onAuthorized: async () => {
        const msg = `⚠️ අවවාදයයි (Warning):\n\nමෙම එළවළු බාරගැනීමේ බිල (${intake.slipNo}) මකා දමනවාද?\n\n- ගොවියාගේ ශේෂයෙන් රු. ${formatLKR(intake.balanceAmount || 0)} අඩු වේ.\n- එළවළු තොගය (Stock) Inventory එකෙන් අඩු වේ.\n\nමෙය ආපසු හැරවිය නොහැක.`;
        if (!confirm(msg)) return;

        try {
          // 1. Reverse stock
          if (intake.items && Array.isArray(intake.items)) {
            for (const it of intake.items) {
              const qty = Number(it.weightKg || 0);
              if (it.productId) {
                const prod = await db.products.get(it.productId);
                if (prod) {
                  const newStk = Math.max(0, Math.round(((prod.currentStock || 0) - qty) * 100) / 100);
                  await db.products.update(it.productId, { currentStock: newStk });
                }
              }
            }
          }

          // 2. Reverse farmer balance
          if (intake.farmerId) {
            const farmer = await db.farmers.get(intake.farmerId);
            if (farmer) {
              const revDue = Number(intake.balanceAmount || 0);
              const revTotal = Number(intake.grandTotal || 0);
              const newBal = Math.max(0, Math.round(((farmer.outstandingBalance || 0) - revDue) * 100) / 100);
              const newSupplied = Math.max(0, Math.round(((farmer.totalSupplied || 0) - revTotal) * 100) / 100);
              await db.farmers.update(intake.farmerId, {
                outstandingBalance: newBal,
                totalSupplied: newSupplied
              });
            }
          }

          // 3. Delete intake
          await db.farmerIntakes.delete(intake.id || intakeId);

          if (window.SoundManager) SoundManager.playSuccessChime();
          alert(`බිල (${intake.slipNo}) සාර්ථකව මකා දමන ලදී! (Intake slip deleted and stock/balance reversed)`);

          await this.renderSummaryCards();
          await this.renderHistoryTable();
          await this.renderFarmersTable();
          if (window.InventoryManager) InventoryManager.renderInventoryTable();
        } catch (err) {
          console.error('Error deleting farmer intake:', err);
          alert('Error: ' + err.message);
        }
      }
    });
  },

  // =========================================================
  // FARMER RETURN (එළවළු ආපසු බාරදීම - Spoilage / Excess Return)
  // =========================================================
  async openFarmerReturnModal(farmerId, intakeId) {
    let farmer = null;
    if (farmerId) farmer = await db.farmers.get(farmerId);
    let intake = null;
    if (intakeId) {
      intake = await db.farmerIntakes.get(intakeId);
      if (!intake && !isNaN(Number(intakeId))) intake = await db.farmerIntakes.get(Number(intakeId));
    }

    const modal = document.getElementById('farmerReturnModal');
    if (!modal) return;

    this.selectedFarmerForReturn = farmer ? farmer.id : (intake ? intake.farmerId : null);

    const farmerNameEl = document.getElementById('farmerReturnFarmerName');
    const farmerIdInput = document.getElementById('farmerReturnFarmerId');
    const vegSelect = document.getElementById('farmerReturnVegSelect');
    const weightInput = document.getElementById('farmerReturnWeightInput');
    const rateInput = document.getElementById('farmerReturnRateInput');
    const reasonInput = document.getElementById('farmerReturnReasonInput');
    const dateInput = document.getElementById('farmerReturnDateInput');

    if (farmerNameEl) farmerNameEl.textContent = farmer ? `${farmer.name} (Due: ${formatLKR(farmer.outstandingBalance || 0)})` : (intake ? intake.farmerName : 'Select Farmer');
    if (farmerIdInput) farmerIdInput.value = this.selectedFarmerForReturn || '';

    // Populate vegetable select options from intake or inventory
    if (vegSelect) {
      let optionsHtml = '';
      if (intake && intake.items && intake.items.length > 0) {
        optionsHtml = intake.items.map(it => `
          <option value="${it.name}" data-prod-id="${it.productId || ''}" data-rate="${it.unitPrice || 0}">
            ${it.name} (Intake Rate: Rs. ${it.unitPrice} / kg)
          </option>
        `).join('');
      } else {
        const allProds = await db.products.toArray();
        const fresh = allProds.filter(p => (p.category && p.category.toLowerCase().includes('fresh')) || p.unit === 'kg');
        optionsHtml = fresh.map(p => `
          <option value="${p.name}" data-prod-id="${p.id}" data-rate="${p.costPrice || p.sellingPrice || 0}">
            ${p.name} (Cost: Rs. ${p.costPrice} / kg)
          </option>
        `).join('');
      }
      vegSelect.innerHTML = optionsHtml;
      if (vegSelect.options.length > 0) {
        const firstRate = vegSelect.options[0].getAttribute('data-rate');
        if (rateInput && firstRate) rateInput.value = firstRate;
      }
      vegSelect.onchange = function() {
        const opt = vegSelect.options[vegSelect.selectedIndex];
        if (opt && rateInput) rateInput.value = opt.getAttribute('data-rate') || 0;
      };
    }

    if (weightInput) weightInput.value = '';
    if (reasonInput) reasonInput.value = 'නරක් වූ නිසා / ඉතිරි වූ නිසා ආපසු බාරදීම (Unsold / Spoilage Return)';
    if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);

    modal.classList.remove('hidden');
    if (weightInput) weightInput.focus();
  },

  async saveFarmerReturn(e) {
    if (e) e.preventDefault();
    const farmerId = parseInt(document.getElementById('farmerReturnFarmerId')?.value);
    if (!farmerId || isNaN(farmerId)) {
      alert('කරුණාකර ගොවියා තෝරන්න (Please select a farmer).');
      return;
    }

    const farmer = await db.farmers.get(farmerId);
    if (!farmer) {
      alert('Farmer record not found.');
      return;
    }

    const vegSelect = document.getElementById('farmerReturnVegSelect');
    const selectedOpt = vegSelect ? vegSelect.options[vegSelect.selectedIndex] : null;
    const vegName = vegSelect ? vegSelect.value : '';
    const prodId = selectedOpt ? parseInt(selectedOpt.getAttribute('data-prod-id')) : null;

    const returnWeight = parseFloat(document.getElementById('farmerReturnWeightInput')?.value) || 0;
    const returnRate = parseFloat(document.getElementById('farmerReturnRateInput')?.value) || 0;
    const reason = document.getElementById('farmerReturnReasonInput')?.value.trim() || 'Returned to Farmer';
    const date = document.getElementById('farmerReturnDateInput')?.value || new Date().toISOString().slice(0, 10);

    if (returnWeight <= 0) {
      alert('කරුණාකර ආපසු දෙන බර (kg) ඇතුළත් කරන්න (Please enter return weight > 0 kg).');
      return;
    }

    const returnTotal = Math.round((returnWeight * returnRate) * 100) / 100;
    const returnNo = 'FRET-' + Date.now().toString().slice(-6);
    const currentUser = (window.AuthManager && AuthManager.currentUser) ? AuthManager.currentUser.username : 'Staff';

    // 1. Deduct from Inventory Stock
    if (prodId) {
      const prod = await db.products.get(prodId);
      if (prod) {
        const newStock = Math.max(0, Math.round(((prod.currentStock || 0) - returnWeight) * 100) / 100);
        await db.products.update(prodId, { currentStock: newStock });
      }
    } else {
      const allProds = await db.products.toArray();
      const match = allProds.find(p => p.name.toLowerCase() === vegName.toLowerCase());
      if (match) {
        const newStock = Math.max(0, Math.round(((match.currentStock || 0) - returnWeight) * 100) / 100);
        await db.products.update(match.id, { currentStock: newStock });
      }
    }

    // 2. Deduct from Farmer Payable Balance
    const currentBal = Number(farmer.outstandingBalance || 0);
    const newBal = Math.max(0, Math.round((currentBal - returnTotal) * 100) / 100);
    await db.farmers.update(farmerId, {
      outstandingBalance: newBal
    });

    // 3. Save to farmerReturns collection
    const returnRecord = {
      returnNo,
      farmerId: farmer.id,
      farmerName: farmer.name,
      farmerPhone: farmer.phone || '',
      produceName: vegName,
      weightKg: returnWeight,
      rate: returnRate,
      totalAmount: returnTotal,
      reason,
      date,
      time: new Date().toTimeString().slice(0, 5),
      recordedBy: currentUser,
      timestamp: new Date().toISOString()
    };

    if (db.farmerReturns) {
      await db.farmerReturns.add(returnRecord);
    }

    document.getElementById('farmerReturnModal')?.classList.add('hidden');
    await this.renderSummaryCards();
    await this.renderHistoryTable();
    await this.renderFarmersTable();
    if (window.InventoryManager) InventoryManager.renderInventoryTable();
    if (window.SoundManager) SoundManager.playSuccessChime();

    // Print Thermal Return Note
    this.printFarmerReturnSlip(returnRecord, newBal);
    alert(`එළවළු ආපසු බාරදීම සාර්ථකයි!\n\n- ${vegName} (${returnWeight} kg)\n- ගොවියාගේ ගිණුමෙන් අඩු වූ මුදල: ${formatLKR(returnTotal)}\n- ඉතිරි ශේෂය: ${formatLKR(newBal)}`);
  },

  async printFarmerReturnSlip(ret, remainingBal = 0) {
    const storeName = await getSetting('store_name', 'SUPERMARKET');
    const phone = await getSetting('store_phone', '');
    const thermalWidth = await getSetting('thermal_width', '80mm');

    const html = `
      <div style="text-align: center; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans Sinhala', Arial, sans-serif; font-size: 11px; line-height: 1.35; color: #000; padding: 4px;">
        <h2 style="font-size: 15px; margin: 0; font-weight: 900; text-transform: uppercase;">${storeName}</h2>
        ${phone ? `<div style="font-size: 10px; font-weight: bold;">Tel: ${phone}</div>` : ''}

        <div style="border-top: 1.5px dashed #000; border-bottom: 1.5px dashed #000; margin: 6px 0; padding: 4px 0; font-weight: 900; font-size: 12px;">
          FARMER PRODUCE RETURN NOTE<br>
          <span style="font-size: 10px; font-weight: bold;">(එළවළු ආපසු බාරදීමේ රිසිට්පත)</span>
        </div>

        <div style="text-align: left; font-size: 10px; margin-bottom: 8px; line-height: 1.4;">
          <div>Return No: <strong>${ret.returnNo}</strong></div>
          <div>Date / Time: <strong>${ret.date} ${ret.time}</strong></div>
          <div>Farmer: <strong>${ret.farmerName}</strong></div>
          <div>Authorized By: @${ret.recordedBy || 'staff'}</div>
        </div>

        <table style="width: 100%; border-collapse: collapse; font-size: 10.5px; margin: 6px 0; text-align: left;">
          <thead>
            <tr style="border-top: 1px solid #000; border-bottom: 1px solid #000;">
              <th style="padding: 3px 0;">Item</th>
              <th style="text-align: center; padding: 3px 0;">Weight</th>
              <th style="text-align: right; padding: 3px 0;">Rate</th>
              <th style="text-align: right; padding: 3px 0;">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr style="border-bottom: 1px dashed #000;">
              <td style="padding: 4px 0;">${ret.produceName}</td>
              <td style="text-align: center; font-family: monospace;">${ret.weightKg} kg</td>
              <td style="text-align: right; font-family: monospace;">Rs. ${ret.rate}</td>
              <td style="text-align: right; font-family: monospace; font-weight: bold;">-${formatLKR(ret.totalAmount)}</td>
            </tr>
          </tbody>
        </table>

        <div style="text-align: left; font-size: 10px; margin: 6px 0;">
          Reason: <em>${ret.reason}</em>
        </div>

        <div style="text-align: right; font-size: 12px; font-weight: 900; border-top: 1.5px solid #000; padding-top: 4px; margin-top: 4px;">
          TOTAL RETURN DEBIT: -${formatLKR(ret.totalAmount)}
        </div>
        <div style="text-align: right; font-size: 10.5px; margin-top: 2px;">
          Updated Farmer Due: <strong>${formatLKR(remainingBal)}</strong>
        </div>

        <div style="margin-top: 20px; display: flex; justify-content: space-between; font-size: 9px;">
          <div style="border-top: 1px solid #000; width: 45%; text-align: center; padding-top: 2px;">Shop Officer Sign</div>
          <div style="border-top: 1px solid #000; width: 45%; text-align: center; padding-top: 2px;">Farmer Sign</div>
        </div>
      </div>
    `;

    this._printContent(html, thermalWidth, `Farmer Return - ${ret.returnNo}`);
  },

  _printContent(html, thermalWidth = '80mm', title = 'Farmer Slip') {
    const printArea = document.getElementById('thermalReceiptPrintArea');
    if (printArea) {
      printArea.innerHTML = html;
      if (thermalWidth === '58mm') {
        document.body.classList.add('printer-58mm');
      } else {
        document.body.classList.remove('printer-58mm');
      }
    }

    const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || window.innerWidth < 768;

    if (isMobile) {
      let overlay = document.getElementById('mobilePrintOverlay');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'mobilePrintOverlay';
        overlay.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:99999;overflow:auto;padding:8mm;display:flex;flex-direction:column;align-items:center;';
        document.body.appendChild(overlay);
      }
      overlay.innerHTML = html;
      overlay.style.display = 'flex';
      document.body.classList.add('printing-receipt');
      setTimeout(() => {
        window.print();
        setTimeout(() => {
          document.body.classList.remove('printing-receipt');
          overlay.innerHTML = '';
          overlay.style.display = 'none';
        }, 1200);
      }, 150);
      return;
    }

    // Dedicated high-resolution desktop thermal print window
    const printWin = window.open('', '_blank', 'width=380,height=600,top=100,left=100');
    if (!printWin) {
      // Fallback if popup blocked
      document.body.classList.add('printing-receipt');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-receipt'), 1000);
      return;
    }

    const is58mm = (thermalWidth === '58mm');
    const receiptWidth = is58mm ? '48mm' : '70mm';
    const baseFontSize = is58mm ? '10px' : '11px';

    printWin.document.open();
    printWin.document.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
  @page { margin: 0; size: auto; }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color: #000000 !important; }
  body {
    background: #ffffff;
    color: #000000 !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Sinhala", "Iskoola Pota", Arial, sans-serif;
    font-size: ${baseFontSize};
    font-weight: 600;
    line-height: 1.35;
    padding: 3mm 4mm 6mm 4mm;
    width: ${receiptWidth};
    margin: 0 auto;
  }
  table { width: 100%; border-collapse: collapse; }
  th, td { color: #000000 !important; }
</style>
</head>
<body>
  ${html}
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.focus();
        window.print();
        setTimeout(function() { window.close(); }, 600);
      }, 100);
    };
  <\/script>
</body>
</html>`);
    printWin.document.close();
  }
};

// Close search dropdowns when clicking outside
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    // Vegetable dropdown
    const vegDropdown = document.getElementById('farmerVegSearchResults');
    const vegInput = document.getElementById('farmerVegSearchInput');
    if (vegDropdown && !vegDropdown.classList.contains('hidden')) {
      if (!vegInput || (vegInput !== e.target && !vegInput.contains(e.target))) {
        if (!vegDropdown.contains(e.target)) vegDropdown.classList.add('hidden');
      }
    }

    // Farmer picker dropdown
    const farmerDropdown = document.getElementById('farmerPickerSearchResults');
    const farmerInput = document.getElementById('farmerPickerSearchInput');
    if (farmerDropdown && !farmerDropdown.classList.contains('hidden')) {
      if (!farmerInput || (farmerInput !== e.target && !farmerInput.contains(e.target))) {
        if (!farmerDropdown.contains(e.target)) farmerDropdown.classList.add('hidden');
      }
    }
  });
}

// ── Alias fixes: HTML calls these short names but functions have longer names ──
FarmerManager.saveDailyIntake = function(event) {
  if (event) {
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
  }
  return FarmerManager.saveFarmerIntake(event);
};
FarmerManager.processPaymentSettlement = function(event) {
  if (event) {
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
  }
  return FarmerManager.processFarmerPayment(event);
};
FarmerManager.onVegSearchInput = function(query) {
  return FarmerManager.onVegetableSearchInput(query);
};
FarmerManager.onVegSearchKeydown = function(event) {
  return FarmerManager.onVegetableSearchKeydown(event);
};

// ── Pending Price Assignment (Shared for Desktop & Mobile Collection App) ──
FarmerManager.openSetPriceModal = async function(intakeId) {
  let intake = await db.farmerIntakes.get(intakeId);
  if (!intake && !isNaN(Number(intakeId))) intake = await db.farmerIntakes.get(Number(intakeId));
  if (!intake) {
    const all = await db.farmerIntakes.toArray();
    intake = all.find(x => String(x.id) === String(intakeId));
  }
  if (!intake) {
    alert('Intake slip not found.');
    return;
  }

  this._activeSetPriceIntake = intake;
  const modal = document.getElementById('farmerSetPriceModal');
  if (!modal) return;

  const slipEl = document.getElementById('setPriceSlipNo');
  const farmerEl = document.getElementById('setPriceFarmerName');
  const dateEl = document.getElementById('setPriceDate');
  const listEl = document.getElementById('setPriceItemsContainer');

  if (slipEl) slipEl.textContent = intake.slipNo || '---';
  if (farmerEl) farmerEl.textContent = `${intake.farmerName || ''}${intake.farmerPhone ? ' • ' + intake.farmerPhone : ''}`;
  if (dateEl) dateEl.textContent = `${intake.date || ''} ${intake.time || ''}`;

  if (listEl) {
    listEl.innerHTML = (intake.items || []).map((it, idx) => `
      <div class="p-3 bg-slate-950 border border-slate-800 rounded-2xl space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="font-extrabold text-sm text-slate-100 truncate">🥕 ${it.name}</div>
          <span class="px-2 py-0.5 bg-sky-950 text-sky-300 border border-sky-800 rounded-lg font-mono text-xs font-black shrink-0">${Number(it.weightKg || 0).toFixed(2)} kg</span>
        </div>
        <div class="grid grid-cols-12 gap-2 items-center">
          <div class="col-span-7">
            <label class="block text-[10px] font-bold text-amber-300 mb-0.5">මිල / KG (Buying Price) *</label>
            <div class="relative">
              <span class="absolute left-2.5 top-2.5 text-slate-400 text-xs font-bold">Rs.</span>
              <input type="number" step="any" min="0.01" required
                     data-setprice-idx="${idx}" data-setprice-weight="${Number(it.weightKg || 0)}"
                     value="${!it.pricePending && Number(it.unitPrice) > 0 ? Number(it.unitPrice) : ''}"
                     oninput="FarmerManager.updateSetPriceTotals()"
                     placeholder="කිලෝවක මිල"
                     class="setprice-unit-input w-full pl-9 pr-2.5 py-2 bg-slate-900 border border-amber-600/70 focus:border-amber-400 rounded-xl text-sm font-mono font-black text-white focus:outline-none" />
            </div>
          </div>
          <div class="col-span-5 text-right pt-4">
            <div class="text-[10px] text-slate-400">එකතුව</div>
            <div id="setPriceLineTotal_${idx}" class="text-sm font-mono font-black text-emerald-400">Rs. 0.00</div>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2 pt-0.5">
          <div>
            <label class="block text-[9px] text-slate-400 mb-0.5">සිල්ලර මිල (Retail - optional)</label>
            <input type="number" step="any" min="0" data-setretail-idx="${idx}"
                   value="${it.retailPrice ? Number(it.retailPrice) : ''}" placeholder="Optional"
                   class="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono text-slate-200" />
          </div>
          <div>
            <label class="block text-[9px] text-slate-400 mb-0.5">තොග මිල (Wholesale - optional)</label>
            <input type="number" step="any" min="0" data-setwholesale-idx="${idx}"
                   value="${it.wholesalePrice ? Number(it.wholesalePrice) : ''}" placeholder="Optional"
                   class="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono text-slate-200" />
          </div>
        </div>
      </div>
    `).join('');
  }

  this.updateSetPriceTotals();
  modal.classList.remove('hidden');
  setTimeout(() => {
    const first = modal.querySelector('.setprice-unit-input');
    if (first) { first.focus(); first.select(); }
  }, 80);
};

FarmerManager.updateSetPriceTotals = function() {
  let grand = 0;
  document.querySelectorAll('.setprice-unit-input').forEach(inp => {
    const idx = inp.getAttribute('data-setprice-idx');
    const w = parseFloat(inp.getAttribute('data-setprice-weight')) || 0;
    const p = parseFloat(inp.value) || 0;
    const line = Math.round(w * p * 100) / 100;
    grand += line;
    const lineEl = document.getElementById(`setPriceLineTotal_${idx}`);
    if (lineEl) lineEl.textContent = formatLKR(line);
  });
  const grandEl = document.getElementById('setPriceGrandTotal');
  if (grandEl) grandEl.textContent = formatLKR(grand);
};

FarmerManager.saveSetPrices = async function(event) {
  if (event) event.preventDefault();
  const intake = this._activeSetPriceIntake;
  if (!intake) return;

  const unitInputs = Array.from(document.querySelectorAll('.setprice-unit-input'));
  const updatedItems = (intake.items || []).map(it => ({ ...it }));
  let grandTotal = 0;

  for (const inp of unitInputs) {
    const idx = parseInt(inp.getAttribute('data-setprice-idx'), 10);
    const unitPrice = parseFloat(inp.value) || 0;
    if (unitPrice <= 0) {
      alert(`කරුණාකර "${updatedItems[idx]?.name || 'Item'}" සඳහා වලංගු මිලක් ඇතුළත් කරන්න.`);
      inp.focus();
      return;
    }
    const retailInp = document.querySelector(`[data-setretail-idx="${idx}"]`);
    const wholesaleInp = document.querySelector(`[data-setwholesale-idx="${idx}"]`);
    const retailVal = retailInp && retailInp.value.trim() !== '' ? (parseFloat(retailInp.value) || null) : updatedItems[idx].retailPrice;
    const wholesaleVal = wholesaleInp && wholesaleInp.value.trim() !== '' ? (parseFloat(wholesaleInp.value) || null) : updatedItems[idx].wholesalePrice;

    const w = Number(updatedItems[idx].weightKg || 0);
    const lineTotal = Math.round(w * unitPrice * 100) / 100;
    updatedItems[idx].unitPrice = Math.round(unitPrice * 100) / 100;
    updatedItems[idx].lineTotal = lineTotal;
    updatedItems[idx].pricePending = false;
    updatedItems[idx].retailPrice = retailVal !== null && retailVal !== undefined ? Math.round(retailVal * 100) / 100 : null;
    updatedItems[idx].wholesalePrice = wholesaleVal !== null && wholesaleVal !== undefined ? Math.round(wholesaleVal * 100) / 100 : null;
    grandTotal += lineTotal;
  }

  grandTotal = Math.round(grandTotal * 100) / 100;
  const oldGrand = Number(intake.grandTotal || 0);
  const oldBal = Number(intake.balanceAmount || 0);
  const wasFullyPending = intake.paymentStatus === 'price_pending' && oldGrand === 0;
  const paidAmt = Number(intake.paidAmount || 0);
  const newBal = Math.max(0, Math.round((grandTotal - paidAmt) * 100) / 100);
  const newStatus = newBal === 0 ? 'paid' : (paidAmt > 0 ? 'partial' : 'unpaid');
  const currentUser = (window.AuthManager && AuthManager.currentUser) ? AuthManager.currentUser.username : 'staff';

  await db.farmerIntakes.update(intake.id, {
    items: updatedItems,
    grandTotal,
    balanceAmount: newBal,
    paymentStatus: newStatus,
    pricePending: false,
    paymentMode: intake.paymentMode === 'price_pending' ? 'credit' : (intake.paymentMode || 'credit'),
    pricedAt: new Date().toISOString(),
    pricedBy: currentUser
  });

  // Update Farmer balance by EXACT delta (avoid double-counting)
  const deltaBal = Math.round((newBal - (wasFullyPending ? 0 : oldBal)) * 100) / 100;
  const deltaSupplied = Math.round((grandTotal - (wasFullyPending ? 0 : oldGrand)) * 100) / 100;

  let farmer = await db.farmers.get(intake.farmerId);
  if (!farmer && !isNaN(Number(intake.farmerId))) farmer = await db.farmers.get(Number(intake.farmerId));
  if (farmer) {
    await db.farmers.update(farmer.id, {
      outstandingBalance: Math.max(0, Math.round(((Number(farmer.outstandingBalance) || 0) + deltaBal) * 100) / 100),
      totalSupplied: Math.max(0, Math.round(((Number(farmer.totalSupplied) || 0) + deltaSupplied) * 100) / 100)
    });
  }

  // Update linked products' cost/retail/wholesale prices WITHOUT re-adding stock weight!
  const allProds = await db.products.toArray();
  for (const it of updatedItems) {
    let prod = null;
    if (it.productId) {
      prod = allProds.find(p => String(p.id) === String(it.productId));
    }
    if (!prod) {
      const clean = (it.name || '').trim().toLowerCase();
      prod = allProds.find(p => (p.name || '').trim().toLowerCase() === clean || (p.nameSi || '').trim().toLowerCase() === clean);
    }
    if (prod) {
      const pUpdates = { costPrice: it.unitPrice };
      if (it.retailPrice && it.retailPrice > 0) {
        pUpdates.sellingPrice = it.retailPrice;
        pUpdates.markedPrice = it.retailPrice;
      }
      if (it.wholesalePrice && it.wholesalePrice > 0) {
        pUpdates.wholesalePrice = it.wholesalePrice;
      }
      await db.products.update(prod.id, pUpdates);
    }
  }

  document.getElementById('farmerSetPriceModal')?.classList.add('hidden');
  this._activeSetPriceIntake = null;

  if (window.SoundManager) { try { SoundManager.playSuccessChime(); } catch (e) {} }
  if (window.CollectionApp && typeof CollectionApp.showToast === 'function' && !document.getElementById('collectionShell')?.classList.contains('hidden')) {
    CollectionApp.showToast(`✅ මිල යාවත්කාලීන විය! මුළු මුදල: ${formatLKR(grandTotal)}`);
  } else {
    alert(`✅ මිල සාර්ථකව සුරකින ලදී!\nගොවියා: ${intake.farmerName}\nමුළු වටිනාකම: ${formatLKR(grandTotal)}`);
  }

  await this.renderAll();
  if (window.CollectionApp) {
    await CollectionApp.renderPendingIntakes().catch(() => {});
    await CollectionApp.renderFarmerBadges().catch(() => {});
  }
  if (window.InventoryManager) InventoryManager.renderInventoryTable().catch(() => {});
  if (window.POSManager) POSManager.renderProductGrid().catch(() => {});
};

window.FarmerManager = FarmerManager;
