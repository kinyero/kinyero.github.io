# Anniversary Celebration App (QR Guest App + Admin Dashboard)

A mobile-friendly web app for a wedding anniversary celebration. Guests scan a table QR code, are welcomed with a personalized page, can order drinks, share photos/messages on a memory wall, and contact the host. An admin dashboard lets you monitor orders, manage the drinks menu, and moderate posts.

This is a mobile web app (no install needed) that works on iPhone and Android. It can run as a simple local demo, or as a shared live app using Firebase so all guests and the admin see the same data in real time.

What’s included

Guest app (index.html)

- QR table detection: reads the table number from the link (e.g. ?table=5)
- Warm welcome screen: anniversary-themed hero with couple names and guest personalization
- Menu with 3 actions:
  - Order a drink (shows availability/amount, limits orders to available stock)
  - Share a memory (photo + message memory wall/library)
  - Contact the host (WhatsApp or phone call, includes table number in the message)
- Mobile-first design with elegant anniversary styling (serif + sans fonts, warm palette)

Admin dashboard (admin.html)

- PIN-protected dashboard
- Live order monitoring (guest name, table, drink, quantity, note, status)
- Order status management: mark fulfilled / cancel / reopen
- Memory wall moderation: hide/unhide or permanently delete posts
- Drinks menu management: add/edit/delete drinks, adjust availability (+1/-1)
- Table QR link generator: generates per-table links to turn into QR codes

Project structure (all files live in this one folder)

  index.html            Guest-facing app (scan QR -> welcome -> menu)
  admin.html            Admin dashboard
  styles.css            Shared theme + guest UI
  admin.css             Admin dashboard styles
  config.js             Event details + Firebase config + default drinks
  app.js                Guest app logic
  admin.js              Admin dashboard logic
  manifest.webmanifest  Installable app (PWA) definition
  sw.js                 Offline/install service worker
  icon.svg              App icon (vector)
  icon-192.png          App icon (Android / home screen)
  icon-512.png          App icon (Android / PWA install)
  README.md             This guide
1) Quick local preview (demo mode)

Demo mode works without Firebase. Data is stored in the browser (localStorage), so it won't sync across devices (good for testing the UI).

Option A: Open directly

- Double-click index.html to open the guest app.
- Double-click admin.html to open the admin dashboard.

Note: some browsers restrict certain features when opening files directly. If anything behaves oddly, use a local server (Option B).

Option B: Run a simple local server (recommended)

From this project folder, run one of these (if you have them installed):

# Python
python -m http.server 8000

# Node (if installed)
npx serve .

Then open:

- Guest app: http://localhost:8000/index.html?table=1
- Admin: http://localhost:8000/admin.html

2) Configure the event (names, contact, PIN)

Edit config.js:

window.APP_CONFIG = {
  event: {
    coupleNames: "Adolf & Joyce",
    eventName: "Our Wedding Anniversary",
    tagline: "Celebrating love, laughter, and forever",
    dateLine: "Welcome to our special celebration",

    // Use international format. WhatsApp: digits only (no +). Phone: can include +
    whatsappNumber: "15551234567",
    phoneNumber: "+15551234567",

    // Change this before the event
    adminPin: "2468",
    defaultGuestName: "Lovely Guest"
  },
  // ...
};

Important

- Change the admin PIN before the event.
- The PIN gate is a simple client-side convenience (suitable for an event app). For stronger security, use Firebase Auth + secured rules (see notes below).

3) Make it live for all guests (recommended: Firebase)

To let guests on different phones place real orders and post to a shared memory wall (and for you to monitor everything from your admin device), configure Firebase.

Step-by-step

1. Create a Firebase project
   - Go to https://console.firebase.google.com and create a project.
2. Add a Web App
   - In Project settings, add a Web app and copy the firebaseConfig.
3. Enable Firestore Database
   - Build → Firestore Database → Create database.
   - For quick setup you can start in test mode, then tighten rules before/after the event.
4. Enable Storage (for guest photo uploads)
   - Build → Storage → Get started.
5. Paste config into config.js

firebase: {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
}

6. Reload the app
   - When Firebase is configured, the app automatically uses it (no code changes needed).
   - The admin dashboard will show "Live sync connected".

Firestore collections used

The app creates/uses these collections automatically:

- drinks – drink menu items and available quantities
- orders – guest drink orders (includes table number)
- memories – guest photo/message posts

Basic Firestore rules (starter)

For an event, you can start simple and then harden later. A common starter approach is to allow reads/writes during the event and restrict later. Example (adjust to your needs):

rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if true; // EVENT-ONLY / TEST RULE. Tighten for production.
    }
  }
}

Recommended hardening (after event / for production):

- Restrict writes to valid shapes
- Limit deletes/updates to authenticated admins (Firebase Auth)
- Add rate limiting via App Check / backend if needed

Basic Storage rules (starter)

rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /{allPaths=**} {
      allow read, write: if true; // EVENT-ONLY / TEST RULE. Tighten for production.
    }
  }
}

If you don't enable Storage, guests can still post text messages (photo upload requires Storage).

4) Create table QR codes

Each table should have its own QR code that points to the guest app with a table parameter.

Example link format

https://your-domain.com/index.html?table=1
https://your-domain.com/index.html?table=2
...

Easy way (built into admin)

1. Open admin.html
2. Unlock the dashboard
3. Go to Table QR links
4. Paste your hosted guest app URL (the public URL to index.html)
5. Set the number of tables and click Generate table links
6. Copy each link and generate a QR code using any QR generator (Canva, QRCode Monkey, etc.)
7. Print and place the QR codes on the matching tables

When scanned, the app will display the guest's table (e.g. "You're seated at Table 5") and include it in orders and contact messages.

5) Hosting (to make QR codes work on phones)

You can host this as a static site. Good options:

- Firebase Hosting (works nicely with Firebase)
- Netlify (drag-and-drop the folder)
- Vercel
- Any static web host / your own server

Firebase Hosting (quick outline)

npm install -g firebase-tools
firebase login
firebase init hosting
# set public directory to the project folder (or a /public folder if you restructure)
firebase deploy

Once hosted, use your public URL in the admin Table QR links tool.

Installable mobile app (PWA)

This app is now installable on iPhone and Android without the App Store or Google Play.

- On Android: open the hosted site in Chrome → tap the menu (⋮) → "Install app" or "Add to Home screen".
- On iPhone: open the hosted site in Safari → tap Share → "Add to Home Screen".

After installing, guests can open the app from their home screen and continue viewing the memory wall / photos after the event, as long as:
1. The site stays hosted online (HTTPS), and
2. Firebase is configured (Firestore + Storage) so photos and memories are stored on the shared backend rather than only on one device.

Important: Without Firebase, demo mode stores posts only in that browser's localStorage, so guests will NOT see each other's photos or keep them after clearing browser data. For an event and after-event photo library, configure Firebase first (see step 2 above).

How the app behaves

Drink ordering & availability

- Guests can only order up to the available quantity shown.
- In Firebase mode, orders are placed using a transaction that decrements stock safely.
- The admin can restock/adjust quantities from the dashboard.

Memory wall moderation

- Guests can post a message and/or photo.
- Admin can hide a post (removes it from guests' view) or delete it permanently.
- In Firebase mode with Storage enabled, deleting a photo post also attempts to delete the stored image.

Contact the host

- The WhatsApp/Call buttons use the numbers in config.js.
- The WhatsApp message includes the guest's name and table number (when available).

Customization tips

- Couple names / tagline / date line: config.js
- Default drink list: config.js (defaultDrinks)
- Colors & fonts: styles.css (:root variables and font imports in the HTML files)
- Admin PIN: config.js (event.adminPin)

Notes / limitations

- This is a front-end web app (no custom backend server). Firebase provides the shared backend.
- The admin PIN is a lightweight gate for event use; for real security, add Firebase Authentication and secure Firestore/Storage rules.
- Demo mode (no Firebase) stores data per-device in the browser and is not suitable for real multi-guest monitoring.

License

Private event use. Customize freely for your celebration.