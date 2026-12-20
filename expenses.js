/**
 * Expense Management & Categorized Cost Logging
 * Supports customizable expense categories (Daily/Weekly/Monthly Salaries, Rent, Utilities, etc.)
 */

const ExpenseManager = {
  currentCategoryFilter: 'all',
  viewMode: 'day', // 'day', 'month', 'all'
  selectedDate: null,
  selectedMonth: null,
  lastKnownToday: null,

  defaultCategories: [
    'Staff Salary - Daily (දෛනික වැටුප්)',
    'Staff Salary - Weekly (සතිපතා වැටුප්)',
    'Staff Salary - Monthly (මාසික වැටුප්)',
    'Electricity (විදුලි බිල්)',
    'Water (ජල බිල්)',
    'Shop Rent (කුලී)',
    'Transport & Fuel (ප්‍රවාහන සහ ඉන්ධන)',
    'Maintenance & Repairs (නඩත්තු සහ අලුත්වැඩියා)',
    'Tea & Staff Meals (තේ සහ ආහාර)',
    'Packaging & Bags (ඇසුරුම් / බෑග්)',
    'Other Expenses (වෙනත් වියදම්)'
  ],

  getDateStr(d) {
    if (!d) return '';
    if (typeof window.getLocalDateStr === 'function') {
      return getLocalDateStr(d);
    }
    const dateObj = (d instanceof Date) ? d : new Date(d);
    if (isNaN(dateObj.getTime())) return typeof d === 'string' ? d.slice(0, 10) : '';
    return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
  },

  async init() {
    const todayStr = this.getDateStr(new Date());
    const currentMonthStr = todayStr.slice(0, 7);

    // Automatic daily reset on first load or when a new calendar day starts
    if (!this.lastKnownToday || this.lastKnownToday !== todayStr) {
      this.lastKnownToday = todayStr;
      this.selectedDate = todayStr;
      this.selectedMonth = currentMonthStr;
    } else {
      if (!this.selectedDate) this.selectedDate = todayStr;
      if (!this.selectedMonth) this.selectedMonth = currentMonthStr;
    }

    this.syncFilterUI();
    await this.populateCategoryDropdown();
    await this.renderCategoryFilterBar();
    await this.renderExpensesTable();
    await this.renderExpenseSummary();
  },

  resetForNewDay(newDateStr, shouldRender = true) {
    const todayStr = newDateStr || this.getDateStr(new Date());
    this.lastKnownToday = todayStr;
    this.selectedDate = todayStr;
    this.selectedMonth = todayStr.slice(0, 7);
    this.syncFilterUI();
    if (shouldRender) {
      this.renderExpensesTable();
      this.renderExpenseSummary();
    }
  },

  syncFilterUI() {
    const dateInput = document.getElementById('expenseDateFilterInput');
    if (dateInput && this.selectedDate) dateInput.value = this.selectedDate;

    const monthInput = document.getElementById('expenseMonthFilterInput');
    if (monthInput && this.selectedMonth) monthInput.value = this.selectedMonth;

    const btnDay = document.getElementById('expModeDayBtn');
    const btnMonth = document.getElementById('expModeMonthBtn');
    const btnAll = document.getElementById('expModeAllBtn');
    const activeCls = 'px-3 py-1.5 rounded-lg text-xs font-bold transition bg-sky-600 text-white shadow';
    const inactiveCls = 'px-3 py-1.5 rounded-lg text-xs font-bold transition text-slate-400 hover:text-white';

    if (btnDay) btnDay.className = this.viewMode === 'day' ? activeCls : inactiveCls;
    if (btnMonth) btnMonth.className = this.viewMode === 'month' ? 'px-3 py-1.5 rounded-lg text-xs font-bold transition bg-amber-600 text-white shadow' : inactiveCls;
    if (btnAll) btnAll.className = this.viewMode === 'all' ? activeCls : inactiveCls;
  },

  async setViewMode(mode) {
    this.viewMode = (mode === 'month' || mode === 'all') ? mode : 'day';
    const todayStr = this.getDateStr(new Date());
    if (!this.selectedDate) this.selectedDate = todayStr;
    if (!this.selectedMonth) this.selectedMonth = todayStr.slice(0, 7);
    this.syncFilterUI();
    await this.renderExpensesTable();
    await this.renderExpenseSummary();
  },

  async setDateToToday() {
    const todayStr = this.getDateStr(new Date());
    this.lastKnownToday = todayStr;
    this.viewMode = 'day';
    this.selectedDate = todayStr;
    this.selectedMonth = todayStr.slice(0, 7);
    this.syncFilterUI();
    await this.renderExpensesTable();
    await this.renderExpenseSummary();
  },

  async onDateFilterChange(val) {
    const todayStr = this.getDateStr(new Date());
    this.viewMode = 'day';
    this.selectedDate = val || todayStr;
    this.selectedMonth = this.selectedDate.slice(0, 7);
    this.syncFilterUI();
    await this.renderExpensesTable();
    await this.renderExpenseSummary();
  },

  async setMonthToCurrent() {
    const todayStr = this.getDateStr(new Date());
    this.viewMode = 'month';
    this.selectedMonth = todayStr.slice(0, 7);
    this.syncFilterUI();
    await this.renderExpensesTable();
    await this.renderExpenseSummary();
  },

  async onMonthFilterChange(val) {
    const todayStr = this.getDateStr(new Date());
    this.viewMode = 'month';
    this.selectedMonth = val || todayStr.slice(0, 7);
    this.syncFilterUI();
    await this.renderExpensesTable();
    await this.renderExpenseSummary();
  },

  async jumpToDay(dateStr) {
    if (!dateStr) return;
    await this.onDateFilterChange(dateStr);
  },

  _getFilteredExpenses(allCleanExpenses) {
    const todayStr = this.getDateStr(new Date());
    const activeDate = this.selectedDate || todayStr;
    const activeMonth = this.selectedMonth || activeDate.slice(0, 7);

    let list = allCleanExpenses;
    if (this.viewMode === 'day') {
      list = list.filter(e => this.getDateStr(e.date || e.timestamp) === activeDate);
    } else if (this.viewMode === 'month') {
      list = list.filter(e => this.getDateStr(e.date || e.timestamp).startsWith(activeMonth));
    }

    if (this.currentCategoryFilter !== 'all') {
      list = list.filter(e => e.category === this.currentCategoryFilter);
    }
    return list;
  },

  async getCategories() {
    try {
      const stored = localStorage.getItem('pos_custom_expense_categories');
      let cats = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(cats) || cats.length === 0) {
        cats = [...this.defaultCategories];
        localStorage.setItem('pos_custom_expense_categories', JSON.stringify(cats));
      }

      // Filter out any farmer categories
      cats = cats.filter(c => !c.toLowerCase().includes('farmer'));

      // Also gather any categories found in existing non-farmer expenses
      const allExpenses = await db.expenses.toArray();
      allExpenses.forEach(e => {
        if (e.category && !e.category.toLowerCase().includes('farmer') && !cats.includes(e.category)) {
          cats.push(e.category);
        }
      });

      return cats;
    } catch (e) {
      return [...this.defaultCategories];
    }
  },

  async saveCategory(newCat) {
    const trimmed = (newCat || '').trim();
    if (!trimmed) return null;

    const cats = await this.getCategories();
    if (!cats.some(c => c.toLowerCase() === trimmed.toLowerCase())) {
      cats.push(trimmed);
      localStorage.setItem('pos_custom_expense_categories', JSON.stringify(cats));
    }
    return trimmed;
  },

  async populateCategoryDropdown(selectedVal = '') {
    const select = document.getElementById('expenseCategoryInput');
    if (!select) return;

    const categories = await this.getCategories();
    select.innerHTML = categories.map(c => `<option value="${c}">${c}</option>`).join('') +
      `<option value="__new__" class="font-bold text-sky-400">➕ + නව වර්ගයක් එක් කරන්න (Add New Category)...</option>`;

    if (selectedVal && categories.includes(selectedVal)) {
      select.value = selectedVal;
    } else if (categories.length > 0) {
      select.value = categories[0];
    }
  },

  async onCategorySelectChange(selectEl) {
    if (selectEl && selectEl.value === '__new__') {
      await this.promptAddNewCategory();
    }
  },

  async promptAddNewCategory() {
    const catName = prompt('නව වියදම් වර්ගයේ නම ඇතුළත් කරන්න (Enter New Expense Category):\nඋදා: Salary - Kasun, Daily Wages, Cleaning, Generator Fuel...');
    if (catName && catName.trim()) {
      const saved = await this.saveCategory(catName.trim());
      await this.populateCategoryDropdown(saved);
      await this.renderCategoryFilterBar();
      if (window.SoundManager) SoundManager.playSuccessChime();
    } else {
      // Revert select away from __new__
      const select = document.getElementById('expenseCategoryInput');
      if (select && select.value === '__new__') {
        const cats = await this.getCategories();
        select.value = cats[0] || '';
      }
    }
  },

  async renderCategoryFilterBar() {
    const bar = document.getElementById('expenseCategoryFilterBar');
    if (!bar) return;

    const categories = await this.getCategories();
    const active = this.currentCategoryFilter;

    let html = `
      <button onclick="ExpenseManager.setCategoryFilter('all')" class="exp-filter-btn px-3 py-1.5 ${active === 'all' ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'} rounded-xl text-xs font-bold transition shrink-0" data-cat="all">
        All (සියල්ල)
      </button>
    `;

    categories.forEach(cat => {
      const isSelected = active === cat;
      html += `
        <button onclick="ExpenseManager.setCategoryFilter('${cat.replace(/'/g, "\\'")}')" class="exp-filter-btn px-3 py-1.5 ${isSelected ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'} rounded-xl text-xs font-bold transition shrink-0 whitespace-nowrap" data-cat="${cat}">
          ${cat}
        </button>
      `;
    });

    bar.innerHTML = html;
  },

  async setCategoryFilter(category) {
    this.currentCategoryFilter = category;
    await this.renderCategoryFilterBar();
    await this.renderExpensesTable();
    await this.renderExpenseSummary();
  },

  async renderExpenseSummary() {
    let expenses = await db.expenses.toArray();
    // Strictly isolate: Farmers liabilities are never in operational expenses
    expenses = expenses.filter(e => !e.category || !e.category.toLowerCase().includes('farmer'));

    const todayStr = this.getDateStr(new Date());
    if (this.lastKnownToday && this.lastKnownToday !== todayStr) {
      this.lastKnownToday = todayStr;
      this.selectedDate = todayStr;
      this.selectedMonth = todayStr.slice(0, 7);
    }
    const activeDate = this.selectedDate || todayStr;
    const activeMonth = this.selectedMonth || activeDate.slice(0, 7);

    // 1. Selected Day / Today Expenses (resets daily)
    const dayExpenses = expenses.filter(e => this.getDateStr(e.date || e.timestamp) === activeDate);
    const dayTotal = dayExpenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

    // 2. Selected Month Complete Expenses
    const monthExpenses = expenses.filter(e => this.getDateStr(e.date || e.timestamp).startsWith(activeMonth));
    const monthTotal = monthExpenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

    // 3. Active View (Day / Month / All + Category) Total
    const activeList = this._getFilteredExpenses(expenses);
    const activeTotal = activeList.reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

    const setEl = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    setEl('expenseDayCardTitle', activeDate === todayStr ? `📅 Today's Expenses (අද වියදම්)` : `📅 Expenses (${activeDate})`);
    setEl('expenseDayTotalDisplay', formatLKR(dayTotal));
    setEl('expenseDayCountDisplay', `${dayExpenses.length} entries`);

    setEl('expenseMonthLabelDisplay', activeMonth);
    setEl('expenseMonthTotalDisplay', formatLKR(monthTotal));

    setEl('expenseTotalDisplay', formatLKR(activeTotal));
    setEl('expenseActiveCountDisplay', `${activeList.length} entries`);

    const periodBadge = document.getElementById('expenseActivePeriodBadge');
    const periodLabel = document.getElementById('expenseActivePeriodLabel');
    if (this.viewMode === 'month') {
      if (periodBadge) {
        periodBadge.textContent = `📆 MONTH: ${activeMonth}`;
        periodBadge.className = 'px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-800';
      }
      if (periodLabel) periodLabel.textContent = `Month ${activeMonth} • Category: ${this.currentCategoryFilter === 'all' ? 'All' : this.currentCategoryFilter}`;
    } else if (this.viewMode === 'all') {
      if (periodBadge) {
        periodBadge.textContent = `🌐 ALL TIME`;
        periodBadge.className = 'px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-950 text-indigo-300 border border-indigo-800';
      }
      if (periodLabel) periodLabel.textContent = `All Dates • Category: ${this.currentCategoryFilter === 'all' ? 'All' : this.currentCategoryFilter}`;
    } else {
      if (periodBadge) {
        periodBadge.textContent = activeDate === todayStr ? `📅 TODAY (${todayStr})` : `📅 DATE: ${activeDate}`;
        periodBadge.className = 'px-2 py-0.5 rounded text-[10px] font-bold bg-sky-950 text-sky-300 border border-sky-800';
      }
      if (periodLabel) periodLabel.textContent = `Date ${activeDate} • Category: ${this.currentCategoryFilter === 'all' ? 'All' : this.currentCategoryFilter}`;
    }

    this.renderMonthlySummaryPanel(monthExpenses, activeMonth, monthTotal);
  },

  renderMonthlySummaryPanel(monthExpenses, monthStr, monthTotal) {
    const panel = document.getElementById('expenseMonthlySummaryPanel');
    if (!panel) return;

    if (this.viewMode !== 'month') {
      panel.classList.add('hidden');
      panel.innerHTML = '';
      return;
    }

    panel.classList.remove('hidden');

    const catMap = {};
    const dayMap = {};
    monthExpenses.forEach(e => {
      const amt = Number(e.amount) || 0;
      const cat = e.category || 'Other Expenses';
      const dStr = this.getDateStr(e.date || e.timestamp);
      catMap[cat] = (catMap[cat] || 0) + amt;
      if (dStr) {
        if (!dayMap[dStr]) dayMap[dStr] = { date: dStr, count: 0, total: 0 };
        dayMap[dStr].count += 1;
        dayMap[dStr].total += amt;
      }
    });

    const sortedCats = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
    const sortedDays = Object.values(dayMap).sort((a, b) => b.date.localeCompare(a.date));

    panel.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <!-- Category Breakdown -->
        <div class="p-4 bg-slate-900 border border-amber-800/40 rounded-2xl">
          <div class="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
            <h4 class="text-xs font-extrabold text-amber-300 uppercase">📊 ${monthStr} වියදම් වර්ග අනුව (By Category)</h4>
            <span class="font-mono font-black text-rose-400 text-xs">${formatLKR(monthTotal)}</span>
          </div>
          <div class="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            ${sortedCats.length === 0 ? `<div class="text-xs text-slate-500 py-4 text-center">මෙම මාසයේ වියදම් නැත.</div>` :
              sortedCats.map(([cat, amt]) => {
                const pct = monthTotal > 0 ? ((amt / monthTotal) * 100).toFixed(1) : 0;
                return `
                  <div class="flex items-center justify-between text-xs p-2 bg-slate-950/60 rounded-xl border border-slate-800/80">
                    <span class="text-slate-200 font-semibold truncate pr-2">${cat}</span>
                    <span class="font-mono font-bold text-rose-400 shrink-0">${formatLKR(amt)} <span class="text-[10px] text-slate-500">(${pct}%)</span></span>
                  </div>
                `;
              }).join('')}
          </div>
        </div>

        <!-- Day-by-Day Breakdown -->
        <div class="p-4 bg-slate-900 border border-slate-800 rounded-2xl">
          <div class="flex items-center justify-between pb-2 mb-2 border-b border-slate-800">
            <h4 class="text-xs font-extrabold text-sky-300 uppercase">📅 ${monthStr} දෛනික වියදම් සාරාංශය (Day-by-Day)</h4>
            <span class="text-[11px] text-slate-400">${sortedDays.length} days</span>
          </div>
          <div class="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            ${sortedDays.length === 0 ? `<div class="text-xs text-slate-500 py-4 text-center">මෙම මාසයේ වියදම් නැත.</div>` :
              sortedDays.map(d => `
                <div class="flex items-center justify-between text-xs p-2 bg-slate-950/60 rounded-xl border border-slate-800/80">
                  <div>
                    <span class="font-mono font-bold text-slate-200">${d.date}</span>
                    <span class="text-[10px] text-slate-500 ml-1.5">(${d.count} items)</span>
                  </div>
                  <div class="flex items-center gap-2">
                    <span class="font-mono font-bold text-rose-400">${formatLKR(d.total)}</span>
                    <button onclick="ExpenseManager.jumpToDay('${d.date}')" class="px-2 py-0.5 bg-slate-800 hover:bg-sky-600 text-slate-200 rounded text-[10px] font-bold transition">
                      View &rarr;
                    </button>
                  </div>
                </div>
              `).join('')}
          </div>
        </div>
      </div>
    `;
  },

  async renderExpensesTable() {
    const tbody = document.getElementById('expensesTableBody');
    if (!tbody) return;

    let expenses = await db.expenses.reverse().toArray();
    // Strictly isolate: Farmers liabilities are never in operational expenses
    expenses = expenses.filter(e => !e.category || !e.category.toLowerCase().includes('farmer'));
    expenses = this._getFilteredExpenses(expenses);

    if (expenses.length === 0) {
      const emptyMsg = this.viewMode === 'day'
        ? `${this.selectedDate || 'අද'} දින සඳහා වියදම් සටහන් කර නැත (No expenses recorded for this date).`
        : (this.viewMode === 'month'
          ? `${this.selectedMonth || ''} මාසය සඳහා වියදම් සටහන් කර නැත (No expenses recorded for this month).`
          : 'වියදම් සටහන් කර නැත (No expenses recorded yet).');
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-8 text-slate-400">${emptyMsg}</td></tr>`;
      return;
    }

    tbody.innerHTML = expenses.map(e => {
      const safeId = String(e.id).replace(/'/g, "\\'");
      return `
      <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 text-xs transition">
        <td class="p-3 font-mono text-slate-400">${this.getDateStr(e.date || e.timestamp)}</td>
        <td class="p-3 font-semibold text-slate-100">${e.title}</td>
        <td class="p-3">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-sky-300 border border-slate-700">
            ${e.category}
          </span>
        </td>
        <td class="p-3 font-mono font-bold text-rose-400 text-right">${formatLKR(e.amount)}</td>
        <td class="p-3 text-slate-400 text-[11px]">${e.notes || '-'}</td>
        <td class="p-3 text-right">
          <button type="button" onclick="ExpenseManager.deleteExpense('${safeId}')" class="p-1.5 text-rose-400 hover:bg-rose-950 rounded transition cursor-pointer" title="Delete">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
          </button>
        </td>
      </tr>
    `;
    }).join('');
  },

  async openAddExpenseModal() {
    const form = document.getElementById('expenseForm');
    if (form) form.reset();
    const dateInput = document.getElementById('expenseDateInput');
    if (dateInput) {
      dateInput.value = (this.viewMode === 'day' && this.selectedDate) ? this.selectedDate : this.getDateStr(new Date());
    }
    await this.populateCategoryDropdown();
    document.getElementById('expenseModal')?.classList.remove('hidden');
  },

  async saveExpense(event) {
    if (event) event.preventDefault();
    const title = document.getElementById('expenseTitleInput')?.value.trim();
    let category = document.getElementById('expenseCategoryInput')?.value;
    const amount = parseFloat(document.getElementById('expenseAmountInput')?.value) || 0;
    const date = document.getElementById('expenseDateInput')?.value || this.getDateStr(new Date());
    const notes = document.getElementById('expenseNotesInput')?.value.trim() || '';

    if (!amount || amount <= 0) {
      alert('කරුණාකර වලංගු මුදලක් ඇතුළත් කරන්න (Please enter valid amount).');
      return;
    }

    if (!category || category === '__new__') {
      category = 'Other Expenses (වෙනත් වියදම්)';
    }

    await db.expenses.add({
      title,
      category,
      amount,
      date,
      notes,
      user: (window.AuthManager && AuthManager.currentUser) ? AuthManager.currentUser.username : 'admin',
      timestamp: new Date().toISOString()
    });

    if (this.viewMode === 'day') {
      this.selectedDate = date;
      this.selectedMonth = date.slice(0, 7);
    } else if (this.viewMode === 'month') {
      this.selectedMonth = date.slice(0, 7);
    }
    this.syncFilterUI();

    document.getElementById('expenseModal')?.classList.add('hidden');
    await this.renderCategoryFilterBar();
    await this.renderExpensesTable();
    await this.renderExpenseSummary();
    if (window.DashboardManager) {
      DashboardManager.renderDashboard().catch(() => {});
    }
    if (window.SoundManager) SoundManager.playSuccessChime();
  },

  async deleteExpense(id) {
    if (confirm('මෙම වියදම් සටහන මැකීමට ඔබට සහතිකද? (Delete this expense entry?)')) {
      let targetId = id;
      let existing = await db.expenses.get(id);
      if (!existing && !isNaN(Number(id))) {
        existing = await db.expenses.get(Number(id));
        if (existing) targetId = Number(id);
      }
      if (!existing) {
        const all = await db.expenses.toArray();
        existing = all.find(x => String(x.id) === String(id));
        if (existing) targetId = existing.id;
      }
      await db.expenses.delete(targetId);
      await this.renderExpensesTable();
      await this.renderExpenseSummary();
      if (window.DashboardManager) {
        DashboardManager.renderDashboard().catch(() => {});
      }
    }
  }
};

window.ExpenseManager = ExpenseManager;
