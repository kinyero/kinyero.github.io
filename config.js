/**
 * Event configuration.
 *
 * SHARED LIVE MODE (recommended):
 * 1. Create a Firebase project at https://console.firebase.google.com
 * 2. Add a Web App and copy the firebaseConfig values below.
 * 3. Enable Firestore Database (Start in test mode for quick setup, then secure rules).
 * 4. Enable Storage (for guest photo uploads).
 * 5. Set the values below. When apiKey is set, the app uses Firebase automatically.
 *
 * DEMO MODE:
 * Leave apiKey empty. Data is stored locally in this browser (useful for previewing).
 */
window.APP_CONFIG = {
  event: {
    coupleNames: "Adolf & Joyce",
    eventName: "Our Wedding Anniversary",
    // Shown on the welcome screen
    tagline: "Celebrating love, laughter, and forever",
    dateLine: "Welcome to our special celebration",
    // Contact details for "Contact Admin" (international format, no + for WhatsApp)
    // Example WhatsApp: "15551234567"  |  Example phone: "+15551234567"
    whatsappNumber: "",
    phoneNumber: "",
    // PIN for the admin dashboard (admin.html)
    adminPin: "2468",
    // Default guest name if they don't enter one
    defaultGuestName: "Lovely Guest"
  },

  firebase: {
    apiKey: "",
    authDomain: "",
    projectId: "",
    storageBucket: "",
    messagingSenderId: "",
    appId: ""
  },

  // Starter drinks menu (used to seed the database on first run / demo mode).
  // You can edit these, or manage drinks from the admin dashboard.
  defaultDrinks: [
    { id: "champagne",      name: "Champagne Toast",      category: "Sparkling",    description: "A celebratory classic, served chilled.",         emoji: "🥂", price: "Complimentary", available: 24 },
    { id: "red-wine",       name: "House Red Wine",       category: "Wine",         description: "Smooth, rich, and perfect for the evening.",     emoji: "🍷", price: "Complimentary", available: 18 },
    { id: "white-wine",     name: "House White Wine",     category: "Wine",         description: "Crisp and refreshing.",                          emoji: "🥂", price: "Complimentary", available: 18 },
    { id: "rose",           name: "Rosé",                 category: "Wine",         description: "Light, floral, and beautifully pink.",           emoji: "🌸", price: "Complimentary", available: 12 },
    { id: "cocktail-sunset",name: "Sunset Spritz",        category: "Cocktail",     description: "Citrus, bubbles, and a hint of sweetness.",      emoji: "🍹", price: "Complimentary", available: 15 },
    { id: "mocktail-berry", name: "Berry Bliss (Mocktail)",category: "Mocktail",    description: "Mixed berries with a sparkle — no alcohol.",     emoji: "🫐", price: "Complimentary", available: 20 },
    { id: "sparkling-water",name: "Sparkling Water",      category: "Non-alcoholic",description: "Fresh and bubbly.",                              emoji: "💧", price: "Complimentary", available: 30 },
    { id: "juice",          name: "Tropical Juice",       category: "Non-alcoholic",description: "A bright blend of tropical fruits.",             emoji: "🍊", price: "Complimentary", available: 20 }
  ]
};
