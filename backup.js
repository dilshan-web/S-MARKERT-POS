/**
 * Backup, Restore, Offline Security, Store Settings, Custom Logo & Safe System Reset Engine
 */

const BackupManager = {
  async init() {
    await this.loadSettingsForm();
    await this.loadStoreLogo();
    this.scheduleAutoBackup();
  },

  async loadSettingsForm() {
    if (window.SMSManager && typeof window.SMSManager.ensureTraccarMigration === 'function') {
      await window.SMSManager.ensureTraccarMigration();
    }
    const settings = await db.settings.toArray();
    const settingMap = new Map(settings.map(s => [s.key, s.value]));
    settings.forEach(s => {
      const el = document.getElementById(`setting_${s.key}`);
      if (el) {
        if (el.type === 'checkbox') {
          el.checked = s.value === true || s.value === 'true';
        } else {
          el.value = s.value;
        }
      }
    });

    const defaults = {
      sms_language: 'en',
      sms_send_mode: 'traccar',
      sms_traccar_url: (window.SMSManager && window.SMSManager.DEFAULT_TRACCAR_URL) || 'https://www.traccar.org/sms/',
      sms_traccar_token: (window.SMSManager && window.SMSManager.DEFAULT_TRACCAR_TOKEN) || 'ceXQp2sJSd6QPcwcxE8DN3:APA91bEsTq_fi-BlWAnWGcH3avtZgY7hs8YRbUkDcAr6BGdjB8mGpAY0UHOHRWn_IYtIEvHr_v8gQhqTHgZcZeKFZ0U-R8jH8iTbKTU2b4p_5n-oWPYbBP8',
      sms_dongle_type: 'auto',
      sms_dongle_ip: '192.168.0.1',
      sms_dongle_password: 'admin',
      sms_bridge_url: 'http://localhost:8787'
    };
    Object.entries(defaults).forEach(([k, val]) => {
      const el = document.getElementById(`setting_${k}`);
      if (el && !settingMap.has(k)) {
        el.value = val;
      }
    });
  },

  // Load and apply store logo from Dexie DB / LocalStorage
  async loadStoreLogo() {
    let logoData = await getSetting('store_logo', null);
    if (!logoData) {
      try {
        logoData = localStorage.getItem('pos_store_logo_backup');
      } catch (e) {}
    }

    const headerLogo = document.getElementById('headerLogoContainer');
    const loginLogo = document.getElementById('loginLogoContainer');
    const previewLogo = document.getElementById('settingsLogoPreview');
    const removeBtn = document.getElementById('removeLogoBtn');

    if (logoData && typeof logoData === 'string' && logoData.startsWith('data:image')) {
      const imgHtml = `<img src="${logoData}" class="w-full h-full object-contain rounded-xl" alt="Store Logo" />`;
      if (headerLogo) {
        headerLogo.innerHTML = imgHtml;
        headerLogo.classList.remove('bg-gradient-to-tr', 'from-sky-600', 'to-emerald-500');
        headerLogo.classList.add('bg-slate-800');
      }
      if (loginLogo) {
        loginLogo.innerHTML = `<img src="${logoData}" class="w-full h-full object-contain rounded-2xl" alt="Store Logo" />`;
        loginLogo.classList.remove('bg-gradient-to-tr', 'from-sky-600', 'to-emerald-500');
        loginLogo.classList.add('bg-slate-800');
      }
      if (previewLogo) {
        previewLogo.innerHTML = `<img src="${logoData}" class="max-h-24 max-w-full object-contain mx-auto rounded-lg shadow" />`;
      }
      if (removeBtn) removeBtn.classList.remove('hidden');
    } else {
      const defaultIcon = `<svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/></svg>`;
      if (headerLogo) {
        headerLogo.innerHTML = defaultIcon;
        headerLogo.classList.remove('bg-slate-800');
        headerLogo.classList.add('bg-gradient-to-tr', 'from-sky-600', 'to-emerald-500');
      }
      if (loginLogo) {
        loginLogo.innerHTML = `<svg class="w-9 h-9 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/></svg>`;
        loginLogo.classList.remove('bg-slate-800');
        loginLogo.classList.add('bg-gradient-to-tr', 'from-sky-600', 'to-emerald-500');
      }
      if (previewLogo) {
        previewLogo.innerHTML = `<div class="text-xs text-slate-500 py-3">No custom logo uploaded yet.</div>`;
      }
      if (removeBtn) removeBtn.classList.add('hidden');
    }
  },

  // Helper to downscale and compress any chosen logo image to optimal POS dimensions & low KB
  compressLogoImage(file, maxDimension = 280, quality = 0.85) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Selected file is not a valid image'));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDimension || h > maxDimension) {
            if (w >= h) {
              h = Math.round((h * maxDimension) / w);
              w = maxDimension;
            } else {
              w = Math.round((w * maxDimension) / h);
              h = maxDimension;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, w);
          canvas.height = Math.max(1, h);
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          const mimeType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          const dataUrl = canvas.toDataURL(mimeType, quality);
          resolve(dataUrl);
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  },

  // Upload Logo from Gallery / File System
  async handleLogoUpload(fileInput) {
    try {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;

      if (file.size > 10 * 1024 * 1024) {
        alert('කරුණාකර 10MB ට අඩු ඡායාරූපයක් තෝරන්න (Image is too large, max 10MB).');
        fileInput.value = '';
        return;
      }

      // Automatically compress and resize to optimal logo size (approx 15KB - 40KB)
      const compressedDataUrl = await this.compressLogoImage(file, 280, 0.85);

      // Save to settings
      await setSetting('store_logo', compressedDataUrl);
      // Also save to dedicated localStorage key as instant fallback
      try {
        localStorage.setItem('pos_store_logo_backup', compressedDataUrl);
      } catch (e) {}

      await this.loadStoreLogo();
      if (window.SoundManager) SoundManager.playSuccessChime();
      alert('වෙළඳසැල් ලාංඡනය (Store Logo) සාර්ථකව ඇතුළත් විය! (Logo saved successfully)');
      fileInput.value = '';
    } catch (err) {
      console.error('[BackupManager] Logo upload error:', err);
      alert('ලාංඡනය ඇතුළත් කිරීමට නොහැකි විය: ' + (err.message || 'Error uploading logo'));
    }
  },

  // Remove Logo
  async removeStoreLogo() {
    if (confirm('Remove custom store logo and revert to default icon?')) {
      await setSetting('store_logo', null);
      try {
        localStorage.removeItem('pos_store_logo_backup');
      } catch (e) {}
      await this.loadStoreLogo();
      if (window.SoundManager) SoundManager.playSuccessChime();
    }
  },

  async saveSettings(event) {
    event.preventDefault();

    const keys = [
      'store_name', 'store_name_si', 'store_branch', 'store_address', 'store_phone',
      'store_email', 'store_vat_no', 'tax_rate', 'loyalty_earn_rate',
      'loyalty_redeem_value', 'thermal_width', 'receipt_footer',
      'auto_print_receipt', 'beep_sound_enabled',
      'sms_business_name', 'sms_language',
      'sms_send_mode', 'sms_traccar_url', 'sms_traccar_token',
      'sms_dongle_type', 'sms_dongle_ip',
      'sms_dongle_password', 'sms_dongle_com_port', 'sms_bridge_url'
    ];

    for (const key of keys) {
      const el = document.getElementById(`setting_${key}`);
      if (el) {
        const val = el.type === 'checkbox' ? el.checked : el.value;
        await setSetting(key, val);
      }
    }

    const beepVal = document.getElementById('setting_beep_sound_enabled')?.checked;
    SoundManager.enabled = beepVal !== false;

    SoundManager.playSuccessChime();
    alert('Settings saved successfully!');
  },

  // Generate complete dataset object for all tables
  async generateFullBackupData() {
    return {
      appName: 'LankaPOS Supermarket System',
      version: '1.3.0',
      exportedAt: new Date().toISOString(),
      users: await db.users.toArray(),
      categories: await db.categories.toArray(),
      products: await db.products.toArray(),
      customers: await db.customers.toArray(),
      creditPayments: db.creditPayments ? await db.creditPayments.toArray() : [],
      suppliers: await db.suppliers.toArray(),
      sales: await db.sales.toArray(),
      saleItems: await db.saleItems.toArray(),
      returns: await db.returns.toArray(),
      vouchers: await db.vouchers.toArray(),
      holdBills: await db.holdBills.toArray(),
      purchases: await db.purchases.toArray(),
      stockAdjustments: await db.stockAdjustments.toArray(),
      expenses: await db.expenses.toArray(),
      shifts: await db.shifts.toArray(),
      settings: await db.settings.toArray()
    };
  },

  // Export full IndexedDB dataset as JSON file
  async exportFullDatabaseJSON() {
    try {
      const backupData = await this.generateFullBackupData();
      const jsonStr = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const link = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      link.href = URL.createObjectURL(blob);
      link.download = `LankaPOS_Backup_${dateStr}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      SoundManager.playSuccessChime();
      alert('Full Database Backup exported successfully!');
    } catch (e) {
      console.error('Backup export failed:', e);
      alert('Backup failed: ' + e.message);
    }
  },

  // Restore Database from JSON file
  async restoreDatabaseFromJSON(fileInput) {
    const file = fileInput.files[0];
    if (!file) return;

    if (!confirm('WARNING: Restoring will overwrite current database records with the backup file. Proceed?')) {
      fileInput.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target.result);
        if (!data.products || !data.users) {
          throw new Error('Invalid backup file structure.');
        }

        const tablesToLock = [
          db.users, db.categories, db.products, db.customers,
          db.suppliers, db.sales, db.saleItems, db.returns, db.vouchers, db.holdBills,
          db.purchases, db.stockAdjustments, db.expenses,
          db.shifts, db.settings
        ];
        if (db.creditPayments) tablesToLock.push(db.creditPayments);

        await db.transaction('rw', tablesToLock, async () => {
          await db.users.clear();
          await db.categories.clear();
          await db.products.clear();
          await db.customers.clear();
          if (db.creditPayments) await db.creditPayments.clear();
          await db.suppliers.clear();
          await db.sales.clear();
          await db.saleItems.clear();
          await db.returns.clear();
          await db.vouchers.clear();
          await db.holdBills.clear();
          await db.purchases.clear();
          await db.stockAdjustments.clear();
          await db.expenses.clear();
          await db.shifts.clear();
          await db.settings.clear();

          if (data.users?.length) await db.users.bulkAdd(data.users);
          if (data.categories?.length) await db.categories.bulkAdd(data.categories);
          if (data.products?.length) await db.products.bulkAdd(data.products);
          if (data.customers?.length) await db.customers.bulkAdd(data.customers);
          if (data.creditPayments?.length && db.creditPayments) await db.creditPayments.bulkAdd(data.creditPayments);
          if (data.suppliers?.length) await db.suppliers.bulkAdd(data.suppliers);
          if (data.sales?.length) await db.sales.bulkAdd(data.sales);
          if (data.saleItems?.length) await db.saleItems.bulkAdd(data.saleItems);
          if (data.returns?.length) await db.returns.bulkAdd(data.returns);
          if (data.vouchers?.length) await db.vouchers.bulkAdd(data.vouchers);
          if (data.holdBills?.length) await db.holdBills.bulkAdd(data.holdBills);
          if (data.purchases?.length) await db.purchases.bulkAdd(data.purchases);
          if (data.stockAdjustments?.length) await db.stockAdjustments.bulkAdd(data.stockAdjustments);
          if (data.expenses?.length) await db.expenses.bulkAdd(data.expenses);
          if (data.shifts?.length) await db.shifts.bulkAdd(data.shifts);
          if (data.settings?.length) await db.settings.bulkAdd(data.settings);
        });

        SoundManager.playSuccessChime();
        alert('Database restored successfully! Reloading system...');
        window.location.reload();
      } catch (err) {
        SoundManager.playErrorBuzzer();
        alert('Failed to restore backup file: ' + err.message);
      }
    };
    reader.readAsText(file);
  },

  // Open Safe Reset System Modal
  openResetSystemModal() {
    AuthManager.requireAdminAuth({
      actionName: 'System Reset / Data Wipe',
      actionDesc: 'Wipe sales, inventory, or full system database',
      requiredPerm: 'settings',
      onAuthorized: () => {
        const modal = document.getElementById('resetSystemModal');
        if (modal) {
          modal.classList.remove('hidden');
        } else {
          this.resetDatabase();
        }
      }
    });
  },

  // Confirm and Execute Safe Reset with Automatic Download Backup
  async confirmAndExecuteReset() {
    const selectedOption = document.querySelector('input[name="resetOptionChoice"]:checked')?.value || 'full_clean';
    const shouldAutoBackup = document.getElementById('resetAutoBackupCheck')?.checked !== false;

    const confirmMessages = {
      full_clean: '⚠️ අවවාදයයි!\n\nමුළු පද්ධතියේම සියලුම දත්ත (Products, Sales, Expenses, Cash-Flow, Customers, Farmers, Suppliers, Credits) සම්පූර්ණයෙන්ම මකා 0 සිට අලුතින්ම Reset කරන්නද?',
      full: 'ඔබට සම්පූර්ණ පද්ධතියම මුල් ආදර්ශ භාණ්ඩ (Demo Catalogue) සමඟ Reset කර Restart කිරීමට අවශ්‍ය බව තහවුරු කරන්නද?',
      transactions_only: 'ඔබට Sales, Invoices, Expenses, Shifts සහ Reports පමණක් Reset කිරීමට (Products & Customers ඉතිරිව) අවශ්‍ය බව තහවුරු කරන්නද?',
      selective: 'ඔබ තෝරාගත් දත්ත Delete කිරීමට අවශ්‍ය බව තහවුරු කරන්නද?'
    };

    if (!confirm(confirmMessages[selectedOption] || confirmMessages.full_clean)) {
      return;
    }

    const timeStampStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

    try {
      // 1. Optional Automatic Backup Step (Creates file & triggers immediate download)
      if (shouldAutoBackup) {
        const backupData = await this.generateFullBackupData();
        const jsonStr = JSON.stringify(backupData, null, 2);

        try {
          localStorage.setItem('lankapos_emergency_backup_before_reset', jsonStr);
        } catch (e) {
          console.warn('localStorage quota exceeded for emergency backup string');
        }

        const blob = new Blob([jsonStr], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `LankaPOS_AutoBackup_Before_Reset_${timeStampStr}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      // 2. Perform Clean Reset based on selected mode
      if (selectedOption === 'full_clean' || selectedOption === 'full') {
        const isCleanZero = selectedOption === 'full_clean';

        const allTables = [
          db.users, db.categories, db.products, db.customers,
          db.suppliers, db.farmers, db.farmerIntakes, db.farmerPayments,
          db.sales, db.saleItems, db.returns, db.vouchers, db.holdBills,
          db.purchases, db.stockAdjustments, db.expenses,
          db.shifts, db.settings
        ];
        if (db.creditPayments) allTables.push(db.creditPayments);
        if (db.manualCredits) allTables.push(db.manualCredits);
        if (db.farmerReturns) allTables.push(db.farmerReturns);

        for (const tbl of allTables) {
          if (tbl && typeof tbl.clear === 'function') {
            await tbl.clear();
          }
        }

        // Clear app caches & state in localStorage
        const keysToClear = [
          'pos_offline_queue_v1',
          'pos_custom_expense_categories',
          'pos_store_logo_backup',
          'lankapos_show_mrp',
          'lankapos_last_sync',
          'pos_saved_passwords'
        ];
        keysToClear.forEach(k => {
          try { localStorage.removeItem(k); } catch (e) {}
        });

        try {
          if (isCleanZero) {
            localStorage.setItem('lankapos_skip_demo_seed', 'true');
          } else {
            localStorage.removeItem('lankapos_skip_demo_seed');
          }
        } catch (e) {}

        // Re-seed users, settings, categories (and demo items only if Factory Demo Reset)
        await seedDatabaseIfEmpty();

      } else if (selectedOption === 'selective') {
        // ═══════════════════════════════════════════════════════════════
        // SELECTIVE DATA RESET: User-chosen specific data categories
        // ═══════════════════════════════════════════════════════════════
        const clearProducts    = document.getElementById('selectiveClearProducts')?.checked;
        const clearCustomers   = document.getElementById('selectiveClearCustomers')?.checked;
        const clearCredit      = document.getElementById('selectiveClearCredit')?.checked;
        const clearFarmers     = document.getElementById('selectiveClearFarmers')?.checked;
        const clearSales       = document.getElementById('selectiveClearSales')?.checked;
        const clearExpenses    = document.getElementById('selectiveClearExpenses')?.checked;

        const tables = [];
        if (clearProducts)  tables.push(db.products);
        if (clearCustomers) tables.push(db.customers);
        if (clearCredit && db.creditPayments)  tables.push(db.creditPayments);
        if (clearCredit && db.manualCredits)   tables.push(db.manualCredits);
        if (clearFarmers && db.farmers)        tables.push(db.farmers);
        if (clearFarmers && db.farmerIntakes)  tables.push(db.farmerIntakes);
        if (clearFarmers && db.farmerPayments) tables.push(db.farmerPayments);
        if (clearFarmers && db.farmerReturns)  tables.push(db.farmerReturns);
        if (clearSales) {
          tables.push(db.sales, db.saleItems, db.returns, db.vouchers, db.holdBills, db.stockAdjustments);
        }
        if (clearExpenses) tables.push(db.expenses, db.shifts);

        if (tables.length === 0) {
          alert('කිසිදු දත්ත ප්‍රවර්ගයක් තෝරා නොමැත! (No data category selected)');
          return;
        }

        await db.transaction('rw', tables, async () => {
          if (clearProducts) await db.products.clear();
          if (clearCustomers) await db.customers.clear();
          if (clearCredit) {
            if (db.creditPayments) await db.creditPayments.clear();
            if (db.manualCredits) await db.manualCredits.clear();
            // Reset credit balances on existing customers (if not clearing customers)
            if (!clearCustomers) {
              const custs = await db.customers.toArray();
              for (const c of custs) {
                await db.customers.update(c.id, { creditBalance: 0, points: 0, totalSpent: 0 });
              }
            }
          }
          if (clearFarmers) {
            if (db.farmers) await db.farmers.clear();
            if (db.farmerIntakes) await db.farmerIntakes.clear();
            if (db.farmerPayments) await db.farmerPayments.clear();
            if (db.farmerReturns) await db.farmerReturns.clear();
          }
          if (clearSales) {
            await db.sales.clear();
            await db.saleItems.clear();
            await db.returns.clear();
            await db.vouchers.clear();
            await db.holdBills.clear();
            await db.stockAdjustments.clear();
          }
          if (clearExpenses) {
            await db.expenses.clear();
            await db.shifts.clear();
          }
        });

        if (clearProducts || clearCustomers || clearFarmers || clearSales || clearExpenses) {
          try { localStorage.setItem('lankapos_skip_demo_seed', 'true'); } catch (e) {}
        }

      } else {
        // Transactions Only Reset: Clears sales, saleItems, returns, expenses, shifts, holdBills, adjustments, creditPayments
        try { localStorage.setItem('lankapos_skip_demo_seed', 'true'); } catch (e) {}
        const txnTables = [
          db.sales, db.saleItems, db.returns, db.vouchers, db.holdBills,
          db.purchases, db.stockAdjustments, db.expenses, db.shifts
        ];
        if (db.creditPayments) txnTables.push(db.creditPayments);
        if (db.manualCredits) txnTables.push(db.manualCredits);

        await db.transaction('rw', txnTables.filter(t => t), async () => {
          await db.sales.clear();
          await db.saleItems.clear();
          await db.returns.clear();
          await db.vouchers.clear();
          await db.holdBills.clear();
          if (db.creditPayments) await db.creditPayments.clear();
          if (db.manualCredits) await db.manualCredits.clear();
          await db.purchases.clear();
          await db.stockAdjustments.clear();
          await db.expenses.clear();
          await db.shifts.clear();

          // Reset customer credit/points to zero
          const customers = await db.customers.toArray();
          for (const c of customers) {
            await db.customers.update(c.id, { creditBalance: 0, points: 0, totalSpent: 0 });
          }
        });
      }

      SoundManager.playSuccessChime();
      const backupMsg = shouldAutoBackup
        ? `\n\nපැරණි දත්ත Backup ගොනුව (LankaPOS_AutoBackup_Before_Reset_${timeStampStr}.json) Download විය.`
        : '';
      alert(`✅ පද්ධතිය සාර්ථකව Reset කරන ලදී!${backupMsg}\n\nපද්ධතිය දැන් නැවත Reload වේ...`);

      window.location.reload();
    } catch (err) {
      SoundManager.playErrorBuzzer();
      console.error('Reset error:', err);
      alert('Reset failed: ' + err.message);
    }
  },

  // Direct reset fallback
  async resetDatabase() {
    this.openResetSystemModal();
  },

  scheduleAutoBackup() {
    setInterval(async () => {
      try {
        const salesCount = await db.sales.count();
        localStorage.setItem('lankapos_last_sync', JSON.stringify({
          time: new Date().toISOString(),
          salesCount
        }));
      } catch (e) {}
    }, 1000 * 60 * 15);
  }
};

window.BackupManager = BackupManager;
