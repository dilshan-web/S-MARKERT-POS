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
  },

  async getConfig() {
    await this.ensureTraccarMigration();
    const storeName = (await getSetting('store_name', '')) || 'LANKA MEGA SUPERMARKET';
    const smsBizName = (await getSetting('sms_business_name', '')) || '';
    const storePhone = (await getSetting('store_phone', '')) || '';
    const smsLang = (await getSetting('sms_language', 'en')) || 'en';
    const autoCreditRaw = await getSetting('sms_auto_credit', true);
    const autoCredit = autoCreditRaw !== false && autoCreditRaw !== 'false';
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

  showToast(message, isError = false, fallbackData = null) {
    try {
      let container = document.getElementById('smsStatusToast');
      if (!container) {
        container = document.createElement('div');
        container.id = 'smsStatusToast';
        container.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:99999;max-width:340px;';
        document.body.appendChild(container);
      }

      const bg = isError ? '#881337' : '#064e3b';
      const border = isError ? '#fb7185' : '#34d399';
      container.innerHTML = `
        <div style="background:${bg};border:1px solid ${border};color:#fff;padding:10px 14px;border-radius:12px;font-size:12px;box-shadow:0 10px 25px rgba(0,0,0,0.45);display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <span style="font-weight:600;line-height:1.35;">${message}</span>
            <button type="button" onclick="document.getElementById('smsStatusToast').remove()" style="background:none;border:none;color:#cbd5e1;font-size:15px;cursor:pointer;line-height:1;">&times;</button>
          </div>
          ${fallbackData ? `<button type="button" id="smsToastRetryBtn" style="align-self:flex-start;background:rgba(255,255,255,0.18);border:none;color:#fff;padding:4px 10px;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;">Open SMS Modal / Copy</button>` : ''}
        </div>
      `;

      if (fallbackData) {
        const btn = document.getElementById('smsToastRetryBtn');
        if (btn) {
          btn.onclick = () => {
            container.remove();
            this._openModal({
              title: fallbackData.title || 'Send SMS',
              customerName: fallbackData.customerName || 'Customer',
              phone: fallbackData.phone || '',
              lang: fallbackData.lang || 'en',
              buildMessage: () => fallbackData.message || ''
            });
          };
        }
      }

      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => {
        const el = document.getElementById('smsStatusToast');
        if (el) el.remove();
      }, isError ? 9000 : 4500);
    } catch (e) {}
  },

  buildInvoiceSms(sale, cfg, langOverride = null) {
    const lang = langOverride || cfg.lang || 'en';
    const biz = this.cleanText(cfg.businessName);
    const dateStr = sale.timestamp
      ? new Date(sale.timestamp).toLocaleString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : new Date().toLocaleString();
    const custName = this.cleanText(sale.customerName) || (lang === 'si' ? 'පාරිභෝගිකයා' : 'Walk-in Customer');

    const items = Array.isArray(sale.items) ? sale.items : [];
    const itemLines = items.map((it, idx) => {
      const name = this.cleanText(it.name || it.productName) || 'Item';
      const qty = Number(it.qty || 1);
      const unit = this.cleanText(it.unit) || '';
      const total = Number(it.total || 0).toFixed(2);
      return `${idx + 1}. ${name} (${qty}${unit ? ' ' + unit : ''}) = ${total}`;
    });

    const creditAmt = Number(sale.creditAmount || 0);
    const isCreditOrSplit = sale.paymentMethod === 'credit' || sale.paymentMethod === 'split' || creditAmt > 0;
    const paidCash = (sale.paidCash !== undefined && sale.paidCash !== null)
      ? Number(sale.paidCash)
      : (sale.paymentMethod === 'credit' ? 0
        : (sale.paymentMethod === 'split' && creditAmt > 0)
          ? Math.max(0, Number(sale.grandTotal || 0) - creditAmt)
          : Number(sale.tenderedAmount || sale.grandTotal || 0));

    const hasNewBal = sale.customerNewBalance !== undefined && sale.customerNewBalance !== null;
    const newBal = hasNewBal ? Number(sale.customerNewBalance) : 0;
    const prevBal = (sale.customerPrevBalance !== undefined && sale.customerPrevBalance !== null)
      ? Number(sale.customerPrevBalance)
      : Math.max(0, newBal - creditAmt);

    const lines = [];
    lines.push(`[${biz}]`);

    if (lang === 'si') {
      lines.push(isCreditOrSplit ? `ණය බිල්පත: ${sale.invoiceNo}` : `බිල්පත (Invoice): ${sale.invoiceNo}`);
      lines.push(`දිනය: ${dateStr}`);
      lines.push(`නම: ${custName}`);
      if (itemLines.length > 0) {
        lines.push('භාණ්ඩ:');
        lines.push(...itemLines);
      }
      if (Number(sale.totalDiscount || 0) > 0) {
        lines.push(`වට්ටම: -${this.formatAmount(sale.totalDiscount)}`);
      }
      lines.push(`බිල් මුළු ගණන: ${this.formatAmount(sale.grandTotal)}`);

      if (isCreditOrSplit) {
        if (paidCash > 0) {
          lines.push(`අද ගෙවූ මුදල: ${this.formatAmount(paidCash)}`);
        }
        if (sale.customerId) {
          lines.push(`පරණ ණය ශේෂය: ${this.formatAmount(prevBal)}`);
          lines.push(`අද ණයට එකතු: +${this.formatAmount(creditAmt || sale.grandTotal)}`);
          lines.push(`අද මුළු ණය ශේෂය: ${this.formatAmount(newBal)}`);
        } else {
          lines.push(`ණය මුදල: ${this.formatAmount(creditAmt || sale.grandTotal)}`);
        }
      } else {
        const payLabel = (sale.paymentMethod || 'cash').toUpperCase();
        lines.push(`ගෙවූ මුදල (${payLabel}): ${this.formatAmount(sale.tenderedAmount || sale.grandTotal)}`);
        if (sale.paymentMethod === 'cash' && Number(sale.changeAmount || 0) > 0) {
          lines.push(`ඉතිරි මුදල: ${this.formatAmount(sale.changeAmount)}`);
        }
        if (sale.customerId && newBal > 0) {
          lines.push(`පවතින ණය ශේෂය: ${this.formatAmount(newBal)}`);
        }
      }
      lines.push(cfg.storePhone ? `ස්තූතියි! Tel: ${cfg.storePhone}` : 'ස්තූතියි! නැවත එන්න.');
    } else {
      lines.push(isCreditOrSplit ? `CREDIT INVOICE: ${sale.invoiceNo}` : `INVOICE: ${sale.invoiceNo}`);
      lines.push(`Date: ${dateStr}`);
      lines.push(`Customer: ${custName}`);
      if (itemLines.length > 0) {
        lines.push('Items:');
        lines.push(...itemLines);
      }
      if (Number(sale.totalDiscount || 0) > 0) {
        lines.push(`Discount: -${this.formatAmount(sale.totalDiscount)}`);
      }
      lines.push(`Grand Total: ${this.formatAmount(sale.grandTotal)}`);

      if (isCreditOrSplit) {
        if (paidCash > 0) {
          lines.push(`Cash Paid: ${this.formatAmount(paidCash)}`);
        }
        if (sale.customerId) {
          lines.push(`Prev. Credit Balance: ${this.formatAmount(prevBal)}`);
          lines.push(`Today Credit Added: +${this.formatAmount(creditAmt || sale.grandTotal)}`);
          lines.push(`Today Total Balance: ${this.formatAmount(newBal)}`);
        } else {
          lines.push(`Credit Amount: ${this.formatAmount(creditAmt || sale.grandTotal)}`);
        }
      } else {
        const payLabel = (sale.paymentMethod || 'cash').toUpperCase();
        lines.push(`Paid (${payLabel}): ${this.formatAmount(sale.tenderedAmount || sale.grandTotal)}`);
        if (sale.paymentMethod === 'cash' && Number(sale.changeAmount || 0) > 0) {
          lines.push(`Change: ${this.formatAmount(sale.changeAmount)}`);
        }
        if (sale.customerId && newBal > 0) {
          lines.push(`Credit Balance Due: ${this.formatAmount(newBal)}`);
        }
      }
      lines.push(cfg.storePhone ? `Thank you! Tel: ${cfg.storePhone}` : 'Thank you for shopping with us!');
    }

    return lines.join('\n');
  },

  buildDirectCreditSms(data, cfg, langOverride = null) {
    const lang = langOverride || cfg.lang || 'en';
    const biz = this.cleanText(cfg.businessName);
    const custName = this.cleanText(data.customerName) || 'Customer';
    const dateStr = data.date || new Date().toISOString().slice(0, 10);
    const prevBal = Number(data.prevBalance || 0);
    const addedAmt = Number(data.addedAmount || 0);
    const newBal = Number(data.newBalance !== undefined ? data.newBalance : (prevBal + addedAmt));
    const lines = [`[${biz}]`];

    if (lang === 'si') {
      lines.push('ණය ගිණුම් යාවත්කාලීන කිරීම');
      lines.push(`දිනය: ${dateStr}`);
      if (data.refNo) lines.push(`යොමු අංකය: ${data.refNo}`);
      lines.push(`නම: ${custName}`);
      if (data.itemsDescription) lines.push(`විස්තර: ${this.cleanText(data.itemsDescription)}`);
      lines.push(`පරණ ණය ශේෂය: ${this.formatAmount(prevBal)}`);
      lines.push(`අද ණයට එකතු: +${this.formatAmount(addedAmt)}`);
      lines.push(`අද මුළු ණය ශේෂය: ${this.formatAmount(newBal)}`);
      lines.push(cfg.storePhone ? `ස්තූතියි! Tel: ${cfg.storePhone}` : 'ස්තූතියි!');
    } else {
      lines.push('Credit Account Update');
      lines.push(`Date: ${dateStr}`);
      if (data.refNo) lines.push(`Ref: ${data.refNo}`);
      lines.push(`Customer: ${custName}`);
      if (data.itemsDescription) lines.push(`Details: ${this.cleanText(data.itemsDescription)}`);
      lines.push(`Prev. Credit Balance: ${this.formatAmount(prevBal)}`);
      lines.push(`Today Credit Added: +${this.formatAmount(addedAmt)}`);
      lines.push(`Today Total Balance: ${this.formatAmount(newBal)}`);
      lines.push(cfg.storePhone ? `Thank you! Tel: ${cfg.storePhone}` : 'Thank you!');
    }
    return lines.join('\n');
  },

  buildCreditPaymentSms(record, cfg, langOverride = null) {
    const lang = langOverride || cfg.lang || 'en';
    const biz = this.cleanText(cfg.businessName);
    const custName = this.cleanText(record.customerName) || 'Customer';
    const dateStr = record.date
      ? new Date(record.date).toLocaleString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : new Date().toLocaleString();
    const method = (record.paymentMethod || 'cash').toUpperCase();
    const lines = [`[${biz}]`];

    if (lang === 'si') {
      lines.push(`ණය ගෙවීම් රිසිට්පත: ${record.receiptNo || ''}`);
      lines.push(`දිනය: ${dateStr}`);
      lines.push(`නම: ${custName}`);
      lines.push(`පරණ ණය ශේෂය: ${this.formatAmount(record.prevBalance)}`);
      lines.push(`අද ගෙවූ මුදල (${method}): -${this.formatAmount(record.amount)}`);
      lines.push(`අද ඉතිරි ණය ශේෂය: ${this.formatAmount(record.remainingBalance)}`);
      lines.push(cfg.storePhone ? `ස්තූතියි! Tel: ${cfg.storePhone}` : 'ස්තූතියි!');
    } else {
      lines.push(`Credit Payment Receipt: ${record.receiptNo || ''}`);
      lines.push(`Date: ${dateStr}`);
      lines.push(`Customer: ${custName}`);
      lines.push(`Prev. Credit Balance: ${this.formatAmount(record.prevBalance)}`);
      lines.push(`Paid Today (${method}): -${this.formatAmount(record.amount)}`);
      lines.push(`Today Remaining Balance: ${this.formatAmount(record.remainingBalance)}`);
      lines.push(cfg.storePhone ? `Thank you! Tel: ${cfg.storePhone}` : 'Thank you for your payment!');
    }
    return lines.join('\n');
  },

  buildBalanceReminderSms(customer, cfg, langOverride = null) {
    const lang = langOverride || cfg.lang || 'en';
    const biz = this.cleanText(cfg.businessName);
    const custName = this.cleanText(customer.name) || 'Customer';
    const dateStr = new Date().toISOString().slice(0, 10);
    const bal = Number(customer.creditBalance || 0);
    const lines = [`[${biz}]`];

    if (lang === 'si') {
      lines.push('ණය ශේෂ දැනුම්දීම');
      lines.push(`දිනය: ${dateStr}`);
      lines.push(`නම: ${custName}`);
      lines.push(`දැනට පවතින මුළු ණය ශේෂය: ${this.formatAmount(bal)}`);
      if (bal > 0) {
        lines.push('කරුණාකර හැකි ඉක්මනින් පියවීමට කටයුතු කරන්න.');
      }
      lines.push(cfg.storePhone ? `ස්තූතියි! Tel: ${cfg.storePhone}` : 'ස්තූතියි!');
    } else {
      lines.push('Credit Balance Reminder');
      lines.push(`Date: ${dateStr}`);
      lines.push(`Customer: ${custName}`);
      lines.push(`Outstanding Credit Balance: ${this.formatAmount(bal)}`);
      if (bal > 0) {
        lines.push('Kindly settle at your earliest convenience.');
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

  // =========================================================
  // UNIFIED DISPATCHER
  // =========================================================
  async dispatchSms(phone, message, { interactive = true, title = 'Send SMS', customerName = '' } = {}) {
    const cfg = await this.getConfig();
    const normalized = this.normalizePhone(phone);
    if (!normalized) {
      if (interactive) {
        alert('කරුණාකර වලංගු දුරකථන අංකයක් ඇතුළත් කරන්න (Please enter a valid phone number).');
      }
      return false;
    }

    if (cfg.sendMode === 'phonelink') {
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

  async notifyCreditSale(sale) {
    if (!sale || !sale.customerId) return;
    const creditAmt = Number(sale.creditAmount || 0);
    if (creditAmt <= 0 && sale.paymentMethod !== 'credit' && sale.paymentMethod !== 'split') return;

    const cfg = await this.getConfig();
    if (!cfg.autoCredit) return;

    let phone = sale.customerPhone || '';
    if (!phone) {
      try {
        let cust = await db.customers.get(sale.customerId);
        if (!cust && !isNaN(Number(sale.customerId))) cust = await db.customers.get(Number(sale.customerId));
        if (cust) phone = cust.phone || '';
      } catch (e) {}
    }

    if (!this.normalizePhone(phone)) return;
    const msg = this.buildInvoiceSms(sale, cfg);
    setTimeout(() => {
      this.dispatchSms(phone, msg, {
        interactive: false,
        title: `Credit Invoice SMS (${sale.invoiceNo || ''})`,
        customerName: sale.customerName || 'Customer'
      });
    }, 250);
  },

  async notifyDirectCredit(data) {
    if (!data) return;
    const cfg = await this.getConfig();
    if (!cfg.autoCredit) return;
    if (!this.normalizePhone(data.phone)) return;

    const msg = this.buildDirectCreditSms(data, cfg);
    setTimeout(() => {
      this.dispatchSms(data.phone, msg, {
        interactive: false,
        title: 'Credit Update SMS',
        customerName: data.customerName || 'Customer'
      });
    }, 200);
  },

  async notifyCreditPayment(paymentRecord) {
    if (!paymentRecord) return;
    const cfg = await this.getConfig();
    if (!cfg.autoCredit) return;
    if (!this.normalizePhone(paymentRecord.customerPhone)) return;

    const msg = this.buildCreditPaymentSms(paymentRecord, cfg);
    setTimeout(() => {
      this.dispatchSms(paymentRecord.customerPhone, msg, {
        interactive: false,
        title: `Payment SMS (${paymentRecord.receiptNo || ''})`,
        customerName: paymentRecord.customerName || 'Customer'
      });
    }, 250);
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

    this._openModal({
      title: `Invoice SMS (${sale.invoiceNo || ''})`,
      customerName: sale.customerName || 'Walk-in Customer',
      phone,
      lang: cfg.lang,
      buildMessage: (lang) => this.buildInvoiceSms(sale, cfg, lang)
    });
  },

  async openCreditPaymentSmsModal(record) {
    if (!record) return;
    const cfg = await this.getConfig();
    this._openModal({
      title: `Credit Payment SMS (${record.receiptNo || ''})`,
      customerName: record.customerName || 'Customer',
      phone: record.customerPhone || '',
      lang: cfg.lang,
      buildMessage: (lang) => this.buildCreditPaymentSms(record, cfg, lang)
    });
  },

  async openCustomerBalanceSmsModal(customerId) {
    let cust = await db.customers.get(customerId);
    if (!cust && !isNaN(Number(customerId))) cust = await db.customers.get(Number(customerId));
    if (!cust) return;

    const cfg = await this.getConfig();
    this._openModal({
      title: 'Customer Credit Balance SMS',
      customerId: cust.id,
      customerName: cust.name || 'Customer',
      phone: cust.phone || '',
      lang: cfg.lang,
      buildMessage: (lang) => this.buildBalanceReminderSms(cust, cfg, lang)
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

  async sendFromModal() {
    const phone = document.getElementById('smsModalPhoneInput')?.value.trim() || '';
    const message = document.getElementById('smsModalMessageInput')?.value || '';
    if (!message.trim()) {
      alert('SMS message cannot be empty.');
      return;
    }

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
      customerName: this._modalState?.customerName || 'Customer'
    });
    if (ok) {
      document.getElementById('smsSendModal')?.classList.add('hidden');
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
