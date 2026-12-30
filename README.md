# Adolf & Joyce — 20th Anniversary Celebration App

A simple, self-contained mobile web app for a wedding anniversary celebration. **No database, no cloud account, no setup required.** Guests take photos directly from the website, optionally add a message, and save their moments for the hosts. Everything is gathered and posted together as one full gallery the next morning. The app can also be saved to a phone's home screen, and guests can text the hosts directly on WhatsApp if they need help.

## What guests can do

- **Take a photo directly from the website** (camera) or pick one from their gallery.
- **Add a caption — completely optional** (photo-only posts are fine, and message-only posts are fine too).
- **Save my memory** — photos are compressed so they fit comfortably in the phone's browser storage, and the guest's own saved moments appear below the form.
- A clear notice explains that **the hosts save everything and will post all of the evening's memories together tomorrow morning** so everyone can see what they all captured.
- **Send my moments to the hosts on WhatsApp** — prepares a message listing their saved moments so they can pass them (and attach the photos) straight to the host.
- **Need help? Text the hosts on WhatsApp** — one tap opens WhatsApp to `+255745609699`.
- **Tip the host** — any amount in TZS via Vodacom M-Pesa, Airtel Money, Yas Pesa, HaloPesa, AzamPesa or any mobile banking app, plus WhatsApp confirmation and Call buttons.
- **Save to home screen** (optional, after posting or from the menu) — installable PWA for iPhone and Android.

## Important to know

This version stores posts in **each phone's own browser** (`localStorage`) — there is no shared cloud database. So:
- Guests see **their own** saved posts on their device, with the message that everything is being gathered for tomorrow morning's collective gallery.
- To pass moments to the host, guests use **Send my moments to the hosts on WhatsApp** (they can attach their photos in the chat), or show them to the host at the event.
- The admin dashboard (`admin.html`) also reads the browser's local posts on the device where it's opened.

No Firebase or backend is needed — that's why it's completely self-contained and works immediately once hosted.

## Files (all in one flat folder)

```
index.html            Guest-facing app (welcome -> menu -> memories / tip)
admin.html            PIN-protected post moderation dashboard
styles.css            Guest theme + mobile layout
admin.css             Admin dashboard styles
config.js             Names, host WhatsApp/phone/tip numbers, admin PIN
app.js                Guest app logic
admin.js              Admin dashboard logic
manifest.webmanifest  Installable app (PWA) definition
sw.js                 Offline/install service worker
icon.svg              App icon (vector)
icon-192.png          App icon (Android / home screen)
icon-512.png          App icon (Android / PWA install)
README.md             This guide
```

## Configuration (`config.js`)

```js
window.APP_CONFIG = {
  event: {
    coupleNames: "Adolf & Joyce",
    whatsappNumber: "255745609699",   // digits only, no +
    phoneNumber: "+255745609699",
    tipNumber: "+255745609699",
    adminPin: "2468"                  // change before the event
  }
};
```

Change `adminPin` before the event. The PIN gate is a lightweight client-side convenience suitable for an event app.

## Hosting (so QR codes and home-screen install work)

Upload this **flat folder** (all files together, no subfolders) to any free static HTTPS host:

- **Netlify Drop** (easiest): https://app.netlify.com/drop — drag the folder onto the page to get a free HTTPS URL.
- **GitHub Pages**: commit the files to the root of your repository, then **Settings → Pages → Deploy from a branch → `main` / `/ (root)` → Enforce HTTPS**.
- Or Cloudflare Pages / Firebase Hosting.

**HTTPS is required** for the install button to appear on Android and for camera access on many phones.

Create QR codes pointing to `https://your-site.com/index.html` with any free QR generator and place them around the venue.

## Save to phone's home screen (optional)

After posting, a card offers **Save this app to my home screen (optional)**. It's also available from the menu and the top bar.

- **Android / Chrome:** tap **Install app now** (when offered), or Chrome's ⋮ menu → **Install app / Add to Home screen**.
- **iPhone / iPad (Safari):** **Share** (square with arrow) → **Add to Home Screen** → **Add**.

If you edit any files later and re-upload, bump `CACHE_NAME` in `sw.js` (e.g. `v9` → `v10`) so installed apps fetch the new version.

## Mobile money tips

Guests choose any amount in TZS and a network/app (Vodacom M-Pesa, Airtel Money, Yas Pesa, HaloPesa, AzamPesa, or mobile banking). The app shows the host's number, steps, a **Dial USSD** button, **Copy payment details**, and a pre-filled WhatsApp confirmation. Payments are sent directly by the guest from their own app/USSD to the host's number — this website does not process or verify payments.

## Admin dashboard (`admin.html`)

PIN-gated, post-only dashboard (default `2468`): view saved photos and messages, filter by visible / hidden / all, hide or unhide posts, and permanently delete posts. No drinks, orders, tables, or link tools.

## License

Private event use. Customize freely for your celebration.
