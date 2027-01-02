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
      card.dataset.productId = String(product.id || "");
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
  const live = card.dataset.live === "true" && Boolean(card.dataset.productId);
  document.getElementById("productModalNote").textContent = live
    ? "Add this approved listing to your cart. Checkout submits an order request; payment is not enabled yet."
    : "This is an illustrative preview, not a confirmed product for sale.";
  const addButton = document.getElementById("addToCart");
  addButton.hidden = !live;
  addButton.dataset.productId = live ? card.dataset.productId : "";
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


// Basic cart and order-request checkout. Payment is deliberately not activated.
const CART_KEY = "bhadexDropsCartV1";
const cartModal = document.getElementById("cartModal");
let cart = [];
try { cart = JSON.parse(localStorage.getItem(CART_KEY) || "[]"); if (!Array.isArray(cart)) cart = []; } catch { cart = []; }
function saveCart(){ try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch {} }
function money(minor){ return "GHS " + (Number(minor || 0)/100).toFixed(2); }
function renderCart(){
  const host=document.getElementById("cartItems"); host.replaceChildren(); let total=0; let count=0;
  cart.forEach(item=>{total+=item.priceMinor*item.quantity;count+=item.quantity;const row=document.createElement("div");row.className="cart-line";const name=document.createElement("strong");name.textContent=item.title;const price=document.createElement("span");price.textContent=money(item.priceMinor)+" each";const qty=document.createElement("div");qty.className="cart-qty";const minus=document.createElement("button");minus.type="button";minus.textContent="−";minus.onclick=()=>changeQty(item.id,-1);const number=document.createElement("span");number.textContent=String(item.quantity);const plus=document.createElement("button");plus.type="button";plus.textContent="+";plus.onclick=()=>changeQty(item.id,1);const remove=document.createElement("button");remove.type="button";remove.className="remove-item";remove.textContent="Remove";remove.onclick=()=>{cart=cart.filter(x=>x.id!==item.id);saveCart();renderCart()};qty.append(minus,number,plus,remove);row.append(name,price,qty);host.append(row)});
  document.getElementById("cartCount").textContent=String(count);document.getElementById("cartTotal").textContent="Total: "+money(total);document.getElementById("checkoutForm").hidden=!cart.length; if(!cart.length){const p=document.createElement("p");p.textContent="Your cart is empty. Add an approved product to get started.";host.append(p)}
}
function changeQty(id,delta){const item=cart.find(x=>x.id===id);if(!item)return;item.quantity+=delta;if(item.quantity<1)cart=cart.filter(x=>x.id!==id);else if(item.quantity>5)item.quantity=5;saveCart();renderCart()}
function openCart(){renderCart();cartModal.hidden=false;cartModal.setAttribute("aria-hidden","false");document.body.classList.add("modal-open")}
function closeCart(){cartModal.hidden=true;cartModal.setAttribute("aria-hidden","true");document.body.classList.remove("modal-open")}
document.getElementById("addToCart")?.addEventListener("click",()=>{const id=document.getElementById("addToCart").dataset.productId;const card=productCards.find(c=>c.dataset.productId===id);if(!id||!card)return;let item=cart.find(x=>x.id===id);if(item){if(item.quantity<5)item.quantity++}else cart.push({id,title:card.querySelector(".product-info h3")?.textContent||"Product",priceMinor:Math.round(Number((card.dataset.price||"").split(" ").pop())*100),quantity:1});saveCart();renderCart();closeProductModal();openCart()});
document.getElementById("openCart")?.addEventListener("click",openCart);
cartModal?.addEventListener("click",e=>{if(e.target.closest("[data-cart-close]"))closeCart()});
renderCart();
document.getElementById("checkoutForm")?.addEventListener("submit",async e=>{e.preventDefault();if(!cart.length)return;const form=e.currentTarget;const button=document.getElementById("placeOrder");const out=document.getElementById("orderConfirmation");button.disabled=true;out.textContent="Submitting your order request…";const data=Object.fromEntries(new FormData(form).entries());data.items=cart.map(({id,quantity})=>({id,quantity}));try{const response=await fetch(apiBase+"/api/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error||"Order request failed");cart=[];saveCart();renderCart();form.reset();out.textContent=result.message+" Your reference: "+result.reference+" · Total: "+money(result.totalMinor)+". Keep the reference to track your order."; }catch(err){out.textContent=err.message}finally{button.disabled=false}});
document.getElementById("trackingForm")?.addEventListener("submit",async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget).entries());const out=document.getElementById("trackingStatus");out.textContent="Checking…";try{const url=apiBase+"/api/order-status?reference="+encodeURIComponent(data.reference)+"&phone="+encodeURIComponent(data.phone);const response=await fetch(url);const result=await response.json();if(!response.ok)throw new Error(result.error||"Could not find order");out.textContent="Status: "+result.order.status.replaceAll("_"," ")+" · Payment: "+result.order.payment_status.replaceAll("_"," ")+" · Tracking: "+(result.order.tracking_reference||"Not assigned yet");}catch(err){out.textContent=err.message}});
