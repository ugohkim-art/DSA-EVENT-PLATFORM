const API = "/api";
const grid = document.querySelector("#event-grid");
const eventStatus = document.querySelector("#event-status");
const searchInput = document.querySelector("#search-input");
const categoryFilter = document.querySelector("#category-filter");
let currentEvent = null;

const EVENT_BACKGROUNDS = {
  "dsa-engineering-conference": "/images/engineering 1.jpeg",
  "tech-innovation-summit": "/images/technology.jpeg",
  "digital-skills-workshop": "/images/digital-skill.jpeg",
  "business-leadership-forum": "/images/business.jpg",
  "ai-robotics-expo": "/images/ai and robotics.jpg",
  "youth-enterprise-summit": "/images/enterpreneur.jpg",
  "healthcare-innovation-day": "/images/healthcare.jpeg",
  "creative-music-festival": "/images/music.jpg"
};

async function apiRequest(url, options = {}) {
  const response = await fetch(`${API}${url}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const responseText = await response.text();
  let data = {};
  try { data = responseText ? JSON.parse(responseText) : {}; }
  catch { throw new Error(`Unexpected server response (HTTP ${response.status}).`); }
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function money(amount) {
  return new Intl.NumberFormat("en-NG", {
    style: "currency", currency: "NGN", maximumFractionDigits: 0
  }).format(Number(amount) || 0);
}

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function getEventImage(event) {
  return EVENT_BACKGROUNDS[event.slug] || event.image_url || "";
}

async function loadEvents() {
  eventStatus.textContent = "Loading events...";
  grid.innerHTML = "";
  try {
    const params = new URLSearchParams();
    if (searchInput.value.trim()) params.set("search", searchInput.value.trim());
    if (categoryFilter.value) params.set("category", categoryFilter.value);
    const query = params.toString();
    const events = await apiRequest(`/events${query ? `?${query}` : ""}`);

    eventStatus.textContent = events.length ? `${events.length} event(s) available` : "No events match your search.";
    if (!events.length) {
      grid.innerHTML = `<div class="empty-state"><h3>No events found</h3><p>Try another search or category.</p></div>`;
      return;
    }

    grid.innerHTML = events.map((event) => `
<article class="event-card" style="--event-image:url('${safe(getEventImage(event))}')">
<div class="event-card-body">
<span class="tag">${safe(event.category)}</span>
<h3>${safe(event.title)}</h3>
<div class="event-meta">📅 ${safe(event.event_date)} • ${safe(event.event_time)}<br>📍 ${safe(event.city)} • ${safe(event.venue)}</div>
<div class="card-bottom">
<span class="price">From ${money(event.starting_price)}</span>
<button class="view-details-button" type="button" data-event-id="${safe(event.id)}">View details</button>
</div>
</div>
</article>
    `).join("");
  } catch (error) {
    console.error("Event loading error:", error);
    eventStatus.textContent = error.message;
    grid.innerHTML = `<div class="error-state"><h3>Unable to load events</h3><p>${safe(error.message)}</p><button id="retry-events" type="button">Try again</button></div>`;
  }
}

async function showEvent(id) {
  try {
    const event = await apiRequest(`/events/${encodeURIComponent(id)}`);
    currentEvent = event;
    document.querySelector("#event-details").hidden = false;

    const ticketMarkup = event.tickets.map((ticket) => `
<div class="ticket-row">
<div>
<strong>${safe(ticket.name)}</strong><br>
          ${money(ticket.price)} • ${safe(ticket.available)} available
</div>
<button type="button" data-ticket-id="${safe(ticket.id)}" ${ticket.available < 1 ? "disabled" : ""}>
          ${ticket.available > 0 ? "Select ticket" : "Sold out"}
</button>
</div>
    `).join("");

    document.querySelector("#event-detail-content").innerHTML = `
<div class="detail-panel">
<img src="${safe(getEventImage(event))}" alt="${safe(event.title)}">
<div>
<span class="tag">${safe(event.category)}</span>
<h2>${safe(event.title)}</h2>
<p class="muted">${safe(event.description)}</p>
<p class="event-meta">📅 ${safe(event.event_date)} at ${safe(event.event_time)}<br>📍 ${safe(event.venue)}, ${safe(event.city)}</p>
<h3>Choose your ticket</h3>
          ${ticketMarkup}
</div>
</div>
    `;
    document.querySelector("#event-details").scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    alert(error.message);
  }
}

grid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-event-id]");
  if (button) showEvent(button.dataset.eventId);
});

document.querySelector("#event-detail-content").addEventListener("click", (event) => {
  const button = event.target.closest("[data-ticket-id]");
  if (!button || !currentEvent) return;
  const ticket = currentEvent.tickets.find((item) => Number(item.id) === Number(button.dataset.ticketId));
  if (!ticket || ticket.available < 1) return;
  const params = new URLSearchParams({ eventId: String(currentEvent.id), ticketTypeId: String(ticket.id) });
  window.location.href = `/booking.html?${params.toString()}`;
});

document.querySelector("#back-to-events").addEventListener("click", () => {
  document.querySelector("#event-details").hidden = true;
  document.querySelector("#events").scrollIntoView({ behavior: "smooth" });
});

document.querySelector("#lookup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const output = document.querySelector("#lookup-result");
  output.textContent = "Checking your ticket details...";
  try {
    const reference = document.querySelector("#lookup-reference").value.trim();
    const email = document.querySelector("#lookup-email").value.trim();
    const booking = await apiRequest(`/bookings/${encodeURIComponent(reference)}?email=${encodeURIComponent(email)}`);
    output.innerHTML = `
<article class="result-card ticket-card">
<p class="eyebrow">YOUR DSA EVENT TICKET</p>
<h3>${safe(booking.event_title)}</h3>
<p><strong>Event ID:</strong> ${safe(booking.event_id)}</p>
<p><strong>Ticket reference:</strong> ${safe(booking.reference)}</p>
<p><strong>Name:</strong> ${safe(booking.attendee_name)}</p>
<p><strong>Email:</strong> ${safe(booking.attendee_email)}</p>
<p><strong>Ticket type:</strong> ${safe(booking.ticket_name)} × ${safe(booking.quantity)}</p>
<p><strong>Event date/time:</strong> ${safe(booking.event_date)} • ${safe(booking.event_time)}</p>
<p><strong>Payment method:</strong> ${safe(booking.payment_method || "Not recorded")}</p>
<p><strong>Payment reference:</strong> ${safe(booking.payment_reference || "Not recorded")}</p>
<p><strong>Payment status:</strong> ${safe(booking.payment_status)}</p>
<p><strong>Amount:</strong> ${money(booking.total_amount)}</p>
<img class="ticket-qr" src="${safe(booking.qrCode)}" alt="QR code for this ticket">
</article>
    `;
  } catch (error) {
    output.textContent = error.message;
  }
});

let searchTimer;
searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadEvents, 250);
});
categoryFilter.addEventListener("change", loadEvents);
document.addEventListener("click", (event) => {
  if (event.target.id === "retry-events") loadEvents();
});

loadEvents();
