// Noor Foods home page: live stats, featured products and aisles.
// Uses the helpers defined in app.js (api, fetchAllProducts, formatPrice, ...).

const FEATURED_COUNT = 8;

// A stable colour per category, so the same aisle always looks the same.
function hueFor(id) {
  return (Number(id) * 47 + 140) % 360;
}

function setStat(name, value) {
  const node = document.querySelector(`[data-stat="${name}"]`);
  if (node) node.textContent = Number(value).toLocaleString("en-PK");
}

function productCard(product, categoryName, index) {
  const card = el("article", "product-card");
  card.dataset.tilt = "12";
  card.style.setProperty("--i", index);
  card.style.setProperty("--hue", hueFor(product.category_id));

  const art = el("div", "card-art");
  art.setAttribute("aria-hidden", "true");
  art.append(el("span", "", product.name.charAt(0).toUpperCase()));

  const body = el("div", "card-body");
  const foot = el("div", "card-foot");
  foot.append(el("span", "price", formatPrice(product.unit_price)), badge(describeStock(product), stockTone(product)));
  body.append(el("span", "card-kicker", categoryName || "Noor Foods"), el("h3", "", product.name), foot);

  card.append(art, body);
  return card;
}

function aisleTile(category, count, index) {
  const tile = el("a", "aisle");
  tile.href = "products.html";
  tile.dataset.tilt = "10";
  tile.style.setProperty("--i", index);
  tile.style.setProperty("--hue", hueFor(category.category_id));

  const icon = el("span", "tile", category.name.charAt(0).toUpperCase());
  icon.setAttribute("aria-hidden", "true");
  const text = el("span");
  text.append(el("strong", "", category.name), el("small", "", `${count} product${count === 1 ? "" : "s"}`));
  tile.append(icon, text);
  return tile;
}

// Hero still-life: the top three products as stacked cards.
function renderShowcase(picks, names) {
  document.querySelectorAll(".showcase-card").forEach(slot => {
    const product = picks[Number(slot.dataset.slot)];
    if (!product) {
      slot.remove();
      return;
    }
    slot.style.setProperty("--hue", hueFor(product.category_id));
    const art = el("div", "showcase-art");
    art.append(el("span", "", product.name.charAt(0).toUpperCase()));
    const foot = el("div", "card-foot");
    foot.append(el("span", "price", formatPrice(product.unit_price)));
    if (slot.classList.contains("is-main")) foot.append(badge(describeStock(product), stockTone(product)));
    slot.replaceChildren(
      art,
      el("span", "card-kicker", names.get(product.category_id) || "Noor Foods"),
      el("h3", "", product.name),
      foot,
    );
    slot.classList.add("is-filled");
  });
}

// In-stock products first, then the best stocked, so the shelf looks full.
function pickFeatured(products) {
  return [...products]
    .sort((a, b) => canBeOrdered(b) - canBeOrdered(a) || b.stock_quantity - a.stock_quantity)
    .slice(0, FEATURED_COUNT);
}

async function loadHome() {
  const status = document.getElementById("featured-status");
  const featured = document.getElementById("featured");

  try {
    const [products, categories] = await Promise.all([fetchAllProducts(), api("/categories")]);
    const names = new Map(categories.map(c => [c.category_id, c.name]));

    setStat("products", products.length);
    setStat("categories", categories.length);
    setStat("in-stock", products.filter(canBeOrdered).length);

    const picks = pickFeatured(products);
    renderShowcase(picks, names);
    featured.replaceChildren(...picks.map((p, i) => productCard(p, names.get(p.category_id), i)));
    if (!picks.length) {
      status.hidden = false;
      status.textContent = "No products yet. Add some on the Products page.";
    }

    const counts = new Map();
    products.forEach(p => counts.set(p.category_id, (counts.get(p.category_id) || 0) + 1));
    document
      .getElementById("aisles")
      .replaceChildren(...categories.map((c, i) => aisleTile(c, counts.get(c.category_id) || 0, i)));
  } catch (err) {
    featured.replaceChildren();
    status.hidden = false;
    status.classList.add("is-error");
    status.textContent = `Couldn’t reach the Noor Foods API. ${err.message}`;
  }
}

loadHome();
