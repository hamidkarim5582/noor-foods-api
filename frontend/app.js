// Noor Foods frontend: lists records from the API and saves new ones from each form.

// When the page is served by the API itself (under /store/), talk to the same origin.
// Otherwise assume the API is running locally.
const BASE_URL = window.location.pathname.startsWith("/store/")
  ? window.location.origin
  : "http://127.0.0.1:8000";

const PAGE_SIZE = 100;

// ---------- API helpers ----------

function errorMessage(body, statusCode) {
  const detail = body && body.detail;
  if (Array.isArray(detail)) {
    // FastAPI validation errors: [{ loc: [...], msg: "..." }, ...]
    return detail.map(item => `${item.loc.at(-1)}: ${item.msg}`).join(". ");
  }
  return detail || `API error ${statusCode}`;
}

async function api(path, options = {}) {
  const res = await fetch(BASE_URL + path, options);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(errorMessage(body, res.status));
  }
  return res.json();
}

function postJSON(path, data) {
  return api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

// Products are paginated, so keep asking until a page comes back short.
async function fetchAllProducts() {
  const all = [];
  while (true) {
    const batch = await api(`/products?limit=${PAGE_SIZE}&offset=${all.length}`);
    all.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return all;
}

function fetchRecords(kind) {
  return kind === "products" ? fetchAllProducts() : api("/" + kind);
}

// ---------- Formatting ----------

function formatPrice(value) {
  return "Rs " + Number(value).toLocaleString("en-PK");
}

function describeStock(product) {
  if (product.is_discontinued) return "No longer sold";
  if (!product.stock_quantity) return "Out of stock";
  return `${product.stock_quantity} in stock`;
}

function canBeOrdered(product) {
  return !product.is_discontinued && product.stock_quantity > 0;
}

function stockTone(product) {
  if (product.is_discontinued) return "muted";
  if (!product.stock_quantity) return "bad";
  if (product.stock_quantity < 20) return "warn";
  return "good";
}

const ORDER_TONES = {
  pending: "warn",
  confirmed: "info",
  out_for_delivery: "info",
  delivered: "good",
  cancelled: "bad",
};

function formatDate(iso) {
  return new Date(iso).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short" });
}

// ---------- DOM helpers ----------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Builds one list row: [icon] title / meta ........ extras
function listRow({ icon, title, meta, extras = [] }) {
  const main = el("div", "item-main");
  main.append(el("span", "item-title", title));
  if (meta) main.append(el("span", "item-meta", meta));
  const li = el("li");
  li.append(el("span", "item-icon", icon), main, ...extras);
  return li;
}

const badge = (text, tone) => el("span", "badge " + tone, text);

// How each kind of record is shown in its list.
const renderers = {
  products: p =>
    listRow({
      icon: p.name.charAt(0).toUpperCase(),
      title: p.name,
      meta: `SKU ${p.sku}`,
      extras: [el("span", "item-price", formatPrice(p.unit_price)), badge(describeStock(p), stockTone(p))],
    }),
  orders: o =>
    listRow({
      icon: "#",
      title: `Order #${o.order_id} · ${o.customer_name}`,
      meta: o.ordered_at ? formatDate(o.ordered_at) : "",
      extras: [badge(o.status.replaceAll("_", " "), ORDER_TONES[o.status] || "muted")],
    }),
  categories: c =>
    listRow({ icon: c.name.charAt(0).toUpperCase(), title: c.name, meta: `Category ${c.category_id}` }),
};

function renderRecord(kind, record) {
  const render = renderers[kind];
  return render ? render(record) : listRow({ icon: "•", title: record.name });
}

function statusOf(section) {
  return section.querySelector('[role="status"]');
}

function setStatus(section, text, isError = false) {
  const status = statusOf(section);
  status.textContent = text;
  status.className = isError ? "is-error" : ""; // also clears any success/error colours
}

// Tailwind classes for the message shown after a save.
const MESSAGE_BASE = "rounded-lg px-3 py-2 text-sm font-medium";

function successText(kind, saved) {
  if (kind === "orders") return `Order #${saved.order_id} placed for ${saved.customer_name}.`;
  return `Saved ${saved.name}.`;
}

function fillSelect(fieldName, records, valueKey) {
  const select = document.querySelector(`[name="${fieldName}"]`);
  const keep = select.value;
  const choices = records.map(r => new Option(r.name, r[valueKey]));
  select.replaceChildren(new Option("Choose…", ""), ...choices);
  select.value = keep; // restore the user's pick if it is still available
}

// ---------- Section logic ----------

async function refreshChoices(section) {
  const select = section.querySelector("select");
  if (!select) return;

  try {
    if (section.id === "products") {
      const categories = await api("/categories");
      fillSelect("category_id", categories, "category_id");
    } else {
      const products = await fetchAllProducts();
      fillSelect("product_id", products.filter(canBeOrdered), "product_id");
    }
  } catch {
    select.replaceChildren(new Option("Couldn’t load choices. Refresh to retry.", ""));
  }
}

async function refreshList(section) {
  const kind = section.id;
  try {
    const records = await fetchRecords(kind);
    const listItems = records.map(record => renderRecord(kind, record));
    section.querySelector("ul").replaceChildren(...listItems);
    setStatus(section, records.length === 0 ? `No ${kind} yet.` : `${records.length} ${kind}`);
  } catch (err) {
    setStatus(section, `Couldn’t load ${kind}. ${err.message}`, true);
  }
}

async function handleSubmit(section, form, event) {
  event.preventDefault();
  const submitButton = form.querySelector("button");
  submitButton.disabled = true;

  const message = statusOf(section);

  try {
    const data = Object.fromEntries(new FormData(form));
    const saved = await postJSON("/" + section.id, data);
    form.reset();
    await refreshList(section);
    // Placing an order changes stock, so the product dropdown may need updating.
    if (section.id === "orders") await refreshChoices(section);
    message.textContent = successText(section.id, saved);
    message.className = `${MESSAGE_BASE} bg-green-50 text-green-800`;
  } catch (err) {
    message.textContent = "Couldn’t save. " + err.message;
    message.className = `${MESSAGE_BASE} bg-red-50 text-red-800`;
  } finally {
    submitButton.disabled = false;
  }
}

function setUpSection(section) {
  refreshList(section);
  refreshChoices(section);

  const form = section.querySelector("form");
  if (form) {
    form.addEventListener("submit", event => handleSubmit(section, form, event));
  }
}

// Only the record pages (categories, products, orders) have these sections.
document.querySelectorAll("main section[data-records]").forEach(setUpSection);
