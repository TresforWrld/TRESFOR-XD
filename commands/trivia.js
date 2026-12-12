const axios = require('axios');

const BUILTIN_TRIVIA = [
  {
    category: 'General Knowledge',
    question: 'Which planet in our solar system has the most moons?',
    options: ['Saturn', 'Jupiter', 'Mars', 'Venus'],
    answer: 'Saturn',
  },
  {
    category: 'General Knowledge',
    question: 'What is the hardest natural substance on Earth?',
    options: ['Diamond', 'Quartz', 'Topaz', 'Obsidian'],
    answer: 'Diamond',
  },
  {
    category: 'Geography',
    question: 'Which river is the longest in Africa?',
    options: ['Nile River', 'Zambezi River', 'Limpopo River', 'Orange River'],
    answer: 'Nile River',
  },
  {
    category: 'Geography',
    question: 'Which country has the largest land area in the world?',
    options: ['Russia', 'Canada', 'China', 'Brazil'],
    answer: 'Russia',
  },
  {
    category: 'Science',
    question: "What chemical element has the symbol 'Au'?",
    options: ['Gold', 'Silver', 'Argon', 'Aluminum'],
    answer: 'Gold',
  },
  {
    category: 'Science',
    question: 'What gas do plants absorb from the atmosphere during photosynthesis?',
    options: ['Carbon Dioxide', 'Oxygen', 'Nitrogen', 'Helium'],
    answer: 'Carbon Dioxide',
  },
  {
    category: 'History',
    question: 'In which year did humans first land on the Moon?',
    options: ['1969', '1965', '1971', '1959'],
    answer: '1969',
  },
  {
    category: 'Technology',
    question: "What does 'HTTP' stand for in web addresses?",
    options: [
      'HyperText Transfer Protocol',
      'High Transfer Text Process',
      'Hyperlink Terminal Transmission Path',
      'Host Transfer Type Protocol',
    ],
    answer: 'HyperText Transfer Protocol',
  },
  {
    category: 'Anime & Manga',
    question: "In 'Demon Slayer', what breathing style does Tanjiro Kamado primarily use?",
    options: ['Water Breathing', 'Thunder Breathing', 'Wind Breathing', 'Stone Breathing'],
    answer: 'Water Breathing',
  },
  {
    category: 'Anime & Manga',
    question: "Who is the main protagonist of 'Solo Leveling'?",
    options: ['Sung Jin-Woo', 'Gojo Satoru', 'Denji', 'Yuta Okkotsu'],
    answer: 'Sung Jin-Woo',
  },
  {
    category: 'Anime & Manga',
    question: "In 'Frieren: Beyond Journey's End', what species is Frieren?",
    options: ['Elf', 'Demon', 'Dwarf', 'Human'],
    answer: 'Elf',
  },
  {
    category: 'Anime & Manga',
    question: "What is the name of the devil/weapon hybrid in 'Chainsaw Man'?",
    options: ['Pochita', 'Kon', 'Nyanko', 'Bucky'],
    answer: 'Pochita',
  },
  {
    category: 'Gaming',
    question: 'Which video game features the blocky sandbox world of biomes, redstone, and the Ender Dragon?',
    options: ['Minecraft', 'Terraria', 'Roblox', 'Valorant'],
    answer: 'Minecraft',
  },
  {
    category: 'Gaming',
    question: "In 'Grand Theft Auto: San Andreas', what is the name of the main character?",
    options: ['Carl Johnson', 'Tommy Vercetti', 'Niko Bellic', 'Franklin Clinton'],
    answer: 'Carl Johnson',
  },
  {
    category: 'Sports',
    question: 'How many players are on a standard soccer (football) team on the pitch at one time?',
    options: ['11', '9', '10', '12'],
    answer: '11',
  },
  {
    category: 'Music',
    question: 'How many semitones are in one musical octave?',
    options: ['12', '8', '10', '7'],
    answer: '12',
  },
  {
    category: 'Literature',
    question: "Who wrote the novel '1984'?",
    options: ['George Orwell', 'Aldous Huxley', 'Ray Bradbury', 'Ernest Hemingway'],
    answer: 'George Orwell',
  },
  {
    category: 'Mythology',
    question: 'In Greek mythology, who is the god of the sea?',
    options: ['Poseidon', 'Zeus', 'Hades', 'Apollo'],
    answer: 'Poseidon',
  },
  {
    category: 'Space',
    question: 'Which galaxy is Earth located in?',
    options: ['Milky Way', 'Andromeda', 'Triangulum', 'Sombrero'],
    answer: 'Milky Way',
  },
  {
    category: 'Biology',
    question: 'How many chambers does a typical human heart have?',
    options: ['4', '2', '3', '6'],
    answer: '4',
  },
  {
    category: 'Geography',
    question: 'What is the capital city of Japan?',
    options: ['Tokyo', 'Kyoto', 'Osaka', 'Sapporo'],
    answer: 'Tokyo',
  },
  {
    category: 'Science',
    question: 'What is the speed of light in a vacuum approximately?',
    options: ['300,000 km/s', '150,000 km/s', '30,000 km/s', '1,080 km/s'],
    answer: '300,000 km/s',
  },
  {
    category: 'Technology',
    question: 'Which data structure operates on a Last-In, First-Out (LIFO) principle?',
    options: ['Stack', 'Queue', 'Hash Map', 'Binary Tree'],
    answer: 'Stack',
  },
  {
    category: 'Movies',
    question: "Which studio produced 'Spirited Away'?",
    options: ['Studio Ghibli', 'MAPPA', 'Wit Studio', 'Ufotable'],
    answer: 'Studio Ghibli',
  },
  {
    category: 'Chemistry',
    question: 'What is the pH value of pure water at 25°C?',
    options: ['7', '1', '14', '5'],
    answer: '7',
  },
  {
    category: 'Geography',
    question: 'Which ocean is the largest and deepest on Earth?',
    options: ['Pacific Ocean', 'Atlantic Ocean', 'Indian Ocean', 'Arctic Ocean'],
    answer: 'Pacific Ocean',
  },
  {
    category: 'History',
    question: 'Which ancient civilization built Machu Picchu?',
    options: ['Inca', 'Maya', 'Aztec', 'Olmec'],
    answer: 'Inca',
  },
  {
    category: 'Mathematics',
    question: 'What is the value of 12 squared (12²)?',
    options: ['144', '124', '164', '112'],
    answer: '144',
  },
  {
    category: 'General Knowledge',
    question: 'How many keys are on a standard full-size piano?',
    options: ['88', '76', '61', '92'],
    answer: '88',
  },
  {
    category: 'Science',
    question: 'Which part of the plant cell conducts photosynthesis?',
    options: ['Chloroplast', 'Mitochondrion', 'Ribosome', 'Golgi apparatus'],
    answer: 'Chloroplast',
  },
  {
    category: 'Mathematics',
    question: 'What is 7 × 8?',
    options: ['56', '64', '49', '62'],
    answer: '56',
  },
  {
    category: 'Mathematics',
    question: 'What is 9 × 6?',
    options: ['54', '60', '45', '60'],
    answer: '54',
  },
  {
    category: 'Mathematics',
    question: 'What is 11 × 12?',
    options: ['132', '144', '121', '138'],
    answer: '132',
  },
  {
    category: 'Mathematics',
    question: 'What is 13 × 4?',
    options: ['52', '56', '39', '58'],
    answer: '52',
  },
  {
    category: 'Mathematics',
    question: 'What is 14 × 5?',
    options: ['70', '75', '56', '76'],
    answer: '70',
  },
  {
    category: 'Mathematics',
    question: 'What is 15 × 3?',
    options: ['45', '48', '30', '51'],
    answer: '45',
  },
  {
    category: 'Mathematics',
    question: 'What is 16 × 4?',
    options: ['64', '68', '48', '70'],
    answer: '64',
  },
  {
    category: 'Mathematics',
    question: 'What is 18 × 2?',
    options: ['36', '38', '18', '42'],
    answer: '36',
  },
  {
    category: 'Mathematics',
    question: 'What is 19 × 3?',
    options: ['57', '60', '38', '63'],
    answer: '57',
  },
  {
    category: 'Mathematics',
    question: 'What is 21 × 4?',
    options: ['84', '88', '63', '90'],
    answer: '84',
  },
  {
    category: 'Mathematics',
    question: 'What is 22 × 3?',
    options: ['66', '69', '44', '72'],
    answer: '66',
  },
  {
    category: 'Mathematics',
    question: 'What is 24 × 2?',
    options: ['48', '50', '24', '54'],
    answer: '48',
  },
  {
    category: 'Mathematics',
    question: 'What is 25 × 4?',
    options: ['100', '104', '75', '106'],
    answer: '100',
  },
  {
    category: 'Mathematics',
    question: 'What is 6 × 14?',
    options: ['84', '98', '78', '90'],
    answer: '84',
  },
  {
    category: 'Mathematics',
    question: 'What is 8 × 12?',
    options: ['96', '108', '88', '102'],
    answer: '96',
  },
  {
    category: 'Mathematics',
    question: 'What is 9 × 11?',
    options: ['99', '110', '90', '105'],
    answer: '99',
  },
  {
    category: 'Mathematics',
    question: 'What is 7 × 13?',
    options: ['91', '104', '84', '97'],
    answer: '91',
  },
  {
    category: 'Mathematics',
    question: 'What is 5 × 19?',
    options: ['95', '114', '90', '101'],
    answer: '95',
  },
  {
    category: 'Mathematics',
    question: 'What is 4 × 23?',
    options: ['92', '115', '88', '98'],
    answer: '92',
  },
  {
    category: 'Mathematics',
    question: 'What is 3 × 29?',
    options: ['87', '116', '84', '93'],
    answer: '87',
  },
  {
    category: 'Science',
    question: 'What is the chemical symbol for Sodium?',
    options: ['Na', 'So', 'Sd', 'No'],
    answer: 'Na',
  },
  {
    category: 'Science',
    question: 'What is the chemical symbol for Iron?',
    options: ['Fe', 'Ir', 'In', 'Io'],
    answer: 'Fe',
  },
  {
    category: 'Science',
    question: 'What is the chemical symbol for Potassium?',
    options: ['K', 'P', 'Pt', 'Po'],
    answer: 'K',
  },
  {
    category: 'Science',
    question: 'What is the chemical symbol for Mercury?',
    options: ['Hg', 'Me', 'Mc', 'Mr'],
    answer: 'Hg',
  },
  {
    category: 'Science',
    question: 'Which planet is closest to the Sun?',
    options: ['Mercury', 'Venus', 'Earth', 'Mars'],
    answer: 'Mercury',
  },
  {
    category: 'Science',
    question: 'Which planet is known as the Red Planet?',
    options: ['Mars', 'Jupiter', 'Saturn', 'Uranus'],
    answer: 'Mars',
  },
  {
    category: 'Science',
    question: 'What is the powerhouse of the cell often called?',
    options: ['Mitochondrion', 'Nucleus', 'Lysosome', 'Vacuole'],
    answer: 'Mitochondrion',
  },
  {
    category: 'Science',
    question: "What is the most abundant gas in Earth's atmosphere?",
    options: ['Nitrogen', 'Oxygen', 'Carbon Dioxide', 'Argon'],
    answer: 'Nitrogen',
  },
  {
    category: 'Science',
    question: 'What force keeps planets in orbit around the Sun?',
    options: ['Gravity', 'Magnetism', 'Friction', 'Inertia'],
    answer: 'Gravity',
  },
  {
    category: 'Science',
    question: 'At sea level, what is the boiling point of pure water in Celsius?',
    options: ['100°C', '90°C', '80°C', '120°C'],
    answer: '100°C',
  },
  {
    category: 'Geography',
    question: 'What is the capital city of Australia?',
    options: ['Canberra', 'Sydney', 'Melbourne', 'Perth'],
    answer: 'Canberra',
  },
  {
    category: 'Geography',
    question: 'What is the capital city of Canada?',
    options: ['Ottawa', 'Toronto', 'Vancouver', 'Montreal'],
    answer: 'Ottawa',
  },
  {
    category: 'Geography',
    question: 'What is the capital city of Brazil?',
    options: ['Brasília', 'Rio de Janeiro', 'São Paulo', 'Salvador'],
    answer: 'Brasília',
  },
  {
    category: 'Geography',
    question: 'What is the capital city of Egypt?',
    options: ['Cairo', 'Alexandria', 'Giza', 'Luxor'],
    answer: 'Cairo',
  },
  {
    category: 'Geography',
    question: 'What is the capital city of Kenya?',
    options: ['Nairobi', 'Mombasa', 'Kisumu', 'Nakuru'],
    answer: 'Nairobi',
  },
  {
    category: 'Geography',
    question: 'What is the capital city of South Africa?',
    options: ['Pretoria', 'Johannesburg', 'Durban', 'Bloemfontein'],
    answer: 'Pretoria',
  },
  {
    category: 'Geography',
    question: 'Which continent has the most countries?',
    options: ['Africa', 'Asia', 'Europe', 'South America'],
    answer: 'Africa',
  },
  {
    category: 'Geography',
    question: 'Which desert is the largest hot desert in the world?',
    options: ['Sahara Desert', 'Gobi Desert', 'Kalahari Desert', 'Mojave Desert'],
    answer: 'Sahara Desert',
  },
  {
    category: 'Geography',
    question: 'Which mountain range separates Europe and Asia?',
    options: ['Ural Mountains', 'Andes Mountains', 'Rockies', 'Alps'],
    answer: 'Ural Mountains',
  },
  {
    category: 'Geography',
    question: 'Which country is known as the Land of the Rising Sun?',
    options: ['Japan', 'South Korea', 'Thailand', 'Vietnam'],
    answer: 'Japan',
  },
  {
    category: 'Technology',
    question: "What does 'CPU' stand for?",
    options: [
      'Central Processing Unit',
      'Computer Power Utility',
      'Core Program Unit',
      'Central Peripheral User',
    ],
    answer: 'Central Processing Unit',
  },
  {
    category: 'Technology',
    question: "What does 'RAM' stand for in computing?",
    options: [
      'Random Access Memory',
      'Readily Available Module',
      'Rapid Action Memory',
      'Run Allocation Matrix',
    ],
    answer: 'Random Access Memory',
  },
  {
    category: 'Technology',
    question: "What does 'URL' stand for?",
    options: [
      'Uniform Resource Locator',
      'Universal Routing Link',
      'Unified Reference List',
      'User Resource Label',
    ],
    answer: 'Uniform Resource Locator',
  },
  {
    category: 'Technology',
    question: 'Which company created the TypeScript programming language?',
    options: ['Microsoft', 'Google', 'Meta', 'Apple'],
    answer: 'Microsoft',
  },
  {
    category: 'Technology',
    question: 'Which data format uses key-value pairs and curly braces like {"key": "value"}?',
    options: ['JSON', 'CSV', 'XML', 'YAML'],
    answer: 'JSON',
  },
  {
    category: 'Technology',
    question: 'In Git, which command creates a new branch or switches to an existing one?',
    options: ['git checkout', 'git init', 'git clone', 'git status'],
    answer: 'git checkout',
  },
  {
    category: 'Technology',
    question: 'What port number is standard for unencrypted HTTP traffic?',
    options: ['80', '443', '21', '22'],
    answer: '80',
  },
  {
    category: 'Technology',
    question: 'What port number is standard for HTTPS traffic?',
    options: ['443', '80', '8080', '53'],
    answer: '443',
  },
  {
    category: 'Technology',
    question: "What does 'SQL' stand for?",
    options: [
      'Structured Query Language',
      'Simple Question Logic',
      'System Queue Link',
      'Standard Quote Language',
    ],
    answer: 'Structured Query Language',
  },
  {
    category: 'Technology',
    question: 'Which company developed the Android mobile operating system?',
    options: ['Google', 'Samsung', 'Sony', 'Nokia'],
    answer: 'Google',
  },
  {
    category: 'Anime & Manga',
    question: "Who is the captain of the Straw Hat Pirates in 'One Piece'?",
    options: ['Monkey D. Luffy', 'Roronoa Zoro', 'Sanji', 'Shanks'],
    answer: 'Monkey D. Luffy',
  },
  {
    category: 'Anime & Manga',
    question: "In 'Naruto', what is the name of the nine-tailed fox sealed inside Naruto?",
    options: ['Kurama', 'Matatabi', 'Shukaku', 'Gyuki'],
    answer: 'Kurama',
  },
  {
    category: 'Anime & Manga',
    question: "In 'Jujutsu Kaisen', who is the strongest special-grade sorcerer teacher at Tokyo Jujutsu High?",
    options: ['Satoru Gojo', 'Kento Nanami', 'Aoi Todo', 'Suguru Geto'],
    answer: 'Satoru Gojo',
  },
  {
    category: 'Anime & Manga',
    question: "In 'Death Note', what is the name of the shinigami who drops his notebook in the human world?",
    options: ['Ryuk', 'Rem', 'L', 'Near'],
    answer: 'Ryuk',
  },
  {
    category: 'Anime & Manga',
    question: "In 'Attack on Titan', what is the name of the walled territory where humanity lives?",
    options: ['Paradis', 'Marley', 'Liberio', 'Hizuru'],
    answer: 'Paradis',
  },
  {
    category: 'Gaming',
    question: "In 'Pokémon', which electric mouse is the mascot of the franchise?",
    options: ['Pikachu', 'Eevee', 'Raichu', 'Pichu'],
    answer: 'Pikachu',
  },
  {
    category: 'Gaming',
    question: "What is the name of the princess in the 'Super Mario' series?",
    options: ['Princess Peach', 'Princess Zelda', 'Samus Aran', 'Daisy'],
    answer: 'Princess Peach',
  },
  {
    category: 'Gaming',
    question: "In 'The Legend of Zelda', what is the name of the green-tuniced hero?",
    options: ['Link', 'Zelda', 'Ganondorf', 'Navi'],
    answer: 'Link',
  },
  {
    category: 'Movies',
    question: "Who directed the sci-fi movie 'Inception'?",
    options: ['Christopher Nolan', 'Steven Spielberg', 'Denis Villeneuve', 'Ridley Scott'],
    answer: 'Christopher Nolan',
  },
  {
    category: 'Movies',
    question: "What is the name of the fictional African nation in 'Black Panther'?",
    options: ['Wakanda', 'Genosha', 'Zamunda', 'Latveria'],
    answer: 'Wakanda',
  },
];

const TRIVIA_TIMEOUT_MS = 45000;

let triviaGames = {};
let shuffledDeck = [];

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&rsquo;/g, "'")
    .replace(/&lsquo;/g, "'")
    .replace(/&ldquo;/g, '"')
    .replace(/&rdquo;/g, '"')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—');
}

function normalizeAnswer(str = '') {
  return decodeHtmlEntities(str)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s°%]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getNextBuiltinTrivia() {
  if (shuffledDeck.length === 0) {
    shuffledDeck = shuffleArray(BUILTIN_TRIVIA);
  }
  const item = shuffledDeck.pop();
  return {
    category: item.category,
    question: item.question,
    correctAnswer: item.answer,
    options: shuffleArray(item.options),
  };
}

function formatTriviaBanner(lines) {
  const body = lines.map((line) => `✩ ${line}`).join('\n');
  return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥
${body}
🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function cleanupTrivia(chatId) {
  const game = triviaGames[chatId];
  if (game && game.timer) {
    clearTimeout(game.timer);
  }
  delete triviaGames[chatId];
}

function hasActiveTrivia(chatId) {
  return Boolean(triviaGames[chatId]);
}

async function startTrivia(sock, chatId) {
  if (triviaGames[chatId]) {
    await sock.sendMessage(chatId, {
      text: formatTriviaBanner(['⚠️ 𝐀 𝐭𝐫𝐢𝐯𝐢𝐚 𝐠𝐚𝐦𝐞 𝐢𝐬 𝐚𝐥𝐫𝐞𝐚𝐝𝐲 𝐢𝐧 𝐩𝐫𝐨𝐠𝐫𝐞𝐬𝐬!']),
    });
    return;
  }

  let gameData = null;
  try {
    const response = await axios.get('https://opentdb.com/api.php?amount=1&type=multiple', {
      timeout: 8000,
    });
    const questionData = response?.data?.results?.[0];
    if (questionData && questionData.question && questionData.correct_answer) {
      const correctAnswer = decodeHtmlEntities(questionData.correct_answer);
      const incorrectAnswers = (questionData.incorrect_answers || []).map(decodeHtmlEntities);
      gameData = {
        category: decodeHtmlEntities(questionData.category || 'Trivia'),
        question: decodeHtmlEntities(questionData.question),
        correctAnswer,
        options: shuffleArray([...incorrectAnswers, correctAnswer]),
      };
    }
  } catch (_) {
    // Fallback to built-in trivia bank when offline or API rate-limited
  }

  if (!gameData) {
    gameData = getNextBuiltinTrivia();
  }

  const timer = setTimeout(async () => {
    if (!triviaGames[chatId]) return;
    const expiredCorrect = triviaGames[chatId].correctAnswer;
    delete triviaGames[chatId];
    try {
      await sock.sendMessage(chatId, {
        text: formatTriviaBanner([
          '⏰ 𝐓𝐢𝐦𝐞 𝐮𝐩!',
          `𝐂𝐨𝐫𝐫𝐞𝐜𝐭 : ${expiredCorrect}`,
        ]),
      });
    } catch (_) {
      // Ignore send errors on expired session
    }
  }, TRIVIA_TIMEOUT_MS);

  triviaGames[chatId] = {
    ...gameData,
    timer,
  };

  const labeledOptions = gameData.options.map((opt, idx) => `${idx + 1}. ${opt}`);
  await sock.sendMessage(chatId, {
    text: formatTriviaBanner([
      '𝐓𝐫𝐢𝐯𝐢𝐚 𝐓𝐢𝐦𝐞 🧠',
      `𝐂𝐚𝐭𝐞𝐠𝐨𝐫𝐲 : ${gameData.category}`,
      `𝐐𝐮𝐞𝐬𝐭𝐢𝐨𝐧  : ${gameData.question}`,
      '𝐎𝐩𝐭𝐢𝐨𝐧𝐬   :',
      ...labeledOptions,
      '𝐑𝐞𝐩𝐥𝐲 𝐰𝐢𝐭𝐡 𝐭𝐡𝐞 𝐚𝐧𝐬𝐰𝐞𝐫 𝐨𝐫 𝐧𝐮𝐦𝐛𝐞𝐫 (𝟏-𝟒)!',
    ]),
  });
}

async function answerTrivia(sock, chatId, answer) {
  if (!triviaGames[chatId]) {
    await sock.sendMessage(chatId, {
      text: formatTriviaBanner(['❌ 𝐍𝐨 𝐭𝐫𝐢𝐯𝐢𝐚 𝐠𝐚𝐦𝐞 𝐢𝐬 𝐢𝐧 𝐩𝐫𝐨𝐠𝐫𝐞𝐬𝐬.']),
    });
    return;
  }

  const game = triviaGames[chatId];
  const cleanInput = String(answer || '').trim();
  const optionMatch = cleanInput.match(/^(?:option\s*)?([1-4])$/i);
  const numericChoice = optionMatch ? parseInt(optionMatch[1], 10) : NaN;

  let resolvedAnswer = cleanInput;
  if (!Number.isNaN(numericChoice) && numericChoice >= 1 && numericChoice <= game.options.length) {
    resolvedAnswer = game.options[numericChoice - 1];
  }

  const isCorrect = normalizeAnswer(resolvedAnswer) === normalizeAnswer(game.correctAnswer);

  cleanupTrivia(chatId);

  if (isCorrect) {
    await sock.sendMessage(chatId, {
      text: formatTriviaBanner(['✅ 𝐂𝐨𝐫𝐫𝐞𝐜𝐭!', `𝐀𝐧𝐬𝐰𝐞𝐫 : ${game.correctAnswer}`]),
    });
  } else {
    await sock.sendMessage(chatId, {
      text: formatTriviaBanner(['❌ 𝐖𝐫𝐨𝐧𝐠!', `𝐂𝐨𝐫𝐫𝐞𝐜𝐭 : ${game.correctAnswer}`]),
    });
  }
}

module.exports = { startTrivia, answerTrivia, hasActiveTrivia };
