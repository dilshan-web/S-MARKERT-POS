/**
 * Executive Business & Cashier Performance Dashboard Manager
 * Real-time KPI summary: Today's Sales, Today's Bills, Today's Returns, Today's Credit (Given & Collected),
 * Cash in Drawer, Net Profit, Inventory Health, Cashier Breakdown & Analytics
 */

const DashboardManager = {
  charts: {},
  currentAlertTab: 'all', // 'all', 'low', 'expired', 'nearExpiry'
  selectedStaffId: 'all', // 'all' or user ID
  viewMode: 'day',        // 'day' or 'month'
  selectedDate: null,     // 'YYYY-MM-DD' or null for Today
  selectedMonth: null,    // 'YYYY-MM' or null for Current Month
  lastKnownToday: null,   // Tracks calendar rollover for automatic daily reset

  async init() {
    const currentUser = AuthManager.currentUser;
    if (currentUser && (currentUser.role === 'admin' || currentUser.role === 'manager')) {
      if (!this.selectedStaffId) this.selectedStaffId = 'all';
    } else if (currentUser && currentUser.role === 'cashier') {
      this.selectedStaffId = String(currentUser.id);
    } else {
      this.selectedStaffId = 'all';
    }

    const todayStr = this.getDateStr(new Date());
    const currentMonthStr = todayStr.slice(0, 7);

    // Automatic Daily Reset when calendar day rolls over or on first load
    if (!this.lastKnownToday || this.lastKnownToday !== todayStr) {
      this.lastKnownToday = todayStr;
      this.selectedDate = todayStr;
      this.selectedMonth = currentMonthStr;
    } else {
      if (!this.selectedDate) this.selectedDate = todayStr;
      if (!this.selectedMonth) this.selectedMonth = currentMonthStr;
    }

    this.syncFilterInputsUI();
    await this.populateStaffDropdown();
    await this.renderDashboard();
  },

  resetForNewDay(newDateStr, shouldRender = true) {
    const todayStr = newDateStr || this.getDateStr(new Date());
    this.lastKnownToday = todayStr;
    this.selectedDate = todayStr;
    this.selectedMonth = todayStr.slice(0, 7);
    this.syncFilterInputsUI();
    if (shouldRender) {
      this.renderDashboard();
    }
  },

  syncFilterInputsUI() {
    const dateInput = document.getElementById('dashDateFilterInput');
    if (dateInput && this.selectedDate) dateInput.value = this.selectedDate;

    const monthInput = document.getElementById('dashMonthFilterInput');
    if (monthInput && this.selectedMonth) monthInput.value = this.selectedMonth;

    const btnDay = document.getElementById('dashModeDayBtn');
    const btnMonth = document.getElementById('dashModeMonthBtn');
    if (btnDay && btnMonth) {
      if (this.viewMode === 'month') {
        btnMonth.className = 'px-2.5 py-1 rounded-lg text-xs font-bold transition bg-emerald-600 text-white shadow';
        btnDay.className = 'px-2.5 py-1 rounded-lg text-xs font-bold transition text-slate-400 hover:text-white';
      } else {
        btnDay.className = 'px-2.5 py-1 rounded-lg text-xs font-bold transition bg-sky-600 text-white shadow';
        btnMonth.className = 'px-2.5 py-1 rounded-lg text-xs font-bold transition text-slate-400 hover:text-white';
      }
    }
  },

  // Helper to extract local YYYY-MM-DD
  getDateStr(d) {
    if (!d) return '';
    if (typeof window.getLocalDateStr === 'function') {
      return getLocalDateStr(d);
    }
    try {
      if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim())) {
        return d.trim();
      }
      const dateObj = (d instanceof Date) ? d : new Date(d);
      if (isNaN(dateObj.getTime())) {
        if (typeof d === 'string' && d.length >= 10) return d.slice(0, 10);
        return '';
      }
      const y = dateObj.getFullYear();
      const m = String(dateObj.getMonth() + 1).padStart(2, '0');
      const day = String(dateObj.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    } catch (e) {
      return '';
    }
  },

  setViewMode(mode) {
    this.viewMode = (mode === 'month') ? 'month' : 'day';
    const todayStr = this.getDateStr(new Date());
    if (this.viewMode === 'month' && !this.selectedMonth) {
      this.selectedMonth = todayStr.slice(0, 7);
    } else if (this.viewMode === 'day' && !this.selectedDate) {
      this.selectedDate = todayStr;
    }
    this.syncFilterInputsUI();
    this.renderDashboard();
  },

  setDateToToday() {
    const todayStr = this.getDateStr(new Date());
    this.lastKnownToday = todayStr;
    this.viewMode = 'day';
    this.selectedDate = todayStr;
    this.selectedMonth = todayStr.slice(0, 7);
    this.syncFilterInputsUI();
    this.renderDashboard();
  },

  onDateFilterChange(val) {
    const todayStr = this.getDateStr(new Date());
    this.viewMode = 'day';
    this.selectedDate = val || todayStr;
    this.selectedMonth = this.selectedDate.slice(0, 7);
    this.syncFilterInputsUI();
    this.renderDashboard();
  },

  setMonthToCurrent() {
    const todayStr = this.getDateStr(new Date());
    this.viewMode = 'month';
    this.selectedMonth = todayStr.slice(0, 7);
    this.syncFilterInputsUI();
    this.renderDashboard();
  },

  onMonthFilterChange(val) {
    const todayStr = this.getDateStr(new Date());
    this.viewMode = 'month';
    this.selectedMonth = val || todayStr.slice(0, 7);
    this.syncFilterInputsUI();
    this.renderDashboard();
  },

  jumpToDayFromMonth(dateStr) {
    if (!dateStr) return;
    this.viewMode = 'day';
    this.selectedDate = dateStr;
    this.selectedMonth = dateStr.slice(0, 7);
    this.syncFilterInputsUI();
    this.renderDashboard();
    const viewEl = document.getElementById('tabView_dashboard');
    if (viewEl) viewEl.scrollTo({ top: 0, behavior: 'smooth' });
  },

  async populateStaffDropdown() {
    const select = document.getElementById('dashStaffFilterSelect');
    const container = document.getElementById('dashStaffFilterContainer');
    if (!select) return;

    const users = await db.users.toArray();
    const currentUser = AuthManager.currentUser;

    select.innerHTML = `<option value="all">🌐 All Staff / Whole Store (සියලුම කාර්යමණ්ඩලය)</option>` +
      users.map(u => `<option value="${u.id}">👤 ${u.fullName || u.username} (${(u.role || 'CASHIER').toUpperCase()})</option>`).join('');

    // If logged in as Cashier (non-admin & non-manager), restrict to themselves
    if (currentUser && currentUser.role === 'cashier') {
      this.selectedStaffId = String(currentUser.id);
      select.value = String(currentUser.id);
      if (container) container.classList.add('hidden');
    } else {
      // If Admin or Manager, ensure value is synced
      if (!this.selectedStaffId) {
        this.selectedStaffId = 'all';
      }
      select.value = this.selectedStaffId;
      if (container) container.classList.remove('hidden');
    }
  },

  onStaffFilterChange(val) {
    this.selectedStaffId = val || 'all';
    this.renderDashboard();
  },

  filterByStaffId(id) {
    this.selectedStaffId = String(id);
    const select = document.getElementById('dashStaffFilterSelect');
    if (select) select.value = String(id);
    this.renderDashboard();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  resetStaffFilter() {
    this.selectedStaffId = 'all';
    const select = document.getElementById('dashStaffFilterSelect');
    if (select) select.value = 'all';
    this.renderDashboard();
  },

  async renderDashboard() {
    const allSales = await db.sales.toArray();
    const allSaleItems = await db.saleItems.toArray();
    const allReturns = db.returns ? await db.returns.toArray() : [];
    const allCreditPayments = db.creditPayments ? await db.creditPayments.toArray() : [];
    const allExpenses = await db.expenses.toArray();
    const allProducts = await db.products.toArray();
    const allCustomers = await db.customers.toArray();
    const allSuppliers = await db.suppliers.toArray();
    const allUsers = await db.users.toArray();
    const allShifts = db.shifts ? await db.shifts.toArray() : [];

    const now = new Date();
    const todayStr = this.getDateStr(now);
    const currentMonthStr = todayStr.slice(0, 7);

    // Ensure automatic daily reset if midnight passed since last render
    if (this.lastKnownToday && this.lastKnownToday !== todayStr) {
      this.lastKnownToday = todayStr;
      this.selectedDate = todayStr;
      this.selectedMonth = currentMonthStr;
    } else if (!this.lastKnownToday) {
      this.lastKnownToday = todayStr;
    }

    const activeDateStr = this.selectedDate || todayStr;
    const activeMonthStr = this.selectedMonth || activeDateStr.slice(0, 7);
    const isMonthMode = this.viewMode === 'month';

    this.syncFilterInputsUI();

    // Filter out farmer-liability pseudo-expenses so operational expenses are accurate
    const cleanExpenses = allExpenses.filter(e => !e.category || !e.category.toLowerCase().includes('farmer'));

    // 1. Filter raw records for the active period (Selected Date OR Selected Month)
    const matchPeriod = (rawDate) => {
      const ds = this.getDateStr(rawDate);
      if (!ds) return false;
      return isMonthMode ? ds.startsWith(activeMonthStr) : (ds === activeDateStr);
    };

    const periodSalesAll = allSales.filter(s => matchPeriod(s.timestamp || s.date));
    const periodReturnsAll = allReturns.filter(r => matchPeriod(r.date || r.timestamp));
    const periodCreditPaymentsAll = allCreditPayments.filter(p => matchPeriod(p.date || p.timestamp));
    const periodExpenses = cleanExpenses.filter(e => matchPeriod(e.date || e.timestamp));
    const periodCashFlowClosings = allShifts.filter(s => s.entryType === 'cashflow' && matchPeriod(s.date || s.startTime));

    // Always compute the selected month's totals as well (for the quick Monthly Summary card)
    const monthSalesAll = allSales.filter(s => this.getDateStr(s.timestamp || s.date).startsWith(activeMonthStr));
    const monthExpensesAll = cleanExpenses.filter(e => this.getDateStr(e.date || e.timestamp).startsWith(activeMonthStr));

    // 2. Staff Specific Filtering if selectedStaffId is not 'all'
    let activeStaffUser = null;
    let targetSales = periodSalesAll;
    let targetReturns = periodReturnsAll;
    let targetCreditPayments = periodCreditPaymentsAll;
    let targetMonthSales = monthSalesAll;
    let targetAllSales = allSales;

    if (this.selectedStaffId && this.selectedStaffId !== 'all') {
      const targetId = parseInt(this.selectedStaffId);
      activeStaffUser = allUsers.find(u => u.id === targetId || String(u.id) === String(this.selectedStaffId));

      const isStaffMatch = (record) => {
        if (!record) return false;
        if (record.cashierId !== undefined && (String(record.cashierId) === String(this.selectedStaffId) || Number(record.cashierId) === targetId)) {
          return true;
        }
        if (record.userId !== undefined && (String(record.userId) === String(this.selectedStaffId) || Number(record.userId) === targetId)) {
          return true;
        }
        if (activeStaffUser) {
          if (record.cashierName && (record.cashierName === activeStaffUser.fullName || record.cashierName === activeStaffUser.username)) return true;
          if (record.cashierUsername && record.cashierUsername === activeStaffUser.username) return true;
          if (record.userName && (record.userName === activeStaffUser.fullName || record.userName === activeStaffUser.username)) return true;
        }
        return false;
      };

      targetSales = periodSalesAll.filter(isStaffMatch);
      targetReturns = periodReturnsAll.filter(isStaffMatch);
      targetCreditPayments = periodCreditPaymentsAll.filter(isStaffMatch);
      targetMonthSales = monthSalesAll.filter(isStaffMatch);
      targetAllSales = allSales.filter(isStaffMatch);
    }

    // 3. Update Header Banner & Card Titles
    const periodLabel = isMonthMode
      ? (activeMonthStr === currentMonthStr ? `THIS MONTH (${activeMonthStr})` : `MONTH ${activeMonthStr}`)
      : (activeDateStr === todayStr ? `TODAY (${activeDateStr})` : activeDateStr);

    const badgeEl = document.getElementById('dashActiveStaffBadge');
    if (badgeEl) {
      if (activeStaffUser) {
        badgeEl.innerHTML = `<span>👤 ${activeStaffUser.fullName || activeStaffUser.username} (${activeStaffUser.role.toUpperCase()}) &bull; ${periodLabel}</span> <button onclick="DashboardManager.resetStaffFilter()" class="ml-1.5 px-1.5 py-0.5 bg-amber-900 hover:bg-amber-800 text-amber-100 rounded text-[9px] font-bold transition">Show All &times;</button>`;
        badgeEl.className = 'px-2 py-0.5 rounded text-[11px] font-bold bg-amber-950 text-amber-300 border border-amber-800 flex items-center gap-1';
      } else {
        badgeEl.textContent = isMonthMode ? `📆 COMPLETE MONTHLY VIEW (${activeMonthStr})` : (activeDateStr === todayStr ? `🌐 TODAY'S LIVE PERFORMANCE (${todayStr})` : `📅 DATE VIEW (${activeDateStr})`);
        badgeEl.className = isMonthMode
          ? 'px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800'
          : 'px-2 py-0.5 rounded text-[10px] font-bold bg-sky-950 text-sky-300 border border-sky-800';
      }
    }

    const subtitleEl = document.getElementById('dashHeaderSubtitle');
    if (subtitleEl) {
      subtitleEl.textContent = isMonthMode
        ? `${activeMonthStr} මාසයේ සම්පූර්ණ විකුණුම්, වියදම්, දෛනික සාරාංශය සහ ශුද්ධ ලාභය (Complete Monthly Summary)`
        : (activeDateStr === todayStr
          ? `අද (${activeDateStr}) දවසේ විකුණුම්, වියදම් සහ ලාභය (දිනපතා ස්වයංක්‍රීයව අලුත් වේ)`
          : `${activeDateStr} දිනයේ විකුණුම්, බිල්පත්, වියදම් සහ ණය විශ්ලේෂණය`);
    }

    const setElemText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    if (isMonthMode) {
      setElemText('dashCardSalesTitle', `📆 MONTHLY SALES (${activeMonthStr})`);
      setElemText('dashCardCashTitle', `🧾 MONTHLY BILLS & CASH`);
      setElemText('dashCardReturnsTitle', `🔄 MONTHLY RETURNS`);
      setElemText('dashCardCreditTitle', `💳 MONTHLY CREDIT`);
      setElemText('dashCardProfitTitle', `Monthly Net Profit (${activeMonthStr})`);
      setElemText('dashRecentSalesTitle', `Monthly Sales Transactions (${activeMonthStr})`);
    } else if (activeDateStr === todayStr) {
      setElemText('dashCardSalesTitle', `📅 TODAY'S SALES (අද විකුණුම්)`);
      setElemText('dashCardCashTitle', `🧾 DAY BILLS & CASH (මුදල්)`);
      setElemText('dashCardReturnsTitle', `🔄 DAY RETURNS (ආපසු භාරගැනීම්)`);
      setElemText('dashCardCreditTitle', `💳 DAY CREDIT (අද ණය)`);
      setElemText('dashCardProfitTitle', `Today's Net Profit`);
      setElemText('dashRecentSalesTitle', `Today's Sales Transactions (${activeDateStr})`);
    } else {
      setElemText('dashCardSalesTitle', `📅 SALES (${activeDateStr})`);
      setElemText('dashCardCashTitle', `🧾 BILLS & CASH (${activeDateStr})`);
      setElemText('dashCardReturnsTitle', `🔄 RETURNS (${activeDateStr})`);
      setElemText('dashCardCreditTitle', `💳 CREDIT (${activeDateStr})`);
      setElemText('dashCardProfitTitle', `Net Profit (${activeDateStr})`);
      setElemText('dashRecentSalesTitle', `Sales Transactions (${activeDateStr})`);
    }

    // 4. Period (Day or Month) Operational Calculations
    const dayTotalSales = targetSales.reduce((acc, s) => acc + (Number(s.grandTotal) || 0), 0);
    const dayOrdersCount = targetSales.length;
    const dayAvgBasket = dayOrdersCount > 0 ? (dayTotalSales / dayOrdersCount) : 0;

    let dayPaidCash = 0;
    let dayNonCash = 0;
    targetSales.forEach(s => {
      const method = s.paymentMethod || 'cash';
      if (method === 'cash') {
        dayPaidCash += (Number(s.grandTotal) || 0);
      } else if (method === 'split') {
        dayPaidCash += (Number(s.paidCash) || 0);
      } else if (method === 'card' || method === 'bank') {
        dayNonCash += (Number(s.grandTotal) || 0);
      }
    });

    const dayReturnsTotal = targetReturns.reduce((acc, r) => acc + (Number(r.totalRefund) || 0), 0);
    const dayReturnsCount = targetReturns.length;

    const dayCreditGiven = targetSales.reduce((acc, s) => acc + (Number(s.creditAmount) || (s.paymentMethod === 'credit' ? Number(s.grandTotal) || 0 : 0)), 0);
    const dayCreditCollected = targetCreditPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

    const dayCashInDrawer = Math.max(0, dayPaidCash + dayCreditCollected - dayReturnsTotal);

    // 5. Profit, Monthly Quick Summary & All-Time Calculations
    const periodSaleIds = new Set(targetSales.map(s => s.id));
    let dayCOGS = 0;
    allSaleItems.filter(i => periodSaleIds.has(i.saleId)).forEach(i => {
      dayCOGS += (Number(i.costPrice) || 0) * (Number(i.qty) || 0);
    });

    const dayGrossProfit = dayTotalSales - dayCOGS;
    const dayTotalExpenses = (this.selectedStaffId === 'all') ? periodExpenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0) : 0;
    const dayNetProfit = dayGrossProfit - dayTotalExpenses;
    const dayProfitMargin = dayTotalSales > 0 ? ((dayNetProfit / dayTotalSales) * 100).toFixed(1) : 0;

    // Quick Monthly Totals
    const monthTotalSales = targetMonthSales.reduce((acc, s) => acc + (Number(s.grandTotal) || 0), 0);
    const monthSaleIds = new Set(targetMonthSales.map(s => s.id));
    let monthCOGS = 0;
    allSaleItems.filter(i => monthSaleIds.has(i.saleId)).forEach(i => {
      monthCOGS += (Number(i.costPrice) || 0) * (Number(i.qty) || 0);
    });
    const monthTotalExpenses = (this.selectedStaffId === 'all') ? monthExpensesAll.reduce((acc, e) => acc + (Number(e.amount) || 0), 0) : 0;
    const monthNetProfit = (monthTotalSales - monthCOGS) - monthTotalExpenses;

    // All-Time Totals
    const fullTotalSales = targetAllSales.reduce((acc, s) => acc + (Number(s.grandTotal) || 0), 0);
    const allTargetSaleIds = new Set(targetAllSales.map(s => s.id));
    let fullCOGS = 0;
    allSaleItems.filter(i => allTargetSaleIds.has(i.saleId)).forEach(i => {
      fullCOGS += (Number(i.costPrice) || 0) * (Number(i.qty) || 0);
    });
    const fullGrossProfit = fullTotalSales - fullCOGS;
    const fullExpenses = (this.selectedStaffId === 'all') ? cleanExpenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0) : 0;
    const fullNetProfit = fullGrossProfit - fullExpenses;
    const fullProfitMargin = fullTotalSales > 0 ? ((fullNetProfit / fullTotalSales) * 100).toFixed(1) : 0;

    // 6. Inventory & Accounts Health
    const in30Days = new Date(now.getTime() + 30 * 86400000);
    let lowStockCount = 0;
    let expiredCount = 0;
    let nearExpiryCount = 0;
    let totalStockValuation = 0;

    allProducts.forEach(p => {
      const stock = Number(p.currentStock) || 0;
      totalStockValuation += (Number(p.costPrice) || 0) * stock;
      const minThreshold = Number(p.minStock) || 0;
      if (minThreshold > 0 && stock <= minThreshold && stock > 0) lowStockCount++;
      if (p.expiryDate) {
        const exp = new Date(p.expiryDate);
        if (exp <= now) expiredCount++;
        else if (exp <= in30Days) nearExpiryCount++;
      }
    });

    const totalCustomerCredit = allCustomers.reduce((acc, c) => acc + (Number(c.creditBalance) || 0), 0);
    const totalSupplierPayables = allSuppliers.reduce((acc, s) => acc + (Number(s.outstandingBalance) || 0), 0);

    // 7. Update DOM Element Values
    // Card 1: Sales
    setElemText('dashDayTotalSales', formatLKR(dayTotalSales));
    setElemText('dashDayOrders', `${dayOrdersCount} ${I18n.currentLang === 'si' ? 'බිල්පත්' : 'Bills / Orders'}`);
    setElemText('dashDayAvgBasket', formatLKR(dayAvgBasket));

    // Card 2: Bills & Cash
    setElemText('dashDayCashCollected', formatLKR(dayCashInDrawer));
    setElemText('dashDayBillsCount', `${dayOrdersCount} ${I18n.currentLang === 'si' ? 'බිල්පත් නිකුත් විය' : 'Bills Issued'}`);
    setElemText('dashDayNonCash', formatLKR(dayNonCash));

    // Card 3: Returns
    setElemText('dashDayReturnsTotal', formatLKR(dayReturnsTotal));
    setElemText('dashDayReturnsCount', `${dayReturnsCount} ${I18n.currentLang === 'si' ? 'ආපසු ලැබීම්' : 'Returns Processed'}`);

    // Card 4: Credit
    setElemText('dashDayCreditGiven', formatLKR(dayCreditGiven));
    setElemText('dashDayCreditCollected', formatLKR(dayCreditCollected));

    // Executive Financial Strip
    setElemText('dashDayNetProfit', formatLKR(dayNetProfit));
    setElemText('dashDayProfitMargin', `${dayProfitMargin}% ${I18n.currentLang === 'si' ? 'ලාභාංශය' : 'Margin'}`);
    setElemText('dashDayExpenses', formatLKR(dayTotalExpenses));

    setElemText('dashMonthQuickTitle', `📆 Month (${activeMonthStr})`);
    setElemText('dashMonthQuickOrders', `${targetMonthSales.length} Bills`);
    setElemText('dashMonthQuickSales', formatLKR(monthTotalSales));
    setElemText('dashMonthQuickExpenses', formatLKR(monthTotalExpenses));
    setElemText('dashMonthQuickNetProfit', formatLKR(monthNetProfit));

    setElemText('dashFullTotalSales', formatLKR(fullTotalSales));
    setElemText('dashFullOrders', `${targetAllSales.length} ${I18n.currentLang === 'si' ? 'බිල්පත්' : 'Txns'}`);
    setElemText('dashFullNetProfit', formatLKR(fullNetProfit));
    setElemText('dashFullProfitMargin', `${fullProfitMargin}% ${I18n.currentLang === 'si' ? 'ලාභාංශය' : 'Margin'}`);
    setElemText('dashStockValuation', formatLKR(totalStockValuation));

    // Operational Cards
    setElemText('dashLowStockCount', lowStockCount);
    setElemText('dashExpiredCount', expiredCount + nearExpiryCount);
    setElemText('dashCustomerCredit', formatLKR(totalCustomerCredit));
    setElemText('dashSupplierPayables', formatLKR(totalSupplierPayables));

    // Header notification badge
    const totalAlerts = lowStockCount + expiredCount + nearExpiryCount;
    const headerBadge = document.getElementById('headerNotificationBadge');
    if (headerBadge) {
      if (totalAlerts > 0) {
        headerBadge.textContent = totalAlerts;
        headerBadge.classList.remove('hidden');
      } else {
        headerBadge.classList.add('hidden');
      }
    }

    // 7.4 Render Cash-Flow Day Closing Banner if records exist for the selected Date/Month
    this.renderCashFlowBanner(periodCashFlowClosings, isMonthMode ? activeMonthStr : activeDateStr);

    // 7.5 Render Complete Monthly Day-by-Day & Expense Breakdown Section when in Monthly Mode
    this.renderMonthlyBreakdownSection(
      isMonthMode,
      activeMonthStr,
      targetMonthSales,
      allSaleItems,
      periodReturnsAll,
      periodCreditPaymentsAll,
      monthExpensesAll
    );

    // 8. Render Staff Performance Breakdown Table (with Profit column fixed!)
    this.renderStaffBreakdown(allUsers, periodSalesAll, periodReturnsAll, periodCreditPaymentsAll, allSaleItems);

    // 9. Render Inventory Alerts Panel
    this.renderInventoryAlerts(allProducts, now, in30Days);
    this.updateCollectionAppBadges().catch(() => {});

    // 10. Render Charts (Pass full cleanExpenses for 7-day trend & targetSales for payment breakdown)
    this.renderCharts(targetAllSales, targetSales, allSaleItems, cleanExpenses);

    // 11. Render Period Transactions (Only selected date or selected month!)
    this.renderRecentTransactions(targetSales);
  },

  renderCashFlowBanner(cfClosings, periodLabel) {
    const banner = document.getElementById('dashCashFlowBanner');
    if (!banner) return;

    if (!cfClosings || cfClosings.length === 0) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }

    const totalOpen = cfClosings.reduce((acc, c) => acc + (Number(c.totalStartingCash !== undefined ? c.totalStartingCash : c.openingBalance) || 0), 0);
    const totalMarketTaken = cfClosings.reduce((acc, c) => acc + (Number(c.marketCashTaken) || 0), 0);
    const totalOutflows = cfClosings.reduce((acc, c) => acc + (Number(c.totalOutflows) || 0), 0);
    const totalClose = cfClosings.reduce((acc, c) => acc + (Number(c.closingHandCash) || 0), 0);
    const totalSalesEst = cfClosings.reduce((acc, c) => acc + (Number(c.impliedSales) || 0), 0);
    const totalProfit = cfClosings.reduce((acc, c) => acc + (Number(c.netCashProfit) || 0), 0);
    const isProfit = totalProfit >= 0;

    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div class="p-4 bg-gradient-to-r from-slate-900 via-amber-950/20 to-slate-900 border border-amber-700/50 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-lg">
        <div>
          <div class="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
            <span>🧮</span>
            <span>Cash-Flow Day Closing P&amp;L (${periodLabel}) &bull; ${cfClosings.length} ${cfClosings.length === 1 ? 'Entry' : 'Entries'}</span>
          </div>
          <div class="text-[11px] text-slate-400 mt-0.5">Item Cost නැතිව Opening/Market Cash, Closing Cash සහ වියදම් මගින් ගණනය කළ ලාභ අලාභය</div>
        </div>
        <div class="flex flex-wrap items-center gap-4 text-xs font-mono">
          <div><span class="text-slate-400">Starting:</span> <strong class="text-slate-200">${formatLKR(totalOpen)}</strong></div>
          ${totalMarketTaken > 0 ? `<div><span class="text-slate-400">Mkt Cash:</span> <strong class="text-teal-300">${formatLKR(totalMarketTaken)}</strong></div>` : ''}
          <div><span class="text-slate-400">Outflows:</span> <strong class="text-rose-400">${formatLKR(totalOutflows)}</strong></div>
          <div><span class="text-slate-400">Hand Cash:</span> <strong class="text-sky-300">${formatLKR(totalClose)}</strong></div>
          <div><span class="text-slate-400">Est. Sales:</span> <strong class="text-sky-400">${formatLKR(Math.max(0, totalSalesEst))}</strong></div>
          <div class="px-2.5 py-1 rounded-xl border ${isProfit ? 'bg-emerald-950/60 border-emerald-700 text-emerald-400' : 'bg-rose-950/60 border-rose-700 text-rose-400'} font-black">
            ${isProfit ? 'PROFIT +' : 'LOSS '}${formatLKR(totalProfit)}
          </div>
          <button onclick="App.switchTab('shifts'); setTimeout(() => ShiftManager.openCashFlowPanel(), 80);" class="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-sans font-bold text-xs transition cursor-pointer">
            Manage &rarr;
          </button>
        </div>
      </div>
    `;
  },

  renderMonthlyBreakdownSection(isMonthMode, monthStr, monthSales, allSaleItems, monthReturns, monthCreditPayments, monthExpenses) {
    const container = document.getElementById('dashMonthlyBreakdownSection');
    if (!container) return;

    if (!isMonthMode) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }

    container.classList.remove('hidden');

    // Group sale items by saleId for COGS lookup
    const cogsBySaleId = {};
    allSaleItems.forEach(item => {
      const sid = item.saleId;
      cogsBySaleId[sid] = (cogsBySaleId[sid] || 0) + ((Number(item.costPrice) || 0) * (Number(item.qty) || 0));
    });

    // Aggregate day-by-day map for the selected month
    const dayMap = {};
    const ensureDay = (dStr) => {
      if (!dayMap[dStr]) {
        dayMap[dStr] = { date: dStr, bills: 0, sales: 0, cogs: 0, expenses: 0, returns: 0, creditGiven: 0, creditCollected: 0 };
      }
      return dayMap[dStr];
    };

    monthSales.forEach(s => {
      const dStr = this.getDateStr(s.timestamp || s.date);
      if (!dStr) return;
      const row = ensureDay(dStr);
      row.bills += 1;
      row.sales += Number(s.grandTotal) || 0;
      row.cogs += cogsBySaleId[s.id] || 0;
      row.creditGiven += Number(s.creditAmount) || (s.paymentMethod === 'credit' ? Number(s.grandTotal) || 0 : 0);
    });

    if (this.selectedStaffId === 'all') {
      monthExpenses.forEach(e => {
        const dStr = this.getDateStr(e.date || e.timestamp);
        if (!dStr) return;
        ensureDay(dStr).expenses += Number(e.amount) || 0;
      });
    }

    monthReturns.forEach(r => {
      const dStr = this.getDateStr(r.date || r.timestamp);
      if (!dStr) return;
      ensureDay(dStr).returns += Number(r.totalRefund) || 0;
    });

    monthCreditPayments.forEach(p => {
      const dStr = this.getDateStr(p.date || p.timestamp);
      if (!dStr) return;
      ensureDay(dStr).creditCollected += Number(p.amount) || 0;
    });

    const daysList = Object.values(dayMap).sort((a, b) => b.date.localeCompare(a.date));

    // Expense category summary for the month
    const catTotals = {};
    let totalMonthExp = 0;
    if (this.selectedStaffId === 'all') {
      monthExpenses.forEach(e => {
        const amt = Number(e.amount) || 0;
        const cat = e.category || 'Other Expenses';
        catTotals[cat] = (catTotals[cat] || 0) + amt;
        totalMonthExp += amt;
      });
    }
    const sortedCats = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);

    container.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <!-- Day-by-Day Complete Monthly Breakdown -->
        <div class="lg:col-span-2 bg-slate-900 border border-emerald-800/50 rounded-2xl overflow-hidden shadow-lg">
          <div class="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 class="text-sm font-extrabold text-emerald-300 flex items-center gap-2">
                <span>📆</span>
                <span>${monthStr} සම්පූර්ණ මාසික දිනපතා සාරාංශය (Day-by-Day Monthly Breakdown)</span>
              </h4>
              <p class="text-[11px] text-slate-400">දින ${daysList.length} ක විකුණුම් හා වියදම් වාර්තා &bull; ඕනෑම දිනයක් මත ක්ලික් කර එදින සම්පූර්ණ විස්තර බලන්න</p>
            </div>
          </div>
          <div class="overflow-x-auto max-h-80 overflow-y-auto">
            <table class="w-full text-left text-xs">
              <thead class="bg-slate-850 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800 sticky top-0">
                <tr>
                  <th class="p-2.5">Date</th>
                  <th class="p-2.5 text-center">Bills</th>
                  <th class="p-2.5 text-right">Sales</th>
                  <th class="p-2.5 text-right">Expenses</th>
                  <th class="p-2.5 text-right">Returns</th>
                  <th class="p-2.5 text-right">Net Profit</th>
                  <th class="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                ${daysList.length === 0 ? `<tr><td colspan="7" class="text-center py-8 text-slate-500">${monthStr} මාසය සඳහා විකුණුම් හෝ වියදම් වාර්තා නොමැත (No records for this month).</td></tr>` :
                  daysList.map(d => {
                    const netP = (d.sales - d.cogs) - d.expenses;
                    return `
                      <tr class="border-b border-slate-800/80 hover:bg-slate-800/40">
                        <td class="p-2.5 font-mono font-bold text-slate-200">${d.date}</td>
                        <td class="p-2.5 text-center font-mono text-sky-300 font-bold">${d.bills}</td>
                        <td class="p-2.5 text-right font-mono font-bold text-sky-400">${formatLKR(d.sales)}</td>
                        <td class="p-2.5 text-right font-mono text-rose-400">${d.expenses > 0 ? formatLKR(d.expenses) : '-'}</td>
                        <td class="p-2.5 text-right font-mono text-amber-400">${d.returns > 0 ? formatLKR(d.returns) : '-'}</td>
                        <td class="p-2.5 text-right font-mono font-bold ${netP >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${formatLKR(netP)}</td>
                        <td class="p-2.5 text-right">
                          <button onclick="DashboardManager.jumpToDayFromMonth('${d.date}')" class="px-2 py-1 bg-slate-800 hover:bg-sky-600 text-slate-200 rounded-lg text-[10px] font-bold transition">
                            View Day &rarr;
                          </button>
                        </td>
                      </tr>
                    `;
                  }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Monthly Expenses Breakdown by Category -->
        <div class="bg-slate-900 border border-rose-800/40 rounded-2xl overflow-hidden shadow-lg flex flex-col">
          <div class="p-4 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h4 class="text-sm font-extrabold text-rose-300">💸 ${monthStr} මාසික වියදම්</h4>
              <p class="text-[11px] text-slate-400">Monthly Expenses by Category</p>
            </div>
            <span class="font-mono font-black text-rose-400 text-sm">${formatLKR(totalMonthExp)}</span>
          </div>
          <div class="p-3 space-y-2 overflow-y-auto max-h-80 flex-1">
            ${sortedCats.length === 0 ? `<div class="text-center py-8 text-xs text-slate-500">මෙම මාසයේ වියදම් සටහන් නැත (No expenses recorded this month).</div>` :
              sortedCats.map(([cat, amt]) => {
                const pct = totalMonthExp > 0 ? ((amt / totalMonthExp) * 100).toFixed(1) : 0;
                return `
                  <div class="p-2.5 bg-slate-950/70 border border-slate-800 rounded-xl text-xs">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-semibold text-slate-200 truncate">${cat}</span>
                      <span class="font-mono font-bold text-rose-400 shrink-0">${formatLKR(amt)}</span>
                    </div>
                    <div class="w-full h-1.5 bg-slate-800 rounded-full mt-1.5 overflow-hidden">
                      <div class="h-full bg-rose-500 rounded-full" style="width: ${Math.min(100, pct)}%"></div>
                    </div>
                  </div>
                `;
              }).join('')}
          </div>
        </div>
      </div>
    `;
  },

  renderStaffBreakdown(users, dateSales, dateReturns, dateCreditPayments, allSaleItems = []) {
    const tbody = document.getElementById('dashStaffBreakdownTableBody');
    const section = document.getElementById('dashStaffBreakdownSection');
    if (!tbody || !section) return;

    if (this.selectedStaffId !== 'all') {
      const activeUser = users.find(u => String(u.id) === String(this.selectedStaffId));
      section.classList.remove('hidden');
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="p-4 text-center bg-slate-950/60">
            <div class="text-xs text-amber-300 font-semibold mb-1">
              🔎 Filtered by Staff: <strong>${activeUser ? (activeUser.fullName || activeUser.username) : 'Selected Staff'}</strong>
            </div>
            <div class="text-[11px] text-slate-400 mb-2">
              Showing sales, profit, bills, returns and credit only for this staff member.
            </div>
            <button onclick="DashboardManager.resetStaffFilter()" class="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 shadow-md">
              🌐 View All Staff Breakdown (සියලුම දෙනාගේ වාර්තාව)
            </button>
          </td>
        </tr>
      `;
      return;
    }

    section.classList.remove('hidden');

    const cogsBySaleId = {};
    allSaleItems.forEach(item => {
      cogsBySaleId[item.saleId] = (cogsBySaleId[item.saleId] || 0) + ((Number(item.costPrice) || 0) * (Number(item.qty) || 0));
    });

    tbody.innerHTML = users.map(u => {
      const staffSales = dateSales.filter(s => String(s.cashierId) === String(u.id) || s.cashierName === u.fullName || s.cashierName === u.username);
      const staffReturns = dateReturns.filter(r => String(r.cashierId) === String(u.id) || r.cashierName === u.fullName || r.cashierName === u.username);
      const staffCredit = dateCreditPayments.filter(p => String(p.cashierId) === String(u.id) || p.cashierName === u.fullName || p.cashierName === u.username);

      const salesTotal = staffSales.reduce((acc, s) => acc + (Number(s.grandTotal) || 0), 0);
      const staffCOGS = staffSales.reduce((acc, s) => acc + (cogsBySaleId[s.id] || 0), 0);
      const staffProfit = salesTotal - staffCOGS;
      const billsCount = staffSales.length;
      
      let cashTotal = 0;
      staffSales.forEach(s => {
        if (s.paymentMethod === 'cash') cashTotal += Number(s.grandTotal) || 0;
        else if (s.paymentMethod === 'split') cashTotal += Number(s.paidCash) || 0;
      });

      const returnsTotal = staffReturns.reduce((acc, r) => acc + (Number(r.totalRefund) || 0), 0);
      const creditGiven = staffSales.reduce((acc, s) => acc + (Number(s.creditAmount) || (s.paymentMethod === 'credit' ? s.grandTotal : 0)), 0);
      const creditCollected = staffCredit.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

      const netCashInDrawer = Math.max(0, cashTotal + creditCollected - returnsTotal);

      return `
        <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 text-xs">
          <td class="p-3">
            <div class="font-bold text-slate-100 flex items-center gap-1.5">
              <span>${u.fullName || u.username}</span>
              <span class="px-1.5 py-0.2 rounded text-[9px] font-bold ${
                u.role === 'admin' ? 'bg-purple-950 text-purple-300 border border-purple-800' :
                u.role === 'manager' ? 'bg-blue-950 text-blue-300 border border-blue-800' :
                'bg-emerald-950 text-emerald-300 border border-emerald-800'
              }">${(u.role || 'cashier').toUpperCase()}</span>
            </div>
            <div class="text-[10px] text-slate-400 font-mono">@${u.username}</div>
          </td>
          <td class="p-3 text-center font-mono font-bold ${billsCount > 0 ? 'text-sky-300' : 'text-slate-500'}">
            ${billsCount} Bills
          </td>
          <td class="p-3 text-right font-mono font-black ${salesTotal > 0 ? 'text-sky-400' : 'text-slate-500'}">
            ${formatLKR(salesTotal)}
          </td>
          <td class="p-3 text-right font-mono font-bold ${staffProfit > 0 ? 'text-emerald-400' : (staffProfit < 0 ? 'text-rose-400' : 'text-slate-500')}">
            ${formatLKR(staffProfit)}
          </td>
          <td class="p-3 text-right font-mono font-bold ${netCashInDrawer > 0 ? 'text-emerald-400' : 'text-slate-500'}">
            ${formatLKR(netCashInDrawer)}
          </td>
          <td class="p-3 text-right font-mono ${returnsTotal > 0 ? 'text-amber-400 font-bold' : 'text-slate-500'}">
            ${returnsTotal > 0 ? formatLKR(returnsTotal) : 'Rs. 0.00'}
          </td>
          <td class="p-3 text-right font-mono ${creditGiven > 0 ? 'text-rose-400 font-bold' : 'text-slate-500'}">
            ${creditGiven > 0 ? formatLKR(creditGiven) : 'Rs. 0.00'}
          </td>
          <td class="p-3 text-right">
            <button onclick="DashboardManager.filterByStaffId(${u.id})" class="px-2.5 py-1 bg-slate-800 hover:bg-sky-600 text-slate-300 hover:text-white rounded-lg text-[11px] font-semibold transition">
              View Stats &rarr;
            </button>
          </td>
        </tr>
      `;
    }).join('');
  },

  renderInventoryAlerts(allProducts, now = new Date(), in30Days = new Date(Date.now() + 30 * 86400000)) {
    const container = document.getElementById('dashAlertsContainer');
    if (!container) return;

    const lowStockItems = allProducts.filter(p => {
      const min = Number(p.minStock) || 0;
      const stock = Number(p.currentStock) || 0;
      return min > 0 && stock <= min && stock > 0;
    });
    const expiredItems = allProducts.filter(p => p.expiryDate && new Date(p.expiryDate) <= now);
    const nearExpiryItems = allProducts.filter(p => p.expiryDate && new Date(p.expiryDate) > now && new Date(p.expiryDate) <= in30Days);

    const totalCount = lowStockItems.length + expiredItems.length + nearExpiryItems.length;

    if (totalCount === 0) {
      container.innerHTML = `
        <div class="p-3.5 bg-emerald-950/40 border border-emerald-800/60 rounded-2xl flex items-center justify-between">
          <div class="flex items-center gap-3">
            <span class="text-xl">✅</span>
            <div>
              <div class="text-xs font-bold text-emerald-300">All Inventory Healthy</div>
              <div class="text-[11px] text-slate-400">No low-stock or expired items detected in the supermarket.</div>
            </div>
          </div>
          <button onclick="App.switchTab('inventory')" class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold transition">
            View Stock &rarr;
          </button>
        </div>
      `;
      return;
    }

    let displayedItems = [];
    if (this.currentAlertTab === 'low') {
      displayedItems = lowStockItems.map(p => ({ ...p, alertType: 'low', badge: '⚠️ LOW STOCK' }));
    } else if (this.currentAlertTab === 'expired') {
      displayedItems = expiredItems.map(p => ({ ...p, alertType: 'expired', badge: '🚨 EXPIRED' }));
    } else if (this.currentAlertTab === 'nearExpiry') {
      displayedItems = nearExpiryItems.map(p => ({ ...p, alertType: 'nearExpiry', badge: '⏳ EXPIRING SOON' }));
    } else {
      displayedItems = [
        ...expiredItems.map(p => ({ ...p, alertType: 'expired', badge: '🚨 EXPIRED' })),
        ...nearExpiryItems.map(p => ({ ...p, alertType: 'nearExpiry', badge: '⏳ EXPIRING SOON' })),
        ...lowStockItems.map(p => ({ ...p, alertType: 'low', badge: '⚠️ LOW STOCK' }))
      ];
    }

    container.innerHTML = `
      <div class="space-y-3">
        <!-- Top Bar with Tabs -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div class="flex items-center gap-2">
            <span class="p-1 rounded bg-rose-950 text-rose-400 border border-rose-800 text-xs font-mono font-black">${totalCount}</span>
            <h4 class="text-xs font-extrabold uppercase tracking-wider text-slate-200">
              ${I18n.currentLang === 'si' ? 'තොග සහ කල්ඉකුත් වීමේ අනතුරු ඇඟවීම්' : 'Inventory Alerts & Warnings'}
            </h4>
          </div>

          <div class="flex items-center gap-1 overflow-x-auto text-[11px]">
            <button onclick="DashboardManager.setAlertTab('all')" class="px-2.5 py-1 rounded-lg font-bold transition ${this.currentAlertTab === 'all' ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-400'}">
              All (${totalCount})
            </button>
            <button onclick="DashboardManager.setAlertTab('low')" class="px-2.5 py-1 rounded-lg font-bold transition ${this.currentAlertTab === 'low' ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-400'}">
              Low Stock (${lowStockItems.length})
            </button>
            <button onclick="DashboardManager.setAlertTab('expired')" class="px-2.5 py-1 rounded-lg font-bold transition ${this.currentAlertTab === 'expired' ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-400'}">
              Expired (${expiredItems.length})
            </button>
            <button onclick="DashboardManager.setAlertTab('nearExpiry')" class="px-2.5 py-1 rounded-lg font-bold transition ${this.currentAlertTab === 'nearExpiry' ? 'bg-orange-600 text-white' : 'bg-slate-800 text-slate-400'}">
              Expiring Soon (${nearExpiryItems.length})
            </button>
          </div>
        </div>

        <!-- Alerts Table / List -->
        <div class="overflow-x-auto max-h-56 overflow-y-auto">
          <table class="w-full text-left text-xs">
            <thead class="bg-slate-850 text-slate-400 text-[10px] uppercase font-bold sticky top-0">
              <tr>
                <th class="p-2">Type</th>
                <th class="p-2">Item Name & SKU</th>
                <th class="p-2 text-center">Current Stock</th>
                <th class="p-2 text-center">Min Stock</th>
                <th class="p-2">Expiry Date</th>
                <th class="p-2 text-right">Quick Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800/60 font-mono">
              ${displayedItems.map(p => `
                <tr class="hover:bg-slate-800/40">
                  <td class="p-2">
                    <span class="px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                      p.alertType === 'expired' ? 'bg-rose-950 text-rose-300 border border-rose-800' :
                      p.alertType === 'nearExpiry' ? 'bg-orange-950 text-orange-300 border border-orange-800' :
                      'bg-amber-950 text-amber-300 border border-amber-800'
                    }">
                      ${p.badge}
                    </span>
                  </td>
                  <td class="p-2 font-sans font-semibold text-slate-200">
                    <div>${p.name}</div>
                    <div class="text-[10px] text-slate-500 font-mono">SKU: ${p.sku} &bull; Brand: ${p.brand || '---'}</div>
                  </td>
                  <td class="p-2 text-center font-bold ${(p.currentStock || 0) <= (p.minStock || 0) ? 'text-rose-400' : 'text-slate-300'}">
                    ${p.currentStock || 0} ${p.unit}
                  </td>
                  <td class="p-2 text-center text-slate-400">${p.minStock || 0}</td>
                  <td class="p-2 font-mono text-[11px] ${
                    p.alertType === 'expired' ? 'text-rose-400 font-bold' :
                    p.alertType === 'nearExpiry' ? 'text-orange-400 font-bold' : 'text-slate-400'
                  }">
                    ${p.expiryDate || 'No Expiry'}
                  </td>
                  <td class="p-2 text-right">
                    <button onclick="App.switchTab('grn'); GRNManager.openAddGRNModal();" class="px-2.5 py-1 bg-sky-700 hover:bg-sky-600 text-white rounded-lg text-[11px] font-sans font-bold transition">
                      + Reorder
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  setAlertTab(tab) {
    this.currentAlertTab = tab;
    this.renderDashboard();
  },

  renderCharts(allSales, daySales, saleItems, expenses) {
    if (!window.Chart) return;

    try {
      // Chart 1: 7-Day Sales vs Profit
      const trendCtx = document.getElementById('dashTrendChart');
      if (trendCtx) {
        if (this.charts.trend) {
          try { this.charts.trend.destroy(); } catch (e) {}
        }

        const labels = [];
        const salesData = [];
        const profitData = [];

        for (let i = 6; i >= 0; i--) {
          const d = new Date(Date.now() - i * 86400000);
          const dStr = this.getDateStr(d);
          labels.push(d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }));

          const currentDaySales = allSales.filter(s => this.getDateStr(s.timestamp || s.date) === dStr);
          const dayRev = currentDaySales.reduce((acc, s) => acc + (Number(s.grandTotal) || 0), 0);
          salesData.push(dayRev);

          const daySaleIds = new Set(currentDaySales.map(s => s.id));
          let cogs = 0;
          saleItems.filter(i => daySaleIds.has(i.saleId)).forEach(i => {
            cogs += (Number(i.costPrice) || 0) * (Number(i.qty) || 0);
          });
          const dayExp = (this.selectedStaffId === 'all') ? expenses.filter(e => this.getDateStr(e.date || e.timestamp) === dStr).reduce((acc, e) => acc + (Number(e.amount) || 0), 0) : 0;
          profitData.push(Math.max(0, dayRev - cogs - dayExp));
        }

        this.charts.trend = new Chart(trendCtx, {
          type: 'line',
          data: {
            labels,
            datasets: [
              {
                label: I18n.currentLang === 'si' ? 'විකුණුම් (Sales)' : 'Sales Revenue',
                data: salesData,
                borderColor: '#38bdf8',
                backgroundColor: 'rgba(56, 189, 248, 0.15)',
                borderWidth: 2.5,
                tension: 0.35,
                fill: true,
                pointBackgroundColor: '#38bdf8'
              },
              {
                label: I18n.currentLang === 'si' ? 'ශුද්ධ ලාභය (Profit)' : 'Net Profit',
                data: profitData,
                borderColor: '#10b981',
                backgroundColor: 'rgba(16, 185, 129, 0.1)',
                borderWidth: 2.5,
                tension: 0.35,
                fill: true,
                pointBackgroundColor: '#10b981'
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: {
                labels: { color: '#94a3b8', font: { size: 11, family: 'Inter' } }
              }
            },
            scales: {
              x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } },
              y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } }
            }
          }
        });
      }

      // Chart 2: Payment Methods Breakdown (Doughnut)
      const payCtx = document.getElementById('dashPaymentMethodChart');
      if (payCtx) {
        if (this.charts.payment) {
          try { this.charts.payment.destroy(); } catch (e) {}
        }

        const payMap = { cash: 0, card: 0, bank: 0, credit: 0 };
        const chartSales = daySales || [];
        chartSales.forEach(s => {
          const method = s.paymentMethod || 'cash';
          if (method === 'split') {
            payMap.cash += Number(s.paidCash) || 0;
            payMap.credit += Number(s.creditAmount) || 0;
          } else if (payMap[method] !== undefined) {
            payMap[method] += Number(s.grandTotal) || 0;
          } else {
            payMap.cash += Number(s.grandTotal) || 0;
          }
        });

        this.charts.payment = new Chart(payCtx, {
          type: 'doughnut',
          data: {
            labels: [
              I18n.currentLang === 'si' ? 'මුදල් (Cash)' : 'Cash',
              I18n.currentLang === 'si' ? 'කාඩ්පත් (Card)' : 'Card',
              I18n.currentLang === 'si' ? 'QR / බැංකු (QR/Bank)' : 'QR / Bank',
              I18n.currentLang === 'si' ? 'ණයට (Credit)' : 'Store Credit'
            ],
            datasets: [{
              data: [payMap.cash, payMap.card, payMap.bank, payMap.credit],
              backgroundColor: ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b'],
              borderWidth: 0
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: {
                position: 'bottom',
                labels: { color: '#94a3b8', font: { size: 10, family: 'Inter' }, boxWidth: 12 }
              }
            }
          }
        });
      }
    } catch (err) {
      console.warn('[Dashboard] Chart render warning:', err);
    }
  },

  renderRecentTransactions(sales) {
    const tbody = document.getElementById('dashRecentSalesBody');
    if (!tbody) return;

    const recent = sales.slice(-10).reverse();
    if (recent.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-6 text-slate-500">${I18n.currentLang === 'si' ? 'විකුණුම් වාර්තා නොමැත' : 'No sales recorded yet.'}</td></tr>`;
      return;
    }

    tbody.innerHTML = recent.map(s => `
      <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 text-xs">
        <td class="p-2.5 font-mono font-bold text-sky-400">${s.invoiceNo}</td>
        <td class="p-2.5">
          <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300">
            ${s.cashierName || 'Cashier'}
          </span>
        </td>
        <td class="p-2.5 text-slate-300 font-semibold">${s.customerName || 'Walk-in'}</td>
        <td class="p-2.5 text-slate-400 font-mono text-[11px]">${new Date(s.timestamp || s.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
        <td class="p-2.5">
          <span class="px-2 py-0.5 rounded text-[10px] uppercase font-bold ${
            s.paymentMethod === 'cash' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' :
            s.paymentMethod === 'card' ? 'bg-blue-950 text-blue-300 border border-blue-800' :
            s.paymentMethod === 'credit' ? 'bg-amber-950 text-amber-300 border border-amber-800' :
            s.paymentMethod === 'split' ? 'bg-purple-950 text-purple-300 border border-purple-800' :
            'bg-slate-800 text-slate-300'
          }">
            ${s.paymentMethod === 'split' ? 'SPLIT (Cash+Credit)' : s.paymentMethod}
          </span>
        </td>
        <td class="p-2.5 text-right font-mono font-bold text-slate-100">${formatLKR(s.grandTotal)}</td>
      </tr>
    `).join('');
  },

  async updateCollectionAppBadges() {
    try {
      let totalDue = 0;
      let debtors = 0;
      if (typeof db !== 'undefined' && db.customers) {
        const custs = await db.customers.toArray();
        custs.forEach(c => {
          const b = Number(c.creditBalance || 0);
          if (b > 0) { totalDue += b; debtors++; }
        });
      }
      let pendingPrices = 0;
      if (typeof db !== 'undefined' && db.farmerIntakes) {
        const intakes = await db.farmerIntakes.toArray();
        pendingPrices = intakes.filter(i => i.pricePending === true || i.paymentStatus === 'price_pending' || (i.items || []).some(it => it.pricePending === true)).length;
      }

      const creditBadge = document.getElementById('dashCollectionCreditBadge');
      if (creditBadge) {
        creditBadge.textContent = debtors;
        if (debtors > 0) creditBadge.classList.remove('hidden');
        else creditBadge.classList.add('hidden');
      }
      const dueText = document.getElementById('dashCollectionDueText');
      if (dueText) dueText.textContent = formatLKR(totalDue);

      const pendingBadge = document.getElementById('dashCollectionPendingBadge');
      if (pendingBadge) {
        pendingBadge.textContent = pendingPrices;
        if (pendingPrices > 0) pendingBadge.classList.remove('hidden');
        else pendingBadge.classList.add('hidden');
      }
      const pendingText = document.getElementById('dashFarmerPendingText');
      if (pendingText) pendingText.textContent = `මිල නැති: ${pendingPrices}`;
    } catch (e) {}
  }
};

window.DashboardManager = DashboardManager;
