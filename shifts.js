/**
 * Cash Drawer & Shift Management (Opening Float, Sales Tracking, End of Shift Reconciliation & Variance)
 */

const ShiftManager = {
  activeShift: null,

  getDateStr(d) {
    if (!d) return '';
    if (typeof window.getLocalDateStr === 'function') return getLocalDateStr(d);
    const dateObj = (d instanceof Date) ? d : new Date(d);
    if (isNaN(dateObj.getTime())) return typeof d === 'string' ? d.slice(0, 10) : '';
    return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
  },

  async init() {
    await this.checkActiveShift();
    this.initCashFlowForm();
    const monthFilter = document.getElementById('shiftHistoryMonthFilter');
    if (monthFilter && !monthFilter.value) {
      monthFilter.value = this.getDateStr(new Date()).slice(0, 7);
    }
    await this.renderShiftsHistory();
  },

  async checkActiveShift() {
    const user = AuthManager.currentUser;
    if (!user) return;

    // Find any open shift
    const openShift = await db.shifts
      .where('status')
      .equals('open')
      .and(s => s.cashierId === user.id)
      .first();

    if (openShift) {
      this.activeShift = openShift;
      this.updateShiftStatusUI();
    } else {
      this.activeShift = null;
      this.updateShiftStatusUI();
    }
  },

  updateShiftStatusUI() {
    const statusPill = document.getElementById('headerShiftPill');
    const shiftViewCard = document.getElementById('activeShiftDetailsCard');

    if (this.activeShift) {
      this._syncCashFlowActiveShiftToggle();
      if (statusPill) {
        statusPill.innerHTML = `
          <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
          <span>Shift #${this.activeShift.id} (${I18n.currentLang === 'si' ? 'විවෘතයි' : (I18n.currentLang === 'bi' ? 'විවෘතයි / Open' : 'Open')})</span>
        `;
        statusPill.className = 'flex items-center gap-1.5 px-2.5 py-1 bg-emerald-950/80 border border-emerald-700 text-emerald-300 rounded-full text-xs font-semibold';
      }

      if (shiftViewCard) {
        const expectedCash = (this.activeShift.startingFloat || 0) + (this.activeShift.cashSales || 0);
        shiftViewCard.innerHTML = `
          <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <div class="p-4 bg-slate-900 border border-slate-700 rounded-2xl">
              <div class="text-xs text-slate-400">${I18n.t('openingFloat')}</div>
              <div class="text-lg font-black text-slate-100 font-mono mt-1">${formatLKR(this.activeShift.startingFloat)}</div>
            </div>
            <div class="p-4 bg-slate-900 border border-slate-700 rounded-2xl">
              <div class="text-xs text-slate-400">${I18n.t('cashSales')}</div>
              <div class="text-lg font-black text-emerald-400 font-mono mt-1">${formatLKR(this.activeShift.cashSales || 0)}</div>
            </div>
            <div class="p-4 bg-slate-900 border border-slate-700 rounded-2xl">
              <div class="text-xs text-slate-400">${I18n.t('cardQrSales')}</div>
              <div class="text-lg font-black text-sky-400 font-mono mt-1">${formatLKR((this.activeShift.cardSales || 0) + (this.activeShift.bankSales || 0))}</div>
            </div>
            <div class="p-4 bg-slate-900 border border-slate-700 rounded-2xl">
              <div class="text-xs text-slate-400">${I18n.t('expectedInDrawer')}</div>
              <div class="text-lg font-black text-amber-400 font-mono mt-1">${formatLKR(expectedCash)}</div>
            </div>
          </div>
          <div class="flex items-center justify-between p-4 bg-slate-900/60 border border-slate-800 rounded-xl">
            <div class="text-xs text-slate-300 font-mono">
              Started: <strong>${new Date(this.activeShift.startTime).toLocaleTimeString()}</strong> &bull; Total Txns: <strong>${this.activeShift.salesCount || 0}</strong>
            </div>
            <button onclick="ShiftManager.openCloseShiftModal()" class="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs transition flex items-center gap-2">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>
              ${I18n.t('endShiftReconcile')}
            </button>
          </div>
        `;
      }
    } else {
      this._syncCashFlowActiveShiftToggle();
      if (statusPill) {
        statusPill.innerHTML = `
          <span class="w-2 h-2 rounded-full bg-rose-400"></span>
          <span>${I18n.t('noShiftOpen')}</span>
        `;
        statusPill.className = 'flex items-center gap-1.5 px-2.5 py-1 bg-rose-950/80 border border-rose-700 text-rose-300 rounded-full text-xs font-semibold cursor-pointer';
        statusPill.onclick = () => ShiftManager.openStartShiftModal();
      }

      if (shiftViewCard) {
        shiftViewCard.innerHTML = `
          <div class="p-8 text-center bg-slate-900/40 border border-dashed border-slate-700 rounded-2xl">
            <div class="text-4xl mb-3">💵</div>
            <h3 class="text-base font-bold text-slate-100">${I18n.t('noShiftOpen')}</h3>
            <p class="text-xs text-slate-400 max-w-sm mx-auto mt-1 mb-4">${I18n.t('startShiftPrompt')}</p>
            <button onclick="ShiftManager.openStartShiftModal()" class="px-5 py-2.5 bg-sky-600 hover:bg-sky-500 text-white font-bold rounded-xl text-xs transition">
              ${I18n.t('openNewShiftBtn')}
            </button>
          </div>
        `;
      }
    }
  },

  openStartShiftModal() {
    document.getElementById('startShiftFloatInput').value = '5000.00';
    document.getElementById('startShiftModal').classList.remove('hidden');
  },

  async startNewShift(event) {
    event.preventDefault();
    const user = AuthManager.currentUser || { id: 1, fullName: 'Super Admin' };
    const floatAmt = parseFloat(document.getElementById('startShiftFloatInput').value) || 0;

    const newShift = {
      cashierId: user.id,
      cashierName: user.fullName,
      startTime: new Date().toISOString(),
      endTime: null,
      startingFloat: floatAmt,
      cashSales: 0,
      cardSales: 0,
      bankSales: 0,
      creditSales: 0,
      salesCount: 0,
      expectedCash: floatAmt,
      actualCash: 0,
      variance: 0,
      status: 'open'
    };

    const shiftId = await db.shifts.add(newShift);
    newShift.id = shiftId;
    this.activeShift = newShift;

    document.getElementById('startShiftModal').classList.add('hidden');
    this.updateShiftStatusUI();
    await this.renderShiftsHistory();
    SoundManager.playSuccessChime();
  },

  async recordSaleInShift(sale) {
    if (!this.activeShift) return;

    let cashInc = 0;
    let cardInc = 0;
    let bankInc = 0;
    let creditInc = 0;

    if (sale.paymentMethod === 'cash') cashInc = sale.grandTotal;
    else if (sale.paymentMethod === 'card') cardInc = sale.grandTotal;
    else if (sale.paymentMethod === 'bank') bankInc = sale.grandTotal;
    else if (sale.paymentMethod === 'credit') creditInc = sale.grandTotal;
    else if (sale.paymentMethod === 'split') {
      cashInc = Number(sale.paidCash) || 0;
      creditInc = Number(sale.creditAmount) || Math.max(0, sale.grandTotal - cashInc);
    }

    const updated = {
      cashSales: (this.activeShift.cashSales || 0) + cashInc,
      cardSales: (this.activeShift.cardSales || 0) + cardInc,
      bankSales: (this.activeShift.bankSales || 0) + bankInc,
      creditSales: (this.activeShift.creditSales || 0) + creditInc,
      salesCount: (this.activeShift.salesCount || 0) + 1
    };

    await db.shifts.update(this.activeShift.id, updated);
    this.activeShift = { ...this.activeShift, ...updated };
    this.updateShiftStatusUI();
  },

  openCloseShiftModal() {
    if (!this.activeShift) return;

    const expectedCash = (this.activeShift.startingFloat || 0) + (this.activeShift.cashSales || 0);

    document.getElementById('closeShiftFloatText').textContent = formatLKR(this.activeShift.startingFloat);
    document.getElementById('closeShiftCashSalesText').textContent = formatLKR(this.activeShift.cashSales || 0);
    document.getElementById('closeShiftCardSalesText').textContent = formatLKR((this.activeShift.cardSales || 0) + (this.activeShift.bankSales || 0));
    document.getElementById('closeShiftExpectedCashText').textContent = formatLKR(expectedCash);

    const actualInput = document.getElementById('closeShiftActualCashInput');
    actualInput.value = expectedCash;
    this.calculateShiftVariance();

    document.getElementById('closeShiftModal').classList.remove('hidden');
    actualInput.focus();
  },

  calculateShiftVariance() {
    if (!this.activeShift) return;
    const expectedCash = (this.activeShift.startingFloat || 0) + (this.activeShift.cashSales || 0);
    const actualCash = parseFloat(document.getElementById('closeShiftActualCashInput').value) || 0;
    const variance = actualCash - expectedCash;

    const varEl = document.getElementById('closeShiftVarianceText');
    if (varEl) {
      if (variance === 0) {
        varEl.textContent = 'Exact match (Rs. 0.00)';
        varEl.className = 'text-base font-black text-emerald-400 font-mono';
      } else if (variance > 0) {
        varEl.textContent = `+${formatLKR(variance)} (Surplus / Excess)`;
        varEl.className = 'text-base font-black text-sky-400 font-mono';
      } else {
        varEl.textContent = `${formatLKR(variance)} (Shortage / Deficit)`;
        varEl.className = 'text-base font-black text-rose-400 font-mono';
      }
    }
  },

  async confirmCloseShift() {
    if (!this.activeShift) return;

    const expectedCash = (this.activeShift.startingFloat || 0) + (this.activeShift.cashSales || 0);
    const actualCash = parseFloat(document.getElementById('closeShiftActualCashInput').value) || 0;
    const variance = actualCash - expectedCash;
    const notes = document.getElementById('closeShiftNotesInput').value.trim();

    const closedData = {
      endTime: new Date().toISOString(),
      expectedCash,
      actualCash,
      variance,
      notes,
      status: 'closed'
    };

    await db.shifts.update(this.activeShift.id, closedData);

    const shiftToPrint = { ...this.activeShift, ...closedData };
    this.activeShift = null;

    document.getElementById('closeShiftModal').classList.add('hidden');
    this.updateShiftStatusUI();
    await this.renderShiftsHistory();
    SoundManager.playSuccessChime();

    // Print Shift Z-Report Slip
    await this.printShiftZReport(shiftToPrint);
  },

  async printShiftZReport(shift) {
    const storeName = await getSetting('store_name', '');
    const storeNameSi = await getSetting('store_name_si', '');

    const htmlContent = `
      <div style="text-align:center; padding-bottom:6px; border-bottom:1.5px dashed #000; font-family:monospace;">
        ${storeName ? `<h2 style="font-size:15px; font-weight:800; text-transform:uppercase; margin:0;">${storeName}</h2>` : ''}
        ${storeNameSi && storeNameSi !== 'ලංකා මෙගා සුපර්මාර්කට්' ? `<div style="font-size:11px; font-weight:700;">${storeNameSi}</div>` : ''}
        <div style="font-size:11px; margin-top:3px; font-weight:700;">*** SHIFT Z-REPORT / CLOSING SLIP ***</div>
        <div style="font-size:10.5px;">Shift ID: #${shift.id}</div>
      </div>
      <div style="padding:5px 0; font-size:10.5px; font-family:monospace; border-bottom:1px dashed #000; line-height:1.4;">
        <div style="display:flex; justify-content:space-between;"><span>Cashier:</span><strong>${shift.cashierName || 'Cashier'}</strong></div>
        <div style="display:flex; justify-content:space-between;"><span>Started:</span><span>${new Date(shift.startTime).toLocaleString()}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>Closed:</span><span>${new Date(shift.endTime).toLocaleString()}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>Total Invoices:</span><strong>${shift.salesCount || 0}</strong></div>
      </div>
      <div style="padding:5px 0; font-size:11px; font-family:monospace; line-height:1.45; border-bottom:1.5px solid #000;">
        <div style="display:flex; justify-content:space-between;"><span>Starting Float:</span><span>${formatLKR(shift.startingFloat || 0)}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>Cash Sales:</span><span>${formatLKR(shift.cashSales || 0)}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>Card Sales:</span><span>${formatLKR(shift.cardSales || 0)}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>QR / Bank Sales:</span><span>${formatLKR(shift.bankSales || 0)}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>Credit Sales:</span><span>${formatLKR(shift.creditSales || 0)}</span></div>
        <div style="display:flex; justify-content:space-between; font-weight:700; border-top:1px solid #000; padding-top:3px; margin-top:3px;"><span>Expected Drawer Cash:</span><span>${formatLKR(shift.expectedCash || 0)}</span></div>
        <div style="display:flex; justify-content:space-between; font-weight:700;"><span>Actual Cash Counted:</span><span>${formatLKR(shift.actualCash || 0)}</span></div>
        <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:800; border-top:1.5px solid #000; padding-top:3px; margin-top:3px;">
          <span>VARIANCE:</span>
          <span>${(shift.variance || 0) > 0 ? '+' : ''}${formatLKR(shift.variance || 0)}</span>
        </div>
      </div>
      ${shift.notes ? `<div style="font-size:10px; font-style:italic; padding:4px 0; font-family:monospace;">Notes: ${shift.notes}</div>` : ''}
      <div style="text-align:center; padding-top:14px; font-size:11px; font-family:monospace;">
        <div>Cashier Signature: __________________</div>
        <div style="margin-top:14px;">Manager Signature: __________________</div>
      </div>
    `;

    await this._printThermalSlip(htmlContent, `Shift Z-Report #${shift.id}`);
  },

  async renderShiftsHistory() {
    const tbody = document.getElementById('shiftsHistoryTableBody');
    if (!tbody) return;

    const monthFilter = document.getElementById('shiftHistoryMonthFilter')?.value || '';
    let shifts = await db.shifts.reverse().toArray();

    if (monthFilter) {
      shifts = shifts.filter(s => {
        const dStr = s.date || this.getDateStr(s.startTime || s.endTime);
        return dStr && dStr.startsWith(monthFilter);
      });
    }

    // Monthly Cash-Flow P&L summary banner
    const summaryEl = document.getElementById('shiftCashFlowMonthSummary');
    if (summaryEl) {
      const cfEntries = shifts.filter(s => s.entryType === 'cashflow');
      const cfSales = cfEntries.reduce((acc, c) => acc + (Number(c.impliedSales) || 0), 0);
      const cfOutflows = cfEntries.reduce((acc, c) => acc + (Number(c.totalOutflows) || 0), 0);
      const cfProfit = cfEntries.reduce((acc, c) => acc + (Number(c.netCashProfit) || 0), 0);
      const scopeTxt = monthFilter ? `Month ${monthFilter}` : 'All Time';
      summaryEl.innerHTML = cfEntries.length > 0
        ? `🧮 <strong>${scopeTxt} Cash-Flow P&amp;L (${cfEntries.length} days):</strong> Est. Sales <strong class="text-sky-400 font-mono">${formatLKR(cfSales)}</strong> &bull; Outflows <strong class="text-rose-400 font-mono">${formatLKR(cfOutflows)}</strong> &bull; Net P&amp;L <strong class="${cfProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'} font-mono">${cfProfit >= 0 ? '+' : ''}${formatLKR(cfProfit)}</strong>`
        : `${scopeTxt}: ${shifts.length} shift records`;
    }

    if (shifts.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-8 text-slate-400">No shift or cash-flow closing records found for this period.</td></tr>`;
      return;
    }

    tbody.innerHTML = shifts.map(s => {
      const safeId = String(s.id).replace(/'/g, "\\'");
      if (s.entryType === 'cashflow') {
        const profit = Number(s.netCashProfit) || 0;
        const isProfit = profit >= 0;
        return `
          <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 text-xs bg-amber-950/10">
            <td class="p-3">
              <div class="font-mono font-bold text-amber-400 text-[11px]">#${String(s.id).slice(-6)}</div>
              <span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-950 text-amber-300 border border-amber-700">CASH-FLOW P&amp;L</span>
            </td>
            <td class="p-3">
              <div class="font-semibold text-slate-100">${s.cashierName || 'Staff'}</div>
              <div class="font-mono text-[11px] text-slate-400">${s.date || this.getDateStr(s.startTime)}</div>
              ${s.notes ? `<div class="text-[10px] text-slate-500 truncate max-w-[180px]">${s.notes}</div>` : ''}
            </td>
            <td class="p-3 font-mono text-right text-slate-300">
              <div>${formatLKR(s.totalStartingCash !== undefined ? s.totalStartingCash : (s.openingBalance || s.startingFloat || 0))}</div>
              ${(s.marketCashTaken || 0) > 0 ? `<div class="text-[10px] text-teal-400">Market Cash: ${formatLKR(s.marketCashTaken)}</div>` : ''}
            </td>
            <td class="p-3 font-mono text-right text-rose-400 font-bold" title="Market: ${formatLKR(s.marketPurchases || 0)} | Supplier: ${formatLKR(s.supplierCreditPaid || 0)} | Salary: ${formatLKR(s.salariesPaid || 0)} | Exp: ${formatLKR(s.otherExpenses || 0)}">
              <div>${formatLKR(s.totalOutflows || 0)}</div>
              ${(s.marketCashTaken || 0) > 0 ? `<div class="text-[10px] ${(s.marketCashBalance || 0) >= 0 ? 'text-emerald-400' : 'text-amber-400'}">Mkt Bal: ${formatLKR(s.marketCashBalance || 0)}</div>` : ''}
            </td>
            <td class="p-3 font-mono text-right text-sky-400 font-bold">${formatLKR(s.impliedSales || 0)}</td>
            <td class="p-3 font-mono text-right text-slate-100 font-bold">${formatLKR(s.closingHandCash || s.actualCash || 0)}</td>
            <td class="p-3 font-mono text-right font-black ${isProfit ? 'text-emerald-400' : 'text-rose-400'}">
              ${isProfit ? '+' : ''}${formatLKR(profit)}
              <div class="text-[9px] font-sans font-bold">${isProfit ? 'PROFIT (ලාභය)' : 'LOSS (අලාභය)'}</div>
            </td>
            <td class="p-3 text-center whitespace-nowrap space-x-1">
              <button type="button" onclick="ShiftManager.reprintShiftOrCashFlow('${safeId}')" class="px-2 py-1 bg-slate-800 hover:bg-sky-600 text-slate-200 rounded-lg text-[10px] font-bold transition cursor-pointer" title="Print Cash-Flow Slip">🖨️</button>
              <button type="button" onclick="ShiftManager.deleteCashFlowEntry('${safeId}')" class="px-2 py-1 bg-slate-800 hover:bg-rose-600 text-rose-400 hover:text-white rounded-lg text-[10px] font-bold transition cursor-pointer" title="Delete Entry">🗑️</button>
            </td>
          </tr>
        `;
      }

      const posTotalSales = (s.cashSales || 0) + (s.cardSales || 0) + (s.bankSales || 0) + (s.creditSales || 0);
      return `
        <tr class="border-b border-slate-800/80 hover:bg-slate-800/40 text-xs">
          <td class="p-3">
            <div class="font-mono font-bold text-sky-400 text-[11px]">#${String(s.id).slice(-6)}</div>
            <span class="px-1.5 py-0.5 rounded text-[9px] font-bold ${s.status === 'open' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800 animate-pulse' : 'bg-slate-800 text-slate-400'}">${(s.status || 'closed').toUpperCase()}</span>
          </td>
          <td class="p-3">
            <div class="font-semibold text-slate-100">${s.cashierName || 'Cashier'}</div>
            <div class="font-mono text-[11px] text-slate-400">${new Date(s.startTime).toLocaleDateString()} ${new Date(s.startTime).toLocaleTimeString()}</div>
          </td>
          <td class="p-3 font-mono text-right">${formatLKR(s.startingFloat)}</td>
          <td class="p-3 font-mono text-right text-slate-400">${s.salesCount || 0} bills</td>
          <td class="p-3 font-mono text-right text-emerald-400 font-bold">${formatLKR(posTotalSales)}</td>
          <td class="p-3 font-mono text-right text-slate-200">${s.status === 'closed' ? formatLKR(s.actualCash || 0) : '-'}</td>
          <td class="p-3 font-mono text-right font-bold ${(s.variance || 0) < 0 ? 'text-rose-400' : (s.variance || 0) > 0 ? 'text-sky-400' : 'text-slate-300'}">
            ${s.status === 'closed' ? `${(s.variance || 0) > 0 ? '+' : ''}${formatLKR(s.variance || 0)}` : 'Open'}
          </td>
          <td class="p-3 text-center whitespace-nowrap">
            ${s.status === 'closed' ? `<button type="button" onclick="ShiftManager.reprintShiftOrCashFlow('${safeId}')" class="px-2 py-1 bg-slate-800 hover:bg-sky-600 text-slate-200 rounded-lg text-[10px] font-bold transition cursor-pointer" title="Reprint Z-Report">🖨️</button>` : `<button type="button" onclick="ShiftManager.openCloseShiftModal()" class="px-2 py-1 bg-rose-700 hover:bg-rose-600 text-white rounded-lg text-[10px] font-bold cursor-pointer">Close</button>`}
          </td>
        </tr>
      `;
    }).join('');
  },

  clearHistoryMonthFilter() {
    const monthFilter = document.getElementById('shiftHistoryMonthFilter');
    if (monthFilter) monthFilter.value = '';
    this.renderShiftsHistory();
  },

  _syncCashFlowActiveShiftToggle() {
    const wrapper = document.getElementById('cfAlsoCloseShiftWrapper');
    const txt = document.getElementById('cfAlsoCloseActiveShiftText');
    if (!wrapper) return;
    if (this.activeShift) {
      wrapper.classList.remove('hidden');
      if (txt) txt.textContent = `Also close current Open Shift #${this.activeShift.id} (Float: ${formatLKR(this.activeShift.startingFloat || 0)})`;
    } else {
      wrapper.classList.add('hidden');
    }
  },

  initCashFlowForm() {
    const dateInput = document.getElementById('cfDateInput');
    if (dateInput && !dateInput.value) {
      dateInput.value = this.getDateStr(new Date());
    }
    const openInput = document.getElementById('cfOpeningCashInput');
    if (openInput && (!openInput.value || Number(openInput.value) === 0) && this.activeShift) {
      openInput.value = Number(this.activeShift.startingFloat || 0);
    }
    this._syncCashFlowActiveShiftToggle();
    this.recalculateCashFlow();
  },

  openCashFlowPanel() {
    this.initCashFlowForm();
    const panel = document.getElementById('cashFlowClosingPanel');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const openInput = document.getElementById('cfOpeningCashInput');
    const closeInput = document.getElementById('cfClosingHandCashInput');
    if (openInput && (!openInput.value || Number(openInput.value) === 0)) {
      openInput.focus();
    } else if (closeInput) {
      closeInput.focus();
    }
  },

  resetCashFlowForm() {
    const form = document.getElementById('cashFlowClosingForm');
    if (form) form.reset();
    const dateInput = document.getElementById('cfDateInput');
    if (dateInput) dateInput.value = this.getDateStr(new Date());
    const openInput = document.getElementById('cfOpeningCashInput');
    if (openInput && this.activeShift) {
      openInput.value = Number(this.activeShift.startingFloat || 0);
    }
    const extraCheck = document.getElementById('cfMarketCashIsExtraCheck');
    if (extraCheck) extraCheck.checked = true;
    this._syncCashFlowActiveShiftToggle();
    this.recalculateCashFlow();
  },

  async autoFillCashFlowFromDay() {
    const dateStr = document.getElementById('cfDateInput')?.value || this.getDateStr(new Date());

    // 1. Opening balance from open shift if present
    const openInput = document.getElementById('cfOpeningCashInput');
    if (openInput && this.activeShift) {
      openInput.value = Number(this.activeShift.startingFloat || 0);
    }

    // 2. Pull expenses logged on that date (split salaries vs other expenses)
    let salaries = 0;
    let otherExp = 0;
    try {
      const allExp = await db.expenses.toArray();
      allExp.forEach(e => {
        if (e.category && e.category.toLowerCase().includes('farmer')) return;
        if (this.getDateStr(e.date || e.timestamp) !== dateStr) return;
        const cat = (e.category || '').toLowerCase();
        const amt = Number(e.amount) || 0;
        if (cat.includes('salary') || cat.includes('wage') || cat.includes('වැටුප්')) {
          salaries += amt;
        } else {
          otherExp += amt;
        }
      });
    } catch (e) {}

    // 3. Pull GRN cash paid purchases on that date (if any)
    let marketPaid = 0;
    try {
      const allPurchases = await db.purchases.toArray();
      allPurchases.forEach(p => {
        if (this.getDateStr(p.date || p.timestamp) !== dateStr) return;
        marketPaid += Number(p.paidAmount) || 0;
      });
    } catch (e) {}

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v > 0 ? v.toFixed(2) : '';
    };
    setVal('cfSalariesPaidInput', salaries);
    setVal('cfOtherExpensesInput', otherExp);
    if (marketPaid > 0) setVal('cfMarketPurchasesInput', marketPaid);

    this.recalculateCashFlow();
    if (window.SoundManager) SoundManager.playScanBeep();
  },

  _readCashFlowInputs() {
    const num = (id) => parseFloat(document.getElementById(id)?.value) || 0;
    const date = document.getElementById('cfDateInput')?.value || this.getDateStr(new Date());
    const openingBalance = num('cfOpeningCashInput');
    const marketCashTaken = num('cfMarketCashTakenInput');
    const marketCashIsExtra = document.getElementById('cfMarketCashIsExtraCheck')?.checked !== false;
    const marketPurchases = num('cfMarketPurchasesInput');
    const supplierCreditPaid = num('cfSupplierBillsPaidInput');
    const salariesPaid = num('cfSalariesPaidInput');
    const otherExpenses = num('cfOtherExpensesInput');
    const nonCashReceived = num('cfNonCashReceivedInput');
    const ownerDrawings = num('cfOwnerDrawingsInput');
    const closingHandCash = num('cfClosingHandCashInput');
    const notes = document.getElementById('cfNotesInput')?.value.trim() || '';

    const totalStartingCash = openingBalance + (marketCashIsExtra ? marketCashTaken : 0);
    const marketCashBalance = marketCashTaken - marketPurchases;
    const totalOutflows = marketPurchases + supplierCreditPaid + salariesPaid + otherExpenses;
    const impliedSales = (closingHandCash + nonCashReceived + ownerDrawings + totalOutflows) - totalStartingCash;
    const netCashProfit = (closingHandCash + nonCashReceived + ownerDrawings) - totalStartingCash;
    const operatingExclDebt = netCashProfit + supplierCreditPaid;

    return {
      date,
      openingBalance,
      marketCashTaken,
      marketCashIsExtra,
      totalStartingCash,
      marketCashBalance,
      marketPurchases,
      supplierCreditPaid,
      salariesPaid,
      otherExpenses,
      nonCashReceived,
      ownerDrawings,
      closingHandCash,
      notes,
      totalOutflows,
      impliedSales,
      netCashProfit,
      operatingExclDebt
    };
  },

  recalculateCashFlow() {
    const data = this._readCashFlowInputs();
    const elStartPool = document.getElementById('cfPreviewStartingPool');
    const elMarketBal = document.getElementById('cfPreviewMarketBalance');
    const elOut = document.getElementById('cfPreviewOutflows');
    const elSales = document.getElementById('cfPreviewImpliedSales');
    const elProfit = document.getElementById('cfPreviewNetProfit');
    const elCard = document.getElementById('cfPreviewProfitCard');
    const elLabel = document.getElementById('cfPreviewProfitLabel');
    const elNote = document.getElementById('cfPreviewOperatingNote');

    if (elStartPool) elStartPool.textContent = formatLKR(data.totalStartingCash);
    if (elMarketBal) {
      if (data.marketCashTaken > 0) {
        if (data.marketCashBalance >= 0) {
          elMarketBal.textContent = `Market ඉතිරි: ${formatLKR(data.marketCashBalance)}`;
          elMarketBal.className = 'text-[10px] text-emerald-400 font-bold mt-0.5';
        } else {
          elMarketBal.textContent = `අතින් වැඩිපුර: ${formatLKR(Math.abs(data.marketCashBalance))}`;
          elMarketBal.className = 'text-[10px] text-amber-400 font-bold mt-0.5';
        }
      } else {
        elMarketBal.textContent = data.marketCashIsExtra ? 'Open + Market Cash' : 'From Opening Balance';
        elMarketBal.className = 'text-[10px] text-slate-400 mt-0.5';
      }
    }
    if (elOut) elOut.textContent = formatLKR(data.totalOutflows);
    if (elSales) elSales.textContent = formatLKR(Math.max(0, data.impliedSales));

    const isProfit = data.netCashProfit >= 0;
    if (elProfit) {
      elProfit.textContent = `${isProfit ? '+' : ''}${formatLKR(data.netCashProfit)}`;
      elProfit.className = `text-lg font-black font-mono mt-1 ${isProfit ? 'text-emerald-400' : 'text-rose-400'}`;
    }
    if (elCard) {
      elCard.className = isProfit
        ? 'p-3 bg-emerald-950/30 border border-emerald-700/60 rounded-2xl flex flex-col justify-center'
        : 'p-3 bg-rose-950/30 border border-rose-700/60 rounded-2xl flex flex-col justify-center';
    }
    if (elLabel) {
      elLabel.innerHTML = isProfit
        ? '📈 දවසේ මුදල් ලාභය (Net Profit)'
        : '📉 දවසේ මුදල් අලාභය (Net Loss)';
      elLabel.className = `text-[11px] font-extrabold ${isProfit ? 'text-emerald-300' : 'text-rose-300'}`;
    }
    if (elNote) {
      if (data.supplierCreditPaid > 0) {
        elNote.textContent = `පැරණි ණය හැර ලාභය: ${data.operatingExclDebt >= 0 ? '+' : ''}${formatLKR(data.operatingExclDebt)}`;
      } else {
        elNote.textContent = '(Closing + Card + Drawings) - Starting';
      }
    }
  },

  async saveCashFlowClosing(event) {
    if (event) event.preventDefault();
    const user = AuthManager.currentUser || { id: 1, fullName: 'Super Admin' };
    const cf = this._readCashFlowInputs();

    const record = {
      entryType: 'cashflow',
      date: cf.date,
      cashierId: user.id,
      cashierName: user.fullName || user.username || 'Staff',
      startTime: new Date().toISOString(),
      endTime: new Date().toISOString(),
      startingFloat: cf.openingBalance,
      openingBalance: cf.openingBalance,
      marketCashTaken: cf.marketCashTaken,
      marketCashIsExtra: cf.marketCashIsExtra,
      totalStartingCash: cf.totalStartingCash,
      marketCashBalance: cf.marketCashBalance,
      marketPurchases: cf.marketPurchases,
      supplierCreditPaid: cf.supplierCreditPaid,
      salariesPaid: cf.salariesPaid,
      otherExpenses: cf.otherExpenses,
      nonCashReceived: cf.nonCashReceived,
      ownerDrawings: cf.ownerDrawings,
      closingHandCash: cf.closingHandCash,
      totalOutflows: cf.totalOutflows,
      impliedSales: Math.round(cf.impliedSales * 100) / 100,
      netCashProfit: Math.round(cf.netCashProfit * 100) / 100,
      operatingExclDebt: Math.round(cf.operatingExclDebt * 100) / 100,
      cashSales: Math.max(0, Math.round(cf.impliedSales * 100) / 100),
      cardSales: cf.nonCashReceived,
      actualCash: cf.closingHandCash,
      expectedCash: cf.totalStartingCash,
      variance: Math.round(cf.netCashProfit * 100) / 100,
      notes: cf.notes,
      status: 'closed'
    };

    const newId = await db.shifts.add(record);
    record.id = newId;

    // Optionally close active POS shift if checkbox is checked
    const alsoCloseEl = document.getElementById('cfAlsoCloseActiveShiftCheck');
    if (this.activeShift && alsoCloseEl && alsoCloseEl.checked) {
      const expectedCash = (this.activeShift.startingFloat || 0) + (this.activeShift.cashSales || 0);
      await db.shifts.update(this.activeShift.id, {
        endTime: new Date().toISOString(),
        expectedCash,
        actualCash: cf.closingHandCash,
        variance: cf.closingHandCash - expectedCash,
        notes: cf.notes ? `${cf.notes} (Closed via Cash-Flow #${newId})` : `Closed via Cash-Flow #${newId}`,
        status: 'closed'
      });
      this.activeShift = null;
      this.updateShiftStatusUI();
    }

    const monthFilter = document.getElementById('shiftHistoryMonthFilter');
    if (monthFilter) monthFilter.value = cf.date.slice(0, 7);

    await this.renderShiftsHistory();
    if (window.DashboardManager) {
      DashboardManager.renderDashboard().catch(() => {});
    }
    if (window.SoundManager) SoundManager.playSuccessChime();
    await this.printCashFlowSlip(record);
  },

  async _findShiftById(shiftId) {
    if (shiftId === undefined || shiftId === null) return null;
    let shift = await db.shifts.get(shiftId);
    if (!shift && !isNaN(Number(shiftId))) {
      shift = await db.shifts.get(Number(shiftId));
    }
    if (!shift) {
      const all = await db.shifts.toArray();
      shift = all.find(x => String(x.id) === String(shiftId));
    }
    return shift || null;
  },

  async reprintShiftOrCashFlow(shiftId) {
    const shift = await this._findShiftById(shiftId);
    if (!shift) {
      alert('Record not found! (සටහන හමු නොවීය)');
      return;
    }
    if (shift.entryType === 'cashflow') {
      await this.printCashFlowSlip(shift);
    } else {
      await this.printShiftZReport(shift);
    }
  },

  async deleteCashFlowEntry(shiftId) {
    const shift = await this._findShiftById(shiftId);
    if (!shift) {
      alert('Record not found! (සටහන හමු නොවීය)');
      return;
    }
    if (!confirm('මෙම Cash-Flow P&L සටහන මකා දමන්නද? (Delete this Cash-Flow closing record?)')) return;
    await db.shifts.delete(shift.id || shiftId);
    await this.renderShiftsHistory();
    if (window.DashboardManager) {
      DashboardManager.renderDashboard().catch(() => {});
    }
    if (window.SoundManager) SoundManager.playSuccessChime();
  },

  async _printThermalSlip(htmlContent, docTitle = 'Slip') {
    const thermalWidth = await getSetting('thermal_width', '80mm');
    const is58mm = thermalWidth === '58mm';
    const receiptWidth = is58mm ? '48mm' : '70mm';
    const baseFontSize = is58mm ? '10px' : '11px';

    const printArea = document.getElementById('thermalReceiptPrintArea');
    if (printArea) {
      printArea.innerHTML = htmlContent;
      if (is58mm) document.body.classList.add('printer-58mm');
      else document.body.classList.remove('printer-58mm');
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
      overlay.innerHTML = htmlContent;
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

    const printWin = window.open('', '_blank', 'width=380,height=620,top=80,left=120');
    if (!printWin) {
      document.body.classList.add('printing-receipt');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-receipt'), 1000);
      return;
    }

    const openScript = '<' + 'script>';
    const closeScript = '<' + '/script>';
    printWin.document.open();
    printWin.document.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${docTitle}</title>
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
</style>
</head>
<body>
  ${htmlContent}
  ${openScript}
    window.onload = function() {
      setTimeout(function() {
        window.focus();
        window.print();
        setTimeout(function() { window.close(); }, 600);
      }, 100);
    };
  ${closeScript}
</body>
</html>`);
    printWin.document.close();
  },

  async printCashFlowSlip(cf) {
    const storeName = await getSetting('store_name', '');
    const storeNameSi = await getSetting('store_name_si', '');
    const isProfit = (Number(cf.netCashProfit) || 0) >= 0;

    const htmlContent = `
      <div style="text-align:center; padding-bottom:6px; border-bottom:1.5px dashed #000; font-family:monospace;">
        ${storeName ? `<h2 style="font-size:15px; font-weight:800; text-transform:uppercase; margin:0;">${storeName}</h2>` : ''}
        ${storeNameSi && storeNameSi !== 'ලංකා මෙගා සුපර්මාර්කට්' ? `<div style="font-size:11px; font-weight:700;">${storeNameSi}</div>` : ''}
        <div style="font-size:11px; margin-top:3px; font-weight:700;">*** CASH-FLOW DAY CLOSING P&amp;L ***</div>
        <div style="font-size:10.5px;">Ref #${String(cf.id).slice(-6)} &bull; Date: ${cf.date}</div>
      </div>
      <div style="padding:5px 0; font-size:10.5px; font-family:monospace; border-bottom:1px dashed #000; line-height:1.4;">
        <div style="display:flex; justify-content:space-between;"><span>Staff:</span><strong>${cf.cashierName || 'Staff'}</strong></div>
        <div style="display:flex; justify-content:space-between;"><span>Printed:</span><span>${new Date().toLocaleString()}</span></div>
      </div>
      <div style="padding:5px 0; font-size:11px; font-family:monospace; line-height:1.45; border-bottom:1.5px solid #000;">
        <div style="display:flex; justify-content:space-between;"><span>Opening Balance:</span><span>${formatLKR(cf.openingBalance || 0)}</span></div>
        ${(cf.marketCashTaken || 0) > 0 ? `<div style="display:flex; justify-content:space-between;"><span>Market Cash Taken${cf.marketCashIsExtra ? ' (+)' : ' (Incl)'}:</span><span>${formatLKR(cf.marketCashTaken)}</span></div>` : ''}
        ${(cf.marketCashTaken || 0) > 0 ? `<div style="display:flex; justify-content:space-between; font-weight:700;"><span>Total Starting Pool:</span><span>${formatLKR(cf.totalStartingCash || cf.openingBalance || 0)}</span></div>` : ''}
        <div style="display:flex; justify-content:space-between;"><span>Market Purchases:</span><span>-${formatLKR(cf.marketPurchases || 0)}</span></div>
        ${(cf.marketCashTaken || 0) > 0 ? `<div style="display:flex; justify-content:space-between;"><span>Market Cash Bal:</span><span>${formatLKR(cf.marketCashBalance || 0)}</span></div>` : ''}
        <div style="display:flex; justify-content:space-between;"><span>Supplier Bills Paid:</span><span>-${formatLKR(cf.supplierCreditPaid || 0)}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>Salaries Paid:</span><span>-${formatLKR(cf.salariesPaid || 0)}</span></div>
        <div style="display:flex; justify-content:space-between;"><span>Other Expenses:</span><span>-${formatLKR(cf.otherExpenses || 0)}</span></div>
        <div style="display:flex; justify-content:space-between; font-weight:700; border-top:1px solid #000; padding-top:3px; margin-top:3px;"><span>Total Outflows:</span><span>${formatLKR(cf.totalOutflows || 0)}</span></div>
        ${(cf.nonCashReceived || 0) > 0 ? `<div style="display:flex; justify-content:space-between;"><span>Card/QR/Bank:</span><span>${formatLKR(cf.nonCashReceived)}</span></div>` : ''}
        ${(cf.ownerDrawings || 0) > 0 ? `<div style="display:flex; justify-content:space-between;"><span>Owner/Banked:</span><span>${formatLKR(cf.ownerDrawings)}</span></div>` : ''}
        <div style="display:flex; justify-content:space-between; font-weight:700;"><span>Closing Hand Cash:</span><span>${formatLKR(cf.closingHandCash || 0)}</span></div>
        <div style="display:flex; justify-content:space-between; font-weight:700; border-top:1px solid #000; padding-top:3px; margin-top:3px;"><span>Est. Total Sales:</span><span>${formatLKR(Math.max(0, cf.impliedSales || 0))}</span></div>
        <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:800; border-top:2px solid #000; padding-top:4px; margin-top:4px;">
          <span>${isProfit ? 'NET PROFIT:' : 'NET LOSS:'}</span>
          <span>${isProfit ? '+' : ''}${formatLKR(cf.netCashProfit || 0)}</span>
        </div>
        ${(cf.supplierCreditPaid || 0) > 0 ? `
          <div style="display:flex; justify-content:space-between; font-size:10.5px; font-weight:700; margin-top:2px;">
            <span>Excl. Old Debt Paid:</span>
            <span>${(cf.operatingExclDebt || 0) >= 0 ? '+' : ''}${formatLKR(cf.operatingExclDebt || 0)}</span>
          </div>
        ` : ''}
      </div>
      ${cf.notes ? `<div style="font-size:10px; font-style:italic; padding:4px 0; font-family:monospace;">Notes: ${cf.notes}</div>` : ''}
      <div style="text-align:center; padding-top:14px; font-size:11px; font-family:monospace;">
        <div>Prepared By: __________________</div>
        <div style="margin-top:14px;">Owner Signature: __________________</div>
      </div>
    `;

    await this._printThermalSlip(htmlContent, `CashFlow_${cf.date}`);
  },

  async downloadMonthlyCashFlowA4PDF(overrideMonth = null) {
    const monthFilter = overrideMonth || document.getElementById('shiftHistoryMonthFilter')?.value || this.getDateStr(new Date()).slice(0, 7);
    const storeName = (await getSetting('store_name', 'SUPERMARKET')) || 'SUPERMARKET';
    const storeAddress = await getSetting('store_address', '');
    const storePhone = await getSetting('store_phone', '');
    const storeLogo = await getSetting('store_logo', null);

    const allShifts = await db.shifts.toArray();
    const allSales = await db.sales.toArray();
    const rawExpenses = await db.expenses.toArray();
    const allExpenses = rawExpenses.filter(e => !e.category || !e.category.toLowerCase().includes('farmer'));

    const matchMonth = (d) => {
      const ds = this.getDateStr(d);
      return ds && ds.startsWith(monthFilter);
    };

    const cfRows = allShifts
      .filter(s => s.entryType === 'cashflow' && matchMonth(s.date || s.startTime))
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    const posMonthSales = allSales.filter(s => matchMonth(s.timestamp || s.date));
    const posMonthTotal = posMonthSales.reduce((acc, s) => acc + (Number(s.grandTotal) || 0), 0);
    const expMonthTotal = allExpenses.filter(e => matchMonth(e.date || e.timestamp)).reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

    // Totals across Cash-Flow entries
    const totOpenPool = cfRows.reduce((acc, c) => acc + (Number(c.totalStartingCash !== undefined ? c.totalStartingCash : c.openingBalance) || 0), 0);
    const totMarketTaken = cfRows.reduce((acc, c) => acc + (Number(c.marketCashTaken) || 0), 0);
    const totMarketPurch = cfRows.reduce((acc, c) => acc + (Number(c.marketPurchases) || 0), 0);
    const totSupplierPaid = cfRows.reduce((acc, c) => acc + (Number(c.supplierCreditPaid) || 0), 0);
    const totSalaries = cfRows.reduce((acc, c) => acc + (Number(c.salariesPaid) || 0), 0);
    const totOtherExp = cfRows.reduce((acc, c) => acc + (Number(c.otherExpenses) || 0), 0);
    const totOutflows = cfRows.reduce((acc, c) => acc + (Number(c.totalOutflows) || 0), 0);
    const totClosing = cfRows.reduce((acc, c) => acc + (Number(c.closingHandCash) || 0), 0);
    const totEstSales = cfRows.reduce((acc, c) => acc + (Number(c.impliedSales) || 0), 0);
    const totNetProfit = cfRows.reduce((acc, c) => acc + (Number(c.netCashProfit) || 0), 0);
    const totExclDebt = cfRows.reduce((acc, c) => acc + (Number(c.operatingExclDebt !== undefined ? c.operatingExclDebt : c.netCashProfit) || 0), 0);

    const a4BodyHtml = `
      <div style="font-family: 'Inter', 'Noto Sans Sinhala', 'Segoe UI', sans-serif; color: #0f172a;">
        <div class="no-print" style="background:#0f172a; color:#fff; padding:10px 16px; border-radius:10px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <div style="font-size:12px;">📄 <strong>A4 PDF Report Ready</strong> — Click Print/Save PDF and choose <em>"Save as PDF"</em> (A4 Portrait).</div>
          <button onclick="window.print()" style="background:#0284c7; color:#fff; border:none; padding:7px 14px; border-radius:8px; font-weight:700; font-size:12px; cursor:pointer;">🖨️ Print / Save A4 PDF</button>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #0f172a; padding-bottom:10px; margin-bottom:14px;">
          <div>
            ${storeLogo ? `<img src="${storeLogo}" style="max-height:44px; margin-bottom:4px;" />` : ''}
            <h1 style="font-size:18px; font-weight:800; margin:0; text-transform:uppercase;">${storeName}</h1>
            <div style="font-size:10px; color:#475569;">${storeAddress}${storePhone ? ` &bull; Tel: ${storePhone}` : ''}</div>
          </div>
          <div style="text-align:right; font-size:10.5px; color:#334155;">
            <div style="font-size:13px; font-weight:800; color:#0284c7;">MONTHLY CASH-FLOW P&amp;L REPORT</div>
            <div>Month: <strong>${monthFilter}</strong> &bull; Entries: <strong>${cfRows.length} Days</strong></div>
            <div>Generated: <strong>${new Date().toLocaleString()}</strong></div>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:8px; margin-bottom:14px;">
          <div style="background:#f8fafc; border:1px solid #cbd5e1; padding:8px; border-radius:6px;">
            <div style="font-size:9px; color:#64748b; font-weight:700;">EST. CASH-FLOW SALES</div>
            <div style="font-size:13px; font-weight:800; color:#0284c7; font-family:monospace;">${formatLKR(Math.max(0, totEstSales))}</div>
          </div>
          <div style="background:#f8fafc; border:1px solid #cbd5e1; padding:8px; border-radius:6px;">
            <div style="font-size:9px; color:#64748b; font-weight:700;">TOTAL OUTFLOWS / EXP</div>
            <div style="font-size:13px; font-weight:800; color:#dc2626; font-family:monospace;">${formatLKR(totOutflows)}</div>
          </div>
          <div style="background:#f8fafc; border:1px solid #cbd5e1; padding:8px; border-radius:6px;">
            <div style="font-size:9px; color:#64748b; font-weight:700;">MARKET CASH / PURCHASES</div>
            <div style="font-size:12px; font-weight:800; color:#0f766e; font-family:monospace;">${formatLKR(totMarketTaken)} / ${formatLKR(totMarketPurch)}</div>
          </div>
          <div style="background:${totNetProfit >= 0 ? '#ecfdf5' : '#fef2f2'}; border:1px solid ${totNetProfit >= 0 ? '#86efac' : '#fecaca'}; padding:8px; border-radius:6px;">
            <div style="font-size:9px; color:${totNetProfit >= 0 ? '#166534' : '#991b1b'}; font-weight:700;">MONTHLY NET P&amp;L</div>
            <div style="font-size:13px; font-weight:800; color:${totNetProfit >= 0 ? '#15803d' : '#dc2626'}; font-family:monospace;">${totNetProfit >= 0 ? '+' : ''}${formatLKR(totNetProfit)}</div>
          </div>
        </div>

        <table style="width:100%; border-collapse:collapse; font-size:9.5px; margin-bottom:14px;">
          <thead>
            <tr style="background:#f1f5f9; border-top:1px solid #94a3b8; border-bottom:2px solid #475569;">
              <th style="padding:5px; text-align:left;">Date</th>
              <th style="padding:5px; text-align:right;">Open+Mkt</th>
              <th style="padding:5px; text-align:right;">Mkt Cash</th>
              <th style="padding:5px; text-align:right;">Mkt Purch</th>
              <th style="padding:5px; text-align:right;">Supp Bills</th>
              <th style="padding:5px; text-align:right;">Salaries</th>
              <th style="padding:5px; text-align:right;">Other Exp</th>
              <th style="padding:5px; text-align:right;">Est. Sales</th>
              <th style="padding:5px; text-align:right;">Hand Cash</th>
              <th style="padding:5px; text-align:right;">Net P&amp;L</th>
            </tr>
          </thead>
          <tbody>
            ${cfRows.length === 0 ? `<tr><td colspan="10" style="text-align:center; padding:18px; color:#64748b;">No Cash-Flow P&amp;L entries recorded for ${monthFilter}.</td></tr>` :
              cfRows.map(c => {
                const startP = Number(c.totalStartingCash !== undefined ? c.totalStartingCash : c.openingBalance) || 0;
                const p = Number(c.netCashProfit) || 0;
                return `
                  <tr style="border-bottom:1px solid #e2e8f0;">
                    <td style="padding:4px 5px; font-family:monospace; font-weight:700;">${c.date}</td>
                    <td style="padding:4px 5px; text-align:right; font-family:monospace;">${formatLKR(startP)}</td>
                    <td style="padding:4px 5px; text-align:right; font-family:monospace;">${formatLKR(c.marketCashTaken || 0)}</td>
                    <td style="padding:4px 5px; text-align:right; font-family:monospace;">${formatLKR(c.marketPurchases || 0)}</td>
                    <td style="padding:4px 5px; text-align:right; font-family:monospace;">${formatLKR(c.supplierCreditPaid || 0)}</td>
                    <td style="padding:4px 5px; text-align:right; font-family:monospace;">${formatLKR(c.salariesPaid || 0)}</td>
                    <td style="padding:4px 5px; text-align:right; font-family:monospace;">${formatLKR(c.otherExpenses || 0)}</td>
                    <td style="padding:4px 5px; text-align:right; font-family:monospace; font-weight:700; color:#0284c7;">${formatLKR(Math.max(0, c.impliedSales || 0))}</td>
                    <td style="padding:4px 5px; text-align:right; font-family:monospace; font-weight:700;">${formatLKR(c.closingHandCash || 0)}</td>
                    <td style="padding:4px 5px; text-align:right; font-family:monospace; font-weight:800; color:${p >= 0 ? '#16a34a' : '#dc2626'};">${p >= 0 ? '+' : ''}${formatLKR(p)}</td>
                  </tr>
                `;
              }).join('')}
          </tbody>
          ${cfRows.length > 0 ? `
            <tfoot>
              <tr style="background:#f1f5f9; border-top:2px solid #475569; font-weight:800; font-family:monospace;">
                <td style="padding:5px;">TOTAL</td>
                <td style="padding:5px; text-align:right;">${formatLKR(totOpenPool)}</td>
                <td style="padding:5px; text-align:right;">${formatLKR(totMarketTaken)}</td>
                <td style="padding:5px; text-align:right;">${formatLKR(totMarketPurch)}</td>
                <td style="padding:5px; text-align:right;">${formatLKR(totSupplierPaid)}</td>
                <td style="padding:5px; text-align:right;">${formatLKR(totSalaries)}</td>
                <td style="padding:5px; text-align:right;">${formatLKR(totOtherExp)}</td>
                <td style="padding:5px; text-align:right; color:#0284c7;">${formatLKR(Math.max(0, totEstSales))}</td>
                <td style="padding:5px; text-align:right;">${formatLKR(totClosing)}</td>
                <td style="padding:5px; text-align:right; color:${totNetProfit >= 0 ? '#16a34a' : '#dc2626'};">${totNetProfit >= 0 ? '+' : ''}${formatLKR(totNetProfit)}</td>
              </tr>
            </tfoot>
          ` : ''}
        </table>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; font-size:10px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:10px;">
          <div>
            <strong>Cash-Flow Breakdown (${monthFilter}):</strong><br/>
            &bull; Market Goods Purchases: <strong>${formatLKR(totMarketPurch)}</strong><br/>
            &bull; Supplier Credit Bills Paid: <strong>${formatLKR(totSupplierPaid)}</strong><br/>
            &bull; Salaries Paid: <strong>${formatLKR(totSalaries)}</strong> &bull; Other Expenses: <strong>${formatLKR(totOtherExp)}</strong><br/>
            &bull; Operating P&amp;L Excl. Old Supplier Debt: <strong style="color:${totExclDebt >= 0 ? '#16a34a' : '#dc2626'};">${totExclDebt >= 0 ? '+' : ''}${formatLKR(totExclDebt)}</strong>
          </div>
          <div>
            <strong>System POS Activity (${monthFilter}):</strong><br/>
            &bull; POS Billed Sales (${posMonthSales.length} bills): <strong>${formatLKR(posMonthTotal)}</strong><br/>
            &bull; Logged Operational Expenses Tab: <strong>${formatLKR(expMonthTotal)}</strong><br/>
            &bull; Cash-Flow Days Recorded: <strong>${cfRows.length} Days</strong>
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; margin-top:36px; padding-top:12px; border-top:1px solid #cbd5e1; font-size:10px;">
          <div>Prepared By: __________________________</div>
          <div>Checked By: __________________________</div>
          <div>Owner Signature: __________________________</div>
        </div>
      </div>
    `;

    const printWin = window.open('', '_blank', 'width=920,height=720,top=40,left=60');
    if (printWin) {
      const openScript = '<' + 'script>';
      const closeScript = '<' + '/script>';
      printWin.document.open();
      printWin.document.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>CashFlow_Monthly_Report_${monthFilter}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { margin: 0; padding: 14px; background: #fff; color: #0f172a; font-family: 'Inter', 'Noto Sans Sinhala', 'Segoe UI', sans-serif; }
  @media print {
    .no-print { display: none !important; }
    body { padding: 0; }
  }
</style>
</head>
<body>
  ${a4BodyHtml}
  ${openScript}
    window.onload = function() {
      setTimeout(function() {
        window.focus();
        window.print();
      }, 150);
    };
  ${closeScript}
</body>
</html>`);
      printWin.document.close();
      return;
    }

    // Fallback: use #a4ReportPrintArea
    const printArea = document.getElementById('a4ReportPrintArea');
    if (printArea) {
      printArea.innerHTML = a4BodyHtml;
      document.body.classList.add('printing-a4-report');
      window.print();
      setTimeout(() => {
        document.body.classList.remove('printing-a4-report');
      }, 1200);
    }
  }
};

window.ShiftManager = ShiftManager;
