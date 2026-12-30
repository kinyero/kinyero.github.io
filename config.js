/**
 * Event configuration.
 *
 * This is a self-contained celebration app — NO database or cloud account needed.
 * Guests' photos and messages are saved in this browser for the hosts, and can be
 * sent directly to the hosts on WhatsApp. The hosts publish all of them together
 * the next morning.
 */
window.APP_CONFIG = {
  event: {
    coupleNames: "Adolf & Joyce",
    eventName: "Our Wedding Anniversary",
    // Shown on the welcome screen
    tagline: "Celebrating love, laughter, and forever",
    dateLine: "Welcome to our special celebration",

    // Host's WhatsApp number (digits only, no +) — used for help and sending moments
    whatsappNumber: "255745609699",
    // Host's phone number for the Call button (international format)
    phoneNumber: "+255745609699",
    // The number guests send mobile money / bank transfers to
    tipNumber: "+255745609699",

    // Optional: different number per network. Blank = use tipNumber (or phoneNumber).
    mobileMoneyNumbers: {
      vodacom: "",
      airtel: "",
      yas: "",
      halopesa: "",
      azampesa: "",
      bank: ""
    },
    // Optional: override USSD codes if your provider changes them.
    // Defaults: Vodacom M-Pesa *150*00#, Airtel Money *150*60#, Yas/Tigo Pesa *150*01#,
    // HaloPesa *150*88#, AzamPesa *150*50#
    mobileMoneyUssd: {
      vodacom: "*150*00#",
      airtel: "*150*60#",
      yas: "*150*01#",
      halopesa: "*150*88#",
      azampesa: "*150*50#"
    },

    // PIN for the admin dashboard (admin.html) — change this before the event
    adminPin: "2468"
  }
};
