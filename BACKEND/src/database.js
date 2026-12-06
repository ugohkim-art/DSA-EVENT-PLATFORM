const Database = require("better-sqlite3");
const fs = require("node:fs");
const path = require("node:path");
const dataDir = path.join(__dirname, "..", "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "dsa.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");
db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    venue TEXT NOT NULL,
    city TEXT NOT NULL,
    event_date TEXT NOT NULL,
    event_time TEXT NOT NULL,
    image_url TEXT,
    featured INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS ticket_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    price INTEGER NOT NULL CHECK(price >= 0),
    capacity INTEGER NOT NULL CHECK(capacity >= 0),
    sold INTEGER NOT NULL DEFAULT 0 CHECK(sold >= 0),
    UNIQUE(event_id, name)
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference TEXT NOT NULL UNIQUE,
    event_id INTEGER NOT NULL REFERENCES events(id),
    ticket_type_id INTEGER NOT NULL REFERENCES ticket_types(id),
    attendee_name TEXT NOT NULL,
    attendee_email TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    total_amount INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('CONFIRMED','CANCELLED','REFUNDED')),
    payment_status TEXT NOT NULL CHECK(payment_status IN ('PAID_DEMO','REFUNDED_DEMO')),
    qr_token TEXT NOT NULL UNIQUE,
    checked_in INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS waitlist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL REFERENCES events(id),
    ticket_type_id INTEGER NOT NULL REFERENCES ticket_types(id),
    attendee_name TEXT NOT NULL,
    attendee_email TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    status TEXT NOT NULL DEFAULT 'WAITING',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);
// Add new columns to older databases without deleting existing records.
function addColumnIfMissing(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
addColumnIfMissing("waitlist", "reservation_id", "INTEGER");
addColumnIfMissing("waitlist", "offered_at", "TEXT");
addColumnIfMissing("waitlist", "updated_at", "TEXT");

// Payment metadata is stored with each booking. Existing records remain intact.
addColumnIfMissing("bookings", "payment_method", "TEXT");
addColumnIfMissing("bookings", "payment_reference", "TEXT");
db.exec(`
  CREATE TABLE IF NOT EXISTS ticket_reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference TEXT NOT NULL UNIQUE,
    event_id INTEGER NOT NULL REFERENCES events(id),
    ticket_type_id INTEGER NOT NULL REFERENCES ticket_types(id),
    attendee_name TEXT NOT NULL,
    attendee_email TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    total_amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING'
      CHECK(status IN ('PENDING','PAID','EXPIRED','CANCELLED')),
    payment_status TEXT NOT NULL DEFAULT 'PENDING'
      CHECK(payment_status IN ('PENDING','PAID_DEMO','FAILED_DEMO')),
    expires_at TEXT NOT NULL,
    waitlist_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_reservations_active
  ON ticket_reservations(ticket_type_id, status, expires_at);
  CREATE INDEX IF NOT EXISTS idx_waitlist_fifo
  ON waitlist(ticket_type_id, status, id);
`);
const eventCount = db.prepare("SELECT COUNT(*) AS total FROM events").get().total;
if (eventCount === 0) {
  const addEvent = db.prepare(`
    INSERT INTO events
      (slug,title,category,description,venue,city,event_date,event_time,image_url,featured)
    VALUES
      (@slug,@title,@category,@description,@venue,@city,@event_date,@event_time,@image_url,@featured)
  `);
  const addTicket = db.prepare(`
    INSERT INTO ticket_types (event_id,name,price,capacity)
    VALUES (?,?,?,?)
  `);
  const seed = db.transaction(() => {
    const events = [
      ["dsa-engineering-conference","DSA Engineering Conference","Technology","A practical gathering for software developers, engineering students and technology enthusiasts.","Landmark Centre","Lagos","2027-02-20","10:00","https://images.unsplash.com/photo-1540575467063-178a50c2df87?w=900",1],
      ["tech-innovation-summit","Tech Innovation Summit","Technology","Explore emerging ideas, digital products and technology careers.","Abuja Conference Centre","Abuja","2027-03-12","09:00","https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=900",1],
      ["digital-skills-workshop","Digital Skills Workshop","Education","A hands-on introductory workshop covering practical digital skills.","Yaba","Lagos","2027-03-20","11:00","https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=900",0],
      ["business-leadership-forum","Business Leadership Forum","Business","Connect with founders and professionals to discuss leadership and growth.","Eko Hotel","Lagos","2027-04-08","10:00","https://images.unsplash.com/photo-1559223607-a43c990c692c?w=900",0],
      ["ai-robotics-expo","AI and Robotics Exhibition","Technology","Discover demonstrations and conversations about AI and robotics.","International Conference Centre","Abuja","2027-04-18","10:00","https://images.unsplash.com/photo-1485827404703-89b55fcc595e?w=900",1],
      ["youth-enterprise-summit","Youth Entrepreneurship Summit","Business","Ideas, mentorship and practical conversations for aspiring entrepreneurs.","Calabar Cultural Centre","Calabar","2027-05-06","09:30","https://images.unsplash.com/photo-1475721027785-f74eccf877e2?w=900",0],
      ["healthcare-innovation-day","Healthcare Innovation Day","Healthcare","A forum on healthcare delivery, diagnostics and responsible innovation.","Lagos Marriott Hotel","Lagos","2027-05-22","09:00","https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?w=900",0],
      ["creative-music-festival","Creative Music Festival","Entertainment","An outdoor celebration of emerging music and creative talent.","Tafawa Balewa Square","Lagos","2027-06-05","16:00","https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=900",0]
    ];
    for (const row of events) {
      const event = addEvent.run({
        slug: row[0], title: row[1], category: row[2], description: row[3],
        venue: row[4], city: row[5], event_date: row[6], event_time: row[7],
        image_url: row[8], featured: row[9]
      });
      addTicket.run(event.lastInsertRowid, "Regular", 5000, 100);
      addTicket.run(event.lastInsertRowid, "VIP", 15000, 30);
      addTicket.run(event.lastInsertRowid, "VVIP", 25000, 10);
    }
  });
  seed();
}
module.exports = db;
 
