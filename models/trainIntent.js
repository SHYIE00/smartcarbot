const path = require('path');
const { NlpManager } = require('node-nlp');

// Create manager instance (same as server.js)
const manager = new NlpManager({ languages: ['en'], forceNER: true });

// Greeting
manager.addDocument('en', 'Hi', 'greeting');
manager.addDocument('en', 'Hello', 'greeting');
manager.addDocument('en', 'Hey', 'greeting');
manager.addDocument('en', 'Good morning', 'greeting');
manager.addDocument('en', 'Good afternoon', 'greeting');

// Help
manager.addDocument('en', 'What can you do', 'help');
manager.addDocument('en', 'Help', 'help');
manager.addDocument('en', 'How does this work', 'help');
manager.addDocument('en', 'What options do I have', 'help');

// Find / recommend car (conversation start)
manager.addDocument('en', 'Find a car', 'want_car');
manager.addDocument('en', 'I want to find a car', 'want_car');
manager.addDocument('en', 'Show me cars', 'want_car');
manager.addDocument('en', 'Recommend a car', 'recommend');
manager.addDocument('en', 'I need a car', 'want_car');
manager.addDocument('en', 'Looking for a car', 'want_car');
manager.addDocument('en', 'Show me a %type% under %budget%', 'recommend');
manager.addDocument('en', 'I want a %fuel% car', 'recommend');

// Compare
manager.addDocument('en', 'Compare cars', 'compare');
manager.addDocument('en', 'Compare %car1% with %car2%', 'compare');

// Loan
manager.addDocument('en', 'Calculate loan', 'loan');
manager.addDocument('en', 'Loan calculator', 'loan');
manager.addDocument('en', 'Monthly payment for %car%', 'loan');
manager.addDocument('en', 'What would my payment be', 'loan');

// Train and save
const modelPath = path.join(__dirname, 'intentModel.json');
(async () => {
  await manager.train();
  manager.save(modelPath);
  console.log('Intent model trained and saved to', modelPath);
})();