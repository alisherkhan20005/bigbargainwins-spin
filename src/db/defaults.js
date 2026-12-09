/**
 * Default content, written to the database the very first time the Worker
 * runs (from the client's prize list). After that, everything is edited in
 * the admin panel — changing this file does NOT change a live site.
 */

export const DEFAULT_SITE = {
  "storeName": "BigBargain Binz",
  "storeUrl": "https://www.bigbargainbinz.com",
  "badge": "Spin & Explore",
  "titleLine1": "Daily",
  "titleLine2": "Spin",
  "titleHighlight": "& Win",
  "subtitle": "{count} prizes. Give the wheel a spin.",
  "spinButton": "Spin the wheel",
  "spinningButton": "Spinning…",
  "statusReady": "Ready when you are. One spin per phone number, every day.",
  "statusDone": "You've used today's spin. Come back after midnight (Toronto time) for another one.",
  "resultLabel": "Your result",
  "resultKicker": "The bee landed on",
  "codeLabel": "Show this code at checkout",
  "resultButton": "Visit store",
  "nextSpinButton": "Next spin in {time}",
  "prizesTitle": "Explore the prizes",
  "conditionsTitle": "Prize conditions",
  "conditions": [
    "One spin per customer, per phone number, per Toronto calendar day.",
    "Rewards are valid in store at BigBargain Binz. Show your code at checkout.",
    "Minimum spend applies where shown. Rewards cannot be exchanged for cash or combined with other offers.",
    "Eligible items and gift card details are confirmed by store staff."
  ],
  "footerNote": "© BigBargain Binz · Daily Spin & Win",
  "footerStoreLink": "Visit store",
  "signup": {
    "title": "Sign up",
    "intro": "Enter your email and mobile number to spin. You get one spin per phone number each day.",
    "emailLabel": "Email",
    "emailPlaceholder": "you@example.ca",
    "phoneLabel": "Mobile phone",
    "phonePlaceholder": "416 555 0123",
    "consent": "Required: I agree to the Spin & Win terms: one spin per customer per Toronto calendar day, and prizes are subject to the prize conditions.",
    "submit": "Spin now"
  }
};

export const DEFAULT_CAMPAIGN = {
  active: true,
  closedMessage: "The Daily Spin & Win is taking a short break. Check back soon!",
  ipDailyLimit: 25,
  soundEnabled: true,
  musicEnabled: true,
};

/** weight = relative chance (VIP corrected to 4% — confirmed by client). */
/** Prizes added in the final revision (migration 5). Chances are % (all weights add up to 100). */
export const PRIZE_100_GIFT_CARD = {"wheelTitle": "$100", "wheelSub": "GIFT CARD", "name": "$100 Gift Card (CAD)", "description": "A $100 CAD BigBargain Binz gift card.", "weight": 0.2, "color": "magenta"};
export const PRIZE_SHOWCASE_ITEM = {"wheelTitle": "FREE ITEM", "wheelSub": "FROM SHOWCASE", "name": "One FREE item from the showcase (your choice)", "description": "Choose any one item from our showcase, free. Pick yours in store.", "weight": 0.8, "color": "navy-alt"};

export const DEFAULT_PRIZES = [
  {"wheelTitle": "$3 OFF", "wheelSub": "$25+ spend", "name": "$3 OFF your $25+ purchase", "description": "Take $3 off any purchase of $25 or more.", "weight": 22, "color": "pink"},
  {"wheelTitle": "BUY 2", "wheelSub": "GET 1 FREE", "name": "Buy 2, Get 1 FREE", "description": "Buy two items and get one free. Eligible merchandise confirmed in store.", "weight": 19, "color": "yellow"},
  {"wheelTitle": "10% OFF", "wheelSub": "$50+ · max $10", "name": "10% OFF a $50+ purchase (max $10)", "description": "Save 10% on a purchase of $50 or more, up to $10 off.", "weight": 14, "color": "navy"},
  {"wheelTitle": "$5 OFF", "wheelSub": "$30+ spend", "name": "$5 OFF your $30+ purchase", "description": "Take $5 off any purchase of $30 or more.", "weight": 14, "color": "rose"},
  {"wheelTitle": "FURNITURE", "wheelSub": "FOR $30 CAD", "name": "Choose one eligible furniture item for $30 CAD", "description": "Pick one eligible furniture item for just $30 CAD. Eligible inventory confirmed in store.", "weight": 9, "color": "gold"},
  {"wheelTitle": "DOUBLE", "wheelSub": "SAT. POINTS", "name": "Double Points on Saturday Purchases", "description": "Earn double points on your Saturday purchases.", "weight": 5, "color": "pink"},
  {"wheelTitle": "BUY 5", "wheelSub": "GET 3 FREE", "name": "Buy 5, Get 3 FREE", "description": "Buy five items and get three free. Eligible merchandise confirmed in store.", "weight": 5, "color": "navy-alt"},
  {"wheelTitle": "FREE GIFT", "wheelSub": "$75+ spend", "name": "Free designated gift with a $75+ purchase", "description": "Get a free designated gift when you spend $75 or more.", "weight": 3, "color": "cream"},
  {"wheelTitle": "SUPER VIP", "wheelSub": "9:40 AM", "name": "Super VIP Early Access — 9:40 AM", "description": "Shop early: VIP doors open for you at 9:40 AM.", "weight": 4, "color": "magenta"},
  {"wheelTitle": "$10", "wheelSub": "GIFT CARD", "name": "$10 Gift Card", "description": "A $10 BigBargain Binz gift card.", "weight": 1, "color": "yellow"},
  {"wheelTitle": "$25", "wheelSub": "GIFT CARD", "name": "$25 Gift Card", "description": "A $25 BigBargain Binz gift card.", "weight": 1, "color": "navy"},
  {"wheelTitle": "$50", "wheelSub": "GIFT CARD", "name": "$50 Gift Card", "description": "A $50 BigBargain Binz gift card.", "weight": 1, "color": "rose"},
  PRIZE_100_GIFT_CARD,
  {"wheelTitle": "FAST GRAB", "wheelSub": "30-SEC CHALLENGE", "name": "Fast Grab Ticket — 30-Second Challenge", "description": "Grab what you can in 30 seconds. Challenge details confirmed in store.", "weight": 1, "color": "gold"},
  PRIZE_SHOWCASE_ITEM
];

/**
 * Texts added/changed for "spin first, claim after" (migration 3).
 * Fresh installs get them too (merged into DEFAULT_SITE below).
 */
export const SITE_TEXT_V3 = {
  headerButton: "Claim prize",
  statusReady: "Spin the wheel, then claim your prize with your email and phone.",
  claimPrompt: "Enter your email and phone number to claim this reward.",
  claimButton: "Claim my prize",
  claimedNote: "Prize claimed! Show this code at checkout.",
  signup: {
    title: "Claim your prize",
    intro: "Enter your email and mobile number to claim your reward. One prize per phone number per day.",
    consent: "Required: I agree to the Spin & Win terms: one prize per customer per Toronto calendar day, and prizes are subject to the prize conditions.",
    submit: "Claim my prize",
  },
};
Object.assign(DEFAULT_SITE, { ...SITE_TEXT_V3, signup: { ...DEFAULT_SITE.signup, ...SITE_TEXT_V3.signup } });

/** Reward emails + code expiry (migration 4). Editable in Admin → Settings. */
export const DEFAULT_REWARDS = {
  codeValidDays: 3,                      // 0 = codes never expire
  redeemNote: "Rewards may only be redeemed in-store after 3:00 p.m., Friday through Wednesday.",
  emailEnabled: true,                    // email the customer their code after claiming
  fromName: "BigBargain Binz",
  fromAddress: "rewards@bigbargainwins.com",
  storePhone: "+1 (905) 848-3558",
  notifyEnabled: true,                   // send the store a copy of every claim
  notifyEmail: "info@bigbargainbinz.com",
};

export const SITE_TEXT_V4 = {
  validUntil: "Valid until {date}",
  emailSentNote: "We've also emailed this code to you.",
};
Object.assign(DEFAULT_SITE, SITE_TEXT_V4);

