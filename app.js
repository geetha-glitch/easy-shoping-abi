(() => {
  "use strict";
  const STORAGE_KEY = "easyShoping_products";
  const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
  const MAX_IMAGE_SIDE = 900;
  const PLACEHOLDER_IMG = "data:image/svg+xml," + encodeURIComponent("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"400\" height=\"400\" viewBox=\"0 0 400 400\"><rect fill=\"#f5f5f5\" width=\"400\" height=\"400\"/><path fill=\"#cbd5e1\" d=\"M120 280l50-80 40 60 70-120 90 140H120z\"/><circle fill=\"#94a3b8\" cx=\"160\" cy=\"150\" r=\"28\"/></svg>");
  let products = [];
  let searchQuery = "";
  let searchDebounce = null;
  let editingId = null;
  let pendingImageDataUrl = null;
  const els = {
    grid: document.getElementById("productGrid"),
    emptyState: document.getElementById("emptyState"),
    noResultsState: document.getElementById("noResultsState"),
    searchInput: document.getElementById("searchInput"),
    overlay: document.getElementById("overlay"),
    panel: document.getElementById("managerPanel"),
    managerToggle: document.getElementById("managerToggle"),
    managerClose: document.getElementById("managerClose"),
    managerProductList: document.getElementById("managerProductList"),
    form: document.getElementById("productForm"),
    editId: document.getElementById("editId"),
    fieldName: document.getElementById("fieldName"),
    fieldImageFile: document.getElementById("fieldImageFile"),
    imagePreview: document.getElementById("imagePreview"),
    imagePreviewHint: document.getElementById("imagePreviewHint"),
    fieldDesc: document.getElementById("fieldDesc"),
    fieldBuy: document.getElementById("fieldBuy"),
    formSubmit: document.getElementById("formSubmit"),
    formCancelEdit: document.getElementById("formCancelEdit"),
    formHeading: document.getElementById("formHeading"),
  };
  function safeParse(raw) {
    try {
      const data = JSON.parse(raw);
      return Array.isArray(data) ? data : [];
    } catch {
      return null;
    }
  }
  function loadProducts() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null || raw === "") {
        products = [];
        return;
      }
      const parsed = safeParse(raw);
      if (parsed === null) {
        products = [];
        alert("Saved product data was unreadable. Starting with an empty list.");
        localStorage.removeItem(STORAGE_KEY);
        return;
      }
      products = parsed.filter(isValidProductShape);
    } catch {
      products = [];
      alert("Could not load products. Starting fresh.");
    }
  }
  function isValidProductShape(p) {
    return p && typeof p.id === "string" && typeof p.name === "string" && typeof p.imageUrl === "string" && typeof p.description === "string" && typeof p.buyLink === "string";
  }
  function saveProducts() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
      return true;
    } catch (e) {
      const quota =
        e && (e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014);
      alert(
        quota
          ? "Storage is full. Try fewer products, smaller photos, or remove old items."
          : "Could not save products. Storage may be full or disabled."
      );
      console.error(e);
      return false;
    }
  }
  function generateId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }
  function compressImageFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        if (typeof dataUrl !== "string") {
          reject(new Error("read"));
          return;
        }
        const img = new Image();
        img.onload = () => {
          let w = img.naturalWidth;
          let h = img.naturalHeight;
          if (!w || !h) {
            resolve(dataUrl);
            return;
          }
          const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(w, h));
          w = Math.round(w * scale);
          h = Math.round(h * scale);
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          try {
            const jpeg = canvas.toDataURL("image/jpeg", 0.82);
            resolve(jpeg.length < dataUrl.length ? jpeg : dataUrl);
          } catch {
            resolve(dataUrl);
          }
        };
        img.onerror = () => reject(new Error("img"));
        img.src = dataUrl;
      };
      reader.onerror = () => reject(reader.error || new Error("read"));
      reader.readAsDataURL(file);
    });
  }
  function showPreview(dataUrl) {
    els.imagePreview.src = dataUrl;
    els.imagePreview.hidden = false;
    els.imagePreviewHint.hidden = true;
  }
  function resetImageField() {
    pendingImageDataUrl = null;
    if (els.fieldImageFile) els.fieldImageFile.value = "";
    els.imagePreview.removeAttribute("src");
    els.imagePreview.hidden = true;
    els.imagePreviewHint.hidden = false;
  }
  function validateBuyLink(value) {
    const t = value.trim();
    if (!t) {
      alert("Buy link is required.");
      return null;
    }
    const lower = t.toLowerCase();
    if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
      alert("Buy link must start with http:// or https://");
      return null;
    }
    try {
      const u = new URL(t);
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        alert("Buy link must use http or https.");
        return null;
      }
      return u.href;
    } catch {
      alert("Buy link is not valid.");
      return null;
    }
  }
  function validateRequired(label, value) {
    const t = value.trim();
    if (!t) {
      alert(label + " is required.");
      return null;
    }
    return t;
  }
  function setImageFallback(img) {
    img.onerror = function () {
      img.onerror = null;
      img.src = PLACEHOLDER_IMG;
    };
  }
  function getFilteredProducts() {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products.slice();
    return products.filter((p) => {
      const name = (p.name || "").toLowerCase();
      const desc = (p.description || "").toLowerCase();
      return name.includes(q) || desc.includes(q);
    });
  }
  function renderProductGrid() {
    const list = getFilteredProducts();
    els.grid.textContent = "";
    const showEmpty = products.length === 0;
    const showNoResults = products.length > 0 && list.length === 0;
    els.emptyState.hidden = !showEmpty;
    els.noResultsState.hidden = !showNoResults;
    if (showEmpty || showNoResults) return;
    const frag = document.createDocumentFragment();
    list.forEach((p, index) => {
      const card = document.createElement("article");
      card.className = "product-card product-card--enter";
      card.style.animationDelay = Math.min(index, 12) * 40 + "ms";
      const wrap = document.createElement("div");
      wrap.className = "product-card__img-wrap";
      const img = document.createElement("img");
      img.className = "product-card__img";
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.src = p.imageUrl || PLACEHOLDER_IMG;
      setImageFallback(img);
      wrap.appendChild(img);
      const body = document.createElement("div");
      body.className = "product-card__body";
      const nameEl = document.createElement("h2");
      nameEl.className = "product-card__name";
      nameEl.textContent = p.name;
      const descEl = document.createElement("p");
      descEl.className = "product-card__desc";
      descEl.textContent = p.description;
      const buyWrap = document.createElement("div");
      buyWrap.className = "product-card__buy";
      const buyBtn = document.createElement("a");
      buyBtn.className = "btn btn--primary";
      buyBtn.href = p.buyLink;
      buyBtn.target = "_blank";
      buyBtn.rel = "noopener noreferrer";
      buyBtn.textContent = "Buy Now";
      buyWrap.appendChild(buyBtn);
      body.appendChild(nameEl);
      body.appendChild(descEl);
      body.appendChild(buyWrap);
      card.appendChild(wrap);
      card.appendChild(body);
      frag.appendChild(card);
    });
    els.grid.appendChild(frag);
  }
  function renderManagerList() {
    els.managerProductList.textContent = "";
    if (products.length === 0) {
      const li = document.createElement("li");
      const p = document.createElement("p");
      p.className = "manager-list__empty";
      p.textContent = "No products yet. Add one below.";
      li.appendChild(p);
      els.managerProductList.appendChild(li);
      return;
    }
    const frag = document.createDocumentFragment();
    products.forEach((p) => {
      const li = document.createElement("li");
      li.className = "manager-item";
      const thumb = document.createElement("img");
      thumb.className = "manager-item__thumb";
      thumb.alt = "";
      thumb.loading = "lazy";
      thumb.src = p.imageUrl || PLACEHOLDER_IMG;
      setImageFallback(thumb);
      const info = document.createElement("div");
      info.className = "manager-item__info";
      const title = document.createElement("p");
      title.className = "manager-item__name";
      title.textContent = p.name;
      info.appendChild(title);
      const actions = document.createElement("div");
      actions.className = "manager-item__actions";
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn--ghost btn--small";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", () => startEdit(p.id));
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn--ghost btn--small btn--danger";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => deleteProduct(p.id));
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      li.appendChild(thumb);
      li.appendChild(info);
      li.appendChild(actions);
      frag.appendChild(li);
    });
    els.managerProductList.appendChild(frag);
  }
  function startEdit(id) {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    editingId = id;
    els.editId.value = id;
    els.fieldName.value = p.name;
    els.fieldDesc.value = p.description;
    els.fieldBuy.value = p.buyLink;
    pendingImageDataUrl = null;
    if (els.fieldImageFile) els.fieldImageFile.value = "";
    if (p.imageUrl) {
      els.imagePreview.src = p.imageUrl;
      els.imagePreview.hidden = false;
      els.imagePreviewHint.hidden = true;
    } else {
      resetImageField();
    }
    els.formHeading.textContent = "Edit product";
    els.formSubmit.textContent = "Update product";
    els.formCancelEdit.hidden = false;
  }
  function cancelEdit() {
    editingId = null;
    els.editId.value = "";
    els.form.reset();
    resetImageField();
    els.formHeading.textContent = "Add product";
    els.formSubmit.textContent = "Save product";
    els.formCancelEdit.hidden = true;
  }
  function deleteProduct(id) {
    if (!confirm("Delete this product?")) return;
    products = products.filter((p) => p.id !== id);
    if (editingId === id) cancelEdit();
    saveProducts();
    renderProductGrid();
    renderManagerList();
  }
  function openPanel() {
    els.overlay.hidden = false;
    els.panel.hidden = false;
    els.overlay.setAttribute("aria-hidden", "false");
    requestAnimationFrame(() => {
      els.overlay.classList.add("is-visible");
      els.panel.classList.add("is-open");
    });
    document.body.classList.add("panel-open");
    els.managerToggle.setAttribute("aria-expanded", "true");
    renderManagerList();
    els.managerClose.focus();
  }
  function closePanel() {
    els.overlay.classList.remove("is-visible");
    els.panel.classList.remove("is-open");
    els.managerToggle.setAttribute("aria-expanded", "false");
    document.body.classList.remove("panel-open");
    const done = () => {
      els.overlay.hidden = true;
      els.panel.hidden = true;
      els.overlay.setAttribute("aria-hidden", "true");
      els.overlay.removeEventListener("transitionend", done);
    };
    els.overlay.addEventListener("transitionend", done);
    setTimeout(done, 350);
  }
  function togglePanel() {
    if (els.panel.classList.contains("is-open")) closePanel();
    else openPanel();
  }
  els.form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = validateRequired("Product name", els.fieldName.value);
    if (name === null) return;
    let imageUrl;
    if (editingId) {
      const prev = products.find((x) => x.id === editingId);
      if (pendingImageDataUrl !== null) {
        imageUrl = pendingImageDataUrl;
      } else if (prev && prev.imageUrl) {
        imageUrl = prev.imageUrl;
      } else {
        alert("Please choose a photo from your device.");
        return;
      }
    } else {
      if (!pendingImageDataUrl) {
        alert("Please choose a photo from your device.");
        return;
      }
      imageUrl = pendingImageDataUrl;
    }
    const description = validateRequired("Description", els.fieldDesc.value);
    if (description === null) return;
    const buyLink = validateBuyLink(els.fieldBuy.value);
    if (buyLink === null) return;
    const id = editingId || generateId();
    const existing = products.findIndex((p) => p.id === id);
    const item = { id, name, imageUrl, description, buyLink };
    if (existing >= 0) products[existing] = item;
    else products.push(item);
    if (!saveProducts()) return;
    cancelEdit();
    renderProductGrid();
    renderManagerList();
  });
  els.formCancelEdit.addEventListener("click", cancelEdit);
  els.searchInput.addEventListener("input", () => {
    if (searchDebounce) clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      searchQuery = els.searchInput.value;
      renderProductGrid();
    }, 150);
  });
  els.managerToggle.addEventListener("click", togglePanel);
  els.managerClose.addEventListener("click", closePanel);
  els.overlay.addEventListener("click", closePanel);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && els.panel.classList.contains("is-open")) closePanel();
  });
  els.fieldImageFile.addEventListener("change", async () => {
    const input = els.fieldImageFile;
    const file = input.files && input.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Please choose an image file (JPEG, PNG, WebP, etc.).");
      input.value = "";
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      alert("That file is too large. Use an image under 15 MB.");
      input.value = "";
      return;
    }
    try {
      pendingImageDataUrl = await compressImageFile(file);
      showPreview(pendingImageDataUrl);
    } catch (err) {
      alert("Could not read that image. Try another photo.");
      console.error(err);
      input.value = "";
      pendingImageDataUrl = null;
    }
  });
  loadProducts();
  renderProductGrid();
  renderManagerList();
})();
