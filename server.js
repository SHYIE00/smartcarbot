const express = require('express');
const bodyParser = require('body-parser');
const session = require('express-session');
const admin = require('firebase-admin');
const path = require('path');
const { NlpManager } = require('node-nlp');

const app = express();
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname)));

app.use(session({
  secret: 'smartcarbotsecret',
  resave: false,
  saveUninitialized: true
}));

// Firebase initialization (Admin SDK connected to your project)
// Make sure firebase-service-account.json is from the Firebase project you created.
const serviceAccount = require('./firebase-service-account.json');
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  projectId: serviceAccount.project_id,
  // If you also use Realtime Database, uncomment and adjust the databaseURL:
  // databaseURL: `https://${serviceAccount.project_id}.firebaseio.com`,
});
const db = admin.firestore();

// NLP Manager
const manager = new NlpManager({ languages: ['en'], forceNER: true });
manager.load('./models/intentModel.json');  // trained model

// Conversation steps: null | 'asking_budget' | 'asking_fuel' | 'asking_type' | 'asking_seats' | 'ready'
const STEP = {
  NONE: null,
  BUDGET: 'asking_budget',
  FUEL: 'asking_fuel',
  TYPE: 'asking_type',
  SEATS: 'asking_seats',
  READY: 'ready',
};

// Parse budget from message (e.g. "under 1m", "1-2 million", "500000")
function parseBudget(message) {
  const lower = message.toLowerCase().replace(/,/g, '');
  const numMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:m|million|k|000)/i) || lower.match(/(\d+)/);
  if (numMatch) {
    let n = parseInt(numMatch[1], 10);
    if (/\d+\s*m|million/i.test(lower)) n = n * 1000000;
    else if (/\d+\s*k/i.test(lower)) n = n * 1000;
    return n;
  }
  if (/under\s*1|below\s*1|less\s*than\s*1|no\s*preference|any|don't\s*care/i.test(lower)) return 1000000;
  if (/1\s*-\s*2|1\s*to\s*2|between\s*1\s*and\s*2/i.test(lower)) return 2000000;
  if (/over\s*2|above\s*2|2\s*plus|more\s*than\s*2/i.test(lower)) return 5000000;
  return null;
}

// Extract entities (basic)
function extractEntities(message) {
  const tokens = message.toLowerCase().split(' ');
  const entities = {};

  const parsedBudget = parseBudget(message);
  if (parsedBudget) entities.budget = parsedBudget;
  if (tokens.includes('diesel')) entities.fuel = 'Diesel';
  if (tokens.includes('petrol') || tokens.includes('gas')) entities.fuel = 'Petrol';
  if (tokens.includes('hybrid')) entities.fuel = 'Hybrid';
  if (tokens.includes('electric')) entities.fuel = 'Electric';
  if ((tokens.includes('5') && tokens.includes('seat')) || /5\s*seat|five\s*seat/i.test(message)) entities.seats = 5;
  if ((tokens.includes('7') && tokens.includes('seat')) || /7\s*seat|seven\s*seat/i.test(message)) entities.seats = 7;
  if (/any|no\s*preference|don't\s*care/i.test(message) && !entities.seats) entities.seats = 5;
  const types = ['suv', 'sedan', 'hatchback', 'pickup'];
  types.forEach(t => { if (tokens.includes(t)) entities.type = t.toUpperCase(); });
  return entities;
}

// Recommend cars
async function recommendCars(sessionData) {
  let carsRef = db.collection('cars');
  let snapshot = await carsRef.get();
  let cars = snapshot.docs.map(doc => doc.data());
  if (sessionData.budget && sessionData.budget > 10000)
    cars = cars.filter(c => c.price <= sessionData.budget);
  if (sessionData.fuel) cars = cars.filter(c => c.fuel === sessionData.fuel);
  if (sessionData.seats) {
    cars = cars.filter(c => c.seats && c.seats >= sessionData.seats);
  }
  if (sessionData.type) {
    cars = cars.filter(c =>
      c.type && c.type.toLowerCase() === sessionData.type.toLowerCase()
    );
  }
  cars.sort((a,b) => (b.popularity || 0) - (a.popularity || 0));
  console.log("Filters:", sessionData);
  console.log("Cars after filter:", cars);
  return cars.slice(0,5);
}

// ================= LOAN CALCULATOR =================

function calculateLoan(price, downPayment = 0, months = 36) {

  const principal = price - downPayment;

  if (principal <= 0) {
    return {
      monthly: 0,
      interest: 0,
      percent: 0
    };
  }

  // interest rates based on term
  let interestRate;

  if (months === 12) interestRate = 0.05;
  else if (months === 24) interestRate = 0.10;
  else if (months === 36) interestRate = 0.14;
  else if (months === 60) interestRate = 0.18;
  else interestRate = 0.095;

  const totalInterest = principal * interestRate;
  const totalPayment = principal + totalInterest;
  const monthlyPayment = totalPayment / months;

  return {
    monthly: monthlyPayment,
    interest: totalInterest,
    percent: interestRate * 100
  };
}

// Chat endpoint — conversational flow with options
app.post('/chat', async (req, res) => {
  try {
    const sessionData = req.session;
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

    if (!message) {
      return res.json({
        reply: "Hi! I'm your Smart Car Assistant. What would you like to do?",
        options: ['Find a car', 'Loan calculator', 'Compare cars', 'Help / What can you do?'],
      });
    }

    const nlpResult = await manager.process('en', message);
    const intent = nlpResult.intent || 'none';
    const entities = extractEntities(message);
    Object.assign(sessionData, entities);

    // Loan calculator
  if (intent === 'loan' && !sessionData.step) {
  sessionData.step = "loan_price";
  return res.json({
    reply: "Sure! What's the car price?",
  });
}

if (sessionData.step === "loan_price") {
  const price = parseInt(message.replace(/[^0-9]/g, ""));
  sessionData.loanPrice = price;
  sessionData.step = "loan_down";
  return res.json({
    reply: "How much is your down payment?"
  });
}

if (sessionData.step === "loan_down") {

  const down = parseInt(message.replace(/[^0-9]/g, ""));
  sessionData.loanDown = down;
  sessionData.step = "loan_term";

  return res.json({
    reply: "Select loan term:",
    options: ["12 Months", "24 Months", "36 Months", "60 Months"]
  });
}

if (sessionData.step === "loan_term") {

  const term = parseInt(message);
  sessionData.loanTerm = term;

  const result = calculateLoan(
    sessionData.loanPrice,
    sessionData.loanDown,
    sessionData.loanTerm
  );

  // reset conversation
  sessionData.step = null;

  return res.json({
    reply:
      `💰 Loan Estimate\n\n` +
      `Car Price: ₱${sessionData.loanPrice.toLocaleString()}\n` +
      `Down Payment: ₱${sessionData.loanDown.toLocaleString()}\n` +
      `Loan Term: ${sessionData.loanTerm} months\n\n` +
      `Interest Rate: ${result.percent}%\n` +
      `Monthly Payment: ₱${result.monthly.toFixed(0)}`
  });
}

    // Ensure step exists
    if (!sessionData.step) sessionData.step = STEP.NONE;

    // —— Help / greeting: show main options ——
    if (intent === 'greeting' || intent === 'help') {
      sessionData.step = STEP.NONE;
      return res.json({
        reply: intent === 'greeting'
          ? "Hello! I can help you find a car, estimate loan payments, or compare models. What would you like to do?"
          : "I can help you:\n• **Find a car** — I'll ask a few questions (budget, fuel, type, seats) then show recommendations.\n• **Loan calculator** — Estimate monthly payment for a car price.\n• **Compare cars** — Compare two models (coming soon).\n\nWhat would you like to do?",
        options: ['Find a car', 'Loan calculator', 'Compare cars'],
      });
    }

    // —— Compare / Loan (no conversation flow) ——
    if (intent === 'compare') {
      sessionData.step = STEP.NONE;
      return res.json({ reply: 'Car comparison is coming soon! You’ll be able to compare two models side by side.', options: ['Find a car', 'Loan calculator'] });
    }

    
    // —— Find a car: multi-step flow ——
    const wantCar = intent === 'recommend' || intent === 'want_car' || /find|look for|want a car|recommend|suggest|show me cars/i.test(message);

    if (wantCar && sessionData.step === STEP.NONE) {
      sessionData.step = STEP.BUDGET;
      db.collection('analytics').add({ type: 'search', message, timestamp: new Date() }).catch(() => {});
      return res.json({
        reply: "Great! Let’s find the right car for you. What’s your budget?",
        options: ['Under ₱1M', '₱1M – ₱2M', 'Over ₱2M', 'No preference'],
      });
    }

    if (sessionData.step === STEP.BUDGET) {
      if (parseBudget(message) != null) sessionData.budget = parseBudget(message);
      if (/no preference|any|don't care/i.test(message)) sessionData.budget = null;
      sessionData.step = STEP.FUEL;
      return res.json({
        reply: sessionData.budget
          ? `Got it — around ₱${sessionData.budget >= 1000000 ? (sessionData.budget / 1000000).toFixed(1) + 'M' : sessionData.budget.toLocaleString()}. What fuel type do you prefer?`
          : "No budget limit. What fuel type do you prefer?",
        options: ['Diesel', 'Petrol', 'Hybrid', 'Electric', 'No preference'],
      });
    }

    if (sessionData.step === STEP.FUEL) {
      if (entities.fuel) sessionData.fuel = entities.fuel;
      if (/no preference|any|don't care/i.test(message)) sessionData.fuel = null;
      sessionData.step = STEP.TYPE;
      return res.json({
        reply: sessionData.fuel ? `Noted — ${sessionData.fuel}. What body type do you prefer?` : "No preference on fuel. What body type do you prefer?",
        options: ['SUV', 'Sedan', 'Hatchback', 'Pickup', 'No preference'],
      });
    }

    if (sessionData.step === STEP.TYPE) {
      if (entities.type) sessionData.type = entities.type;
      if (/no preference|any|don't care/i.test(message)) sessionData.type = null;
      sessionData.step = STEP.SEATS;
      return res.json({
        reply: sessionData.type ? `Got it — ${sessionData.type}. How many seats do you need?` : "No preference on type. How many seats do you need?",
        options: ['5 seats', '7 seats', 'Any'],
      });
    }

    if (sessionData.step === STEP.SEATS) {
      if (entities.seats) sessionData.seats = entities.seats;
      if (/any|no preference|don't care/i.test(message)) sessionData.seats = null;
      sessionData.step = STEP.READY;
      const cars = await recommendCars(sessionData);
      sessionData.step = STEP.NONE;
      if (cars && cars.length > 0) {
        return res.json({ reply: `Here are ${cars.length} recommendation(s) that match your preferences:`, replyCars: cars, options: ['Find another car', 'Loan calculator', 'Help'] });
      }
      return res.json({
        reply: "I couldn’t find cars matching all your filters. Want to try with fewer preferences?",
        options: ['Try again (relax filters)', 'Find a car', 'Help'],
      });
    }

    // —— User said "show cars" or "that's all" at SEATS step ——
    if (sessionData.step === STEP.SEATS && /show|that's all|done|ready|go ahead|yes|confirm|any|no preference/i.test(message)) {
      if (/any|no preference|don't care/i.test(message)) sessionData.seats = null;
      sessionData.step = STEP.READY;
      const cars = await recommendCars(sessionData);
      sessionData.step = STEP.NONE;
      if (cars && cars.length > 0) {
        return res.json({ reply: `Here are ${cars.length} recommendation(s):`, replyCars: cars, options: ['Find another car', 'Loan calculator'] });
      }
      return res.json({ reply: "I couldn’t find cars matching your filters.", options: ['Try again', 'Find a car'] });
    }

    // Default: offer main options
    sessionData.step = STEP.NONE;
    return res.json({
      reply: nlpResult.answer || "I’m not sure what you need. You can find a car, use the loan calculator, or ask for help.",
      options: ['Find a car', 'Loan calculator', 'Help'],
    });
  } catch (err) {
    console.error('Chat error:', err);
    return res.status(200).json({ reply: "Something went wrong. Please try again.", options: ['Find a car', 'Help'] });
  }
});

// Serve chat UI at root
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'chat.html'));
});

// Simple health check to verify Firebase connection
app.get('/firebase-health', async (req, res) => {
  try {
    const snapshot = await db.collection('cars').limit(1).get();
    const count = snapshot.size;
    return res.json({
      ok: true,
      message: `Connected to Firebase project "${serviceAccount.project_id}". Cars collection has ${count} document(s).`,
    });
  } catch (e) {
    console.error('Firebase health check error:', e);
    return res.status(500).json({ ok: false, error: e.message || String(e) });
  }
});

// Admin dashboard
app.get('/admin', async (req,res) => {
  const analyticsRef = db.collection('analytics');
  const snapshot = await analyticsRef.orderBy('timestamp','desc').limit(50).get();
  const logs = snapshot.docs.map(doc => doc.data());
  res.send(`
    <h1>Admin Dashboard</h1>
    <pre>${JSON.stringify(logs,null,2)}</pre>
  `);
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});