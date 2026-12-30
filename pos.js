/**
 * POS Billing Terminal Logic & Checkout Engine
 * Includes Wholesale (තොග) vs Retail (සිල්ලර) Pricing & Item Price Editing
 */

const POSManager = {
  cart: [],
  pricingMode: 'retail', // 'retail' (සිල්ලර) or 'wholesale' (තොග)
  selectedCustomer: null,
  billDiscountType: 'percent', // 'fixed' (LKR) or 'percent' (%)
  billDiscountValue: 0,
  activeDiscountTarget: 'bill', // 'bill' or number (item index)
  activeDiscountMode: 'percent', // 'percent' or 'fixed'
  activeDiscountValue: 0,
  taxRate: 0,
  currentCategory: 'all',
  searchQuery: '',
  highlightedGridIndex: -1,
  lastFilteredProducts: [],
  lastCompletedSale: null,
  mobileActiveSegment: 'products', // 'products' or 'cart'
  quickWeightState: null,

  isMobileMode() {
    return window.innerWidth < 768 || document.body.classList.contains('force-mobile-mode');
  },

  isWeightedUnit(unit) {
    const u = String(unit || '').trim().toLowerCase();
    return u === 'kg' || u === 'g' || u === 'l' || u === 'ml';
  },

  roundQty(val) {
    return Math.round((Number(val) || 0) * 1000) / 1000;
  },

  formatWeightShort(qty, unit) {
    const q = this.roundQty(qty);
    const u = String(unit || 'pcs').trim();
    const ul = u.toLowerCase();
    if (ul === 'kg') {
      if (q > 0 && q < 1) {
        return `${Math.round(q * 1000)}g`;
      }
      return `${q} kg`;
    }
    if (ul === 'g') {
      if (q >= 1000) {
        return `${this.roundQty(q / 1000)} kg`;
      }
      return `${q}g`;
    }
    if (ul === 'l') {
      if (q > 0 && q < 1) {
        return `${Math.round(q * 1000)}ml`;
      }
      return `${q} L`;
    }
    if (ul === 'ml') {
      if (q >= 1000) {
        return `${this.roundQty(q / 1000)} L`;
      }
      return `${q}ml`;
    }
    return `${q} ${u}`;
  },

  async init() {
    this.taxRate = Number(await getSetting('tax_rate', 0)) || 0;
    if (typeof window.syncMrpSettingFromDb === 'function') {
      await syncMrpSettingFromDb();
    }
    this.renderCart();
    this.updatePricingModeUI();
    this.handleWindowResize();
    window.addEventListener('resize', () => this.handleWindowResize());
    await this.renderCategoryFilter();
    await this.renderProductGrid();
    await this.updateHoldBillsBadge();
    if (window.ScaleManager) {
      ScaleManager.renderHeaderWidget();
    }
    this.focusSearchInput();
  },

  handleWindowResize() {
    const cartPane = document.getElementById('posLeftCartPane');
    const prodPane = document.getElementById('posRightProductsPane');
    const floatingBar = document.getElementById('posMobileFloatingCheckout');
    const segmentToggle = document.getElementById('posMobileSegmentToggle');
    const isMobile = window.innerWidth < 768 || document.body.classList.contains('force-mobile-mode');

    if (!isMobile) {
      // Full PC / Laptop Desktop Supermarket POS Mode (Dual Pane side-by-side)
      if (cartPane) cartPane.classList.remove('hidden');
      if (prodPane) prodPane.classList.remove('hidden');
      if (floatingBar) floatingBar.classList.add('hidden');
      if (segmentToggle) segmentToggle.classList.add('hidden');
    } else {
      // Mobile Phone Mode
      if (segmentToggle) segmentToggle.classList.remove('hidden');
      this.setMobilePosSegment(this.mobileActiveSegment);
    }
  },

  setMobilePosSegment(seg) {
    this.mobileActiveSegment = seg;
    const cartPane = document.getElementById('posLeftCartPane');
    const prodPane = document.getElementById('posRightProductsPane');
    const tabBtnCart = document.getElementById('posMobileTabCart');
    const tabBtnProd = document.getElementById('posMobileTabProd');

    document.body.classList.remove('mobile-pos-cart-active', 'mobile-pos-products-active');
    document.body.classList.add(seg === 'cart' ? 'mobile-pos-cart-active' : 'mobile-pos-products-active');

    const isMobile = window.innerWidth < 768 || document.body.classList.contains('force-mobile-mode');
    if (isMobile) {
      // Mobile Phone Only
      if (seg === 'cart') {
        if (cartPane) cartPane.classList.remove('hidden');
        if (prodPane) prodPane.classList.add('hidden');
        if (tabBtnCart) {
          tabBtnCart.className = 'flex-1 py-1.5 px-3 bg-sky-600 text-white rounded-xl text-xs font-bold transition shadow flex items-center justify-center gap-1.5';
        }
        if (tabBtnProd) {
          tabBtnProd.className = 'flex-1 py-1.5 px-3 bg-slate-800 text-slate-400 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5';
        }
      } else {
        if (cartPane) cartPane.classList.add('hidden');
        if (prodPane) prodPane.classList.remove('hidden');
        if (tabBtnCart) {
          tabBtnCart.className = 'flex-1 py-1.5 px-3 bg-slate-800 text-slate-400 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5';
        }
        if (tabBtnProd) {
          tabBtnProd.className = 'flex-1 py-1.5 px-3 bg-sky-600 text-white rounded-xl text-xs font-bold transition shadow flex items-center justify-center gap-1.5';
        }
      }
    } else {
      // PC Desktop / Laptop: BOTH Panes Always Visible
      if (cartPane) cartPane.classList.remove('hidden');
      if (prodPane) prodPane.classList.remove('hidden');
    }

    this.updateMobileFloatingBar();
  },

  updateMobileFloatingBar() {
    const floatingBar = document.getElementById('posMobileFloatingCheckout');
    const floatingItemCount = document.getElementById('posMobileFloatingItemCount');
    const floatingTotal = document.getElementById('posMobileFloatingTotal');
    const mobileCartBadge = document.getElementById('posMobileCartBadge');
    const totals = this.calculateTotals();

    if (mobileCartBadge) {
      mobileCartBadge.textContent = totals.itemCount > 0 ? totals.itemCount : '0';
      if (totals.itemCount > 0) mobileCartBadge.classList.remove('hidden');
      else mobileCartBadge.classList.add('hidden');
    }

    if (floatingBar) {
      // Only show floating checkout on Mobile Phones (< 768px) or explicit Mobile Mode
      const isMobile = window.innerWidth < 768 || document.body.classList.contains('force-mobile-mode');
      if (totals.itemCount > 0 && this.mobileActiveSegment === 'products' && isMobile) {
        if (floatingItemCount) floatingItemCount.textContent = `${totals.itemCount} ${totals.itemCount === 1 ? 'item' : 'items'}`;
        if (floatingTotal) floatingTotal.textContent = formatLKR(totals.grandTotal);
        floatingBar.classList.remove('hidden');
      } else {
        floatingBar.classList.add('hidden');
      }
    }
  },

  // Focus and select cursor inside product search / barcode box
  focusSearchInput() {
    setTimeout(() => {
      // On mobile while viewing the Cart tab, do not steal focus to the hidden search box
      if (this.isMobileMode() && this.mobileActiveSegment === 'cart') return;

      const posTab = document.getElementById('tabView_pos');
      if (posTab && !posTab.classList.contains('hidden')) {
        const anyModalOpen = Array.from(document.querySelectorAll('.app-modal')).some(m => !m.classList.contains('hidden'));
        if (!anyModalOpen) {
          const input = document.getElementById('posSearchInput');
          if (input) {
            input.focus();
            input.select();
          }
        }
      }
    }, 40);
  },

  getGridColumns() {
    const grid = document.getElementById('posProductGrid');
    if (!grid) return 2;
    try {
      const computed = window.getComputedStyle(grid);
      if (computed && computed.gridTemplateColumns) {
        const parts = computed.gridTemplateColumns.trim().split(/\s+/);
        if (parts.length > 0) return parts.length;
      }
    } catch (_) {}
    const width = window.innerWidth;
    if (width >= 1280) return 4;
    if (width >= 640) return 3;
    return 2;
  },

  navigateGridHighlight(key) {
    if (!this.lastFilteredProducts || this.lastFilteredProducts.length === 0) return;
    const total = this.lastFilteredProducts.length;
    const cols = this.getGridColumns();

    if (this.highlightedGridIndex < 0) {
      this.highlightedGridIndex = 0;
    } else {
      if (key === 'ArrowRight') {
        this.highlightedGridIndex = (this.highlightedGridIndex + 1) % total;
      } else if (key === 'ArrowLeft') {
        this.highlightedGridIndex = (this.highlightedGridIndex - 1 + total) % total;
      } else if (key === 'ArrowDown') {
        if (this.highlightedGridIndex + cols < total) {
          this.highlightedGridIndex += cols;
        } else if (this.highlightedGridIndex < total - 1) {
          this.highlightedGridIndex = this.highlightedGridIndex + 1;
        } else {
          this.highlightedGridIndex = 0; // wrap to first item
        }
      } else if (key === 'ArrowUp') {
        if (this.highlightedGridIndex - cols >= 0) {
          this.highlightedGridIndex -= cols;
        } else if (this.highlightedGridIndex > 0) {
          this.highlightedGridIndex = this.highlightedGridIndex - 1;
        } else {
          this.highlightedGridIndex = total - 1; // wrap to last item
        }
      }
    }

    this.updateGridHighlightVisual();
  },

  updateGridHighlightVisual() {
    const grid = document.getElementById('posProductGrid');
    if (!grid) return;

    grid.querySelectorAll('.pos-product-card').forEach((card, idx) => {
      const isHighlighted = idx === this.highlightedGridIndex;
      card.classList.toggle('ring-2', isHighlighted);
      card.classList.toggle('sm:ring-4', isHighlighted);
      card.classList.toggle('ring-sky-400', isHighlighted);
      card.classList.toggle('border-sky-400', isHighlighted);
      card.classList.toggle('bg-sky-950/90', isHighlighted);
      card.classList.toggle('scale-[1.02]', isHighlighted);
      card.classList.toggle('shadow-lg', isHighlighted);
      card.classList.toggle('shadow-sky-500/25', isHighlighted);

      const pill = card.querySelector('.pos-enter-pill');
      if (pill) {
        if (isHighlighted) pill.classList.remove('hidden');
        else pill.classList.add('hidden');
      }
    });

    const activeCard = document.getElementById(`pos-grid-item-${this.highlightedGridIndex}`);
    if (activeCard && typeof activeCard.scrollIntoView === 'function') {
      activeCard.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  },

  // Handle Arrow navigation & Enter key on search box: fast product select, invoice lookup, barcode scan
  async handleSearchKeydown(e) {
    // Arrow Key Navigation in Product Grid (Up, Down, Left, Right)
    if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      if (this.lastFilteredProducts && this.lastFilteredProducts.length > 0) {
        e.preventDefault();
        this.navigateGridHighlight(e.key);
        return;
      }
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const input = document.getElementById('posSearchInput');
      const query = (input ? input.value : this.searchQuery || '').trim();

      // If user has highlighted an item in the grid (via arrows or top match)
      if (this.highlightedGridIndex >= 0 && this.lastFilteredProducts && this.lastFilteredProducts[this.highlightedGridIndex]) {
        const selectedProd = this.lastFilteredProducts[this.highlightedGridIndex];
        const openedModal = await this.addProduct(selectedProd, 1, { fromSearch: true });
        if (!openedModal) this.clearSearchInputAndRefocus();
        return;
      }

      // Empty search + Enter → go to price field of last added item
      if (!query) {
        if (this.cart.length > 0) {
          this.editItemPrice(0);
        }
        return;
      }

      const upperQ = query.toUpperCase();

      // 0. Check if Invoice Number entered / scanned (e.g. INV-20260926-00001)
      if (upperQ.startsWith('INV-') || upperQ.startsWith('RET-')) {
        const saleMatch = await db.sales.where('invoiceNo').equalsIgnoreCase(upperQ).first();
        if (saleMatch) {
          this.clearSearchInputAndRefocus();
          await this.openSalesHistoryModal();
          await this.showSaleDetailsForReturn(saleMatch.id);
          SoundManager.playSuccessChime();
          return;
        }
      }

      // 1. Use already-filtered products visible in grid (fastest - no extra DB call)
      if (this.lastFilteredProducts && this.lastFilteredProducts.length > 0) {
        const q = query.toLowerCase();
        // Exact SKU/barcode match in filtered list first
        const exactInGrid = this.lastFilteredProducts.find(p =>
          (p.sku && p.sku.toLowerCase() === q) ||
          (p.barcodes && p.barcodes.some(b => b.toLowerCase() === q))
        );
        if (exactInGrid) {
          const openedModal = await this.addProduct(exactInGrid, 1, { fromSearch: true });
          if (!openedModal) this.clearSearchInputAndRefocus();
          return;
        }
        // First matched product in filtered list
        const openedModal = await this.addProduct(this.lastFilteredProducts[0], 1, { fromSearch: true });
        if (!openedModal) this.clearSearchInputAndRefocus();
        return;
      }

      // 2. Fallback: Exact Barcode or SKU match from DB
      const exactMatch = await db.products
        .where('barcodes')
        .equals(query)
        .or('sku')
        .equals(query)
        .first();

      if (exactMatch) {
        const openedModal = await this.addProduct(exactMatch, 1, { fromSearch: true });
        if (!openedModal) this.clearSearchInputAndRefocus();
        return;
      }

      // 3. Fallback: Partial Search from DB
      const q2 = query.toLowerCase();
      const allProducts = await db.products.toArray();
      const match = allProducts.find(p =>
        (p.name && p.name.toLowerCase().includes(q2)) ||
        (p.nameSi && p.nameSi.toLowerCase().includes(q2)) ||
        (p.sku && p.sku.toLowerCase().includes(q2)) ||
        (p.barcodes && p.barcodes.some(b => b.toLowerCase().includes(q2)))
      );

      if (match) {
        const openedModal = await this.addProduct(match, 1, { fromSearch: true });
        if (!openedModal) this.clearSearchInputAndRefocus();
      } else {
        SoundManager.playErrorBuzzer();
        alert(`භාණ්ඩය හමු නොවීය (Product "${query}" not found)`);
        this.focusSearchInput();
      }
    }
  },

  clearSearchInputAndRefocus() {
    this.searchQuery = '';
    this.highlightedGridIndex = -1;
    const input = document.getElementById('posSearchInput');
    if (input) input.value = '';
    this.renderProductGrid();
    this.focusSearchInput();
  },

  // Toggle Global Pricing Mode (Retail vs Wholesale)
  setPricingMode(mode) {
    this.pricingMode = mode;
    this.updatePricingModeUI();

    if (this.cart.length > 0) {
      this.cart.forEach(async (item) => {
        const prod = await db.products.get(item.productId);
        if (prod) {
          if (mode === 'wholesale') {
            item.price = prod.wholesalePrice || prod.sellingPrice;
            item.isWholesale = true;
          } else {
            item.price = prod.sellingPrice;
            item.isWholesale = false;
          }
          this.recalculateItemTotal(item);
        }
      });
      setTimeout(() => this.renderCart(), 50);
    }
  },

  updatePricingModeUI() {
    const btnRetail = document.getElementById('posModeRetailBtn');
    const btnWholesale = document.getElementById('posModeWholesaleBtn');

    if (btnRetail && btnWholesale) {
      btnRetail.textContent = I18n.t('retail');
      btnWholesale.textContent = I18n.t('wholesale');
      if (this.pricingMode === 'retail') {
        btnRetail.className = 'flex-1 py-1.5 px-3 bg-sky-600 text-white rounded-lg text-xs font-bold transition shadow';
        btnWholesale.className = 'flex-1 py-1.5 px-3 bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg text-xs font-bold transition';
      } else {
        btnRetail.className = 'flex-1 py-1.5 px-3 bg-slate-800 text-slate-400 hover:text-slate-200 rounded-lg text-xs font-bold transition';
        btnWholesale.className = 'flex-1 py-1.5 px-3 bg-amber-600 text-white rounded-lg text-xs font-bold transition shadow';
      }
    }
  },

  // Add product to cart (by product object or barcode lookup)
  async addProduct(product, qtyToAdd = 1, options = {}) {
    if (!product) return false;

    // Automatic weight reading from Budry Electronic Scale (MFD-51)
    let fromScale = false;
    if (qtyToAdd === 1 && window.ScaleManager && ScaleManager.isConnected) {
      const scaleWeight = ScaleManager.getWeightForProduct(product);
      if (scaleWeight && scaleWeight > 0) {
        qtyToAdd = scaleWeight;
        fromScale = true;
      }
    }

    if (product.currentStock <= 0 && !options.skipStockConfirm) {
      if (!confirm(`Warning: "${product.name}" is currently OUT OF STOCK (${product.currentStock} ${product.unit}). Add anyway?`)) {
        this.focusSearchInput();
        return false;
      }
    }

    // Mobile Quick Weight Popup: for weighted items (kg/g/L/ml) on phone, pop up fast g/kg entry right away!
    // Desktop/Laptop stays 100% unchanged.
    if (
      this.isMobileMode() &&
      !options.bypassQuickWeight &&
      !fromScale &&
      qtyToAdd === 1 &&
      this.isWeightedUnit(product.unit)
    ) {
      this.openQuickWeightModal(product, {
        fromSearch: Boolean(options.fromSearch || (this.searchQuery && this.searchQuery.trim().length > 0))
      });
      return true;
    }

    const isWholesaleMode = this.pricingMode === 'wholesale';
    const unitPrice = isWholesaleMode ? (product.wholesalePrice || product.sellingPrice) : product.sellingPrice;
    const markedPriceVal = (product.markedPrice !== undefined && product.markedPrice !== null && !isNaN(Number(product.markedPrice))) ? Number(product.markedPrice) : 0;

    const existingIndex = this.cart.findIndex(item => item.productId === product.id);

    if (existingIndex > -1) {
      if (options.replaceQty) {
        this.cart[existingIndex].qty = this.roundQty(qtyToAdd);
      } else {
        this.cart[existingIndex].qty = this.roundQty(this.cart[existingIndex].qty + qtyToAdd);
      }
      this.recalculateItemTotal(this.cart[existingIndex]);
    } else {
      const newItem = {
        productId: product.id,
        name: product.name,
        nameSi: product.nameSi || product.name,
        sku: product.sku,
        unit: product.unit || 'pcs',
        costPrice: Number(product.costPrice) || 0,
        markedPrice: markedPriceVal,
        retailPrice: Number(product.sellingPrice) || 0,
        wholesalePrice: Number(product.wholesalePrice) || Number(product.sellingPrice) || 0,
        price: unitPrice,
        isWholesale: isWholesaleMode,
        qty: this.roundQty(qtyToAdd),
        discount: 0,
        discountType: 'percent',
        itemDiscountAmount: 0,
        total: unitPrice * qtyToAdd
      };
      this.recalculateItemTotal(newItem);
      this.cart.unshift(newItem);
    }

    SoundManager.playScanBeep();
    this.renderCart();
    if (!options.skipRefocus) {
      this.focusSearchInput();
    }
    return false;
  },

  // =========================================================================
  // MOBILE QUICK WEIGHT / QTY POPUP ENGINE (Fast Vegetable Weighing on Phone)
  // =========================================================================
  openQuickWeightModal(product, options = {}) {
    if (!product) return;
    const modal = document.getElementById('quickWeightModal');
    if (!modal) {
      this.addProduct(product, 1, { bypassQuickWeight: true, skipStockConfirm: true });
      return;
    }

    const baseUnitRaw = String(product.unit || 'pcs').trim();
    const baseUnitLower = baseUnitRaw.toLowerCase();
    const isWholesaleMode = this.pricingMode === 'wholesale';
    const unitPrice = Number(isWholesaleMode ? (product.wholesalePrice || product.sellingPrice) : product.sellingPrice) || 0;
    const existingIndex = this.cart.findIndex(item => item.productId === product.id);
    const existingItem = existingIndex > -1 ? this.cart[existingIndex] : null;

    // Default input unit: 'g' for kg/g items, 'ml' for L/ml items, otherwise base unit
    let defaultInputUnit = baseUnitRaw;
    if (baseUnitLower === 'kg' || baseUnitLower === 'g') {
      defaultInputUnit = 'g';
    } else if (baseUnitLower === 'l' || baseUnitLower === 'ml') {
      defaultInputUnit = 'ml';
    }

    this.quickWeightState = {
      product,
      baseUnit: baseUnitRaw,
      baseUnitLower,
      inputUnit: defaultInputUnit,
      unitPrice,
      cartIndex: existingIndex,
      fromSearch: Boolean(options.fromSearch),
      fromCart: Boolean(options.fromCart)
    };

    // Populate Header
    const nameEl = document.getElementById('quickWeightProductName');
    const nameSiEl = document.getElementById('quickWeightProductNameSi');
    const priceEl = document.getElementById('quickWeightUnitPrice');
    if (nameEl) nameEl.textContent = product.name || 'Item';
    if (nameSiEl) {
      const si = product.nameSi && product.nameSi !== product.name ? product.nameSi : '';
      nameSiEl.textContent = si;
      nameSiEl.classList.toggle('hidden', !si);
    }
    if (priceEl) priceEl.textContent = `${formatLKR(unitPrice)} / ${baseUnitRaw}`;

    // Existing Cart Banner & Action Buttons
    const existingBanner = document.getElementById('quickWeightExistingBanner');
    const existingQtyEl = document.getElementById('quickWeightExistingQty');
    const addMoreBtn = document.getElementById('quickWeightAddMoreBtn');
    const confirmLabel = document.getElementById('quickWeightConfirmLabel');
    const presetHint = document.getElementById('quickWeightPresetHint');

    if (existingItem) {
      if (existingBanner) existingBanner.classList.remove('hidden');
      if (existingQtyEl) existingQtyEl.textContent = this.formatWeightShort(existingItem.qty, existingItem.unit);
      if (addMoreBtn) addMoreBtn.classList.remove('hidden');
      if (confirmLabel) confirmLabel.textContent = 'යාවත්කාලීන (Update)';
      if (presetHint) presetHint.textContent = '⚡ එක ටැප් එකෙන් වෙනස් කරන්න (Set Weight):';
    } else {
      if (existingBanner) existingBanner.classList.add('hidden');
      if (addMoreBtn) addMoreBtn.classList.add('hidden');
      if (confirmLabel) confirmLabel.textContent = 'එකතු කරන්න (Add)';
      if (presetHint) presetHint.textContent = '⚡ එක ටැප් එකෙන් එකතු කරන්න (1-Tap Add):';
    }

    // Configure Unit Toggle Buttons
    const toggleWrap = document.getElementById('quickWeightUnitToggle');
    const btnA = document.getElementById('qwUnitBtnA');
    const btnB = document.getElementById('qwUnitBtnB');
    if (baseUnitLower === 'kg' || baseUnitLower === 'g') {
      if (toggleWrap) toggleWrap.classList.remove('hidden');
      if (btnA) {
        btnA.textContent = 'g';
        btnA.onclick = () => this.setQuickWeightInputUnit('g');
      }
      if (btnB) {
        btnB.textContent = 'kg';
        btnB.onclick = () => this.setQuickWeightInputUnit('kg');
      }
    } else if (baseUnitLower === 'l' || baseUnitLower === 'ml') {
      if (toggleWrap) toggleWrap.classList.remove('hidden');
      if (btnA) {
        btnA.textContent = 'ml';
        btnA.onclick = () => this.setQuickWeightInputUnit('ml');
      }
      if (btnB) {
        btnB.textContent = 'L';
        btnB.onclick = () => this.setQuickWeightInputUnit('L');
      }
    } else {
      if (toggleWrap) toggleWrap.classList.add('hidden');
    }

    // Clear input for instant typing (or pre-fill when editing non-weighted pcs from cart)
    const input = document.getElementById('quickWeightInput');
    if (input) {
      input.value = (options.fromCart && existingItem)
        ? this.convertBaseQtyToInputUnit(existingItem.qty, baseUnitLower, defaultInputUnit)
        : '';
    }

    this.setQuickWeightInputUnit(defaultInputUnit, true);
    this.renderQuickWeightPresets();

    modal.classList.remove('hidden');

    setTimeout(() => {
      if (input) {
        input.focus();
        if (input.value) input.select();
      }
    }, 60);
  },

  async openQuickWeightModalForProductId(productId) {
    const product = await db.products.get(Number(productId));
    if (product) {
      this.openQuickWeightModal(product, { fromSearch: Boolean(this.searchQuery && this.searchQuery.trim().length > 0) });
    }
  },

  openQuickWeightModalForCart(index) {
    const item = this.cart[index];
    if (!item) return;
    const pseudoProduct = {
      id: item.productId,
      name: item.name,
      nameSi: item.nameSi,
      sku: item.sku,
      unit: item.unit,
      costPrice: item.costPrice,
      markedPrice: item.markedPrice,
      sellingPrice: item.retailPrice,
      wholesalePrice: item.wholesalePrice,
      currentStock: 99999
    };
    this.openQuickWeightModal(pseudoProduct, { fromCart: true });
    // Keep price accurate if item price was edited inline
    if (this.quickWeightState) {
      this.quickWeightState.unitPrice = Number(item.price) || 0;
      const priceEl = document.getElementById('quickWeightUnitPrice');
      if (priceEl) priceEl.textContent = `${formatLKR(this.quickWeightState.unitPrice)} / ${item.unit}`;
      this.updateQuickWeightPreview();
    }
  },

  convertBaseQtyToInputUnit(baseQty, baseUnitLower, inputUnit) {
    const q = Number(baseQty) || 0;
    if (baseUnitLower === 'kg' && inputUnit === 'g') return Math.round(q * 1000);
    if (baseUnitLower === 'g' && inputUnit === 'kg') return this.roundQty(q / 1000);
    if (baseUnitLower === 'l' && inputUnit === 'ml') return Math.round(q * 1000);
    if (baseUnitLower === 'ml' && inputUnit === 'L') return this.roundQty(q / 1000);
    return this.roundQty(q);
  },

  convertInputToBaseQty(rawVal, baseUnitLower, inputUnit) {
    const val = parseFloat(rawVal);
    if (isNaN(val) || val <= 0) return 0;
    if (baseUnitLower === 'kg' && inputUnit === 'g') return this.roundQty(val / 1000);
    if (baseUnitLower === 'g' && inputUnit === 'kg') return this.roundQty(val * 1000);
    if (baseUnitLower === 'l' && inputUnit === 'ml') return this.roundQty(val / 1000);
    if (baseUnitLower === 'ml' && inputUnit === 'L') return this.roundQty(val * 1000);
    return this.roundQty(val);
  },

  setQuickWeightInputUnit(mode, skipRefocus = false) {
    if (!this.quickWeightState) return;
    const prevUnit = this.quickWeightState.inputUnit;
    const input = document.getElementById('quickWeightInput');

    // Smartly convert current entered value when toggling g <-> kg or ml <-> L
    if (!skipRefocus && input && input.value && prevUnit !== mode) {
      const currentBase = this.convertInputToBaseQty(input.value, this.quickWeightState.baseUnitLower, prevUnit);
      if (currentBase > 0) {
        input.value = this.convertBaseQtyToInputUnit(currentBase, this.quickWeightState.baseUnitLower, mode);
      }
    }

    this.quickWeightState.inputUnit = mode;

    const btnA = document.getElementById('qwUnitBtnA');
    const btnB = document.getElementById('qwUnitBtnB');
    const suffix = document.getElementById('quickWeightInputSuffix');
    const activeCls = 'px-3 py-2 rounded-lg text-xs font-black transition bg-sky-600 text-white shadow';
    const inactiveCls = 'px-3 py-2 rounded-lg text-xs font-black transition text-slate-400 hover:text-slate-200';

    if (btnA && btnB) {
      const isA = btnA.textContent.trim() === mode;
      btnA.className = isA ? activeCls : inactiveCls;
      btnB.className = isA ? inactiveCls : activeCls;
    }
    if (suffix) suffix.textContent = mode;
    if (input) {
      if (mode === 'g' || mode === 'ml') input.placeholder = '250';
      else if (mode === 'kg' || mode === 'L') input.placeholder = '0.5';
      else input.placeholder = '1';
      if (!skipRefocus) {
        input.focus();
        input.select();
      }
    }

    this.updateQuickWeightPreview();
  },

  renderQuickWeightPresets() {
    const grid = document.getElementById('quickWeightPresetsGrid');
    if (!grid || !this.quickWeightState) return;
    const ul = this.quickWeightState.baseUnitLower;

    let presets = [];
    if (ul === 'kg') {
      presets = [
        { label: '100g', baseQty: 0.1 },
        { label: '200g', baseQty: 0.2 },
        { label: '250g', baseQty: 0.25 },
        { label: '500g', baseQty: 0.5 },
        { label: '750g', baseQty: 0.75 },
        { label: '1 kg', baseQty: 1 },
        { label: '1.5 kg', baseQty: 1.5 },
        { label: '2 kg', baseQty: 2 }
      ];
    } else if (ul === 'g') {
      presets = [
        { label: '50g', baseQty: 50 },
        { label: '100g', baseQty: 100 },
        { label: '200g', baseQty: 200 },
        { label: '250g', baseQty: 250 },
        { label: '500g', baseQty: 500 },
        { label: '750g', baseQty: 750 },
        { label: '1 kg', baseQty: 1000 },
        { label: '1.5 kg', baseQty: 1500 }
      ];
    } else if (ul === 'l') {
      presets = [
        { label: '250ml', baseQty: 0.25 },
        { label: '500ml', baseQty: 0.5 },
        { label: '750ml', baseQty: 0.75 },
        { label: '1 L', baseQty: 1 },
        { label: '1.5 L', baseQty: 1.5 },
        { label: '2 L', baseQty: 2 },
        { label: '3 L', baseQty: 3 },
        { label: '5 L', baseQty: 5 }
      ];
    } else if (ul === 'ml') {
      presets = [
        { label: '100ml', baseQty: 100 },
        { label: '250ml', baseQty: 250 },
        { label: '500ml', baseQty: 500 },
        { label: '750ml', baseQty: 750 },
        { label: '1 L', baseQty: 1000 },
        { label: '1.5 L', baseQty: 1500 },
        { label: '2 L', baseQty: 2000 },
        { label: '5 L', baseQty: 5000 }
      ];
    } else {
      presets = [
        { label: '1', baseQty: 1 },
        { label: '2', baseQty: 2 },
        { label: '3', baseQty: 3 },
        { label: '4', baseQty: 4 },
        { label: '5', baseQty: 5 },
        { label: '6', baseQty: 6 },
        { label: '10', baseQty: 10 },
        { label: '12', baseQty: 12 }
      ];
    }

    grid.innerHTML = presets.map(p => `
      <button type="button"
              onclick="POSManager.applyQuickWeightPreset(${p.baseQty})"
              class="py-2.5 px-1 bg-slate-800 hover:bg-sky-600 active:scale-95 active:bg-sky-500 border border-slate-700 hover:border-sky-400 text-slate-100 rounded-xl font-mono font-black text-xs transition shadow-sm cursor-pointer">
        ${p.label}
      </button>
    `).join('');
  },

  updateQuickWeightPreview() {
    if (!this.quickWeightState) return;
    const input = document.getElementById('quickWeightInput');
    const convEl = document.getElementById('quickWeightConversionText');
    const totalEl = document.getElementById('quickWeightTotalPreview');

    const { baseUnit, baseUnitLower, inputUnit, unitPrice } = this.quickWeightState;
    const baseQty = this.convertInputToBaseQty(input ? input.value : '', baseUnitLower, inputUnit);
    const estTotal = baseQty * unitPrice;

    if (convEl) {
      if (baseQty <= 0) {
        convEl.textContent = `= 0 ${baseUnit}`;
      } else if (baseUnitLower === 'kg') {
        convEl.textContent = inputUnit === 'g'
          ? `= ${baseQty} kg`
          : `= ${Math.round(baseQty * 1000)} g`;
      } else if (baseUnitLower === 'l') {
        convEl.textContent = inputUnit === 'ml'
          ? `= ${baseQty} L`
          : `= ${Math.round(baseQty * 1000)} ml`;
      } else {
        convEl.textContent = `= ${baseQty} ${baseUnit}`;
      }
    }
    if (totalEl) {
      totalEl.textContent = formatLKR(estTotal);
    }
  },

  async applyQuickWeightPreset(baseQty) {
    if (!this.quickWeightState) return;
    const st = this.quickWeightState;
    const modal = document.getElementById('quickWeightModal');
    if (modal) modal.classList.add('hidden');
    this.quickWeightState = null;

    if (st.cartIndex > -1 && this.cart[st.cartIndex]) {
      this.cart[st.cartIndex].qty = this.roundQty(baseQty);
      this.recalculateItemTotal(this.cart[st.cartIndex]);
      SoundManager.playScanBeep();
      this.renderCart();
    } else {
      await this.addProduct(st.product, this.roundQty(baseQty), {
        bypassQuickWeight: true,
        skipStockConfirm: true,
        skipRefocus: true
      });
    }

    if (st.fromSearch && !st.fromCart) {
      this.clearSearchInputAndRefocus();
    } else if (!st.fromCart) {
      this.focusSearchInput();
    }
  },

  async confirmQuickWeight(action = 'replace') {
    if (!this.quickWeightState) return;
    const input = document.getElementById('quickWeightInput');
    const st = this.quickWeightState;
    const baseQty = this.convertInputToBaseQty(input ? input.value : '', st.baseUnitLower, st.inputUnit);

    if (baseQty <= 0) {
      if (typeof SoundManager !== 'undefined' && SoundManager.playErrorBuzzer) {
        SoundManager.playErrorBuzzer();
      }
      if (input) {
        input.focus();
        input.select();
      }
      return;
    }

    const modal = document.getElementById('quickWeightModal');
    if (modal) modal.classList.add('hidden');
    this.quickWeightState = null;

    if (st.cartIndex > -1 && this.cart[st.cartIndex]) {
      if (action === 'add') {
        this.cart[st.cartIndex].qty = this.roundQty(this.cart[st.cartIndex].qty + baseQty);
      } else {
        this.cart[st.cartIndex].qty = this.roundQty(baseQty);
      }
      this.recalculateItemTotal(this.cart[st.cartIndex]);
      SoundManager.playScanBeep();
      this.renderCart();
    } else {
      await this.addProduct(st.product, baseQty, {
        bypassQuickWeight: true,
        skipStockConfirm: true,
        skipRefocus: true
      });
    }

    if (st.fromSearch && !st.fromCart) {
      this.clearSearchInputAndRefocus();
    } else if (!st.fromCart) {
      this.focusSearchInput();
    }
  },

  removeQuickWeightCartItem() {
    if (!this.quickWeightState) return;
    const st = this.quickWeightState;
    const modal = document.getElementById('quickWeightModal');
    if (modal) modal.classList.add('hidden');
    this.quickWeightState = null;

    if (st.cartIndex > -1 && this.cart[st.cartIndex]) {
      this.removeItem(st.cartIndex);
    }
    if (!st.fromCart) {
      this.focusSearchInput();
    }
  },

  closeQuickWeightModal(refocusSearch = true) {
    const modal = document.getElementById('quickWeightModal');
    if (modal) modal.classList.add('hidden');
    const st = this.quickWeightState;
    this.quickWeightState = null;
    if (refocusSearch && (!st || !st.fromCart)) {
      this.focusSearchInput();
    }
  },

  handleQuickWeightKeydown(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      this.confirmQuickWeight('replace');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.closeQuickWeightModal(true);
    }
  },

  updateProductGridCartBadges() {
    const grid = document.getElementById('posProductGrid');
    if (!grid) return;
    const badges = grid.querySelectorAll('.pos-in-cart-badge');
    badges.forEach(badge => {
      const pid = Number(badge.getAttribute('data-product-id'));
      const cartItem = this.cart.find(it => Number(it.productId) === pid);
      if (cartItem) {
        badge.textContent = `✓ ${this.formatWeightShort(cartItem.qty, cartItem.unit)}`;
        badge.classList.remove('hidden');
      } else {
        badge.textContent = '';
        badge.classList.add('hidden');
      }
    });
  },

  // Scan or find by barcode string (supports product barcodes & invoice receipt barcodes)
  async handleBarcodeScan(barcodeStr) {
    if (!barcodeStr) return false;
    const cleanCode = barcodeStr.trim();
    const upperCode = cleanCode.toUpperCase();

    // 0. Check if Invoice receipt barcode is scanned (INV-...)
    if (upperCode.startsWith('INV-') || upperCode.startsWith('RET-')) {
      const saleMatch = await db.sales.where('invoiceNo').equalsIgnoreCase(upperCode).first();
      if (saleMatch) {
        await this.openSalesHistoryModal();
        await this.showSaleDetailsForReturn(saleMatch.id);
        SoundManager.playSuccessChime();
        return true;
      }
    }

    const product = await db.products
      .where('barcodes')
      .equals(cleanCode)
      .or('sku')
      .equals(cleanCode)
      .first();

    if (product) {
      await this.addProduct(product, 1);
      this.focusSearchInput();
      return true;
    } else {
      SoundManager.playErrorBuzzer();
      alert(`Product "${cleanCode}" not found in inventory.`);
      this.focusSearchInput();
      return false;
    }
  },

  updateItemQty(index, newQty) {
    const qty = parseFloat(newQty);
    if (isNaN(qty) || qty <= 0) {
      this.removeItem(index);
      return;
    }
    if (this.cart[index]) {
      this.cart[index].qty = qty;
      this.recalculateItemTotal(this.cart[index]);
      this.renderCart();
    }
  },

  toggleItemPricingMode(index) {
    if (this.cart[index]) {
      const item = this.cart[index];
      if (item.isWholesale) {
        item.isWholesale = false;
        item.price = item.retailPrice;
      } else {
        item.isWholesale = true;
        item.price = item.wholesalePrice;
      }
      this.recalculateItemTotal(item);
      this.renderCart();
      SoundManager.playScanBeep();
    }
  },

  editItemPrice(index) {
    if (!this.cart[index]) return;
    // Show inline input directly in the price cell
    const priceBtn = document.getElementById(`pos-price-btn-${index}`);
    const priceInput = document.getElementById(`pos-price-input-${index}`);
    if (priceBtn && priceInput) {
      priceBtn.classList.add('hidden');
      priceInput.classList.remove('hidden');
      priceInput.focus();
      priceInput.select();
    }
  },

  updateItemPriceInline(index, newVal) {
    if (!this.cart[index]) return;
    const newPrice = parseFloat(newVal);
    if (!isNaN(newPrice) && newPrice >= 0) {
      this.cart[index].price = newPrice;
      this.recalculateItemTotal(this.cart[index]);
      SoundManager.playScanBeep();
    }
    this.renderCart();
    this.focusSearchInput();
  },

  // Enter on price field → save price then jump to qty field
  confirmPriceGoQty(index, newVal) {
    if (!this.cart[index]) return;
    const newPrice = parseFloat(newVal);
    if (!isNaN(newPrice) && newPrice >= 0) {
      this.cart[index].price = newPrice;
      this.recalculateItemTotal(this.cart[index]);
      SoundManager.playScanBeep();
    }
    this.renderCart();
    this.focusCartItemQty(index);
  },

  // Focus the qty input of a specific cart row
  focusCartItemQty(index) {
    setTimeout(() => {
      const qtyInput = document.getElementById(`pos-qty-input-${index}`);
      if (qtyInput) {
        qtyInput.focus();
        qtyInput.select();
      }
    }, 40);
  },

  updateItemDiscount(index, discountVal, type = 'percent') {
    if (this.cart[index]) {
      this.cart[index].discount = Math.max(0, parseFloat(discountVal) || 0);
      this.cart[index].discountType = type;
      this.recalculateItemTotal(this.cart[index]);
      this.renderCart();
    }
  },

  recalculateItemTotal(item) {
    let lineTotal = item.price * item.qty;
    let discAmt = 0;
    if (item.discountType === 'percent') {
      discAmt = (lineTotal * Math.min(100, item.discount)) / 100;
    } else {
      discAmt = Math.min(lineTotal, item.discount);
    }
    item.itemDiscountAmount = discAmt;
    item.total = Math.max(0, lineTotal - discAmt);
  },

  removeItem(index) {
    if (this.cart[index]) {
      this.cart.splice(index, 1);
      this.renderCart();
    }
  },

  clearCart() {
    if (this.cart.length === 0) return;
    if (confirm('Clear the current cart?')) {
      this.cart = [];
      this.billDiscountValue = 0;
      this.selectedCustomer = null;
      this.renderCart();
    }
  },

  calculateTotals() {
    const showMrp = typeof window.isMrpVisible === 'function' ? window.isMrpVisible() : true;
    let subtotalMRP = 0;
    let subtotal = 0;
    let totalItemDiscounts = 0;

    this.cart.forEach(item => {
      const mrp = (showMrp && item.markedPrice !== undefined && item.markedPrice !== null && Number(item.markedPrice) > 0) ? Number(item.markedPrice) : Number(item.price);
      subtotalMRP += (mrp * item.qty);
      subtotal += (item.price * item.qty);
      totalItemDiscounts += (item.itemDiscountAmount || 0);
    });

    const netItemTotal = Math.max(0, subtotal - totalItemDiscounts);

    let billDiscAmt = 0;
    if (this.billDiscountType === 'percent') {
      billDiscAmt = (netItemTotal * Math.min(100, Number(this.billDiscountValue) || 0)) / 100;
    } else {
      billDiscAmt = Math.min(netItemTotal, Number(this.billDiscountValue) || 0);
    }

    const discountedTotal = Math.max(0, netItemTotal - billDiscAmt);
    const taxAmount = (discountedTotal * this.taxRate) / 100;
    const grandTotal = discountedTotal + taxAmount;

    // Total Customer Savings (ඔබට ලැබුණු මුළු ලාභය): MRP Value - Actual Amount Payable
    const totalSavings = Math.max(0, subtotalMRP - discountedTotal);

    return {
      itemCount: this.cart.reduce((acc, item) => acc + item.qty, 0),
      subtotalMRP: Math.round(subtotalMRP * 100) / 100,
      subtotal: Math.round(subtotal * 100) / 100,
      totalItemDiscounts: Math.round(totalItemDiscounts * 100) / 100,
      billDiscAmt: Math.round(billDiscAmt * 100) / 100,
      taxAmount: Math.round(taxAmount * 100) / 100,
      grandTotal: Math.round(grandTotal * 100) / 100,
      totalSavings: Math.round(totalSavings * 100) / 100
    };
  },

  setCustomer(customer) {
    this.selectedCustomer = customer;
    this.renderCustomerWidget();
    this.renderCart();
  },

  updateCustomerSelectionUI() {
    this.renderCustomerWidget();
  },

  removeCustomer() {
    this.selectedCustomer = null;
    this.renderCustomerWidget();
    this.renderCart();
  },

  // Render left cart pane
  renderCart() {
    const cartContainer = document.getElementById('posCartTableBody');
    const emptyState = document.getElementById('posEmptyCart');
    const totals = this.calculateTotals();

    if (!cartContainer) return;

    if (this.cart.length === 0) {
      cartContainer.innerHTML = '';
      if (emptyState) emptyState.classList.remove('hidden');
    } else {
      if (emptyState) emptyState.classList.add('hidden');
      const showMrp = typeof window.isMrpVisible === 'function' ? window.isMrpVisible() : true;
      cartContainer.innerHTML = this.cart.map((item, index) => {
        const mrp = showMrp ? (Number(item.markedPrice) || Number(item.retailPrice) || Number(item.price)) : Number(item.price);
        const itemSaving = ((mrp - item.price) * item.qty) + (item.itemDiscountAmount || 0);
        // Profit calculation: (selling price - cost price) × qty
        const costPrice = Number(item.costPrice) || 0;
        const itemProfit = (item.price - costPrice) * item.qty;
        const profitColor = itemProfit > 0 ? 'text-emerald-400' : (itemProfit < 0 ? 'text-rose-400' : 'text-slate-500');
        const profitLabel = itemProfit >= 0 ? `+${formatLKR(itemProfit)}` : formatLKR(itemProfit);

        return `
        <tr class="border-b border-slate-800/90 hover:bg-slate-800/50 transition-colors">
          <!-- 1. Item Details -->
          <td class="p-2.5 align-middle">
            <div class="font-bold text-slate-100 text-xs leading-snug">
              <span>${index + 1}. ${item.name}</span>
                  
            </div>
            <div class="flex items-center flex-wrap gap-1.5 mt-1 text-[10px]">
              <span class="text-slate-400 font-mono px-1 py-0.2 bg-slate-950 rounded border border-slate-800">${item.sku}</span>
              <button onclick="POSManager.toggleItemPricingMode(${index})" 
                      class="px-1.5 py-0.5 rounded text-[9px] font-bold ${
                        item.isWholesale ? 'bg-amber-950 text-amber-300 border border-amber-800' : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                      }" title="Toggle Retail / Wholesale price for this item">
                ${item.isWholesale ? I18n.t('wholesaleTag') : I18n.t('retailTag')}
              </button>
              <button onclick="POSManager.openDiscountModal(${index})" 
                      class="px-1.5 py-0.5 rounded text-[9px] font-bold ${
                        (item.itemDiscountAmount || 0) > 0 ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-slate-800 text-slate-400 hover:text-sky-300'
                      }" title="Apply discount to this item">
                ${(item.itemDiscountAmount || 0) > 0 ? `-${item.discount}${item.discountType === 'percent' ? '%' : ' LKR'}` : '% Disc'}
              </button>
            </div>
          </td>

          <!-- 2. Unit Price (Inline Editable) -->
          <td class="p-2 text-right align-middle whitespace-nowrap">
            <button id="pos-price-btn-${index}"
                    onclick="POSManager.editItemPrice(${index})"
                    class="font-mono font-bold text-sky-300 hover:text-sky-200 underline decoration-dotted decoration-sky-500/50 text-xs" 
                    title="Click to edit unit price">
              ${formatLKR(item.price)}
            </button>
            <input id="pos-price-input-${index}"
                   type="number" step="0.01" min="0"
                   value="${item.price}"
                   class="hidden w-16 text-right bg-sky-950 border border-sky-500 text-sky-100 font-mono text-xs rounded px-1 py-0.5 focus:outline-none"
                   onkeydown="if(event.key==='Enter'){ event.preventDefault(); POSManager.confirmPriceGoQty(${index}, this.value); }
                              if(event.key==='Escape'){ POSManager.renderCart(); POSManager.focusSearchInput(); }"
                   onblur="POSManager.updateItemPriceInline(${index}, this.value)" />
            <div class="text-[10px] text-slate-500 font-mono">per ${item.unit}</div>
            ${showMrp && mrp > item.price ? `
              <div class="text-[9px] text-slate-500 line-through font-mono">MRP ${formatLKR(mrp)}</div>
            ` : ''}
            <div class="text-[9px] font-mono font-bold ${profitColor}" title="Profit per line">P: ${profitLabel}</div>
          </td>

          <!-- 3. Quantity Stepper (Desktop inline + Mobile Quick Weight Editor) -->
          <td class="p-1 sm:p-2 text-center align-middle whitespace-nowrap">
            <!-- Desktop Stepper (unchanged) -->
            <div class="pos-cart-qty-desktop hidden md:inline-flex items-center bg-slate-950 border border-slate-700 rounded-lg overflow-hidden shadow-inner">
              <button onclick="POSManager.updateItemQty(${index}, ${this.roundQty(item.qty - (item.unit === 'kg' ? 0.25 : 1))}); POSManager.focusSearchInput();" 
                      class="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm active:bg-slate-600 font-bold select-none" title="Decrease Qty">-</button>
              <input type="number" id="pos-qty-input-${index}" step="${item.unit === 'kg' ? '0.05' : '1'}" min="0.01" value="${item.qty}"
                     onchange="POSManager.updateItemQty(${index}, this.value); POSManager.focusSearchInput();"
                     onkeydown="if(event.key==='Enter'){ event.preventDefault(); POSManager.updateItemQty(${index}, this.value); POSManager.focusSearchInput(); }"
                     class="w-10 sm:w-12 text-center bg-transparent text-slate-100 font-mono text-xs py-1 font-bold focus:outline-none focus:bg-slate-800" title="Edit quantity and press Enter to return to search" />
              <button onclick="POSManager.updateItemQty(${index}, ${this.roundQty(item.qty + (item.unit === 'kg' ? 0.25 : 1))}); POSManager.focusSearchInput();" 
                      class="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm active:bg-slate-600 font-bold select-none" title="Increase Qty">+</button>
            </div>
            <!-- Mobile Thumb-Friendly Qty / Weight Button -->
            <button type="button" onclick="POSManager.openQuickWeightModalForCart(${index})"
                    class="pos-cart-qty-mobile md:hidden inline-flex items-center justify-center gap-1 px-2.5 py-2 bg-sky-950/90 active:scale-95 border border-sky-600/80 text-sky-200 rounded-xl font-mono font-black text-xs shadow-sm">
              <span>${this.formatWeightShort(item.qty, item.unit)}</span>
              <span class="text-[10px] text-sky-400">✎</span>
            </button>
            <div class="flex items-center justify-center gap-1 mt-0.5">
              <span class="pos-cart-qty-desktop hidden md:inline text-[10px] text-slate-400 font-mono">${item.unit}</span>
              ${(item.unit === 'kg' || item.unit === 'g') ? `
                <span class="pos-cart-qty-mobile md:hidden text-[9px] text-slate-400 font-mono">${this.roundQty(item.qty)} ${item.unit}</span>
                <button type="button" onclick="ScaleManager.applyWeightToCartIndex(${index})" class="pos-cart-qty-desktop hidden md:flex px-1 py-0.2 bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-700/80 text-emerald-300 rounded text-[9px] font-bold transition items-center gap-0.5 cursor-pointer" title="Budry Scale එකෙන් බර ලබාගන්න (Read Scale)">
                  <span>⚖️</span> <span>Scale</span>
                </button>
              ` : ''}
            </div>
          </td>

          <!-- 4. Line Total -->
          <td class="p-2 text-right align-middle whitespace-nowrap">
            <div class="font-mono font-black text-sky-400 text-xs">${formatLKR(item.total)}</div>
            ${item.itemDiscountAmount > 0 ? `<div class="text-[10px] text-emerald-400 font-mono font-semibold">-${formatLKR(item.itemDiscountAmount)}</div>` : ''}
            ${itemSaving > 0 ? `<div class="text-[9px] text-emerald-500 font-mono font-bold">Save ${formatLKR(itemSaving)}</div>` : ''}
          </td>

          <!-- 5. Delete Action -->
          <td class="p-2 text-center align-middle">
            <button onclick="POSManager.removeItem(${index})" class="text-rose-400 hover:text-rose-300 p-1.5 rounded-lg hover:bg-rose-950/60 transition" title="Remove Item">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </td>
        </tr>
        `;
      }).join('');
    }

    const subtotalEl = document.getElementById('posSubtotal');
    const discountEl = document.getElementById('posTotalDiscount');
    const taxEl = document.getElementById('posTaxAmount');
    const grandTotalEl = document.getElementById('posGrandTotal');
    const itemCountEl = document.getElementById('posItemCount');

    if (subtotalEl) subtotalEl.textContent = formatLKR(totals.subtotal);
    if (discountEl) discountEl.textContent = '-' + formatLKR(totals.totalItemDiscounts + totals.billDiscAmt);
    if (taxEl) taxEl.textContent = formatLKR(totals.taxAmount);
    if (grandTotalEl) grandTotalEl.textContent = formatLKR(totals.grandTotal);
    if (itemCountEl) itemCountEl.textContent = `${totals.itemCount.toFixed(totals.itemCount % 1 === 0 ? 0 : 2)} items`;

    // Customer Savings Live Badge (ඔබට ලැබුණු ලාභය)
    const savingsContainer = document.getElementById('posCustomerSavingsContainer');
    const savingsAmt = document.getElementById('posCustomerSavingsAmt');
    if (savingsContainer && savingsAmt) {
      if (totals.totalSavings > 0) {
        savingsAmt.textContent = formatLKR(totals.totalSavings);
        savingsContainer.classList.remove('hidden');
      } else {
        savingsContainer.classList.add('hidden');
      }
    }

    this.renderCustomerWidget();
    this.updateMobileFloatingBar();
    this.updateProductGridCartBadges();
  },

  renderCustomerWidget() {
    const custContainer = document.getElementById('posCustomerWidget');
    if (!custContainer) return;

    if (this.selectedCustomer) {
      const isSchool = this.selectedCustomer.isSchool || this.selectedCustomer.customerType === 'school' || (this.selectedCustomer.schoolName && this.selectedCustomer.schoolName.trim() !== '');
      const schoolBadge = isSchool ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-950 text-amber-300 border border-amber-600">🏫 ${this.selectedCustomer.schoolName || 'පාසල් ණය'}</span>` : '';
      const initial = (this.selectedCustomer.name || 'C').charAt(0).toUpperCase();

      custContainer.innerHTML = `
        <div class="flex items-center justify-between p-2.5 bg-sky-950/40 border border-sky-800/60 rounded-xl">
          <div class="flex items-center gap-2">
            <div class="w-8 h-8 rounded-full bg-sky-600 flex items-center justify-center font-bold text-white text-xs shrink-0">
              ${initial}
            </div>
            <div>
              <div class="text-xs font-bold text-sky-200 flex items-center gap-1.5 flex-wrap">
                <span>${this.selectedCustomer.name || 'Customer'}</span>
                ${schoolBadge}
                <span class="text-slate-400 font-normal">(${this.selectedCustomer.phone || 'No phone'})</span>
              </div>
              <div class="text-[11px] text-slate-300 font-mono">Credit Balance: <strong class="${(this.selectedCustomer.creditBalance || 0) > 0 ? 'text-rose-400 font-bold' : 'text-emerald-400'}">${formatLKR(this.selectedCustomer.creditBalance || 0)}</strong></div>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            <button onclick="POSManager.removeCustomer()" class="text-slate-400 hover:text-rose-400 text-base p-1 leading-none" title="Detach Customer">&times;</button>
          </div>
        </div>
      `;
    } else {
      custContainer.innerHTML = `
        <button onclick="CustomerManager.openCustomerSelectModal()" class="w-full py-2 px-3 border border-dashed border-slate-700 hover:border-sky-500 text-slate-400 hover:text-sky-300 rounded-xl text-xs flex items-center justify-center gap-2 transition bg-slate-900/40">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>
          ${I18n.t('attachCustomer')}
        </button>
      `;
    }
  },

  // =========================================================================
  // INTERACTIVE DISCOUNT PRESET MODAL CONTROLLER (3%, 5%, 7%, 10%, 15%, 20%, 25%)
  // =========================================================================

  openDiscountModal(target = 'bill') {
    AuthManager.requireAdminAuth({
      actionName: 'Grant Discount',
      actionDesc: target === 'bill' ? 'Grant Bill Discount' : 'Grant Item Discount',
      requiredPerm: 'allowDiscount',
      onAuthorized: () => {
        this.activeDiscountTarget = target;
        const modal = document.getElementById('discountPresetModal');
        if (!modal) return;

        const titleEl = document.getElementById('discountModalTitle');
        const subtitleEl = document.getElementById('discountModalSubtitle');
        const customInput = document.getElementById('discountCustomInput');

        if (target === 'bill') {
          if (titleEl) titleEl.innerHTML = `<span>🏷️</span><span>Bill Discount (මුළු බිල්පතට වට්ටම්)</span>`;
          if (subtitleEl) subtitleEl.textContent = `Apply percentage or cash discount to the entire bill`;
          this.activeDiscountMode = this.billDiscountType || 'percent';
          this.activeDiscountValue = this.billDiscountValue || 0;
        } else {
          const item = this.cart[target];
          if (!item) return;
          if (titleEl) titleEl.innerHTML = `<span>🏷️</span><span>Item Discount: ${item.name}</span>`;
          if (subtitleEl) subtitleEl.textContent = `Qty: ${item.qty} ${item.unit} @ ${formatLKR(item.price)}`;
          this.activeDiscountMode = item.discountType || 'percent';
          this.activeDiscountValue = item.discount || 0;
        }

        this.setDiscountMode(this.activeDiscountMode);
        if (customInput) {
          customInput.value = this.activeDiscountValue > 0 ? this.activeDiscountValue : '';
        }

        this.updateDiscountPreview();
        modal.classList.remove('hidden');

        setTimeout(() => {
          if (customInput) {
            customInput.focus();
            customInput.select();
          }
        }, 50);
      }
    });
  },

  setDiscountMode(mode) {
    this.activeDiscountMode = mode;
    const btnPct = document.getElementById('discModePercentBtn');
    const btnFixed = document.getElementById('discModeFixedBtn');
    const suffix = document.getElementById('discountUnitSuffix');

    if (btnPct && btnFixed) {
      if (mode === 'percent') {
        btnPct.className = 'px-2.5 py-1 rounded bg-sky-600 text-white font-bold transition';
        btnFixed.className = 'px-2.5 py-1 rounded text-slate-400 hover:text-slate-200 font-bold transition';
        if (suffix) suffix.textContent = '%';
      } else {
        btnPct.className = 'px-2.5 py-1 rounded text-slate-400 hover:text-slate-200 font-bold transition';
        btnFixed.className = 'px-2.5 py-1 rounded bg-sky-600 text-white font-bold transition';
        if (suffix) suffix.textContent = 'Rs.';
      }
    }
    this.updateDiscountPreview();
  },

  selectDiscountPreset(pct) {
    this.setDiscountMode('percent');
    const customInput = document.getElementById('discountCustomInput');
    if (customInput) customInput.value = pct;

    document.querySelectorAll('.disc-preset-btn').forEach(btn => {
      if (btn.textContent.trim() === `${pct}%`) {
        btn.classList.add('bg-sky-600', 'text-white', 'border-sky-400');
        btn.classList.remove('bg-slate-800', 'text-sky-400', 'border-slate-700');
      } else {
        btn.classList.remove('bg-sky-600', 'text-white', 'border-sky-400');
        btn.classList.add('bg-slate-800', 'text-sky-400', 'border-slate-700');
      }
    });

    this.updateDiscountPreview();
  },

  updateDiscountPreview() {
    const customInput = document.getElementById('discountCustomInput');
    const rawVal = parseFloat(customInput?.value) || 0;
    const mode = this.activeDiscountMode || 'percent';

    let originalAmt = 0;
    if (this.activeDiscountTarget === 'bill') {
      let sub = 0;
      let itemDisc = 0;
      this.cart.forEach(it => {
        sub += (it.price * it.qty);
        itemDisc += (it.itemDiscountAmount || 0);
      });
      originalAmt = Math.max(0, sub - itemDisc);
    } else {
      const item = this.cart[this.activeDiscountTarget];
      if (item) {
        originalAmt = item.price * item.qty;
      }
    }

    let discAmt = 0;
    if (mode === 'percent') {
      discAmt = (originalAmt * Math.min(100, Math.max(0, rawVal))) / 100;
    } else {
      discAmt = Math.min(originalAmt, Math.max(0, rawVal));
    }

    const payableAmt = Math.max(0, originalAmt - discAmt);
    const discPct = originalAmt > 0 ? ((discAmt / originalAmt) * 100).toFixed(1) : 0;

    const elOrig = document.getElementById('discPreviewOriginal');
    const elAmt = document.getElementById('discPreviewAmount');
    const elPayable = document.getElementById('discPreviewPayable');

    if (elOrig) elOrig.textContent = formatLKR(originalAmt);
    if (elAmt) elAmt.textContent = `-${formatLKR(discAmt)} (${discPct}%)`;
    if (elPayable) elPayable.textContent = formatLKR(payableAmt);
  },

  applyDiscountFromModal() {
    const customInput = document.getElementById('discountCustomInput');
    const val = parseFloat(customInput?.value) || 0;
    const mode = this.activeDiscountMode || 'percent';

    if (this.activeDiscountTarget === 'bill') {
      this.billDiscountType = mode;
      this.billDiscountValue = val;
    } else {
      const index = this.activeDiscountTarget;
      if (this.cart[index]) {
        this.updateItemDiscount(index, val, mode);
      }
    }

    document.getElementById('discountPresetModal').classList.add('hidden');
    this.renderCart();
    SoundManager.playScanBeep();
    this.focusSearchInput();
  },

  clearDiscountFromModal() {
    if (this.activeDiscountTarget === 'bill') {
      this.billDiscountType = 'percent';
      this.billDiscountValue = 0;
    } else {
      const index = this.activeDiscountTarget;
      if (this.cart[index]) {
        this.updateItemDiscount(index, 0, 'percent');
      }
    }
    document.getElementById('discountPresetModal').classList.add('hidden');
    this.renderCart();
    this.focusSearchInput();
  },

  promptBillDiscount() {
    this.openDiscountModal('bill');
  },

  async holdCurrentBill() {
    if (this.cart.length === 0) {
      alert('Cart is empty. Nothing to hold.');
      return;
    }

    const note = prompt('Enter a label or customer name for this hold bill (Optional):', this.selectedCustomer?.name || '');
    const totals = this.calculateTotals();

    await db.holdBills.add({
      timestamp: new Date().toISOString(),
      customerId: this.selectedCustomer?.id || null,
      customerName: this.selectedCustomer?.name || (note || 'Walk-in Customer'),
      customerPhone: this.selectedCustomer?.phone || '',
      note: note || 'Held Order',
      cartItems: JSON.parse(JSON.stringify(this.cart)),
      pricingMode: this.pricingMode,
      billDiscountType: this.billDiscountType,
      billDiscountValue: this.billDiscountValue,
      grandTotal: totals.grandTotal
    });

    this.cart = [];
    this.selectedCustomer = null;
    this.billDiscountValue = 0;
    this.renderCart();
    await this.updateHoldBillsBadge();
    SoundManager.playScanBeep();
    alert('Bill successfully put on hold!');
  },

  async updateHoldBillsBadge() {
    const count = await db.holdBills.count();
    const badge = document.getElementById('holdBillsCountBadge');
    if (badge) {
      badge.textContent = count;
      badge.className = count > 0 ? 'px-2 py-0.5 bg-amber-500 text-slate-900 rounded-full font-black text-xs' : 'hidden';
    }
  },

  async openRecallBillsModal() {
    const bills = await db.holdBills.toArray();
    const container = document.getElementById('recallBillsList');
    if (!container) return;

    if (!bills || bills.length === 0) {
      container.innerHTML = `<div class="p-8 text-center text-slate-400">No held bills found (තබා ඇති බිල්පත් නොමැත).</div>`;
    } else {
      container.innerHTML = bills.map(b => {
        const safeId = String(b.id || '').replace(/'/g, "\\'");
        const itemCount = Array.isArray(b.cartItems) ? b.cartItems.length : 0;
        const timeStr = b.timestamp ? new Date(b.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        return `
        <div class="p-3.5 sm:p-4 bg-slate-900 border border-slate-700 rounded-xl flex items-center justify-between hover:border-sky-500 transition gap-2">
          <div class="min-w-0 flex-1">
            <div class="font-bold text-slate-100 text-xs sm:text-sm truncate">${b.customerName || 'Held Bill'} <span class="text-xs font-normal text-slate-400">(${itemCount} items)</span></div>
            <div class="text-[11px] sm:text-xs text-slate-400 mt-0.5">${timeStr} &bull; <strong class="text-sky-400 font-mono">${formatLKR(b.grandTotal || 0)}</strong></div>
            ${b.note ? `<div class="text-[11px] text-amber-300 italic mt-0.5 truncate">"${b.note}"</div>` : ''}
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button onclick="POSManager.recallBill('${safeId}')" class="px-3 py-2 bg-sky-600 hover:bg-sky-500 active:scale-95 text-white rounded-xl text-xs font-bold transition shadow shadow-sky-600/30 flex items-center gap-1 cursor-pointer">
              <span>▶️</span> <span>Recall & Load</span>
            </button>
            <button onclick="POSManager.deleteHoldBill('${safeId}')" class="p-2 text-rose-400 hover:bg-rose-950/60 rounded-xl transition cursor-pointer" title="Delete Held Bill">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          </div>
        </div>
      `;
      }).join('');
    }

    const modal = document.getElementById('recallBillsModal');
    if (modal) modal.classList.remove('hidden');
  },

  async recallBill(holdBillId) {
    if (!holdBillId) return;
    try {
      let bill = await db.holdBills.get(holdBillId);
      if (!bill) {
        // Fallback search by string or number comparison
        const allBills = await db.holdBills.toArray();
        bill = allBills.find(b => String(b.id) === String(holdBillId) || String(b.id) === String(Number(holdBillId)));
      }

      if (!bill) {
        alert('Held bill not found or already recalled.');
        return;
      }

      if (this.cart.length > 0 && !confirm('Active cart has items. Overwrite with held bill? (දැනට ඇති බිල වෙනුවට මෙම බිල තෝරාගන්නද?)')) {
        return;
      }

      this.cart = Array.isArray(bill.cartItems) ? JSON.parse(JSON.stringify(bill.cartItems)) : [];
      this.pricingMode = bill.pricingMode || 'retail';
      this.billDiscountType = bill.billDiscountType || 'fixed';
      this.billDiscountValue = bill.billDiscountValue || 0;
      this.updatePricingModeUI();

      if (bill.customerId) {
        try {
          this.selectedCustomer = await db.customers.get(bill.customerId);
        } catch (e) {
          this.selectedCustomer = null;
        }
      } else {
        this.selectedCustomer = null;
      }

      try {
        await db.holdBills.delete(bill.id || holdBillId);
      } catch (e) {}

      const modal = document.getElementById('recallBillsModal');
      if (modal) modal.classList.add('hidden');

      this.renderCart();
      await this.updateHoldBillsBadge();
      if (typeof SoundManager !== 'undefined' && SoundManager.playSuccessChime) {
        SoundManager.playSuccessChime();
      }

      // If on mobile screen (< 768px), switch to cart segment so cashier sees the recalled items
      if (window.innerWidth < 768) {
        this.setMobilePosSegment('cart');
      }
    } catch (err) {
      console.error('[POS] Error recalling bill:', err);
      alert('Error loading held bill: ' + (err.message || err));
    }
  },

  async deleteHoldBill(id) {
    if (!id) return;
    if (confirm('Delete this held bill permanently? (මෙම බිල මකා දමන්නද?)')) {
      try {
        await db.holdBills.delete(id);
      } catch (e) {
        const allBills = await db.holdBills.toArray();
        const found = allBills.find(b => String(b.id) === String(id));
        if (found && found.id) await db.holdBills.delete(found.id);
      }
      await this.openRecallBillsModal();
      await this.updateHoldBillsBadge();
    }
  },

  async addProductById(id) {
    if (!id) return;
    try {
      const product = await db.products.get(Number(id));
      if (product) {
        await this.addProduct(product, 1);
      }
    } catch (e) {
      console.warn('[POS] Error adding product by ID:', e);
    }
  },

  // Category filter & Product Grid rendering (Right Pane)
  async renderCategoryFilter() {
    const container = document.getElementById('posCategoryFilters');
    if (!container) return;

    let categories = [];
    try {
      categories = await db.categories.toArray();
      if (!categories || categories.length === 0) {
        await seedDatabaseIfEmpty();
        categories = await db.categories.toArray();
      }
    } catch (e) {
      console.warn('[POS] Error loading categories:', e);
    }

    container.innerHTML = `
      <button onclick="POSManager.setCategory('all')" class="category-pill px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
        this.currentCategory === 'all' ? 'bg-sky-600 text-white shadow-lg shadow-sky-600/30' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
      }">
        ${window.I18n ? I18n.t('allItems') : 'All Products (සියල්ල)'}
      </button>
      ${(categories || []).map(c => `
        <button onclick="POSManager.setCategory('${c.name.replace(/'/g, "\\'")}')" class="category-pill px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
          this.currentCategory === c.name ? 'bg-sky-600 text-white shadow-lg shadow-sky-600/30' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
        }">
          ${c.icon || '🏷️'} ${c.name}
        </button>
      `).join('')}
    `;
  },

  setCategory(catName) {
    this.currentCategory = catName;
    this.renderCategoryFilter();
    this.renderProductGrid();
  },

  // Render Right Product Grid with Retail & Wholesale Prices
  async renderProductGrid() {
    const grid = document.getElementById('posProductGrid');
    if (!grid) return;

    let items = [];
    try {
      items = await db.products.toArray();
      if (!items || items.length === 0) {
        await seedDatabaseIfEmpty();
        items = await db.products.toArray();
      }
    } catch (e) {
      console.warn('[POS] Error loading products:', e);
    }

    if (this.currentCategory !== 'all') {
      items = items.filter(p => p.category === this.currentCategory);
    }

    // Apply strict search matching SKU, Name, Sinhala Name, or Barcode ONLY
    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase().trim();
      items = items.filter(p =>
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.nameSi && p.nameSi.toLowerCase().includes(q)) ||
        (p.barcodes && p.barcodes.some(b => b.toLowerCase().includes(q)))
      );

      // Relevance sort: exact SKU/barcode > startsWith SKU > startsWith Name > startsWith NameSi > contains
      items.sort((a, b) => {
        const aSkuExact = (a.sku && a.sku.toLowerCase() === q) || (a.barcodes && a.barcodes.some(code => code.toLowerCase() === q));
        const bSkuExact = (b.sku && b.sku.toLowerCase() === q) || (b.barcodes && b.barcodes.some(code => code.toLowerCase() === q));
        if (aSkuExact && !bSkuExact) return -1;
        if (!aSkuExact && bSkuExact) return 1;

        const aSkuStart = a.sku && a.sku.toLowerCase().startsWith(q);
        const bSkuStart = b.sku && b.sku.toLowerCase().startsWith(q);
        if (aSkuStart && !bSkuStart) return -1;
        if (!aSkuStart && bSkuStart) return 1;

        const aNameStart = a.name && a.name.toLowerCase().startsWith(q);
        const bNameStart = b.name && b.name.toLowerCase().startsWith(q);
        if (aNameStart && !bNameStart) return -1;
        if (!aNameStart && bNameStart) return 1;

        const aNameSiStart = a.nameSi && a.nameSi.toLowerCase().startsWith(q);
        const bNameSiStart = b.nameSi && b.nameSi.toLowerCase().startsWith(q);
        if (aNameSiStart && !bNameSiStart) return -1;
        if (!aNameSiStart && bNameSiStart) return 1;

        return 0;
      });
    }

    if (!items || items.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full py-12 text-center text-slate-400">
          <div class="text-3xl mb-2">🔍</div>
          <div class="font-medium">${window.I18n && I18n.currentLang === 'si' ? 'ගැලපෙන භාණ්ඩ හමු නොවීය' : 'No matching products found'}</div>
        </div>
      `;
      this.lastFilteredProducts = [];
      this.highlightedGridIndex = -1;
      return;
    }

    // Cache filtered list so Enter key and Arrow navigation can use it instantly
    this.lastFilteredProducts = items;

    // Auto-highlight first matching item when user searches
    if (this.searchQuery && this.searchQuery.trim().length > 0) {
      this.highlightedGridIndex = 0;
    } else {
      this.highlightedGridIndex = -1;
    }

    grid.innerHTML = items.map((p, idx) => {
      const minThreshold = Number(p.minStock) || 0;
      const isLow = minThreshold > 0 && p.currentStock <= minThreshold && p.currentStock > 0;
      const isOut = p.currentStock <= 0;
      const wsPrice = p.wholesalePrice || p.sellingPrice;
      const isHighlighted = idx === this.highlightedGridIndex;
      const cartItem = this.cart.find(it => Number(it.productId) === Number(p.id));
      const cartBadgeText = cartItem ? `✓ ${this.formatWeightShort(cartItem.qty, cartItem.unit)}` : '';

      return `
        <div id="pos-grid-item-${idx}"
             onclick="POSManager.addProductById(${p.id})"
             class="pos-product-card group relative bg-slate-800/80 hover:bg-slate-750 active:scale-[0.97] border ${
               isHighlighted ? 'ring-2 sm:ring-4 ring-sky-400 border-sky-400 bg-sky-950/90 scale-[1.02] shadow-lg shadow-sky-500/25' : 'border-slate-700/80 hover:border-sky-500'
             } rounded-2xl p-2.5 sm:p-3 flex flex-col justify-between cursor-pointer transition-all duration-150 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-sky-950/40 select-none">
          
          <!-- Enter Shortcut Pill -->
          <span class="pos-enter-pill absolute top-1.5 right-1.5 bg-sky-500 text-slate-950 text-[9px] font-black px-1.5 py-0.5 rounded-full shadow animate-pulse ${
            isHighlighted ? '' : 'hidden'
          }">↵ ENTER</span>

          <div>
            <div class="flex items-start justify-between gap-1 mb-1">
              <span class="text-[9px] sm:text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-700/80 text-slate-300">
                ${p.unit || 'pcs'}
              </span>
              <span class="text-[9px] sm:text-[10px] font-mono px-1.5 py-0.5 rounded font-bold ${
                isOut ? 'bg-rose-900/80 text-rose-300 border border-rose-700' :
                isLow ? 'bg-amber-900/80 text-amber-300 border border-amber-700' :
                'bg-emerald-950/80 text-emerald-300'
              }">
                ${isOut ? 'Out of Stock' : `${p.currentStock} ${p.unit}`}
              </span>
            </div>
            <h4 class="font-bold text-slate-100 text-xs leading-snug group-hover:text-sky-300 transition line-clamp-2">
              ${p.name}
              ${p.nameSi && p.nameSi !== p.name ? `<span class="text-[10px] sm:text-[11px] text-sky-400 font-normal block mt-0.5 font-sans">(${p.nameSi})</span>` : ''}
            </h4>
            <div class="flex items-center justify-between gap-1 mt-1">
              <div class="text-[9px] sm:text-[10px] text-slate-400 font-mono truncate">${p.sku}</div>
              <button type="button"
                      data-product-id="${p.id}"
                      onclick="event.stopPropagation(); POSManager.openQuickWeightModalForProductId(${p.id})"
                      class="pos-in-cart-badge shrink-0 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-[10px] font-mono font-black px-1.5 py-0.5 rounded-full shadow border border-emerald-300/60 transition cursor-pointer ${
                        cartItem ? '' : 'hidden'
                      }"
                      title="Tap to change qty / weight">${cartBadgeText}</button>
            </div>
          </div>
          
          <!-- Price Box (Retail & Wholesale) -->
          <div class="mt-2 pt-1.5 border-t border-slate-700/60 flex items-center justify-between text-[11px] font-mono">
            <div>
              <span class="text-[9px] text-slate-400 block">${window.I18n ? I18n.t('retailTag') : 'Retail'}</span>
              <span class="font-extrabold text-sky-400 text-xs sm:text-sm">${formatLKR(p.sellingPrice)}</span>
            </div>
            <div class="text-right">
              <span class="text-[9px] text-amber-400/80 block">${window.I18n ? I18n.t('wholesaleTag') : 'Wholesale'}</span>
              <span class="font-bold text-amber-300 text-[10px] sm:text-xs">${formatLKR(wsPrice)}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  },

  // Checkout & Payment Modal Flow
  openPaymentModal() {
    if (this.cart.length === 0) {
      alert('Cart is empty. Please add items before checkout.');
      return;
    }

    const totals = this.calculateTotals();
    const modal = document.getElementById('checkoutPaymentModal');
    const grandTotalEl = document.getElementById('payModalGrandTotal');
    const tenderInput = document.getElementById('payTenderAmount');

    if (grandTotalEl) grandTotalEl.textContent = formatLKR(totals.grandTotal);
    if (tenderInput) {
      tenderInput.value = totals.grandTotal;
    }

    this.selectedPaymentMethod = 'cash';
    this.setPaymentMethod('cash');

    modal.classList.remove('hidden');
    if (tenderInput) {
      tenderInput.focus();
      tenderInput.select();
    }
  },

  setPaymentMethod(method) {
    this.selectedPaymentMethod = method;
    const totals = this.calculateTotals();
    const tenderInput = document.getElementById('payTenderAmount');

    document.querySelectorAll('.pay-method-btn').forEach(btn => {
      if (btn.getAttribute('data-method') === method) {
        btn.classList.add('bg-sky-600', 'text-white', 'border-sky-400');
        btn.classList.remove('bg-slate-800', 'text-slate-300', 'border-slate-700');
      } else {
        btn.classList.remove('bg-sky-600', 'text-white', 'border-sky-400');
        btn.classList.add('bg-slate-800', 'text-slate-300', 'border-slate-700');
      }
    });

    const creditWarning = document.getElementById('payCreditWarning');
    if (method === 'credit') {
      if (tenderInput) tenderInput.value = totals.grandTotal;
      if (!this.selectedCustomer) {
        if (creditWarning) {
          creditWarning.classList.remove('hidden');
          creditWarning.textContent = '⚠️ Customer must be attached to issue Store Credit!';
        }
      } else {
        if (creditWarning) {
          creditWarning.classList.remove('hidden');
          creditWarning.textContent = `Credit will be added to ${this.selectedCustomer.name}'s account. Current Credit: ${formatLKR(this.selectedCustomer.creditBalance || 0)}`;
        }
      }
    } else if (method === 'card' || method === 'bank') {
      if (tenderInput) tenderInput.value = totals.grandTotal;
      if (creditWarning) creditWarning.classList.add('hidden');
    } else {
      if (creditWarning) creditWarning.classList.add('hidden');
    }

    this.calculateChange();
  },

  setTenderPreset(amount) {
    const totals = this.calculateTotals();
    const tenderInput = document.getElementById('payTenderAmount');
    if (!tenderInput) return;

    if (amount === 'exact') {
      tenderInput.value = totals.grandTotal;
    } else {
      tenderInput.value = amount;
    }
    this.calculateChange();
  },

  calculateChange() {
    const totals = this.calculateTotals();
    const tenderInput = document.getElementById('payTenderAmount');
    const changeEl = document.getElementById('payChangeAmount');
    const payBtn = document.getElementById('confirmPaymentBtn');
    const splitNotice = document.getElementById('payCreditWarning');
    const method = this.selectedPaymentMethod || 'cash';

    if (method === 'card' || method === 'bank') {
      if (changeEl) {
        changeEl.textContent = formatLKR(0);
        changeEl.className = 'text-xl font-black text-emerald-400 font-mono';
      }
      if (splitNotice) splitNotice.classList.add('hidden');
      if (payBtn) {
        payBtn.disabled = false;
        payBtn.classList.remove('opacity-50', 'cursor-not-allowed');
        payBtn.innerHTML = `Complete Sale & Print Receipt &rarr;`;
      }
      return;
    }

    if (method === 'credit') {
      if (changeEl) {
        changeEl.textContent = formatLKR(0);
        changeEl.className = 'text-xl font-black text-emerald-400 font-mono';
      }
      if (!this.selectedCustomer) {
        if (splitNotice) {
          splitNotice.classList.remove('hidden');
          splitNotice.innerHTML = `⚠️ <strong>Customer Required:</strong> Please attach a customer for Store Credit (ණය). <button type="button" onclick="CustomerManager.openCustomerSelectModal()" class="ml-2 px-2 py-0.5 bg-sky-600 text-white rounded text-[11px] font-bold underline">Select Customer</button>`;
        }
        if (payBtn) {
          payBtn.disabled = true;
          payBtn.classList.add('opacity-50', 'cursor-not-allowed');
          payBtn.innerHTML = `⚠️ Attach Customer for Credit`;
        }
      } else {
        const prevBal = Number(this.selectedCustomer.creditBalance || 0);
        const fullTotal = prevBal + totals.grandTotal;
        if (splitNotice) {
          splitNotice.classList.remove('hidden');
          splitNotice.innerHTML = `
            <div class="space-y-1">
              <div class="font-bold text-amber-300">📋 Store Credit (ණයට විකිණීම) — ${this.selectedCustomer.name}</div>
              <div class="grid grid-cols-2 gap-x-3 text-[11px] font-mono">
                <span class="text-slate-300">අද බඩු මුළු ගණන:</span><span class="text-right font-bold text-slate-100">${formatLKR(totals.grandTotal)}</span>
                <span class="text-slate-300">අද ගෙවූ මුදල:</span><span class="text-right font-bold text-emerald-400">${formatLKR(0)}</span>
                <span class="text-slate-300">අද ඉතිරි ණය:</span><span class="text-right font-bold text-amber-300">${formatLKR(totals.grandTotal)}</span>
                <span class="text-slate-300">පරණ ණය ශේෂය:</span><span class="text-right font-bold text-slate-200">${formatLKR(prevBal)}</span>
                <span class="text-rose-300 font-bold border-t border-amber-800/60 pt-1 mt-0.5">මුළු ණය (Full Total):</span><span class="text-right font-black text-rose-400 border-t border-amber-800/60 pt-1 mt-0.5">${formatLKR(fullTotal)}</span>
              </div>
            </div>
          `;
        }
        if (payBtn) {
          payBtn.disabled = false;
          payBtn.classList.remove('opacity-50', 'cursor-not-allowed');
          payBtn.innerHTML = `Complete Sale on Store Credit &rarr;`;
        }
      }
      return;
    }

    // Cash / Split method
    const tender = parseFloat(tenderInput?.value) || 0;
    const diff = tender - totals.grandTotal;

    if (diff >= 0) {
      // Full Cash Payment
      if (splitNotice) splitNotice.classList.add('hidden');
      if (changeEl) {
        changeEl.textContent = formatLKR(diff);
        changeEl.className = 'text-xl font-black text-emerald-400 font-mono';
      }
      if (payBtn) {
        payBtn.disabled = false;
        payBtn.classList.remove('opacity-50', 'cursor-not-allowed');
        payBtn.innerHTML = `Complete Sale & Print Receipt &rarr;`;
      }
    } else {
      // Partial / Split Payment: Cash paid < Grand Total
      const creditDue = Math.abs(diff);
      if (this.selectedCustomer) {
        const prevBal = Number(this.selectedCustomer.creditBalance || 0);
        const fullTotal = prevBal + creditDue;
        if (splitNotice) {
          splitNotice.classList.remove('hidden');
          splitNotice.innerHTML = `
            <div class="space-y-1">
              <div class="font-bold text-amber-300">⚡ Split Payment (මිශ්‍ර ගෙවීම) — ${this.selectedCustomer.name}</div>
              <div class="grid grid-cols-2 gap-x-3 text-[11px] font-mono">
                <span class="text-slate-300">අද බඩු මුළු ගණන:</span><span class="text-right font-bold text-slate-100">${formatLKR(totals.grandTotal)}</span>
                <span class="text-slate-300">අද ගෙවූ මුදල:</span><span class="text-right font-bold text-emerald-400">${formatLKR(tender)}</span>
                <span class="text-slate-300">අද ඉතිරි ණය:</span><span class="text-right font-bold text-amber-300">${formatLKR(creditDue)}</span>
                <span class="text-slate-300">පරණ ණය ශේෂය:</span><span class="text-right font-bold text-slate-200">${formatLKR(prevBal)}</span>
                <span class="text-rose-300 font-bold border-t border-amber-800/60 pt-1 mt-0.5">මුළු ණය (Full Total):</span><span class="text-right font-black text-rose-400 border-t border-amber-800/60 pt-1 mt-0.5">${formatLKR(fullTotal)}</span>
              </div>
            </div>
          `;
        }
        if (changeEl) {
          changeEl.innerHTML = `<span class="text-xs text-slate-400">Today Credit: </span><span class="text-amber-400 font-bold">${formatLKR(creditDue)}</span> <span class="text-xs text-slate-500 ml-1">(Full: ${formatLKR(fullTotal)})</span>`;
          changeEl.className = 'text-sm font-bold text-amber-400 font-mono';
        }
        if (payBtn) {
          payBtn.disabled = false;
          payBtn.classList.remove('opacity-50', 'cursor-not-allowed');
          payBtn.innerHTML = `Complete Sale (Split: ${formatLKR(tender)} Cash + ${formatLKR(creditDue)} Credit) &rarr;`;
        }
      } else {
        if (splitNotice) {
          splitNotice.classList.remove('hidden');
          splitNotice.innerHTML = `⚠️ <strong>Partial Payment (Short by ${formatLKR(creditDue)}):</strong><br/>To put the remaining ${formatLKR(creditDue)} on Credit, please <button type="button" onclick="CustomerManager.openCustomerSelectModal()" class="px-2 py-0.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-[11px] font-bold">Attach Customer &rarr;</button>`;
        }
        if (changeEl) {
          changeEl.textContent = `Short by ${formatLKR(creditDue)}`;
          changeEl.className = 'text-sm font-bold text-rose-400 font-mono';
        }
        if (payBtn) {
          payBtn.disabled = true;
          payBtn.classList.add('opacity-50', 'cursor-not-allowed');
          payBtn.innerHTML = `⚠️ Short by ${formatLKR(creditDue)} (Attach Customer)`;
        }
      }
    }
  },

  // Finalize Sale Transaction
  async completeCheckout() {
    const totals = this.calculateTotals();
    const tenderInput = document.getElementById('payTenderAmount');
    let method = this.selectedPaymentMethod || 'cash';
    let tender = totals.grandTotal;
    let paidCash = 0;
    let creditAmount = 0;
    let changeAmount = 0;

    if (method === 'cash') {
      tender = parseFloat(tenderInput?.value) || 0;
      if (tender < totals.grandTotal) {
        if (!this.selectedCustomer) {
          alert('Tender amount cannot be less than Grand Total. If customer is paying partially, please attach a Customer first!');
          return;
        }
        // It is a split payment!
        method = 'split';
        paidCash = tender;
        creditAmount = totals.grandTotal - tender;
        changeAmount = 0;
      } else {
        paidCash = totals.grandTotal;
        creditAmount = 0;
        changeAmount = tender - totals.grandTotal;
      }
    } else if (method === 'credit') {
      if (!this.selectedCustomer) {
        alert('Please attach a customer for Store Credit transactions.');
        return;
      }
      paidCash = 0;
      creditAmount = totals.grandTotal;
      tender = 0;
      changeAmount = 0;
    } else {
      // card or bank
      paidCash = 0;
      creditAmount = 0;
      tender = totals.grandTotal;
      changeAmount = 0;
    }

    const invoiceNo = await generateInvoiceNo();
    const cashier = AuthManager.currentUser || { id: 1, fullName: 'Super Admin' };
    const currentShift = ShiftManager.activeShift;

    // 1. Save Sale record
    const saleRecord = {
      invoiceNo,
      timestamp: new Date().toISOString(),
      cashierId: cashier.id,
      cashierName: cashier.fullName,
      customerId: this.selectedCustomer?.id || null,
      customerName: this.selectedCustomer?.name || 'Walk-in Customer',
      customerPhone: this.selectedCustomer?.phone || '',
      pricingMode: this.pricingMode,
      subtotalMRP: totals.subtotalMRP,
      subtotal: totals.subtotal,
      totalSavings: totals.totalSavings,
      totalDiscount: totals.totalItemDiscounts + totals.billDiscAmt,
      tax: totals.taxAmount,
      grandTotal: totals.grandTotal,
      paymentMethod: method,
      tenderedAmount: tender,
      paidCash: paidCash,
      creditAmount: creditAmount,
      changeAmount: changeAmount,
      shiftId: currentShift?.id || null,
      status: 'completed'
    };

    const saleId = await db.sales.add(saleRecord);

    // 2. Save Sale Items and Reduce Stock in Dexie
    for (const item of this.cart) {
      await db.saleItems.add({
        saleId,
        productId: item.productId,
        productName: item.name,
        sku: item.sku,
        costPrice: item.costPrice || 0,
        markedPrice: item.markedPrice || item.price,
        price: item.price,
        qty: item.qty,
        unit: item.unit,
        discount: item.itemDiscountAmount || 0,
        total: item.total
      });

      const currentProd = await db.products.get(item.productId);
      if (currentProd) {
        const newStock = Math.max(0, currentProd.currentStock - item.qty);
        await db.products.update(item.productId, { currentStock: newStock });
      }
    }

    // 3. Customer Credit & Total Spent update
    let customerPrevBalance = null;
    let customerNewBalance = null;
    if (this.selectedCustomer) {
      let cust = await db.customers.get(this.selectedCustomer.id);
      if (!cust && !isNaN(Number(this.selectedCustomer.id))) {
        cust = await db.customers.get(Number(this.selectedCustomer.id));
      }
      if (cust) {
        customerPrevBalance = Number(cust.creditBalance || 0);
        let updatedCredit = customerPrevBalance;
        if (creditAmount > 0) {
          updatedCredit += creditAmount;
        }
        customerNewBalance = updatedCredit;
        await db.customers.update(cust.id, {
          creditBalance: updatedCredit,
          totalSpent: (cust.totalSpent || 0) + totals.grandTotal
        });
      } else {
        customerPrevBalance = Number(this.selectedCustomer.creditBalance || 0);
        customerNewBalance = customerPrevBalance + (creditAmount > 0 ? creditAmount : 0);
      }
      await db.sales.update(saleId, { customerPrevBalance, customerNewBalance });
    }

    // 4. Update Shift sales stats
    if (currentShift) {
      await ShiftManager.recordSaleInShift(saleRecord);
    }

    SoundManager.playCashDrawer();
    SoundManager.playSuccessChime();

    document.getElementById('checkoutPaymentModal').classList.add('hidden');

    this.lastCompletedSale = {
      ...saleRecord,
      id: saleId,
      customerPrevBalance,
      customerNewBalance,
      items: JSON.parse(JSON.stringify(this.cart))
    };

    this.cart = [];
    this.selectedCustomer = null;
    this.billDiscountValue = 0;
    this.renderCart();
    await this.renderProductGrid();

    // Real-time updates to Dashboard & Credit tabs
    if (window.DashboardManager) {
      DashboardManager.renderDashboard();
    }
    if (window.CustomerManager) {
      CustomerManager.renderCustomerTable();
      if (CustomerManager.renderCreditTab) CustomerManager.renderCreditTab();
    }

    await this.showReceiptModal(this.lastCompletedSale);
  },

  // Format and Display Thermal Receipt Modal with Store Logo Support
    // Helper to remove any Sinhala/Unicode characters from Thermal Receipt
  cleanReceiptText(txt) {
    if (!txt) return '';
    return String(txt)
      .replace(/\s{2,}/g, ' ')
      .trim();
  },

  // Generates Complete High-Fidelity Supermarket Thermal Receipt HTML
  buildThermalReceiptHtml(sale, settings, barcodeDataUrl) {
    const storeLogo = settings.storeLogo;
    const storeName = settings.storeName || 'MAYRA SUPER MARKET';
    const storeBranch = settings.storeBranch || '';
    const storeAddress = settings.storeAddress || '';
    const storePhone = settings.storePhone || '';
    const storeVat = settings.storeVat || '';
    const receiptFooter = settings.receiptFooter || 'Thank you for shopping with us!';

    const cleanCashier = this.cleanReceiptText(sale.cashierName) || 'Cashier';
    const cleanCustomer = this.cleanReceiptText(sale.customerName) || 'Walk-in Customer';

    const showMrp = (settings && settings.showMrp !== undefined)
      ? Boolean(settings.showMrp)
      : (typeof window.isMrpVisible === 'function' ? window.isMrpVisible() : true);

    const itemsRows = (sale.items || []).map((item, idx) => {
      const mrp = (showMrp && item.markedPrice !== undefined && item.markedPrice !== null && Number(item.markedPrice) > 0) ? Number(item.markedPrice) : 0;
      const isDiscounted = mrp > 0 && mrp > item.price;
      const cleanItemName = this.cleanReceiptText(item.name || item.productName) || 'Item';
      const cleanUnit = this.cleanReceiptText(item.unit) || 'pcs';
      const itemDisc = Number(item.itemDiscountAmount || 0);

      return `
        <tr style="border-bottom: 1px dashed #000;">
          <td style="padding: 2px 0; vertical-align: top; text-align: left;">
            <div style="font-weight: 600; color: #000; line-height: 1.25; font-size: 11px;">${idx + 1}. ${cleanItemName}</div>
            ${isDiscounted ? `<div style="font-size: 9.5px; color: #000; font-weight: 600; text-decoration: line-through; margin-top: 0px;">MRP: ${mrp.toFixed(2)}</div>` : ''}
          </td>
          <td style="padding: 2px 1px; vertical-align: top; text-align: center; white-space: nowrap; font-weight: 600; font-size: 11px;">
            ${item.qty} <span style="font-size: 9.5px; color: #000; font-weight: 600;">${cleanUnit}</span>
          </td>
          <td style="padding: 2px 1px; vertical-align: top; text-align: right; white-space: nowrap; font-weight: 600; font-size: 11px;">
            <div>${Number(item.price || 0).toFixed(2)}</div>
            ${itemDisc > 0 ? `<div style="font-size: 9.5px; font-weight: 700; color: #000;">-${itemDisc.toFixed(2)}</div>` : ''}
          </td>
          <td style="padding: 2px 3px 2px 0; vertical-align: top; text-align: right; white-space: nowrap; font-weight: 700; font-size: 11.5px;">
            ${Number(item.total || 0).toFixed(2)}
          </td>
        </tr>
      `;
    }).join('');

    let paymentHtml = '';
    const creditAmt = Number(sale.creditAmount || 0);
    const actualCashPaid = (sale.paidCash !== undefined && sale.paidCash !== null)
      ? Number(sale.paidCash)
      : (sale.paymentMethod === 'credit' ? 0
        : (sale.paymentMethod === 'split' && creditAmt > 0)
          ? Math.max(0, Number(sale.grandTotal || 0) - creditAmt)
          : Number(sale.tenderedAmount || 0));

    const hasNewBal = sale.customerNewBalance !== undefined && sale.customerNewBalance !== null;
    const addedCredit = creditAmt || (sale.paymentMethod === 'credit' ? Number(sale.grandTotal || 0) : 0);
    const prevBal = (sale.customerPrevBalance !== undefined && sale.customerPrevBalance !== null)
      ? Number(sale.customerPrevBalance)
      : (hasNewBal ? Math.max(0, Number(sale.customerNewBalance) - addedCredit) : null);

    if (sale.paymentMethod === 'credit' || (creditAmt > 0 && actualCashPaid <= 0)) {
      // 1. FULL STORE CREDIT SALE
      paymentHtml = `
        <div style="display:flex; justify-content:space-between; padding-top:3px; font-weight: 700;">
          <span style="text-transform:uppercase;">Method:</span>
          <strong>CREDIT</strong>
        </div>
        <div style="display:flex; justify-content:space-between; font-weight: 600;">
          <span>Paid Today:</span>
          <span>${formatLKR(0)}</span>
        </div>
        <div style="display:flex; justify-content:space-between; font-weight: 700;">
          <span>Today Credit Added:</span>
          <span>${formatLKR(addedCredit)}</span>
        </div>
        ${prevBal !== null ? `
          <div style="display:flex; justify-content:space-between; font-weight: 600;">
            <span>Prev. Credit Balance:</span>
            <span>${formatLKR(prevBal)}</span>
          </div>
        ` : ''}
        ${hasNewBal ? `
          <div style="display:flex; justify-content:space-between; font-size:11.5px; font-weight:800; border-top:1px dashed #000; padding-top:2px; margin-top:2px;">
            <span>Full Total Balance Due:</span>
            <strong>${formatLKR(sale.customerNewBalance)}</strong>
          </div>
        ` : ''}
      `;
    } else if (sale.paymentMethod === 'split' || (creditAmt > 0 && actualCashPaid > 0)) {
      // 2. SPLIT PAYMENT (Part Cash, Part Credit)
      paymentHtml = `
        <div style="display:flex; justify-content:space-between; padding-top:3px; font-weight: 700;">
          <span style="text-transform:uppercase;">Method:</span>
          <strong>SPLIT (Cash + Credit)</strong>
        </div>
        <div style="display:flex; justify-content:space-between; font-weight: 700;">
          <span>Paid Today (Cash):</span>
          <span>${formatLKR(actualCashPaid)}</span>
        </div>
        <div style="display:flex; justify-content:space-between; font-weight: 700;">
          <span>Today Remaining Credit:</span>
          <span>${formatLKR(creditAmt)}</span>
        </div>
        ${prevBal !== null ? `
          <div style="display:flex; justify-content:space-between; font-weight: 600;">
            <span>Prev. Credit Balance:</span>
            <span>${formatLKR(prevBal)}</span>
          </div>
        ` : ''}
        ${hasNewBal ? `
          <div style="display:flex; justify-content:space-between; font-size:11.5px; font-weight:800; border-top:1px dashed #000; padding-top:2px; margin-top:2px;">
            <span>Full Total Balance Due:</span>
            <strong>${formatLKR(sale.customerNewBalance)}</strong>
          </div>
        ` : ''}
      `;
    } else {
      // 3. REGULAR PAYMENT (Cash, Card, QR)
      const custCreditBalance = Number(sale.customerNewBalance || 0);
      paymentHtml = `
        <div style="display:flex; justify-content:space-between; padding-top:3px; font-weight: 700;">
          <span style="text-transform:uppercase;">Payment (${sale.paymentMethod || 'Cash'}):</span>
          <span>${formatLKR(sale.tenderedAmount || sale.grandTotal)}</span>
        </div>
        ${sale.paymentMethod === 'cash' ? `
          <div style="display:flex; justify-content:space-between; font-weight: 600;">
            <span>Change Returned:</span>
            <span>${formatLKR(sale.changeAmount || 0)}</span>
          </div>
        ` : ''}
        ${sale.customerId && custCreditBalance > 0 ? `
          <div style="display:flex; justify-content:space-between; font-size:11px; font-weight:700; border-top:1px dashed #000; padding-top:2px; margin-top:2px;">
            <span>Customer Credit Balance:</span>
            <strong>${formatLKR(custCreditBalance)}</strong>
          </div>
        ` : ''}
      `;
    }

    return `
      <!-- Store Header -->
      <div style="text-align: center; padding-bottom: 4px; border-bottom: 1.5px solid #000;">
        ${storeLogo ? `<img src="${storeLogo}" style="max-height: 52px; max-width: 180px; display: block; margin: 0 auto 4px auto; object-fit: contain;" alt="Logo" />` : ''}
        <h2 style="font-size: 15px; font-weight: 700; text-transform: uppercase; margin: 0; letter-spacing: 0.5px; color: #000;">${storeName}</h2>
        ${storeBranch ? `<div style="font-size: 11px; font-weight: 600; color: #000; margin-top: 1px;">${storeBranch}</div>` : ''}
        ${storeAddress ? `<div style="font-size: 11px; font-weight: 600; color: #000; line-height: 1.3;">${storeAddress}</div>` : ''}
        ${storePhone ? `<div style="font-size: 11px; font-weight: 600; color: #000;">Tel: ${storePhone}</div>` : ''}
        ${storeVat ? `<div style="font-size: 11px; font-weight: 600;">VAT Reg: ${storeVat}</div>` : ''}
      </div>

      <!-- Invoice Details -->
      <div style="padding: 3px 0; font-size: 11px; font-weight: 600; border-bottom: 1.5px solid #000; line-height: 1.35;">
        <div style="display: flex; justify-content: space-between;">
          <span>Invoice No:</span>
          <strong style="font-weight: 700; font-size: 11.5px;">${sale.invoiceNo}</strong>
        </div>
        <div style="display: flex; justify-content: space-between;">
          <span>Date/Time:</span>
          <span>${new Date(sale.timestamp).toLocaleString()}</span>
        </div>
        <div style="display: flex; justify-content: space-between;">
          <span>Cashier:</span>
          <span>${cleanCashier}</span>
        </div>
        <div style="display: flex; justify-content: space-between;">
          <span>Customer:</span>
          <span>${cleanCustomer}</span>
        </div>
      </div>

      <!-- Items Table -->
      <div style="padding: 2px 0; border-bottom: 1.5px solid #000;">
        <table style="width: 100%; border-collapse: collapse; font-size: 11px; font-family: inherit;">
          <thead>
            <tr style="border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; font-size: 10.5px; font-weight: 700; text-transform: uppercase;">
              <th style="padding: 2.5px 0; text-align: left; width: 42%;"># ITEM</th>
              <th style="padding: 2.5px 1px; text-align: center; width: 17%;">QTY</th>
              <th style="padding: 2.5px 1px; text-align: right; width: 19%;">PRICE</th>
              <th style="padding: 2.5px 3px 2.5px 0; text-align: right; width: 22%;">TOTAL</th>
            </tr>
          </thead>
          <tbody>
            ${itemsRows}
          </tbody>
        </table>
      </div>

      <!-- Financial Totals -->
      <div style="padding-top: 3px; font-size: 11px; font-weight: 600; line-height: 1.35; padding-right: 3px;">
        ${showMrp && sale.subtotalMRP && sale.subtotalMRP > sale.grandTotal ? `
          <div style="display: flex; justify-content: space-between; color: #000; font-weight: 600; padding: 1px 0;">
            <span>Subtotal (MRP Value):</span>
            <span style="text-decoration: line-through;">${formatLKR(sale.subtotalMRP)}</span>
          </div>
        ` : ''}
        <div style="display: flex; justify-content: space-between; font-weight: 600; padding: 1px 0;">
          <span>Subtotal:</span>
          <span>${formatLKR(sale.subtotal)}</span>
        </div>
        ${sale.totalDiscount > 0 ? `
          <div style="display: flex; justify-content: space-between; font-weight: 700; padding: 1px 0;">
            <span>Total Discount:</span>
            <span>-${formatLKR(sale.totalDiscount)}</span>
          </div>
        ` : ''}
        ${sale.tax > 0 ? `
          <div style="display: flex; justify-content: space-between; font-weight: 600; padding: 1px 0;">
            <span>Tax / VAT:</span>
            <span>${formatLKR(sale.tax)}</span>
          </div>
        ` : ''}

        <!-- GRAND TOTAL -->
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 14px; font-weight: 800; border-top: 2px solid #000; border-bottom: 2px solid #000; padding: 3px 1px; margin: 3px 0;">
          <span>GRAND TOTAL:</span>
          <span style="font-size: 14px; font-weight: 800;">${formatLKR(sale.grandTotal)}</span>
        </div>

        ${(() => {
          const receiptSavings = showMrp ? Number(sale.totalSavings || 0) : Number(sale.totalDiscount || 0);
          return receiptSavings > 0 ? `
          <div style="border: 1.5px solid #000; padding: 3px; margin: 4px 0; text-align: center; font-size: 11px; font-weight: 700; background: #fff;">
            ** YOU SAVED: ${formatLKR(receiptSavings)} **
          </div>
        ` : '';
        })()}

        ${paymentHtml}
      </div>

      <!-- Footer & Barcode -->
      <div style="text-align: center; padding-top: 3px; margin-top: 3px; border-top: 1.5px solid #000; font-size: 10.5px; font-weight: 600;">
        ${receiptFooter ? `<div style="font-weight: 600; margin-bottom: 4px;">${receiptFooter}</div>` : ''}
        ${barcodeDataUrl ? `<img src="${barcodeDataUrl}" style="max-height: 40px; display: block; margin: 4px auto 0 auto;" alt="Barcode" />` : ''}
        <div style="font-size: 9px; font-weight: 700; margin-top: 4px; color: #000; letter-spacing: 0.3px; border-top: 0.5px dashed #000; padding-top: 3px;">
          Powered by DSK POS | 078-5705966
        </div>
      </div>
    `;
  },

  // Format and Display Thermal Receipt Modal with Store Logo Support
  async showReceiptModal(sale) {
    if (!sale) return;

    if (sale.customerId && (sale.customerNewBalance === undefined || sale.customerNewBalance === null)) {
      try {
        let cust = await db.customers.get(sale.customerId);
        if (!cust && !isNaN(Number(sale.customerId))) cust = await db.customers.get(Number(sale.customerId));
        if (cust) {
          sale = { ...sale, customerNewBalance: Number(cust.creditBalance || 0) };
        }
      } catch (e) {
        console.warn('Could not load customer credit balance for receipt:', e);
      }
    }

    const storeLogo = await getSetting('store_logo', null);
    const storeName = this.cleanReceiptText(await getSetting('store_name', ''));
    const storeBranch = this.cleanReceiptText(await getSetting('store_branch', ''));
    const storeAddress = this.cleanReceiptText(await getSetting('store_address', ''));
    const storePhone = this.cleanReceiptText(await getSetting('store_phone', ''));
    const storeVat = this.cleanReceiptText(await getSetting('store_vat_no', ''));
    const receiptFooterRaw = await getSetting('receipt_footer', '');
    const isLankaPOSFooter = receiptFooterRaw && (
      receiptFooterRaw.includes('LankaPOS') || 
      receiptFooterRaw.includes('Retail Suite') || 
      receiptFooterRaw.includes('retail suite') ||
      receiptFooterRaw.includes('Offline Retail')
    );
    const receiptFooter = isLankaPOSFooter ? 'Thank you for shopping with us!' : this.cleanReceiptText(receiptFooterRaw);
    const thermalWidth = await getSetting('thermal_width', '80mm');
    const showMrp = (typeof window.syncMrpSettingFromDb === 'function')
      ? await syncMrpSettingFromDb()
      : (typeof window.isMrpVisible === 'function' ? window.isMrpVisible() : true);

    // Generate Barcode PNG Data URL using JsBarcode
    let barcodeDataUrl = '';
    try {
      const canvas = document.createElement('canvas');
      if (window.JsBarcode) {
        JsBarcode(canvas, sale.invoiceNo, {
          format: 'CODE128',
          width: 1.5,
          height: 38,
          displayValue: true,
          fontSize: 10,
          margin: 2
        });
        barcodeDataUrl = canvas.toDataURL('image/png');
      }
    } catch (e) {
      console.warn('Barcode generation warning:', e);
    }

    this.currentReceiptSettings = {
      storeLogo, storeName, storeBranch, storeAddress, storePhone, storeVat, receiptFooter, thermalWidth, barcodeDataUrl, showMrp
    };
    this.currentReceiptSale = sale;
    if (window.SMSManager) {
      SMSManager.currentReceiptContext = { type: 'sale', sale };
    }

    const htmlContent = this.buildThermalReceiptHtml(sale, this.currentReceiptSettings, barcodeDataUrl);

    const previewContainer = document.getElementById('receiptPreviewContent');
    if (previewContainer) previewContainer.innerHTML = htmlContent;

    const printArea = document.getElementById('thermalReceiptPrintArea');
    if (printArea) {
      printArea.innerHTML = htmlContent;
      if (thermalWidth === '58mm') {
        document.body.classList.add('printer-58mm');
      } else {
        document.body.classList.remove('printer-58mm');
      }
    }

    document.getElementById('receiptModal').classList.remove('hidden');

    const autoPrint = await getSetting('auto_print_receipt', false);
    if (autoPrint === true || autoPrint === 'true') {
      this.printThermalReceipt();
    }
  },

  printThermalReceipt() {
    const sale = this.currentReceiptSale || this.lastCompletedSale;
    const settings = this.currentReceiptSettings || {};
    const barcodeDataUrl = settings.barcodeDataUrl || '';
    const thermalHtml = sale ? this.buildThermalReceiptHtml(sale, settings, barcodeDataUrl) : (document.getElementById('thermalReceiptPrintArea')?.innerHTML || '');

    // Detect mobile device — window.open() is blocked on mobile browsers
    const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || window.innerWidth < 768;

    if (isMobile) {
      // Mobile: inject receipt into a full-screen print overlay and use window.print()
      let overlay = document.getElementById('mobilePrintOverlay');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'mobilePrintOverlay';
        overlay.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:99999;overflow:auto;padding:8mm;display:flex;flex-direction:column;align-items:center;';
        document.body.appendChild(overlay);
      }
      overlay.innerHTML = thermalHtml;
      document.body.classList.add('printing-receipt');
      setTimeout(() => {
        window.print();
        setTimeout(() => {
          document.body.classList.remove('printing-receipt');
          overlay.innerHTML = '';
          overlay.style.display = 'none';
        }, 1200);
      }, 120);
      return;
    }

    // Desktop: open dedicated high-resolution print window
    const printWin = window.open('', '_blank', 'width=380,height=600,top=100,left=100');
    if (!printWin) {
      // Popup blocked even on desktop — fallback
      document.body.classList.add('printing-receipt');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-receipt'), 1000);
      return;
    }

    const is58mm = (settings.thermalWidth === '58mm');
    const receiptWidth = is58mm ? '48mm' : '70mm';
    const baseFontSize = is58mm ? '10px' : '11px';
    const openScript = '<' + 'script>';
    const closeScript = '<' + '/script>';
    const closeBody = '<' + '/body>';
    const closeHtml = '<' + '/html>';

    printWin.document.open();
    printWin.document.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Receipt ${sale?.invoiceNo || ''}</title>
<style>
  @page {
    margin: 0;
    size: auto;
  }
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    color: #000000 !important;
  }
  body {
    background: #ffffff;
    color: #000000 !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Sinhala", "Iskoola Pota", Arial, sans-serif;
    font-size: ${baseFontSize};
    font-weight: 600;
    line-height: 1.3;
    width: ${receiptWidth};
    max-width: ${receiptWidth};
    margin: 0 auto;
    padding: 2mm 3mm 5mm 2mm;
    overflow-x: hidden;
  }
  span, div, td, th, p, strong, h1, h2, h3 { color: #000000 !important; }
  strong, h1, h2, h3, th { font-weight: 700 !important; }
  table { width: 100%; border-collapse: collapse; font-family: inherit; font-size: inherit; }
  th, td { font-family: inherit; font-size: inherit; }
  img { max-width: 100%; display: block; }
</style>
</head>
<body>
${thermalHtml}
${openScript}
  window.onload = function() {
    setTimeout(function() {
      window.focus();
      window.print();
      setTimeout(function() { window.close(); }, 600);
    }, 50);
  };
${closeScript}
${closeBody}
${closeHtml}`);
    printWin.document.close();
  },

  async openSalesHistoryModal() {
    const modal = document.getElementById('salesHistoryModal');
    if (!modal) return;

    modal.classList.remove('hidden');
    const searchInput = document.getElementById('salesHistorySearchInput');
    if (searchInput) searchInput.value = '';
    await this.renderSalesHistory();
  },

  async filterSalesHistory(query) {
    await this.renderSalesHistory(query);
  },

  async renderSalesHistory(filterQuery = '') {
    const listContainer = document.getElementById('salesHistoryList');
    if (!listContainer) return;

    let sales = await db.sales.orderBy('timestamp').reverse().toArray();
    
    if (filterQuery) {
      const q = filterQuery.toLowerCase().trim();
      sales = sales.filter(s => 
        (s.invoiceNo && s.invoiceNo.toLowerCase().includes(q)) ||
        (s.customerName && s.customerName.toLowerCase().includes(q)) ||
        (s.cashierName && s.cashierName.toLowerCase().includes(q)) ||
        (s.paymentMethod && s.paymentMethod.toLowerCase().includes(q))
      );
    }

    if (sales.length === 0) {
      listContainer.innerHTML = `<div class="text-xs text-slate-500 text-center py-6">No sales invoices found.</div>`;
      return;
    }

    listContainer.innerHTML = sales.map(s => {
      const dateStr = new Date(s.timestamp).toLocaleDateString();
      const timeStr = new Date(s.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `
        <div onclick="POSManager.showSaleDetailsForReturn('${s.id}')" class="p-2.5 bg-slate-900 hover:bg-slate-850 border border-slate-800 hover:border-sky-500/60 rounded-xl cursor-pointer transition">
          <div class="flex items-center justify-between">
            <span class="font-mono font-bold text-sky-400 text-xs">${s.invoiceNo}</span>
            <span class="font-mono font-bold text-emerald-400 text-xs">${formatLKR(s.grandTotal)}</span>
          </div>
          <div class="flex items-center justify-between text-[11px] text-slate-400 mt-1">
            <span>${dateStr} ${timeStr}</span>
            <span class="uppercase text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 font-semibold">${s.paymentMethod}</span>
          </div>
          <div class="text-[10px] text-slate-500 mt-0.5 truncate">
            Cashier: ${s.cashierName || 'Cashier'} &bull; Customer: ${s.customerName || 'Walk-in'}
          </div>
        </div>
      `;
    }).join('');
  },

  async showSaleDetailsForReturn(saleId) {
    const pane = document.getElementById('salesHistoryDetailsPane');
    if (!pane) return;

    let sale = await db.sales.get(saleId);
    if (!sale && !isNaN(Number(saleId))) sale = await db.sales.get(Number(saleId));
    if (!sale) {
      sale = (await db.sales.toArray()).find(s => s.id == saleId || s.invoiceNo === saleId);
    }
    if (!sale) return;

    let items = await db.saleItems.where('saleId').equals(sale.id).toArray();
    if (!items || items.length === 0) {
      items = (await db.saleItems.toArray()).filter(it => it.saleId == sale.id || String(it.saleId) === String(sale.id) || (sale.invoiceNo && it.invoiceNo === sale.invoiceNo));
    }
    const existingReturns = await db.returns.where('invoiceNo').equals(sale.invoiceNo).toArray();

    const dateStr = new Date(sale.timestamp).toLocaleString();

    pane.innerHTML = `
      <div class="flex flex-col h-full min-h-0 space-y-3">
        <!-- Sale Header Details -->
        <div class="flex items-center justify-between pb-2 border-b border-slate-800 shrink-0">
          <div>
            <div class="flex items-center gap-2">
              <span class="font-mono font-extrabold text-sky-400 text-sm">${sale.invoiceNo}</span>
              <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-800 text-slate-300">${sale.paymentMethod}</span>
            </div>
            <div class="text-[11px] text-slate-400">${dateStr} &bull; Cashier: <strong>${sale.cashierName || 'Cashier'}</strong></div>
            <div class="text-[11px] text-slate-400">Customer: <strong>${sale.customerName || 'Walk-in Customer'}</strong></div>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button onclick="POSManager.reprintPastReceipt('${sale.id}')" class="px-2.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white font-bold rounded-xl text-xs transition flex items-center gap-1 shadow-md shadow-sky-600/30">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
              <span>Reprint</span>
            </button>
            <button onclick="POSManager.sendPastInvoiceSms('${sale.id}')" class="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-xs transition flex items-center gap-1 shadow-md shadow-indigo-600/30" title="Send Invoice via SMS">
              <span>📲</span> <span>SMS</span>
            </button>
            <button onclick="POSManager.editInvoice('${sale.id}')" class="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl text-xs transition flex items-center gap-1 shadow-md shadow-amber-600/30" title="Edit bill / Load into Cart for re-billing">
              <span>✏️</span> <span>Edit</span>
            </button>
            <button onclick="POSManager.deleteInvoice('${sale.id}')" class="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs transition flex items-center gap-1 shadow-md shadow-rose-600/30" title="Delete Mistaken Invoice Permanently">
              <span>🗑️</span> <span>Delete</span>
            </button>
          </div>
        </div>

        <!-- Sale Items List -->
        <div class="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
          <div class="text-xs font-bold text-slate-300 uppercase">Purchased Items</div>
          <table class="w-full text-left text-xs">
            <thead>
              <tr class="text-[10px] text-slate-500 uppercase border-b border-slate-800">
                <th class="py-1.5">Item</th>
                <th class="py-1.5 text-center">Qty</th>
                <th class="py-1.5 text-right">Price</th>
                <th class="py-1.5 text-right">Total</th>
                <th class="py-1.5 text-center">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800/60 font-medium">
              ${items.map(item => `
                <tr class="text-slate-200">
                  <td class="py-2 pr-2">
                    <div class="font-bold">${item.productName}</div>
                    <div class="text-[10px] text-slate-500 font-mono">SKU: ${item.sku || '---'}</div>
                  </td>
                  <td class="py-2 text-center font-mono">${item.qty} ${item.unit || 'pcs'}</td>
                  <td class="py-2 text-right font-mono">${formatLKR(item.price)}</td>
                  <td class="py-2 text-right font-mono font-bold text-sky-400">${formatLKR(item.total)}</td>
                  <td class="py-2 text-center">
                    <button onclick="POSManager.promptReturnItem('${sale.id}', '${item.id}')" class="px-2 py-1 bg-amber-950/80 hover:bg-amber-900 border border-amber-700 text-amber-300 rounded-lg text-[11px] font-bold transition">
                      🔄 Return
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          ${existingReturns.length > 0 ? `
            <div class="mt-4 pt-3 border-t border-slate-800">
              <div class="text-xs font-bold text-rose-400 uppercase mb-1">Processed Returns for this Invoice</div>
              <div class="space-y-1">
                ${existingReturns.map(r => `
                  <div class="p-2 bg-rose-950/30 border border-rose-900/60 rounded-xl text-xs flex justify-between items-center text-rose-200 font-mono">
                    <div>
                      <strong>${r.returnNo}</strong> &bull; Item: ${r.productName} (Qty: ${r.qty})
                      <div class="text-[10px] text-slate-400 font-sans">Reason: ${r.reason} &bull; Type: ${r.refundType}</div>
                    </div>
                    <div class="font-bold text-rose-400">-${formatLKR(r.totalRefund)}</div>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>

        <!-- Totals Summary Footer -->
        <div class="p-3 bg-slate-900 border border-slate-800 rounded-xl font-mono text-xs space-y-1 shrink-0">
          <div class="flex justify-between text-slate-400"><span>Subtotal:</span><span>${formatLKR(sale.subtotal)}</span></div>
          ${sale.totalDiscount > 0 ? `<div class="flex justify-between text-emerald-400"><span>Discount:</span><span>-${formatLKR(sale.totalDiscount)}</span></div>` : ''}
          ${sale.tax > 0 ? `<div class="flex justify-between text-slate-400"><span>Tax / VAT:</span><span>${formatLKR(sale.tax)}</span></div>` : ''}
          <div class="flex justify-between text-sm font-bold text-sky-400 border-t border-slate-800 pt-1">
            <span>Grand Total:</span>
            <span>${formatLKR(sale.grandTotal)}</span>
          </div>
        </div>
      </div>
    `;
  },

  // ==========================================
  // INVOICE DELETION & EDIT / RECALL TO CART
  // ==========================================
  async deleteInvoice(saleId) {
    let sale = await db.sales.get(saleId);
    if (!sale && !isNaN(Number(saleId))) sale = await db.sales.get(Number(saleId));
    if (!sale) {
      sale = (await db.sales.toArray()).find(s => s.id == saleId || s.invoiceNo === saleId);
    }
    if (!sale) {
      alert('බිල්පත සොයාගත නොහැක! (Invoice not found)');
      return;
    }

    const confirmMsg = `⚠️ අවවාදයයි (Warning):\n\nමෙම බිල (${sale.invoiceNo}) සම්පූර්ණයෙන්ම මකා දමනවාද?\n\n- විකුණන ලද භාණ්ඩ නැවත Inventory Stock එකට එකතු වේ.\n- ණය බිලක් නම් පාරිභෝගිකයාගේ ණය ශේෂයෙන් අඩු වේ.\n\nමෙය ආපසු හැරවිය නොහැක.`;
    if (!confirm(confirmMsg)) return;

    try {
      // 1. Reverse stock for each item in saleItems
      let items = await db.saleItems.where('saleId').equals(sale.id).toArray();
      if (!items || items.length === 0) {
        items = (await db.saleItems.toArray()).filter(it => it.saleId == sale.id || String(it.saleId) === String(sale.id) || (sale.invoiceNo && it.invoiceNo === sale.invoiceNo));
      }

      for (const item of items) {
        if (item.productId) {
          const prod = await db.products.get(item.productId);
          if (prod) {
            const restoredStock = Math.round(((prod.currentStock || 0) + Number(item.qty || 0)) * 100) / 100;
            await db.products.update(item.productId, { currentStock: restoredStock });
          }
        }
        try { await db.saleItems.delete(item.id); } catch (e) {}
      }

      // 2. Reverse customer credit if this was a credit sale or customer attached
      if (sale.customerId) {
        let cust = await db.customers.get(sale.customerId);
        if (!cust && !isNaN(Number(sale.customerId))) cust = await db.customers.get(Number(sale.customerId));
        if (cust) {
          const reversedDue = Number(sale.creditAmount || (sale.paymentMethod === 'credit' ? sale.grandTotal : 0) || 0);
          const newBal = Math.max(0, Math.round(((cust.creditBalance || 0) - reversedDue) * 100) / 100);
          const newSpent = Math.max(0, Math.round(((cust.totalSpent || 0) - (Number(sale.grandTotal) || 0)) * 100) / 100);
          await db.customers.update(cust.id, { creditBalance: newBal, totalSpent: newSpent });
        }
      }

      // 3. Delete returns associated with this invoice
      const retItems = await db.returns.where('invoiceNo').equals(sale.invoiceNo).toArray();
      for (const r of retItems) {
        try { await db.returns.delete(r.id); } catch (e) {}
      }

      // 4. Delete the sale record itself
      await db.sales.delete(sale.id);
      try { if (sale.id !== saleId) await db.sales.delete(saleId); } catch (e) {}
      try { await db.sales.delete(Number(saleId)); } catch (e) {}

      // 5. Audit log
      try {
        await db.stockAdjustments.add({
          date: new Date().toISOString(),
          productId: 0,
          productName: `Invoice Deleted: ${sale.invoiceNo}`,
          type: 'in',
          qty: 0,
          reason: `Mistaken Invoice ${sale.invoiceNo} deleted by ${AuthManager.currentUser?.username || 'admin'}`,
          user: AuthManager.currentUser?.username || 'admin'
        });
      } catch (e) {}

      if (window.SoundManager) SoundManager.playSuccessChime();
      alert(`බිල (${sale.invoiceNo}) සාර්ථකව මකා දමා stock යාවත්කාලීන කරන ලදී! (Invoice deleted and stock restored)`);

      await this.renderSalesHistory();
      const detailsPane = document.getElementById('salesHistoryDetailsPane');
      if (detailsPane) {
        detailsPane.innerHTML = `<div class="flex-1 flex items-center justify-center text-xs text-slate-500 text-center p-6">Invoice ${sale.invoiceNo} deleted successfully.</div>`;
      }
      await this.renderProductGrid();
      if (window.CustomerManager) {
        CustomerManager.renderCustomerTable();
        CustomerManager.renderCreditTab();
      }
      if (window.DashboardManager) {
        DashboardManager.renderDashboard();
      }
    } catch (err) {
      console.error('Error deleting invoice:', err);
      alert('Error deleting invoice: ' + err.message);
    }
  },

  async editInvoice(saleId) {
    let sale = await db.sales.get(saleId);
    if (!sale && !isNaN(Number(saleId))) sale = await db.sales.get(Number(saleId));
    if (!sale) {
      sale = (await db.sales.toArray()).find(s => s.id == saleId || s.invoiceNo === saleId);
    }
    if (!sale) {
      alert('බිල්පත සොයාගත නොහැක! (Invoice not found)');
      return;
    }

    const ask = confirm(`බිල (${sale.invoiceNo}) සංස්කරණය සඳහා නැවත POS Billing Cart එකට ගන්නද?\n\n[OK] ක්ලික් කළහොත්:\n1. මෙම පැරණි බිලෙහි Stock & Credit ආපසු හැරවේ.\n2. සියලුම භාණ්ඩ POS තිරයට පැමිණෙන අතර, ඔබට අවශ්‍ය පරිදි අඩු/වැඩි කර අලුතින් නිවැරදි බිල නිකුත් කළ හැක.`);
    if (!ask) return;

    try {
      let items = await db.saleItems.where('saleId').equals(sale.id).toArray();
      if (!items || items.length === 0) {
        items = (await db.saleItems.toArray()).filter(it => it.saleId == sale.id || String(it.saleId) === String(sale.id) || (sale.invoiceNo && it.invoiceNo === sale.invoiceNo));
      }

      // 1. Reverse stock
      for (const item of items) {
        if (item.productId) {
          const prod = await db.products.get(item.productId);
          if (prod) {
            const restoredStock = Math.round(((prod.currentStock || 0) + Number(item.qty || 0)) * 100) / 100;
            await db.products.update(item.productId, { currentStock: restoredStock });
          }
        }
        try { await db.saleItems.delete(item.id); } catch (e) {}
      }

      // 2. Reverse customer credit if credit or attached
      if (sale.customerId) {
        let cust = await db.customers.get(sale.customerId);
        if (!cust && !isNaN(Number(sale.customerId))) cust = await db.customers.get(Number(sale.customerId));
        if (cust) {
          const reversedDue = Number(sale.creditAmount || (sale.paymentMethod === 'credit' ? sale.grandTotal : 0) || 0);
          const newBal = Math.max(0, Math.round(((cust.creditBalance || 0) - reversedDue) * 100) / 100);
          const newSpent = Math.max(0, Math.round(((cust.totalSpent || 0) - (Number(sale.grandTotal) || 0)) * 100) / 100);
          await db.customers.update(cust.id, { creditBalance: newBal, totalSpent: newSpent });
        }
      }

      // 3. Delete returns associated with this invoice
      const retItems = await db.returns.where('invoiceNo').equals(sale.invoiceNo).toArray();
      for (const r of retItems) {
        try { await db.returns.delete(r.id); } catch (e) {}
      }

      // 4. Delete old sale record
      await db.sales.delete(sale.id);
      try { if (sale.id !== saleId) await db.sales.delete(saleId); } catch (e) {}
      try { await db.sales.delete(Number(saleId)); } catch (e) {}

      // 5. Load items into Cart
      this.cart = items.map(it => ({
        productId: it.productId,
        sku: it.sku || '',
        name: it.productName,
        nameSi: it.nameSi || it.productName,
        unit: it.unit || 'pcs',
        price: Number(it.price) || 0,
        retailPrice: Number(it.retailPrice || it.price) || 0,
        wholesalePrice: Number(it.wholesalePrice || it.price) || 0,
        markedPrice: Number(it.markedPrice) || 0,
        qty: Number(it.qty) || 1,
        discountType: it.discountType || 'none',
        discountValue: Number(it.discountValue) || 0,
        lineDiscount: Number(it.lineDiscount) || 0,
        total: Number(it.total) || (Number(it.price) * Number(it.qty)),
        isWholesale: !!it.isWholesale
      }));

      if (sale.customerId) {
        let cust = await db.customers.get(sale.customerId);
        if (!cust && !isNaN(Number(sale.customerId))) cust = await db.customers.get(Number(sale.customerId));
        this.selectedCustomer = cust || {
          id: sale.customerId,
          name: sale.customerName,
          phone: sale.customerPhone || ''
        };
      } else {
        this.selectedCustomer = null;
      }

      document.getElementById('salesHistoryModal')?.classList.add('hidden');
      if (window.App) App.switchTab('pos');
      this.renderCart();
      this.updateCustomerSelectionUI();
      if (window.SoundManager) SoundManager.playSuccessChime();
      alert(`බිල (${sale.invoiceNo}) POS Cart එකට ගන්නා ලදී. දැන් අවශ්‍ය සංශෝධන සිදුකර බිල නැවත ලබා දෙන්න.`);
    } catch (err) {
      console.error('Error recalling invoice to cart:', err);
      alert('Error: ' + err.message);
    }
  },

  async promptReturnItem(saleId, itemId) {
    let sale = await db.sales.get(saleId);
    if (!sale && !isNaN(Number(saleId))) sale = await db.sales.get(Number(saleId));
    if (!sale) {
      sale = (await db.sales.toArray()).find(s => s.id == saleId || s.invoiceNo === saleId);
    }
    if (!sale) return;

    let item = await db.saleItems.get(itemId);
    if (!item && !isNaN(Number(itemId))) item = await db.saleItems.get(Number(itemId));
    if (!item) return;
    if (!item || !sale) return;

    AuthManager.requireAdminAuth({
      actionName: 'Process Return / Refund',
      actionDesc: `Authorize return/refund for invoice ${sale.invoiceNo} (${item.productName})`,
      requiredPerm: 'allowReturns',
      onAuthorized: async () => {
        const returnQtyStr = prompt(`Process Return for:\n${item.productName}\nSold Qty: ${item.qty} ${item.unit}\n\nEnter Return Quantity:`, '1');
        if (returnQtyStr === null) return;

        const returnQty = parseFloat(returnQtyStr);
        if (isNaN(returnQty) || returnQty <= 0 || returnQty > item.qty) {
          alert(`Invalid quantity! Must be between 0.01 and ${item.qty}`);
          return;
        }

        const reason = prompt('Reason for Return:\n1. Damaged / Defective\n2. Customer Change of Mind\n3. Expired / Quality Issue\n4. Incorrect Item', 'Customer Change of Mind') || 'Returned';

        const refundType = confirm('Refund Cash to Customer?\n\nClick [OK] for Cash Refund\nClick [Cancel] for Store Credit / Exchange') ? 'Cash Refund' : 'Store Credit / Exchange';

        await this.executeReturnItem(sale, item, returnQty, reason, refundType);
      }
    });
  },

  async executeReturnItem(sale, item, returnQty, reason, refundType) {
    const unitPrice = item.price;
    const totalRefund = unitPrice * returnQty;
    const returnNo = await generateReturnNo();

    // 1. Record Return in Dexie
    await db.returns.add({
      returnNo,
      invoiceNo: sale.invoiceNo,
      saleId: sale.id,
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      qty: returnQty,
      unitPrice,
      totalRefund,
      reason,
      refundType,
      customerId: sale.customerId,
      cashierId: AuthManager.currentUser?.id || 1,
      cashierName: AuthManager.currentUser?.fullName || 'Cashier',
      date: new Date().toISOString()
    });

    // 2. Restore Stock in Products Table
    const product = await db.products.get(item.productId);
    if (product) {
      await db.products.update(item.productId, {
        currentStock: (product.currentStock || 0) + returnQty
      });
    }

    // 3. Log Stock Adjustment
    await db.stockAdjustments.add({
      date: new Date().toISOString(),
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      type: 'add',
      qty: returnQty,
      reason: `Customer Return: ${returnNo} (${reason})`,
      userId: AuthManager.currentUser?.id || 1
    });

    SoundManager.playSuccessChime();
    alert(`Return processed successfully!\nReturn No: ${returnNo}\nRefund Amount: ${formatLKR(totalRefund)}\nStock restored: +${returnQty} ${item.unit || 'pcs'}`);

    await this.showSaleDetailsForReturn(sale.id);
  },

  async reprintPastReceipt(saleId) {
    let sale = await db.sales.get(saleId);
    if (!sale && !isNaN(Number(saleId))) sale = await db.sales.get(Number(saleId));
    if (!sale) {
      sale = (await db.sales.toArray()).find(s => s.id == saleId || s.invoiceNo === saleId);
    }
    if (!sale) return;

    let items = await db.saleItems.where('saleId').equals(sale.id).toArray();
    if (!items || items.length === 0) {
      items = (await db.saleItems.toArray()).filter(it => it.saleId == sale.id || String(it.saleId) === String(sale.id) || (sale.invoiceNo && it.invoiceNo === sale.invoiceNo));
    }
    const fullSale = {
      ...sale,
      items: items.map(it => ({
        name: it.productName,
        sku: it.sku,
        unit: it.unit || 'pcs',
        costPrice: it.costPrice,
        markedPrice: it.markedPrice || it.price,
        price: it.price,
        qty: it.qty,
        discount: it.discount || 0,
        total: it.total
      }))
    };

    await this.showReceiptModal(fullSale);
  },

  async sendPastInvoiceSms(saleId) {
    if (!window.SMSManager) return;
    let sale = await db.sales.get(saleId);
    if (!sale && !isNaN(Number(saleId))) sale = await db.sales.get(Number(saleId));
    if (!sale) {
      sale = (await db.sales.toArray()).find(s => s.id == saleId || s.invoiceNo === saleId);
    }
    if (!sale) return;

    let items = await db.saleItems.where('saleId').equals(sale.id).toArray();
    if (!items || items.length === 0) {
      items = (await db.saleItems.toArray()).filter(it => it.saleId == sale.id || String(it.saleId) === String(sale.id) || (sale.invoiceNo && it.invoiceNo === sale.invoiceNo));
    }
    const fullSale = {
      ...sale,
      items: items.map(it => ({
        name: it.productName,
        sku: it.sku,
        unit: it.unit || 'pcs',
        costPrice: it.costPrice,
        markedPrice: it.markedPrice || it.price,
        price: it.price,
        qty: it.qty,
        discount: it.discount || 0,
        total: it.total
      }))
    };

    await SMSManager.openSaleInvoiceSmsModal(fullSale);
  }
};

window.POSManager = POSManager;
