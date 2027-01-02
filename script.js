const menuToggle = document.getElementById("menuToggle");
const mainNav = document.getElementById("mainNav");

if (menuToggle && mainNav) {
  menuToggle.addEventListener("click", () => {
    const isOpen = mainNav.classList.toggle("open");
    menuToggle.setAttribute("aria-expanded", String(isOpen));
    menuToggle.setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");
    menuToggle.textContent = isOpen ? "×" : "☰";
  });

  mainNav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      mainNav.classList.remove("open");
      menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.setAttribute("aria-label", "Open navigation");
      menuToggle.textContent = "☰";
    });
  });
}

// If the optional promotional video is not uploaded yet, keep the designed
// background visible rather than showing a broken media control.
const heroVideo = document.querySelector(".hero-video");
if (heroVideo) {
  heroVideo.addEventListener("error", () => {
    heroVideo.style.display = "none";
  });
}


// Search and category filters for the non-purchasable preview catalogue.
const productSearch = document.getElementById("productSearch");
const filterButtons = Array.from(document.querySelectorAll(".filter-chip"));
const productCards = Array.from(document.querySelectorAll(".product-card"));
const catalogueEmpty = document.getElementById("catalogueEmpty");
const productModal = document.getElementById("productModal");
let activeCategory = "all";

function updateCatalogue() {
  const query = (productSearch?.value || "").trim().toLowerCase();
  let visibleCount = 0;
  productCards.forEach((card) => {
    const matchesCategory = activeCategory === "all" || card.dataset.category === activeCategory;
    const matchesSearch = (card.dataset.name || "").includes(query) || card.textContent.toLowerCase().includes(query);
    const visible = matchesCategory && matchesSearch;
    card.hidden = !visible;
    if (visible) visibleCount += 1;
  });
  if (catalogueEmpty) catalogueEmpty.hidden = visibleCount !== 0;
}

filterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    activeCategory = button.dataset.filter || "all";
    filterButtons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle("active", selected);
      item.setAttribute("aria-pressed", String(selected));
    });
    updateCatalogue();
  });
});
productSearch?.addEventListener("input", updateCatalogue);


// Keep every catalogue tile visual even if a remote image is unavailable.
document.querySelectorAll(".product-image img").forEach((img) => {
  img.addEventListener("error", () => {
    const fallback = document.createElement("div");
    fallback.className = "image-placeholder";
    fallback.textContent = "Product image unavailable";
    img.replaceWith(fallback);
  }, { once: true });
});

// Load approved catalogue items from the BHADEX DROPS Worker.
const productGrid = document.getElementById("productGrid");
const apiBase = "https://bhadex-drops.boatengsetorwu2.workers.dev";
async function loadLiveProducts() {
  if (!productGrid) return;
  try {
    const response = await fetch(apiBase + "/api/products");
    if (!response.ok) return;
    const payload = await response.json();
    (payload.products || []).forEach((product) => {
      const card = document.createElement("article");
      card.className = "product-card";
      card.dataset.category = product.category || "";
      card.dataset.name = String(product.title || "").toLowerCase();
      card.dataset.description = String(product.description || "Discover this find at BHADEX DROPS.");
      card.dataset.price = product.currency + " " + (Number(product.price_minor || 0) / 100).toFixed(2);
      card.dataset.image = String(product.image_url || "");
      card.dataset.live = "true";
      const imageWrap = document.createElement("div");
      imageWrap.className = "product-image";
      const image = document.createElement("img");
      image.loading = "lazy";
      image.alt = String(product.title || "Product");
      if (/^https:\/\//i.test(String(product.image_url || ""))) {
        image.src = product.image_url;
        image.addEventListener("error", () => {
          const fallback = document.createElement("div");
          fallback.className = "image-placeholder";
          fallback.textContent = "Product image unavailable";
          image.replaceWith(fallback);
        }, { once: true });
      } else {
        const fallback = document.createElement("div");
        fallback.className = "image-placeholder";
        fallback.textContent = "Product image unavailable";
        image.replaceWith(fallback);
      }
      const category = document.createElement("span");
      category.textContent = String(product.category || "DISCOVER").toUpperCase();
      imageWrap.append(image, category);
      const info = document.createElement("div");
      info.className = "product-info";
      const title = document.createElement("h3");
      title.textContent = product.title || "Product";
      const description = document.createElement("p");
      description.textContent = product.description || "Discover this find at BHADEX DROPS.";
      const price = document.createElement("small");
      price.textContent = product.currency + " " + (Number(product.price_minor || 0) / 100).toFixed(2);
      info.append(title, description, price);
      card.append(imageWrap, info);
      productGrid.prepend(card);
      productCards.push(card);
    });
    updateCatalogue();
    const label = document.querySelector(".coming-label");
    if (label && payload.products && payload.products.length) label.textContent = "LIVE CATALOGUE";
  } catch {
    // Keep the static preview visible if the API is temporarily unavailable.
  }
}
loadLiveProducts();


// Open a simple details panel when a product card is selected.
function closeProductModal() {
  if (!productModal) return;
  productModal.hidden = true;
  productModal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("modal-open");
}
productGrid?.addEventListener("click", (event) => {
  const card = event.target.closest(".product-card");
  if (!card || card.hidden || !productModal) return;
  const title = card.querySelector(".product-info h3")?.textContent || "Product details";
  const description = card.dataset.description || card.querySelector(".product-info p")?.textContent || "Illustrative preview item.";
  const price = card.dataset.price || (card.querySelector(".product-info small")?.textContent || "Preview only");
  const imageUrl = card.dataset.image || card.querySelector(".product-image img")?.src || "";
  document.getElementById("productModalTitle").textContent = title;
  document.getElementById("productModalDescription").textContent = description;
  document.getElementById("productModalPrice").textContent = price;
  document.getElementById("productModalNote").textContent = card.dataset.live === "true"
    ? "This product is listed for discovery. Ordering and checkout are not available yet."
    : "This is an illustrative preview, not a confirmed product for sale.";
  const imageBox = document.getElementById("productModalImage");
  imageBox.replaceChildren();
  if (imageUrl && /^https:\/\//i.test(imageUrl)) {
    const img = document.createElement("img");
    img.src = imageUrl;
    img.alt = title;
    img.addEventListener("error", () => { imageBox.textContent = "Product image unavailable"; }, { once: true });
    imageBox.append(img);
  } else imageBox.textContent = "Product image unavailable";
  productModal.hidden = false;
  productModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");
  productModal.querySelector(".product-modal-close")?.focus();
});
productModal?.addEventListener("click", (event) => {
  if (event.target.closest("[data-modal-close]")) closeProductModal();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeProductModal();
});
