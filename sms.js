/**
 * Offline, Traccar Phone Gateway, Dialog USB Dongle & Phone-Link SMS Manager (LankaPOS)
 * - Generates formatted English & Sinhala SMS messages under the store's name
 * - Supports POS Invoices (Cash/Card/Split/Credit), Direct Day Credit, Credit Payments & Balance Reminders
 * - Sending Modes:
 *   1. 'traccar'   : Traccar SMS Gateway Android App (Cloud Token via https://www.traccar.org/sms/ or Local IP)
 *   2. 'bridge'    : Dialog USB Dongle via Local Bridge (http://localhost:8787) — works even from GitHub Pages (https://)
 *   3. 'webserial' : Direct USB COM Port GSM Dongle via Browser Web Serial API (GitHub Pages / localhost, no bridge needed)
 *   4. 'phonelink' : Device / Windows Phone Link SMS app via sms: URI
 */

const SMSManager = {
  DEFAULT_TRACCAR_URL: 'https://www.traccar.org/sms/',
  DEFAULT_TRACCAR_TOKEN: 'ceXQp2sJSd6QPcwcxE8DN3:APA91bEsTq_fi-BlWAnWGcH3avtZgY7hs8YRbUkDcAr6BGdjB8mGpAY0UHOHRWn_IYtIEvHr_v8gQhqTHgZcZeKFZ0U-R8jH8iTbKTU2b4p_5n-oWPYbBP8',
  currentReceiptContext: null, // { type: 'sale', sale } or { type: 'credit_payment', record }
  _modalState: null,
  serialPort: null,
  serialConnected: false,
  _traccarMigrated: false,

  normalizePhone(phone) {
    if (!phone) return '';
    let cleaned = String(phone).trim().replace(/[\s\-()]/g, '');
    if (!cleaned) return '';

    const hasPlus = cleaned.startsWith('+');
    let digits = cleaned.replace(/[^0-9]/g, '');
    if (!digits) return '';

    // Sri Lanka normalization: 07XXXXXXXX -> +947XXXXXXXX, 7XXXXXXXX -> +947XXXXXXXX
    if (hasPlus) {
      return '+' + digits;
    }
    if (digits.startsWith('0') && digits.length === 10) {
      return '+94' + digits.slice(1);
    }
    if (digits.length === 9 && digits.startsWith('7')) {
      return '+94' + digits;
    }
    if (digits.startsWith('94') && digits.length >= 11) {
      return '+' + digits;
    }
    return digits;
  },

  formatAmount(val) {
    const num = Number(val || 0);
    return 'Rs. ' + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  async ensureTraccarMigration() {
    if (this._traccarMigrated) return;
    this._traccarMigrated = true;
    try {
      const flag = localStorage.getItem('lankapos_sms_traccar_v1');
      if (flag === '1') return;

      const existingToken = (await getSetting('sms_traccar_token', '')) || '';
      const existingUrl = (await getSetting('sms_traccar_url', '')) || '';
      const existingMode = (await getSetting('sms_send_mode', '')) || '';

      if (!existingToken) {
        await setSetting('sms_traccar_token', this.DEFAULT_TRACCAR_TOKEN);
      }
      if (!existingUrl) {
        await setSetting('sms_traccar_url', this.DEFAULT_TRACCAR_URL);
      }
      if (!existingMode || existingMode === 'bridge' || existingMode === 'webserial') {
        await setSetting('sms_send_mode', 'traccar');
      }
      localStorage.setItem('lankapos_sms_traccar_v1', '1');
    } catch (e) {}

    try {
      if (localStorage.getItem('lankapos_sms_manual_only_v1') !== '1') {
        await setSetting('sms_auto_credit', false);
        localStorage.setItem('lankapos_sms_manual_only_v1', '1');
      }
    } catch (e) {}
  },

  async getConfig() {
    await this.ensureTraccarMigration();
    const storeName = (await getSetting('store_name', '')) || 'LANKA MEGA SUPERMARKET';
    const smsBizName = (await getSetting('sms_business_name', '')) || '';
    const storePhone = (await getSetting('store_phone', '')) || '';
    const smsLang = (await getSetting('sms_language', 'en')) || 'en';
    const autoCredit = false;
    const sendMode = (await getSetting('sms_send_mode', 'traccar')) || 'traccar';
    const traccarUrl = (await getSetting('sms_traccar_url', this.DEFAULT_TRACCAR_URL)) || this.DEFAULT_TRACCAR_URL;
    const traccarToken = (await getSetting('sms_traccar_token', this.DEFAULT_TRACCAR_TOKEN)) || this.DEFAULT_TRACCAR_TOKEN;
    const bridgeUrl = (await getSetting('sms_bridge_url', 'http://localhost:8787')) || 'http://localhost:8787';
    const dongleType = (await getSetting('sms_dongle_type', 'auto')) || 'auto';
    const dongleIp = (await getSetting('sms_dongle_ip', '192.168.0.1')) || '192.168.0.1';
    const donglePassword = (await getSetting('sms_dongle_password', 'admin')) || 'admin';
    const dongleComPort = (await getSetting('sms_dongle_com_port', '')) || '';

    return {
      businessName: (smsBizName.trim() || storeName.trim() || 'LANKA MEGA SUPERMARKET'),
      storePhone: storePhone.trim(),
      lang: smsLang === 'si' ? 'si' : 'en',
      autoCredit,
      sendMode,
      traccarUrl: traccarUrl.trim() || this.DEFAULT_TRACCAR_URL,
      traccarToken: traccarToken.trim() || this.DEFAULT_TRACCAR_TOKEN,
      bridgeUrl: bridgeUrl.trim().replace(/\/+$/, '') || 'http://localhost:8787',
      dongleType,
      dongleIp: dongleIp.trim() || '192.168.0.1',
      donglePassword: donglePassword.trim() || 'admin',
      dongleComPort: dongleComPort.trim()
    };
  },

  cleanText(txt) {
    if (!txt) return '';
    return String(txt).replace(/\s{2,}/g, ' ').trim();
  },

  showToast(message, isError = false, fallbackData = null, options = null) {
    try {
      let container = document.getElementById('smsStatusToast');
      if (!container) {
        container = document.createElement('div');
        container.id = 'smsStatusToast';
        container.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:99999;max-width:340px;';
        document.body.appendChild(container);
      }

      const opts = options || {};
      const actionLabel = opts.actionLabel || (fallbackData ? 'Open SMS Modal / Copy' : '');
      const onAction = typeof opts.onAction === 'function'
        ? opts.onAction
        : (fallbackData
            ? () => this._openModal({
                title: fallbackData.title || 'Send SMS',
                customerName: fallbackData.customerName || 'Customer',
                phone: fallbackData.phone || '',
                lang: fallbackData.lang || 'en',
                buildMessage: () => fallbackData.message || ''
              })
            : null);

      const bg = isError ? '#881337' : '#064e3b';
      const border = isError ? '#fb7185' : '#34d399';
      container.innerHTML = `
        <div style="background:${bg};border:1px solid ${border};color:#fff;padding:10px 14px;border-radius:12px;font-size:12px;box-shadow:0 10px 25px rgba(0,0,0,0.45);display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <span style="font-weight:600;line-height:1.35;">${message}</span>
            <button type="button" onclick="document.getElementById('smsStatusToast').remove()" style="background:none;border:none;color:#cbd5e1;font-size:15px;cursor:pointer;line-height:1;">&times;</button>
          </div>
          ${actionLabel ? `<button type="button" id="smsToastRetryBtn" style="align-self:flex-start;background:rgba(255,255,255,0.22);border:none;color:#fff;padding:5px 12px;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;">${actionLabel}</button>` : ''}
        </div>
      `;

      if (actionLabel && onAction) {
        const btn = document.getElementById('smsToastRetryBtn');
        if (btn) {
          btn.onclick = () => {
            container.remove();
            onAction();
          };
        }
      }

      const durationMs = Number(opts.durationMs) || (isError ? 9000 : 4500);
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => {
        const el = document.getElementById('smsStatusToast');
        if (el) el.remove();
      }, durationMs);
    } catch (e) {}
  },

  _toLocalDateStr(val) {
    if (!val) {
      return typeof getLocalDateStr === 'function' ? getLocalDateStr(new Date()) : new Date().toISOString().slice(0, 10);
    }
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    return typeof getLocalDateStr === 'function' ? getLocalDateStr(val) : str.slice(0, 10);
  },

  _round2(val) {
    return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
  },

  /**
   * Computes a customer's credit transaction summary for a given local date (defaults to today):
   * - todayGoodsTotal: Total value of credit/split POS bills + manual credits on that date
   * - todayPaidTotal: Total paid on that date (cash paid on split bills + credit settlement payments)
   * - todayRemaining: todayGoodsTotal - todayPaidTotal (positive = unpaid added today, negative = paid toward old credit)
   * - oldBalanceBeforeToday: Credit balance before that date's transactions
   * - fullTotalBalance: Total cumulative credit balance including old balances (old + todayRemaining)
   */
  async getCustomerDailySummary(customerId, targetDateVal = null, opts = {}) {
    const { custObj = null, asOfIso = null, overrideCurrentBalance = null } = opts || {};
    const targetDate = this._toLocalDateStr(targetDateVal);
    if (!customerId) {
      const bal = Number(overrideCurrentBalance ?? custObj?.creditBalance ?? 0);
      return {
        date: targetDate,
        todayGoodsTotal: 0,
        todayPaidTotal: 0,
        todayPosPaid: 0,
        todayCreditPayments: 0,
        todayCreditAdded: 0,
        todayRemaining: 0,
        oldBalanceBeforeToday: this._round2(bal),
        fullTotalBalance: this._round2(bal),
        billCount: 0,
        paymentCount: 0
      };
    }

    let cust = custObj;
    if (!cust && window.db && db.customers) {
      try {
        cust = await db.customers.get(customerId);
        if (!cust && !isNaN(Number(customerId))) cust = await db.customers.get(Number(customerId));
      } catch (e) {}
    }

    const asOfMs = asOfIso ? new Date(asOfIso).getTime() : null;
    const isBeforeAsOf = (tsVal) => {
      if (!asOfMs || isNaN(asOfMs) || !tsVal) return true;
      const ms = new Date(tsVal).getTime();
      if (isNaN(ms)) return true;
      return ms <= asOfMs;
    };

    let todaySalesTotal = 0;
    let todayPosPaid = 0;
    let todaySaleCreditAdded = 0;
    let billCount = 0;

    try {
      if (window.db && db.sales) {
        const allSales = await db.sales.toArray();
        for (const s of allSales) {
          if (String(s.customerId) !== String(customerId)) continue;
          if (s.status && s.status !== 'completed') continue;
          const sDate = this._toLocalDateStr(s.timestamp || s.date);
          if (sDate !== targetDate) continue;
          if (!isBeforeAsOf(s.timestamp || s.date)) continue;

          const method = (s.paymentMethod || 'cash').toLowerCase();
          const creditAmt = Number(s.creditAmount || 0);
          const grandTotal = Number(s.grandTotal || 0);
          const isCreditOrSplit = method === 'credit' || method === 'split' || creditAmt > 0;
          if (!isCreditOrSplit) continue;

          const paidOnBill = (s.paidCash !== undefined && s.paidCash !== null)
            ? Number(s.paidCash)
            : (method === 'credit' ? 0 : Math.max(0, grandTotal - creditAmt));
          const addedOnBill = creditAmt > 0 ? creditAmt : (method === 'credit' ? grandTotal : 0);

          todaySalesTotal += grandTotal;
          todayPosPaid += paidOnBill;
          todaySaleCreditAdded += addedOnBill;
          billCount++;
        }
      }
    } catch (e) {}

    let todayManualTotal = 0;
    try {
      if (window.db && db.manualCredits) {
        const allManual = await db.manualCredits.toArray();
        for (const m of allManual) {
          if (String(m.customerId) !== String(customerId)) continue;
          const mDate = this._toLocalDateStr(m.date || m.timestamp);
          if (mDate !== targetDate) continue;
          if (!isBeforeAsOf(m.timestamp || m.date)) continue;
          todayManualTotal += Number(m.amount || 0);
          billCount++;
        }
      }
    } catch (e) {}

    let todayCreditPayments = 0;
    let paymentCount = 0;
    try {
      if (window.db && db.creditPayments) {
        const allPay = await db.creditPayments.toArray();
        for (const p of allPay) {
          if (String(p.customerId) !== String(customerId)) continue;
          const pDate = this._toLocalDateStr(p.date);
          if (pDate !== targetDate) continue;
          if (!isBeforeAsOf(p.date)) continue;
          todayCreditPayments += Number(p.amount || 0);
          paymentCount++;
        }
      }
    } catch (e) {}

    const todayGoodsTotal = this._round2(todaySalesTotal + todayManualTotal);
    const todayPaidTotal = this._round2(todayPosPaid + todayCreditPayments);
    const todayCreditAdded = this._round2(todaySaleCreditAdded + todayManualTotal);
    const todayRemaining = this._round2(todayGoodsTotal - todayPaidTotal);

    const fullTotalBalance = this._round2(
      overrideCurrentBalance !== null && overrideCurrentBalance !== undefined
        ? overrideCurrentBalance
        : Number(cust?.creditBalance || 0)
    );
    const oldBalanceBeforeToday = Math.max(
      0,
      this._round2(fullTotalBalance - todayCreditAdded + todayCreditPayments)
    );

    return {
      date: targetDate,
      todayGoodsTotal,
      todayPaidTotal,
      todayPosPaid: this._round2(todayPosPaid),
      todayCreditPayments: this._round2(todayCreditPayments),
      todayCreditAdded,
      todayRemaining,
      oldBalanceBeforeToday,
      fullTotalBalance,
      billCount,
      paymentCount
    };
  },

  buildInvoiceSms(sale, cfg, langOverride = null, dailySummary = null) {
    const lang = langOverride || cfg.lang || 'en';
    const biz = this.cleanText(cfg.businessName);
    const dateStr = sale.timestamp
      ? new Date(sale.timestamp).toLocaleString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : new Date().toLocaleString();
    const custName = this.cleanText(sale.customerName) || (lang === 'si' ? 'පාරිභෝගිකයා' : 'Walk-in Customer');

    const items = Array.isArray(sale.items) ? sale.items : [];
    const itemLines = items.map((it, idx) => {
      const name = this.cleanText(it.name || it.productName) || 'Item';
      const qtyRaw = Number(it.qty || 1);
      const qty = Math.round(qtyRaw * 1000) / 1000;
      const unit = this.cleanText(it.unit) || '';
      const totalNum = Number(it.total || 0);
      const discNum = Number(it.itemDiscountAmount ?? it.discount ?? 0);
      const hasExplicitPrice = it.price !== undefined && it.price !== null && Number(it.price) > 0;
      const unitPriceNum = hasExplicitPrice
        ? Number(it.price)
        : (qty > 0 ? (totalNum + discNum) / qty : totalNum);
      const unitPrice = unitPriceNum.toFixed(2);
      const total = totalNum.toFixed(2);
      const qtyLabel = `${qty}${unit ? ' ' + unit : ''}`;
      const discPart = discNum > 0 ? ` (-${discNum.toFixed(2)})` : '';
      return `${idx + 1}. ${name} - ${qtyLabel} x ${unitPrice}${discPart} = ${total}`;
    });

    const billTotal = Number(sale.grandTotal || 0);
    const creditAmt = Number(sale.creditAmount || 0);
    const isCreditOrSplit = sale.paymentMethod === 'credit' || sale.paymentMethod === 'split' || creditAmt > 0;
    const paidCash = (sale.paidCash !== undefined && sale.paidCash !== null)
      ? Number(sale.paidCash)
      : (sale.paymentMethod === 'credit' ? 0
        : (sale.paymentMethod === 'split' && creditAmt > 0)
          ? Math.max(0, billTotal - creditAmt)
          : Number(sale.tenderedAmount || billTotal || 0));

    const billCreditDue = creditAmt > 0 ? creditAmt : (sale.paymentMethod === 'credit' ? billTotal : 0);
    const hasNewBal = sale.customerNewBalance !== undefined && sale.customerNewBalance !== null;
    const newBal = hasNewBal ? Number(sale.customerNewBalance) : 0;
    const prevBal = (sale.customerPrevBalance !== undefined && sale.customerPrevBalance !== null)
      ? Number(sale.customerPrevBalance)
      : Math.max(0, newBal - billCreditDue);

    const hasOtherTodayTx = Boolean(
      dailySummary &&
      sale.customerId &&
      (dailySummary.billCount > 1 || dailySummary.paymentCount > 0 || Math.abs(dailySummary.todayGoodsTotal - billTotal) > 0.01)
    );

    const lines = [];
    lines.push(`[${biz}]`);

    if (lang === 'si') {
      lines.push(isCreditOrSplit ? `ණය බිල්පත: ${sale.invoiceNo}` : `බිල්පත (Invoice): ${sale.invoiceNo}`);
      lines.push(`දිනය: ${dateStr}`);
      lines.push(`නම: ${custName}`);
      if (itemLines.length > 0) {
        lines.push('භාණ්ඩ (ප්‍රමාණය x මිල = මුළු ගණන):');
        lines.push(...itemLines);
      }
      if (Number(sale.totalDiscount || 0) > 0) {
        lines.push(`වට්ටම: -${this.formatAmount(sale.totalDiscount)}`);
      }

      if (isCreditOrSplit) {
        if (hasOtherTodayTx) {
          lines.push(`මෙම බිල් මුළු ගණන: ${this.formatAmount(billTotal)}`);
          lines.push(`මෙම බිලට ගෙවූ මුදල: ${this.formatAmount(paidCash)}`);
          lines.push(`මෙම බිලේ ඉතිරි ණය: ${this.formatAmount(billCreditDue)}`);
          lines.push('--- අද දින මුළු එකතුව ---');
          lines.push(`අද ගත් බඩු මුළු ගණන: ${this.formatAmount(dailySummary.todayGoodsTotal)}`);
          lines.push(`අද ගෙවූ මුළු මුදල: ${this.formatAmount(dailySummary.todayPaidTotal)}`);
          if (dailySummary.todayRemaining >= 0) {
            lines.push(`අද ඉතිරි ණය: ${this.formatAmount(dailySummary.todayRemaining)}`);
          } else {
            lines.push(`අද ඉතිරි ණය: ${this.formatAmount(0)}`);
            lines.push(`පරණ ණයෙන් අඩු වූ මුදල: -${this.formatAmount(Math.abs(dailySummary.todayRemaining))}`);
          }
          lines.push(`පරණ ණය ශේෂය: ${this.formatAmount(dailySummary.oldBalanceBeforeToday)}`);
          lines.push(`මුළු හිඟ ණය (Full Total): ${this.formatAmount(dailySummary.fullTotalBalance)}`);
        } else {
          lines.push('--------------------------------');
          lines.push(`අද ගත් බඩු මුළු ගණන: ${this.formatAmount(billTotal)}`);
          lines.push(`අද ගෙවූ මුදල: ${this.formatAmount(paidCash)}`);
          lines.push(`අද ඉතිරි ණය: ${this.formatAmount(billCreditDue)}`);
          if (sale.customerId) {
            lines.push(`පරණ ණය ශේෂය: ${this.formatAmount(prevBal)}`);
            lines.push(`මුළු හිඟ ණය (Full Total): ${this.formatAmount(newBal)}`);
          }
        }
      } else {
        lines.push(`බිල් මුළු ගණන: ${this.formatAmount(billTotal)}`);
        const payLabel = (sale.paymentMethod || 'cash').toUpperCase();
        lines.push(`ගෙවූ මුදල (${payLabel}): ${this.formatAmount(sale.tenderedAmount || billTotal)}`);
        if (sale.paymentMethod === 'cash' && Number(sale.changeAmount || 0) > 0) {
          lines.push(`ඉතිරි මුදල: ${this.formatAmount(sale.changeAmount)}`);
        }
        if (sale.customerId && newBal > 0) {
          lines.push(`පවතින මුළු ණය ශේෂය: ${this.formatAmount(newBal)}`);
        }
      }
      lines.push(cfg.storePhone ? `ස්තූතියි! Tel: ${cfg.storePhone}` : 'ස්තූතියි! නැවත එන්න.');
    } else {
      lines.push(isCreditOrSplit ? `CREDIT INVOICE: ${sale.invoiceNo}` : `INVOICE: ${sale.invoiceNo}`);
      lines.push(`Date: ${dateStr}`);
      lines.push(`Customer: ${custName}`);
      if (itemLines.length > 0) {
        lines.push('Items (Qty x Rate = Total):');
        lines.push(...itemLines);
      }
      if (Number(sale.totalDiscount || 0) > 0) {
        lines.push(`Discount: -${this.formatAmount(sale.totalDiscount)}`);
      }

      if (isCreditOrSplit) {
        if (hasOtherTodayTx) {
          lines.push(`This Bill Total: ${this.formatAmount(billTotal)}`);
          lines.push(`Paid on Bill: ${this.formatAmount(paidCash)}`);
          lines.push(`Bill Remaining Credit: ${this.formatAmount(billCreditDue)}`);
          lines.push('--- Today Full Summary ---');
          lines.push(`Today Goods Total: ${this.formatAmount(dailySummary.todayGoodsTotal)}`);
          lines.push(`Paid Today: ${this.formatAmount(dailySummary.todayPaidTotal)}`);
          if (dailySummary.todayRemaining >= 0) {
            lines.push(`Today Remaining Credit: ${this.formatAmount(dailySummary.todayRemaining)}`);
          } else {
            lines.push(`Today Remaining Credit: ${this.formatAmount(0)}`);
            lines.push(`Deducted from Old Credit: -${this.formatAmount(Math.abs(dailySummary.todayRemaining))}`);
          }
          lines.push(`Prev. Credit Balance: ${this.formatAmount(dailySummary.oldBalanceBeforeToday)}`);
          lines.push(`Full Total Credit Balance: ${this.formatAmount(dailySummary.fullTotalBalance)}`);
        } else {
          lines.push('--------------------------------');
          lines.push(`Today Goods Total: ${this.formatAmount(billTotal)}`);
          lines.push(`Paid Today: ${this.formatAmount(paidCash)}`);
          lines.push(`Today Remaining Credit: ${this.formatAmount(billCreditDue)}`);
          if (sale.customerId) {
            lines.push(`Prev. Credit Balance: ${this.formatAmount(prevBal)}`);
            lines.push(`Full Total Credit Balance: ${this.formatAmount(newBal)}`);
          }
        }
      } else {
        lines.push(`Grand Total: ${this.formatAmount(billTotal)}`);
        const payLabel = (sale.paymentMethod || 'cash').toUpperCase();
        lines.push(`Paid (${payLabel}): ${this.formatAmount(sale.tenderedAmount || billTotal)}`);
        if (sale.paymentMethod === 'cash' && Number(sale.changeAmount || 0) > 0) {
          lines.push(`Change: ${this.formatAmount(sale.changeAmount)}`);
        }
        if (sale.customerId && newBal > 0) {
          lines.push(`Total Credit Balance Due: ${this.formatAmount(newBal)}`);
        }
      }
      lines.push(cfg.storePhone ? `Thank you! Tel: ${cfg.storePhone}` : 'Thank you for shopping with us!');
    }

    return lines.join('\n');
  },

  buildDirectCreditSms(data, cfg, langOverride = null, dailySummary = null) {
    const lang = langOverride || cfg.lang || 'en';
    const biz = this.cleanText(cfg.businessName);
    const custName = this.cleanText(data.customerName) || 'Customer';
    const dateStr = data.date || new Date().toISOString().slice(0, 10);
    const prevBal = Number(data.prevBalance || 0);
    const addedAmt = Number(data.addedAmount || 0);
    const newBal = Number(data.newBalance !== undefined ? data.newBalance : (prevBal + addedAmt));

    const todayGoods = dailySummary ? dailySummary.todayGoodsTotal : addedAmt;
    const todayPaid = dailySummary ? dailySummary.todayPaidTotal : 0;
    const todayRem = dailySummary ? dailySummary.todayRemaining : addedAmt;
    const oldBeforeToday = dailySummary ? dailySummary.oldBalanceBeforeToday : prevBal;
    const fullTotal = dailySummary ? dailySummary.fullTotalBalance : newBal;

    const lines = [`[${biz}]`];

    if (lang === 'si') {
      lines.push('ණය ගිණුම් යාවත්කාලීන කිරීම');
      lines.push(`දිනය: ${dateStr}`);
      if (data.refNo) lines.push(`යොමු අංකය: ${data.refNo}`);
      lines.push(`නම: ${custName}`);
      if (data.itemsDescription) lines.push(`විස්තර: ${this.cleanText(data.itemsDescription)}`);
      lines.push(`අද ගත් බඩු/ණය මුළු ගණන: ${this.formatAmount(todayGoods)}`);
      lines.push(`අද ගෙවූ මුදල: ${this.formatAmount(todayPaid)}`);
      if (todayRem >= 0) {
        lines.push(`අද ඉතිරි ණය: ${this.formatAmount(todayRem)}`);
      } else {
        lines.push(`අද ඉතිරි ණය: ${this.formatAmount(0)}`);
        lines.push(`පරණ ණයෙන් අඩු වූ මුදල: -${this.formatAmount(Math.abs(todayRem))}`);
      }
      lines.push(`පරණ ණය ශේෂය: ${this.formatAmount(oldBeforeToday)}`);
      lines.push(`මුළු හිඟ ණය (Full Total): ${this.formatAmount(fullTotal)}`);
      lines.push(cfg.storePhone ? `ස්තූතියි! Tel: ${cfg.storePhone}` : 'ස්තූතියි!');
    } else {
      lines.push('Credit Account Update');
      lines.push(`Date: ${dateStr}`);
      if (data.refNo) lines.push(`Ref: ${data.refNo}`);
      lines.push(`Customer: ${custName}`);
      if (data.itemsDescription) lines.push(`Details: ${this.cleanText(data.itemsDescription)}`);
      lines.push(`Today Goods/Credit Total: ${this.formatAmount(todayGoods)}`);
      lines.push(`Paid Today: ${this.formatAmount(todayPaid)}`);
      if (todayRem >= 0) {
        lines.push(`Today Remaining Credit: ${this.formatAmount(todayRem)}`);
      } else {
        lines.push(`Today Remaining Credit: ${this.formatAmount(0)}`);
        lines.push(`Deducted from Old Credit: -${this.formatAmount(Math.abs(todayRem))}`);
      }
      lines.push(`Prev. Credit Balance: ${this.formatAmount(oldBeforeToday)}`);
      lines.push(`Full Total Credit Balance: ${this.formatAmount(fullTotal)}`);
      lines.push(cfg.storePhone ? `Thank you! Tel: ${cfg.storePhone}` : 'Thank you!');
    }
    return lines.join('\n');
  },

  buildCreditPaymentSms(record, cfg, langOverride = null, dailySummary = null) {
    const lang = langOverride || cfg.lang || 'en';
    const biz = this.cleanText(cfg.businessName);
    const custName = this.cleanText(record.customerName) || 'Customer';
    const dateStr = record.date
      ? new Date(record.date).toLocaleString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : new Date().toLocaleString();
    const method = (record.paymentMethod || 'cash').toUpperCase();
    const paidThisTime = Number(record.amount || 0);
    const fullTotal = Number(record.remainingBalance !== undefined ? record.remainingBalance : (dailySummary?.fullTotalBalance || 0));
    const hasTodayGoods = Boolean(dailySummary && dailySummary.todayGoodsTotal > 0);
    const lines = [`[${biz}]`];

    if (lang === 'si') {
      lines.push(hasTodayGoods ? `ණය ගනුදෙනු හා ගෙවීම් රිසිට්පත: ${record.receiptNo || ''}` : `ණය ගෙවීම් රිසිට්පත: ${record.receiptNo || ''}`);
      lines.push(`දිනය: ${dateStr}`);
      lines.push(`නම: ${custName}`);
      if (hasTodayGoods) {
        lines.push(`අද ගත් බඩු මුළු ගණන: ${this.formatAmount(dailySummary.todayGoodsTotal)}`);
        if (Math.abs(dailySummary.todayPaidTotal - paidThisTime) > 0.01) {
          lines.push(`මෙවර ගෙවූ මුදල (${method}): ${this.formatAmount(paidThisTime)}`);
          lines.push(`අද ගෙවූ මුළු මුදල: ${this.formatAmount(dailySummary.todayPaidTotal)}`);
        } else {
          lines.push(`අද ගෙවූ මුදල (${method}): ${this.formatAmount(dailySummary.todayPaidTotal)}`);
        }
        if (dailySummary.todayRemaining >= 0) {
          lines.push(`අද ඉතිරි ණය: ${this.formatAmount(dailySummary.todayRemaining)}`);
        } else {
          lines.push(`අද ඉතිරි ණය: ${this.formatAmount(0)}`);
          lines.push(`පරණ ණයෙන් අඩු වූ මුදල: -${this.formatAmount(Math.abs(dailySummary.todayRemaining))}`);
        }
        lines.push(`පරණ ණය ශේෂය: ${this.formatAmount(dailySummary.oldBalanceBeforeToday)}`);
        lines.push(`මුළු හිඟ ණය (Full Total): ${this.formatAmount(fullTotal)}`);
      } else {
        lines.push(`පරණ ණය ශේෂය: ${this.formatAmount(record.prevBalance)}`);
        lines.push(`අද ගෙවූ මුදල (${method}): -${this.formatAmount(paidThisTime)}`);
        lines.push(`මුළු හිඟ ණය (Full Total): ${this.formatAmount(fullTotal)}`);
      }
      lines.push(cfg.storePhone ? `ස්තූතියි! Tel: ${cfg.storePhone}` : 'ස්තූතියි!');
    } else {
      lines.push(hasTodayGoods ? `Credit & Payment Receipt: ${record.receiptNo || ''}` : `Credit Payment Receipt: ${record.receiptNo || ''}`);
      lines.push(`Date: ${dateStr}`);
      lines.push(`Customer: ${custName}`);
      if (hasTodayGoods) {
        lines.push(`Today Goods Total: ${this.formatAmount(dailySummary.todayGoodsTotal)}`);
        if (Math.abs(dailySummary.todayPaidTotal - paidThisTime) > 0.01) {
          lines.push(`Paid Now (${method}): ${this.formatAmount(paidThisTime)}`);
          lines.push(`Total Paid Today: ${this.formatAmount(dailySummary.todayPaidTotal)}`);
        } else {
          lines.push(`Paid Today (${method}): ${this.formatAmount(dailySummary.todayPaidTotal)}`);
        }
        if (dailySummary.todayRemaining >= 0) {
          lines.push(`Today Remaining Credit: ${this.formatAmount(dailySummary.todayRemaining)}`);
        } else {
          lines.push(`Today Remaining Credit: ${this.formatAmount(0)}`);
          lines.push(`Deducted from Old Credit: -${this.formatAmount(Math.abs(dailySummary.todayRemaining))}`);
        }
        lines.push(`Prev. Credit Balance: ${this.formatAmount(dailySummary.oldBalanceBeforeToday)}`);
        lines.push(`Full Total Credit Balance: ${this.formatAmount(fullTotal)}`);
      } else {
        lines.push(`Prev. Credit Balance: ${this.formatAmount(record.prevBalance)}`);
        lines.push(`Paid Today (${method}): -${this.formatAmount(paidThisTime)}`);
        lines.push(`Full Total Credit Balance: ${this.formatAmount(fullTotal)}`);
      }
      lines.push(cfg.storePhone ? `Thank you! Tel: ${cfg.storePhone}` : 'Thank you for your payment!');
    }
    return lines.join('\n');
  },

  buildBalanceReminderSms(customer, cfg, langOverride = null, dailySummary = null) {
    const lang = langOverride || cfg.lang || 'en';
    const biz = this.cleanText(cfg.businessName);
    const custName = this.cleanText(customer.name) || 'Customer';
    const dateStr = this._toLocalDateStr(new Date());
    const bal = Number(customer.creditBalance || 0);
    const hasTodayActivity = Boolean(dailySummary && (dailySummary.todayGoodsTotal > 0 || dailySummary.todayPaidTotal > 0));
    const lines = [`[${biz}]`];

    if (lang === 'si') {
      lines.push(hasTodayActivity ? 'අද දින ණය ගනුදෙනු සාරාංශය' : 'ණය ශේෂ දැනුම්දීම');
      lines.push(`දිනය: ${dateStr}`);
      lines.push(`නම: ${custName}`);
      if (hasTodayActivity) {
        lines.push(`අද ගත් බඩු මුළු ගණන: ${this.formatAmount(dailySummary.todayGoodsTotal)}`);
        lines.push(`අද ගෙවූ මුදල: ${this.formatAmount(dailySummary.todayPaidTotal)}`);
        if (dailySummary.todayRemaining >= 0) {
          lines.push(`අද ඉතිරි ණය: ${this.formatAmount(dailySummary.todayRemaining)}`);
        } else {
          lines.push(`අද ඉතිරි ණය: ${this.formatAmount(0)}`);
          lines.push(`පරණ ණයෙන් අඩු වූ මුදල: -${this.formatAmount(Math.abs(dailySummary.todayRemaining))}`);
        }
        lines.push(`පරණ ණය ශේෂය: ${this.formatAmount(dailySummary.oldBalanceBeforeToday)}`);
        lines.push(`මුළු හිඟ ණය (Full Total): ${this.formatAmount(dailySummary.fullTotalBalance)}`);
      } else {
        lines.push(`දැනට පවතින මුළු ණය ශේෂය: ${this.formatAmount(bal)}`);
        if (bal > 0) {
          lines.push('කරුණාකර හැකි ඉක්මනින් පියවීමට කටයුතු කරන්න.');
        }
      }
      lines.push(cfg.storePhone ? `ස්තූතියි! Tel: ${cfg.storePhone}` : 'ස්තූතියි!');
    } else {
      lines.push(hasTodayActivity ? 'Today Credit Transaction Summary' : 'Credit Balance Reminder');
      lines.push(`Date: ${dateStr}`);
      lines.push(`Customer: ${custName}`);
      if (hasTodayActivity) {
        lines.push(`Today Goods Total: ${this.formatAmount(dailySummary.todayGoodsTotal)}`);
        lines.push(`Paid Today: ${this.formatAmount(dailySummary.todayPaidTotal)}`);
        if (dailySummary.todayRemaining >= 0) {
          lines.push(`Today Remaining Credit: ${this.formatAmount(dailySummary.todayRemaining)}`);
        } else {
          lines.push(`Today Remaining Credit: ${this.formatAmount(0)}`);
          lines.push(`Deducted from Old Credit: -${this.formatAmount(Math.abs(dailySummary.todayRemaining))}`);
        }
        lines.push(`Prev. Credit Balance: ${this.formatAmount(dailySummary.oldBalanceBeforeToday)}`);
        lines.push(`Full Total Credit Balance: ${this.formatAmount(dailySummary.fullTotalBalance)}`);
      } else {
        lines.push(`Outstanding Credit Balance: ${this.formatAmount(bal)}`);
        if (bal > 0) {
          lines.push('Kindly settle at your earliest convenience.');
        }
      }
      lines.push(cfg.storePhone ? `Thank you! Tel: ${cfg.storePhone}` : 'Thank you!');
    }
    return lines.join('\n');
  },

  // =========================================================
  // TRANSPORT 0: Traccar SMS Gateway (Phone App Cloud Token / Local IP)
  // =========================================================
  async _postJsonWithTimeout(url, headers, bodyObj, timeoutMs = 12000) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyObj),
        signal: controller ? controller.signal : undefined
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  async sendViaTraccar(phone, message, cfg) {
    const normalized = this.normalizePhone(phone);
    if (!normalized) throw new Error('Invalid phone number');

    const gatewayUrl = (cfg.traccarUrl || this.DEFAULT_TRACCAR_URL).trim();
    const token = (cfg.traccarToken || this.DEFAULT_TRACCAR_TOKEN).trim();
    if (!gatewayUrl) throw new Error('Traccar Gateway URL is missing');
    if (!token) throw new Error('Traccar Cloud Token is missing');

    // 1. If running on local LankaPOS server (start_pos.bat), try same-origin /api/traccar-sms relay first (avoids CORS)
    const isLocalHost = typeof window !== 'undefined' &&
      window.location &&
      (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    if (isLocalHost) {
      try {
        const relayRes = await this._postJsonWithTimeout(
          '/api/traccar-sms',
          { 'Content-Type': 'application/json' },
          { phone: normalized, message, url: gatewayUrl, token },
          15000
        );
        if (relayRes.status !== 404 && relayRes.status !== 405 && relayRes.status !== 501) {
          const relayData = await relayRes.json().catch(() => ({}));
          if (relayRes.ok && relayData.ok) {
            return relayData;
          }
          throw new Error(relayData.error || `Traccar relay error (${relayRes.status})`);
        }
      } catch (err) {
        if (err && err.name !== 'AbortError' && !/Failed to fetch|NetworkError|Load failed/i.test(String(err.message || ''))) {
          throw err;
        }
      }
    }

    // 2. Try direct browser POST to Traccar Cloud / Local Phone Gateway
    let directError = null;
    try {
      const res = await this._postJsonWithTimeout(
        gatewayUrl,
        {
          'Content-Type': 'application/json',
          'Authorization': token
        },
        {
          to: normalized,
          message
        },
        15000
      );

      if (res.ok) {
        return { ok: true, provider: 'traccar-direct' };
      }

      const errBody = await res.text().catch(() => '');
      throw new Error(`Traccar Gateway error (${res.status})${errBody ? ': ' + errBody.slice(0, 140) : ''}`);
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      const isNetworkOrCors = (err && err.name === 'TypeError') || /Failed to fetch|NetworkError|Load failed|CORS/i.test(msg);
      if (!isNetworkOrCors) {
        throw err;
      }
      directError = msg;
    }

    // 3. Fallback to Local SMS Bridge (http://localhost:8787/api/traccar-sms) if running (e.g. GitHub Pages + start_sms_bridge.bat)
    try {
      const bridgeRes = await this._postJsonWithTimeout(
        `${cfg.bridgeUrl}/api/traccar-sms`,
        { 'Content-Type': 'application/json' },
        { phone: normalized, message, url: gatewayUrl, token },
        15000
      );
      const bridgeData = await bridgeRes.json().catch(() => ({}));
      if (bridgeRes.ok && bridgeData.ok) {
        return bridgeData;
      }
      throw new Error(bridgeData.error || `Traccar bridge error (${bridgeRes.status})`);
    } catch (bridgeErr) {
      const bMsg = String(bridgeErr && bridgeErr.message ? bridgeErr.message : bridgeErr);
      if (!/Failed to fetch|NetworkError|Load failed/i.test(bMsg)) {
        throw bridgeErr;
      }
      throw new Error(`Traccar request blocked by browser CORS or offline (${directError || bMsg}). Run start_pos.bat or start_sms_bridge.bat on laptop.`);
    }
  },

  async testTraccarGateway() {
    const statusEl = document.getElementById('smsDongleStatusText');
    const cfg = await this.getConfig();
    const urlInput = document.getElementById('setting_sms_traccar_url')?.value.trim() || cfg.traccarUrl;
    const tokenInput = document.getElementById('setting_sms_traccar_token')?.value.trim() || cfg.traccarToken;

    const defaultPhone = document.getElementById('setting_store_phone')?.value.trim() || cfg.storePhone || '';
    const testPhone = prompt('Test SMS යැවීමට දුරකථන අංකයක් ඇතුළත් කරන්න (Enter phone number for Traccar test SMS):', defaultPhone);
    if (!testPhone || !testPhone.trim()) return false;

    const normalized = this.normalizePhone(testPhone.trim());
    if (!normalized) {
      alert('වලංගු දුරකථන අංකයක් ඇතුළත් කරන්න (Invalid phone number).');
      return false;
    }

    if (statusEl) {
      statusEl.textContent = `Sending test SMS to ${normalized} via Traccar Gateway...`;
      statusEl.className = 'text-xs font-semibold text-amber-400';
    }

    try {
      const testMsg = `[${this.cleanText(cfg.businessName)}] Test SMS - Traccar Phone Gateway Connected!`;
      await this.sendViaTraccar(normalized, testMsg, {
        ...cfg,
        traccarUrl: urlInput,
        traccarToken: tokenInput
      });
      if (statusEl) {
        statusEl.textContent = `✅ Traccar Test SMS sent to ${normalized}! Check your phone app / receiver.`;
        statusEl.className = 'text-xs font-semibold text-emerald-400';
      }
      this.showToast(`✅ Traccar Test SMS sent to ${normalized}`);
      return true;
    } catch (err) {
      const errMsg = err.message || String(err);
      if (statusEl) {
        statusEl.textContent = `❌ Traccar SMS Error: ${errMsg}`;
        statusEl.className = 'text-xs font-semibold text-rose-400';
      }
      this.showToast(`❌ Traccar Test failed: ${errMsg}`, true);
      return false;
    }
  },

  // =========================================================
  // TRANSPORT 1: Local Dialog Dongle Bridge (http://localhost:8787)
  // =========================================================
  async sendViaBridge(phone, message, cfg) {
    const normalized = this.normalizePhone(phone);
    if (!normalized) throw new Error('Invalid phone number');

    const res = await fetch(`${cfg.bridgeUrl}/api/send-sms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: normalized,
        message,
        dongleType: cfg.dongleType || 'auto',
        dongleIp: cfg.dongleIp || '192.168.0.1',
        donglePassword: cfg.donglePassword || 'admin',
        comPort: cfg.dongleComPort || ''
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Bridge error (${res.status})`);
    }
    return data;
  },

  async testDongleBridge() {
    const statusEl = document.getElementById('smsDongleStatusText');
    if (statusEl) {
      statusEl.textContent = 'Checking Dialog Dongle Bridge...';
      statusEl.className = 'text-xs font-semibold text-amber-400';
    }
    try {
      const cfg = await this.getConfig();
      const ipInput = document.getElementById('setting_sms_dongle_ip')?.value.trim() || cfg.dongleIp;
      const typeInput = document.getElementById('setting_sms_dongle_type')?.value || cfg.dongleType;
      const comInput = document.getElementById('setting_sms_dongle_com_port')?.value.trim() || cfg.dongleComPort;

      const qs = new URLSearchParams({ ip: ipInput, type: typeInput, comPort: comInput }).toString();
      const res = await fetch(`${cfg.bridgeUrl}/api/status?${qs}`);
      const data = await res.json();
      if (data.detectedIp) {
        const ipEl = document.getElementById('setting_sms_dongle_ip');
        if (ipEl) ipEl.value = data.detectedIp;
      }
      if (statusEl) {
        statusEl.textContent = `✅ Bridge Running — ${data.detectedSummary || 'Ready'}`;
        statusEl.className = 'text-xs font-semibold text-emerald-400';
      }
      return data;
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = '❌ SMS Bridge not running. Double-click start_sms_bridge.bat on your laptop.';
        statusEl.className = 'text-xs font-semibold text-rose-400';
      }
      return null;
    }
  },

  // =========================================================
  // TRANSPORT 2: Direct Web Serial COM Port GSM Modem (AT Commands)
  // =========================================================
  async connectWebSerialDongle(interactive = true) {
    if (!('serial' in navigator)) {
      if (interactive) {
        alert('Web Serial API is only supported in Chrome / Edge on HTTPS (GitHub Pages) or localhost.');
      }
      return false;
    }

    try {
      let port = this.serialPort;
      if (!port) {
        const ports = await navigator.serial.getPorts();
        const savedVid = localStorage.getItem('lankapos_sms_serial_vid');
        const savedPid = localStorage.getItem('lankapos_sms_serial_pid');
        if (ports && ports.length > 0 && !interactive) {
          port = ports.find(p => {
            const info = p.getInfo ? p.getInfo() : {};
            return savedVid && String(info.usbVendorId) === savedVid && String(info.usbProductId) === savedPid;
          }) || null;
        } else if (interactive) {
          port = await navigator.serial.requestPort();
        }
      }
      if (!port) return false;

      if (!port.readable || !port.writable) {
        await port.open({ baudRate: 115200 });
      }
      try {
        const info = port.getInfo ? port.getInfo() : {};
        if (info.usbVendorId) localStorage.setItem('lankapos_sms_serial_vid', String(info.usbVendorId));
        if (info.usbProductId) localStorage.setItem('lankapos_sms_serial_pid', String(info.usbProductId));
      } catch (e) {}
      this.serialPort = port;
      this.serialConnected = true;

      const statusEl = document.getElementById('smsDongleStatusText');
      if (statusEl) {
        statusEl.textContent = '✅ USB COM Port Dongle Connected (Web Serial Ready)';
        statusEl.className = 'text-xs font-semibold text-emerald-400';
      }
      return true;
    } catch (err) {
      this.serialConnected = false;
      if (interactive) {
        alert('Could not connect COM Port Dongle: ' + (err.message || err));
      }
      return false;
    }
  },

  _toUcs2Hex(str) {
    let hex = '';
    for (let i = 0; i < str.length; i++) {
      hex += str.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
    }
    return hex;
  },

  async _writeAndReadAt(writer, reader, cmd, waitPattern = /OK|ERROR|>/, timeoutMs = 4000) {
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    await writer.write(enc.encode(cmd));

    let buf = '';
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const readPromise = reader.read();
      const timeoutPromise = new Promise(r => setTimeout(() => r({ timeout: true }), 400));
      const res = await Promise.race([readPromise, timeoutPromise]);
      if (res && !res.timeout && res.value) {
        buf += dec.decode(res.value);
        if (waitPattern.test(buf)) return buf;
      }
      if (res && res.done) break;
    }
    return buf;
  },

  async sendViaWebSerial(phone, message) {
    const normalized = this.normalizePhone(phone);
    if (!normalized) throw new Error('Invalid phone number');

    if (!this.serialPort || !this.serialPort.writable) {
      const ok = await this.connectWebSerialDongle(true);
      if (!ok) throw new Error('COM Port Dongle not connected');
    }

    const writer = this.serialPort.writable.getWriter();
    const reader = this.serialPort.readable.getReader();

    try {
      const atRes = await this._writeAndReadAt(writer, reader, 'AT\r', /OK|ERROR/, 2500);
      if (!/OK/.test(atRes)) throw new Error('Modem did not reply OK to AT');

      const cmgfRes = await this._writeAndReadAt(writer, reader, 'AT+CMGF=1\r', /OK|ERROR/, 2500);
      if (!/OK/.test(cmgfRes)) throw new Error('Modem rejected AT+CMGF=1');

      const hasUnicode = /[^\x00-\x7F]/.test(message);
      if (hasUnicode) {
        await this._writeAndReadAt(writer, reader, 'AT+CSCS="UCS2"\r', /OK|ERROR/, 2000);
        await this._writeAndReadAt(writer, reader, 'AT+CSMP=17,167,0,8\r', /OK|ERROR/, 2000);
        const prompt = await this._writeAndReadAt(writer, reader, `AT+CMGS="${this._toUcs2Hex(normalized)}"\r`, />|ERROR/, 3000);
        if (!/>/.test(prompt)) throw new Error('Modem did not accept UCS2 recipient');
        const sendRes = await this._writeAndReadAt(writer, reader, this._toUcs2Hex(message) + '\x1A', /OK|\+CMGS:|ERROR/, 10000);
        if (!/OK|\+CMGS:/.test(sendRes)) throw new Error('SMS send failed: ' + sendRes);
      } else {
        await this._writeAndReadAt(writer, reader, 'AT+CSCS="GSM"\r', /OK|ERROR/, 2000);
        const prompt = await this._writeAndReadAt(writer, reader, `AT+CMGS="${normalized}"\r`, />|ERROR/, 3000);
        if (!/>/.test(prompt)) throw new Error('Modem did not enter text prompt');
        const sendRes = await this._writeAndReadAt(writer, reader, message + '\x1A', /OK|\+CMGS:|ERROR/, 10000);
        if (!/OK|\+CMGS:/.test(sendRes)) throw new Error('SMS send failed: ' + sendRes);
      }
      return { ok: true, provider: 'webserial' };
    } finally {
      try { writer.releaseLock(); } catch (e) {}
      try { reader.releaseLock(); } catch (e) {}
    }
  },

  // =========================================================
  // TRANSPORT 3: Native Device / Phone Link sms: URI
  // =========================================================
  launchSmsUri(phone, message) {
    const normalized = this.normalizePhone(phone);
    if (!normalized) {
      alert('කරුණාකර වලංගු දුරකථන අංකයක් ඇතුළත් කරන්න (Please enter a valid phone number).');
      return false;
    }

    const smsUrl = `sms:${normalized}?body=${encodeURIComponent(message || '')}`;
    const a = document.createElement('a');
    a.href = smsUrl;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { document.body.removeChild(a); } catch (e) {}
    }, 300);
    return true;
  },

  // Detect if currently running on a mobile phone/tablet so SMS can open directly on-device
  isMobileDevice() {
    try {
      if (typeof document !== 'undefined' && document.body && document.body.classList.contains('force-mobile-mode')) return true;
      const ua = (navigator.userAgent || navigator.vendor || '').toLowerCase();
      if (/android|iphone|ipod|ipad|mobile|blackberry|iemobile|opera mini/.test(ua)) return true;
      if (typeof window !== 'undefined' && window.innerWidth < 768 && ('ontouchstart' in window || navigator.maxTouchPoints > 0)) {
        return true;
      }
    } catch (e) {}
    return false;
  },

  sendWhatsAppFromModal() {
    const rawPhone = document.getElementById('smsModalPhoneInput')?.value.trim() || '';
    const message = document.getElementById('smsModalMessageInput')?.value || '';
    const normalized = this.normalizePhone(rawPhone);
    if (!normalized) {
      alert('කරුණාකර වලංගු දුරකථන අංකයක් ඇතුළත් කරන්න (Please enter a valid phone number).');
      return;
    }
    const waDigits = normalized.replace(/[^0-9]/g, '');
    const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(message || '')}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  },

  // =========================================================
  // UNIFIED DISPATCHER
  // Laptop/PC: uses configured Token Gateway (Traccar) / Bridge / WebSerial untouched.
  // Mobile Phone: uses native direct SMS app (sms:) unless forceGateway is explicitly set.
  // =========================================================
  async dispatchSms(phone, message, { interactive = true, title = 'Send SMS', customerName = '', forceDirect = false, forceGateway = false } = {}) {
    const cfg = await this.getConfig();
    const normalized = this.normalizePhone(phone);
    if (!normalized) {
      if (interactive) {
        alert('කරුණාකර වලංගු දුරකථන අංකයක් ඇතුළත් කරන්න (Please enter a valid phone number).');
      }
      return false;
    }

    // Direct native SMS: explicit forceDirect, phonelink setting, OR mobile phone (when not forcing gateway)
    if (forceDirect || cfg.sendMode === 'phonelink' || (this.isMobileDevice() && !forceGateway)) {
      return this.launchSmsUri(normalized, message);
    }

    if (cfg.sendMode === 'webserial') {
      try {
        await this.sendViaWebSerial(normalized, message);
        this.showToast(`✅ SMS sent via COM Dongle to ${normalized}`);
        return true;
      } catch (err) {
        const msg = `⚠️ COM Dongle SMS failed: ${err.message || err}`;
        if (interactive) {
          alert(msg);
        } else {
          this.showToast(msg, true, { title, customerName, phone: normalized, lang: cfg.lang, message });
        }
        return false;
      }
    }

    if (cfg.sendMode === 'bridge') {
      try {
        await this.sendViaBridge(normalized, message, cfg);
        this.showToast(`✅ Dialog Dongle SMS sent to ${normalized}`);
        return true;
      } catch (err) {
        const errText = err.message || 'Bridge unavailable';
        if (interactive) {
          const usePhone = confirm(`❌ Dialog Dongle SMS යැවීමට නොහැකි විය:\n${errText}\n\n(start_sms_bridge.bat run කර Dialog Dongle එක ගසා ඇත්දැයි බලන්න.)\n\nඒ වෙනුවට Phone/SMS app එකෙන් open කරන්නද?`);
          if (usePhone) {
            return this.launchSmsUri(normalized, message);
          }
        } else {
          this.showToast(`⚠️ Dongle SMS not sent (${errText})`, true, { title, customerName, phone: normalized, lang: cfg.lang, message });
        }
        return false;
      }
    }

    // Default: 'traccar' (Traccar SMS Gateway Android App via Cloud Token)
    try {
      await this.sendViaTraccar(normalized, message, cfg);
      this.showToast(`✅ Phone SMS (Traccar) sent to ${normalized}`);
      return true;
    } catch (err) {
      const errText = err.message || 'Traccar Gateway unavailable';
      if (interactive) {
        const usePhone = confirm(`❌ Traccar Phone Gateway SMS යැවීමට නොහැකි විය:\n${errText}\n\n(Phone එකේ Traccar SMS Gateway app එක ON කර Internet ඇත්දැයි බලන්න. GitHub Pages මත නම් start_sms_bridge.bat හෝ start_pos.bat run කරන්න.)\n\nඒ වෙනුවට Phone/SMS app එකෙන් open කරන්නද?`);
        if (usePhone) {
          return this.launchSmsUri(normalized, message);
        }
      } else {
        this.showToast(`⚠️ Traccar SMS not sent (${errText})`, true, { title, customerName, phone: normalized, lang: cfg.lang, message });
      }
      return false;
    }
  },

  // Automatic SMS sending is disabled; SMS is dispatched only when the user clicks an SMS button.
  async notifyCreditSale(sale) {
    return false;
  },

  async notifyDirectCredit(data) {
    this.offerDirectCreditSms(data);
    return false;
  },

  async notifyCreditPayment(paymentRecord) {
    return false;
  },

  offerDirectCreditSms(data) {
    if (!data) return;
    this.showToast(
      `ණය සටහන් විය (${this.cleanText(data.customerName || 'Customer')}). SMS යැවීමට බොත්තම click කරන්න.`,
      false,
      null,
      {
        actionLabel: '📲 Send SMS',
        durationMs: 12000,
        onAction: () => this.openDirectCreditSmsModal(data)
      }
    );
  },

  async openDirectCreditSmsModal(data) {
    if (!data) return;
    const cfg = await this.getConfig();
    const dailySummary = data.customerId
      ? await this.getCustomerDailySummary(data.customerId, data.date, {
          overrideCurrentBalance: data.newBalance
        })
      : null;

    this._openModal({
      title: `Credit Update SMS${data.refNo ? ' (' + data.refNo + ')' : ''}`,
      customerId: data.customerId || null,
      customerName: data.customerName || 'Customer',
      phone: data.phone || '',
      lang: cfg.lang,
      buildMessage: (lang) => this.buildDirectCreditSms(data, cfg, lang, dailySummary)
    });
  },

  async sendFromActiveReceiptModal() {
    const ctx = this.currentReceiptContext;
    if (!ctx) {
      if (window.POSManager && POSManager.currentReceiptSale) {
        await this.openSaleInvoiceSmsModal(POSManager.currentReceiptSale);
      }
      return;
    }

    if (ctx.type === 'credit_payment' && ctx.record) {
      await this.openCreditPaymentSmsModal(ctx.record);
    } else if (ctx.type === 'direct_credit' && ctx.data) {
      await this.openDirectCreditSmsModal(ctx.data);
    } else if (ctx.sale) {
      await this.openSaleInvoiceSmsModal(ctx.sale);
    }
  },

  async openSaleInvoiceSmsModal(sale) {
    if (!sale) return;
    const cfg = await this.getConfig();

    let phone = sale.customerPhone || '';
    if (sale.customerId) {
      try {
        let cust = await db.customers.get(sale.customerId);
        if (!cust && !isNaN(Number(sale.customerId))) cust = await db.customers.get(Number(sale.customerId));
        if (cust) {
          if (!phone) phone = cust.phone || '';
          if (sale.customerNewBalance === undefined || sale.customerNewBalance === null) {
            sale = { ...sale, customerNewBalance: Number(cust.creditBalance || 0) };
          }
        }
      } catch (e) {}
    }

    const dailySummary = sale.customerId
      ? await this.getCustomerDailySummary(sale.customerId, sale.timestamp || sale.date, {
          asOfIso: sale.timestamp || null,
          overrideCurrentBalance: sale.customerNewBalance
        })
      : null;

    this._openModal({
      title: `Invoice SMS (${sale.invoiceNo || ''})`,
      customerName: sale.customerName || 'Walk-in Customer',
      phone,
      lang: cfg.lang,
      buildMessage: (lang) => this.buildInvoiceSms(sale, cfg, lang, dailySummary)
    });
  },

  async openCreditPaymentSmsModal(record) {
    if (!record) return;
    const cfg = await this.getConfig();
    const dailySummary = record.customerId
      ? await this.getCustomerDailySummary(record.customerId, record.date, {
          asOfIso: record.date || null,
          overrideCurrentBalance: record.remainingBalance
        })
      : null;

    this._openModal({
      title: `Credit Payment SMS (${record.receiptNo || ''})`,
      customerName: record.customerName || 'Customer',
      phone: record.customerPhone || '',
      lang: cfg.lang,
      buildMessage: (lang) => this.buildCreditPaymentSms(record, cfg, lang, dailySummary)
    });
  },

  async openCustomerBalanceSmsModal(customerId) {
    let cust = await db.customers.get(customerId);
    if (!cust && !isNaN(Number(customerId))) cust = await db.customers.get(Number(customerId));
    if (!cust) return;

    const cfg = await this.getConfig();
    const dailySummary = await this.getCustomerDailySummary(cust.id, new Date(), { custObj: cust });

    this._openModal({
      title: 'Customer Credit Balance SMS',
      customerId: cust.id,
      customerName: cust.name || 'Customer',
      phone: cust.phone || '',
      lang: cfg.lang,
      buildMessage: (lang) => this.buildBalanceReminderSms(cust, cfg, lang, dailySummary)
    });
  },

  _openModal({ title, customerId = null, customerName = '', phone = '', lang = 'en', buildMessage }) {
    const modal = document.getElementById('smsSendModal');
    if (!modal) {
      const msg = buildMessage(lang);
      const targetPhone = phone || prompt(`Enter phone number for ${customerName}:`);
      if (targetPhone) this.dispatchSms(targetPhone, msg, { interactive: true, title, customerName });
      return;
    }

    this._modalState = { customerId, customerName, buildMessage };

    const titleEl = document.getElementById('smsModalTitle');
    const custEl = document.getElementById('smsModalCustomerName');
    const phoneInput = document.getElementById('smsModalPhoneInput');
    const langSelect = document.getElementById('smsModalLangSelect');
    const msgInput = document.getElementById('smsModalMessageInput');

    if (titleEl) titleEl.textContent = title || 'Send SMS';
    if (custEl) custEl.textContent = customerName || 'Customer';
    if (phoneInput) phoneInput.value = phone || '';
    if (langSelect) langSelect.value = lang === 'si' ? 'si' : 'en';
    if (msgInput) msgInput.value = buildMessage(lang === 'si' ? 'si' : 'en');

    this.updateCharCount();

    // Update mode indicator & button labels inside SMS modal (Phone Direct vs Laptop Token Gateway)
    const isMob = this.isMobileDevice();
    const badgeEl = document.getElementById('smsModalModeBadge');
    const primaryLabel = document.getElementById('smsModalPrimarySendLabel');
    const gatewayBtn = document.getElementById('smsModalGatewayFallbackBtn');
    if (badgeEl) {
      if (isMob) {
        badgeEl.textContent = '📱 Phone Direct SMS (SIM)';
        badgeEl.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/70';
      } else {
        badgeEl.textContent = '💻 Laptop Token / Gateway SMS';
        badgeEl.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-950 text-indigo-300 border border-indigo-700/70';
      }
    }
    if (primaryLabel) {
      primaryLabel.textContent = isMob ? 'Send Direct SMS (Phone)' : 'Send SMS (Traccar / Gateway)';
    }
    if (gatewayBtn) {
      if (isMob) gatewayBtn.classList.remove('hidden');
      else gatewayBtn.classList.add('hidden');
    }

    modal.classList.remove('hidden');

    if (!phone && phoneInput) {
      setTimeout(() => { phoneInput.focus(); }, 100);
    }
  },

  onModalLangChange() {
    if (!this._modalState || typeof this._modalState.buildMessage !== 'function') return;
    const lang = document.getElementById('smsModalLangSelect')?.value || 'en';
    const msgInput = document.getElementById('smsModalMessageInput');
    if (msgInput) {
      msgInput.value = this._modalState.buildMessage(lang);
      this.updateCharCount();
    }
  },

  updateCharCount() {
    const msg = document.getElementById('smsModalMessageInput')?.value || '';
    const countEl = document.getElementById('smsModalCharCount');
    if (countEl) {
      countEl.textContent = `${msg.length} chars`;
    }
  },

  async sendFromModal(options = {}) {
    if (this._sendingFromModal) return;
    const phone = document.getElementById('smsModalPhoneInput')?.value.trim() || '';
    const message = document.getElementById('smsModalMessageInput')?.value || '';
    if (!message.trim()) {
      alert('SMS message cannot be empty.');
      return;
    }

    this._sendingFromModal = true;
    const sendBtn = document.querySelector('#smsSendModal button[onclick*="sendFromModal"]');
    if (sendBtn) sendBtn.disabled = true;

    try {
      if (this._modalState?.customerId && phone) {
        try {
          const cust = await db.customers.get(this._modalState.customerId);
          if (cust && !cust.phone) {
            await db.customers.update(cust.id, { phone });
            if (window.CustomerManager) {
              CustomerManager.renderCustomerTable();
              if (CustomerManager.renderCreditTab) CustomerManager.renderCreditTab();
            }
            if (window.SchoolCreditManager) SchoolCreditManager.init();
          }
        } catch (e) {}
      }

      const ok = await this.dispatchSms(phone, message, {
        interactive: true,
        title: document.getElementById('smsModalTitle')?.textContent || 'Send SMS',
        customerName: this._modalState?.customerName || 'Customer',
        forceDirect: !!options.forceDirect,
        forceGateway: !!options.forceGateway
      });
      if (ok) {
        document.getElementById('smsSendModal')?.classList.add('hidden');
      }
    } finally {
      this._sendingFromModal = false;
      if (sendBtn) sendBtn.disabled = false;
    }
  },

  async copyFromModal() {
    const message = document.getElementById('smsModalMessageInput')?.value || '';
    if (!message) return;
    try {
      await navigator.clipboard.writeText(message);
      alert('SMS පණිවිඩය Copy කරන ලදී! (SMS text copied to clipboard)');
    } catch (e) {
      const msgInput = document.getElementById('smsModalMessageInput');
      if (msgInput) {
        msgInput.select();
        document.execCommand('copy');
        alert('SMS text copied!');
      }
    }
  }
};

window.SMSManager = SMSManager;
