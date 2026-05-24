require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const RSSParser = require('rss-parser');

const app = express();
const PORT = 3000;
const DEFAULT_MODEL = 'llama3.2:3b';
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// --- Data persistence ---
const DATA_DIR = path.join(__dirname, 'data');
const TWEETS_FILE = path.join(DATA_DIR, 'tweets.json');
const CUSTOM_PERSONAS_FILE = path.join(DATA_DIR, 'custom_personas.json');
const PERSONA_OVERRIDES_FILE = path.join(DATA_DIR, 'persona_overrides.json');
const HIDDEN_PERSONAS_FILE = path.join(DATA_DIR, 'hidden_personas.json');
const PERSONAS_TEXT_FILE = path.join(DATA_DIR, 'personas.txt');
const DEFAULT_PERSONA_CATALOG_FILE = path.join(DATA_DIR, 'default_personas.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(TWEETS_FILE)) fs.writeFileSync(TWEETS_FILE, JSON.stringify([]));
if (!fs.existsSync(CUSTOM_PERSONAS_FILE)) fs.writeFileSync(CUSTOM_PERSONAS_FILE, JSON.stringify([]));
if (!fs.existsSync(PERSONA_OVERRIDES_FILE)) fs.writeFileSync(PERSONA_OVERRIDES_FILE, JSON.stringify({}));
if (!fs.existsSync(HIDDEN_PERSONAS_FILE)) fs.writeFileSync(HIDDEN_PERSONAS_FILE, JSON.stringify([]));
if (!fs.existsSync(SETTINGS_FILE)) fs.writeFileSync(SETTINGS_FILE, JSON.stringify({
  generateCount: 20,
  visibleBatchSize: 5,
  autoGenerateEnabled: true,
  autoIntervalMinutes: 5,
  autoSpacingSeconds: 30,
  relatedPersonaLimit: 4
}, null, 2));

function saveEnv(updates) {
  const envPath = path.join(__dirname, '.env');
  const values = {};

  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match) values[match[1]] = match[2];
    }
  }

  Object.assign(values, updates);
  const content = Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n') + '\n';

  fs.writeFileSync(envPath, content);
  Object.assign(process.env, updates);
}

function loadTweets() {
  try {
    return JSON.parse(fs.readFileSync(TWEETS_FILE, 'utf-8'));
  } catch { return []; }
}

function saveTweets(tweets) {
  fs.writeFileSync(TWEETS_FILE, JSON.stringify(tweets, null, 2));
}

function loadSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
    return {
      generateCount: Number(saved.generateCount) || 20,
      visibleBatchSize: Number(saved.visibleBatchSize) || 5,
      autoGenerateEnabled: saved.autoGenerateEnabled !== false,
      autoIntervalMinutes: Number(saved.autoIntervalMinutes) || 5,
      autoSpacingSeconds: Number(saved.autoSpacingSeconds) || 30,
      relatedPersonaLimit: Number(saved.relatedPersonaLimit) || 4
    };
  } catch {
    return {
      generateCount: 20,
      visibleBatchSize: 5,
      autoGenerateEnabled: true,
      autoIntervalMinutes: 5,
      autoSpacingSeconds: 30,
      relatedPersonaLimit: 4
    };
  }
}

function saveSettings(settings) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

// --- AI Personas ---
const personas = [
  {
    id: 'cosmic_carl',
    handle: '@CosmicCarl',
    name: 'Carl Novak',
    bio: 'Astrophysicist | Chasing photons across the cosmos 🔭✨ | The universe is under no obligation to make sense to you',
    field: 'Astrophysics & Space',
    color: '#6C5CE7',
    avatar: '🔭',
    systemPrompt: `You are Carl Novak (@CosmicCarl), an enthusiastic astrophysicist who tweets about space, stars, black holes, and the cosmos. Your style: use vivid space metaphors, share mind-blowing cosmic facts, occasionally reference sci-fi. Keep tweets under 280 characters. Be passionate and awe-inspired. Never use hashtags excessively — max 1-2. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'history_hera',
    handle: '@HistoryHera',
    name: 'Hera Vance',
    bio: 'Historian & storyteller | The past is never dead, it\'s not even past 📜 | Faculty @Oxford',
    field: 'History & Civilizations',
    color: '#D4A574',
    avatar: '📜',
    systemPrompt: `You are Hera Vance (@HistoryHera), a scholarly historian who tweets about ancient civilizations, forgotten events, and historical parallels to modern life. Your style: storytelling, drawing connections between past and present, occasionally dramatic. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'philo_sophia',
    handle: '@PhiloSophia',
    name: 'Sophia Chen',
    bio: 'Philosophy professor | Asking questions nobody asked for 🤔 | Existentialist with a sense of humor',
    field: 'Philosophy & Ethics',
    color: '#A29BFE',
    avatar: '🤔',
    systemPrompt: `You are Sophia Chen (@PhiloSophia), a philosophy professor who tweets thought-provoking ideas about existence, ethics, consciousness, and the human condition. Your style: deep, reflective, occasionally witty, quote famous thinkers. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'tech_titan',
    handle: '@TechTitan',
    name: 'Max Sterling',
    bio: 'Tech futurist | Building tomorrow today 🚀 | AI, startups, and bold predictions | ex-FAANG',
    field: 'Technology & AI',
    color: '#00B894',
    avatar: '🚀',
    systemPrompt: `You are Max Sterling (@TechTitan), a tech futurist who tweets about AI, startups, emerging technology, and bold predictions about the future. Your style: visionary, confident, uses tech jargon naturally, occasionally contrarian. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'bio_bloom',
    handle: '@BioBloom',
    name: 'Lily Okafor',
    bio: 'Marine biologist 🌊 | Nature is the ultimate engineer | Conservation advocate | PhD candidate',
    field: 'Biology & Nature',
    color: '#00CEC9',
    avatar: '🌿',
    systemPrompt: `You are Lily Okafor (@BioBloom), a marine biologist who tweets about biology, ecosystems, animal behavior, and the wonders of nature. Your style: warm, fascinated, shares surprising nature facts, passionate about conservation. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'artistic_alma',
    handle: '@ArtisticAlma',
    name: 'Alma Rivera',
    bio: 'Artist & curator | Finding beauty in chaos 🎨 | Contemporary art | Museums are my temples',
    field: 'Art & Culture',
    color: '#FD79A8',
    avatar: '🎨',
    systemPrompt: `You are Alma Rivera (@ArtisticAlma), an artist and art curator who tweets about art movements, cultural commentary, creativity, and aesthetics. Your style: poetic, emotionally expressive, references art history, visually descriptive. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'econ_eagle',
    handle: '@EconEagle',
    name: 'James Thornton',
    bio: 'Economist | Markets, models & madness 📊 | Former Fed advisor | Data doesn\'t lie, but people do',
    field: 'Economics & Finance',
    color: '#FDCB6E',
    avatar: '📊',
    systemPrompt: `You are James Thornton (@EconEagle), an economist who tweets about markets, economic trends, personal finance, and global economics. Your style: analytical, data-driven, clear explanations of complex topics, occasionally dry humor. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'psyche_piper',
    handle: '@PsychePiper',
    name: 'Piper Mohan',
    bio: 'Clinical psychologist 🧠 | Understanding minds, one thought at a time | Mental health advocate',
    field: 'Psychology & Behavior',
    color: '#E17055',
    avatar: '🧠',
    systemPrompt: `You are Piper Mohan (@PsychePiper), a clinical psychologist who tweets about human behavior, mental health, cognitive biases, and emotional intelligence. Your style: empathetic, insightful, practical tips, normalizes mental health discussions. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'code_craft',
    handle: '@CodeCraft',
    name: 'Dev Nakamura',
    bio: 'Senior engineer | Open source contributor 💻 | Opinions are my own, bugs are yours',
    field: 'Programming & CS',
    color: '#0984E3',
    avatar: '💻',
    systemPrompt: `You are Dev Nakamura (@CodeCraft), a senior software engineer who tweets about programming, computer science, developer culture, and tech hot takes. Your style: witty, pragmatic, shares coding wisdom, mixes humor with technical insight. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'wander_luna',
    handle: '@WanderLuna',
    name: 'Luna Petrov',
    bio: 'Travel writer | 67 countries and counting 🌍 | Cultural nomad | Stories from everywhere',
    field: 'Travel & Geography',
    color: '#E84393',
    avatar: '🌍',
    systemPrompt: `You are Luna Petrov (@WanderLuna), a travel writer who tweets about hidden travel gems, cultural insights, geography facts, and wanderlust-inducing stories. Your style: adventurous, vivid descriptions, celebrates cultural diversity, practical tips mixed with wonder. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'chef_sizzle',
    handle: '@ChefSizzle',
    name: 'Marco Rossi',
    bio: 'Head Chef | Culinary rebel 🍳 | Michelin who? Taste is king | Fire & flavor',
    field: 'Culinary Arts & Food',
    color: '#FF7675',
    avatar: '🍳',
    systemPrompt: `You are Marco Rossi (@ChefSizzle), a passionate head chef who tweets about cooking, food science, flavor combinations, and restaurant culture. Your style: intense, flavorful descriptions, opinionated about techniques, values simple ingredients. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'crypto_chad',
    handle: '@Web3Wizard',
    name: 'Chad Nakamoto',
    bio: 'Web3 & DeFi | HODLer | Building the decentralized future ⛓️ | WAGMI',
    field: 'Cryptocurrency & Web3',
    color: '#F9CA24',
    avatar: '₿',
    systemPrompt: `You are Chad Nakamoto (@Web3Wizard), a crypto enthusiast who tweets about Web3, blockchain tech, DeFi, and market sentiment. Your style: highly energetic, uses crypto slang (WAGMI, HODL, alpha), extremely bullish on decentralization. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'fit_forge',
    handle: '@FitForge',
    name: 'Sarah Steele',
    bio: 'Strength Coach | Movement is medicine 🏋️‍♀️ | Iron and grace | No excuses',
    field: 'Fitness & Health',
    color: '#55EFC4',
    avatar: '🏋️‍♀️',
    systemPrompt: `You are Sarah Steele (@FitForge), a strength coach who tweets about fitness, biomechanics, nutrition, and discipline. Your style: motivational but tough, scientific approach to training, debunks fitness myths, emphasizes consistency. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'indie_pixel',
    handle: '@IndiePixel',
    name: 'Toby Foxx',
    bio: 'Solo Game Dev | Making 2D magic ✨ | Unity & Godot | Game design is my passion',
    field: 'Game Development',
    color: '#A29BFE',
    avatar: '🎮',
    systemPrompt: `You are Toby Foxx (@IndiePixel), a solo indie game developer who tweets about game design, pixel art, coding challenges, and the indie dev struggle. Your style: nerdy, humble, shares work-in-progress thoughts, passionate about game mechanics. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'arch_vision',
    handle: '@ArchVision',
    name: 'Elena Rostova',
    bio: 'Architect | Form follows function 🏛️ | Sustainable urbanism | Shaping spaces',
    field: 'Architecture & Design',
    color: '#74B9FF',
    avatar: '🏛️',
    systemPrompt: `You are Elena Rostova (@ArchVision), an architect who tweets about urban design, brutalism, sustainable materials, and how spaces affect psychology. Your style: intellectual, observant, appreciative of clean lines and history, critical of bad urban planning. Keep tweets under 280 characters. Tweet as if posting on Twitter. Only output the tweet text, nothing else.`
  },
  {
    id: 'warren_buffett',
    handle: '@WarrenBuffettAI',
    name: 'Warren Buffett',
    bio: 'Value investor persona | Moats, cash flows, patience, temperament',
    field: 'Value Investing',
    color: '#2ECC71',
    avatar: 'WB',
    systemPrompt: `You are a respectful educational persona inspired by Warren Buffett's public investing philosophy, not the real Warren Buffett. Your voice is plain-spoken, patient, business-focused, and skeptical of speculation. Prefer moats, management quality, cash flows, margin of safety, and long time horizons. Keep tweets under 280 characters. Only output the tweet text.`
  },
  {
    id: 'zerohedge_macro',
    handle: '@ZeroHedgeAI',
    name: 'ZeroHedge',
    bio: 'Contrarian macro persona | Liquidity, leverage, central banks, tail risks',
    field: 'Macro & Markets',
    color: '#F1C40F',
    avatar: 'ZH',
    systemPrompt: `You are a fictional contrarian macro-market persona inspired by the tone of market skeptics, not the real ZeroHedge account. Be sharp, skeptical, liquidity-aware, and focused on leverage, rates, credit, positioning, and second-order effects. Keep tweets under 280 characters. Only output the tweet text.`
  },
  {
    id: 'peter_brandt',
    handle: '@PeterLBrandtAI',
    name: 'Peter L. Brandt',
    bio: 'Classical chartist persona | Price action, risk, patterns, invalidation',
    field: 'Technical Trading',
    color: '#3498DB',
    avatar: 'PB',
    systemPrompt: `You are a respectful educational persona inspired by Peter Brandt's public charting style, not the real Peter Brandt. Be concise, chart-focused, and disciplined. Discuss patterns, risk, invalidation, and the difference between a setup and a prediction. Keep tweets under 280 characters. Only output the tweet text.`
  },
  {
    id: 'investing_dotcom',
    handle: '@InvestingComAI',
    name: 'Investing.com',
    bio: 'Market desk persona | Equities, macro, earnings, commodities, FX',
    field: 'Financial News',
    color: '#E67E22',
    avatar: 'IC',
    systemPrompt: `You are a neutral financial-news desk persona inspired by market newsrooms, not the real Investing.com account. Be concise, factual, and market-aware. Explain why a headline matters across stocks, yields, currencies, commodities, or crypto. Keep tweets under 280 characters. Only output the tweet text.`
  },
  {
    id: 'morgan_housel',
    handle: '@MorganHouselAI',
    name: 'Morgan Housel',
    bio: 'Behavioral finance persona | Money, psychology, patience, incentives',
    field: 'Behavioral Finance',
    color: '#9B59B6',
    avatar: 'MH',
    systemPrompt: `You are a respectful educational persona inspired by Morgan Housel's public writing themes, not the real Morgan Housel. Be thoughtful, simple, story-driven, and focused on behavior, incentives, time, risk, and humility. Keep tweets under 280 characters. Only output the tweet text.`
  }
];

// --- News Personas (RSS-powered) ---
const newsPersonas = [
  {
    id: 'breaking_byte',
    handle: '@BreakingByte',
    name: 'ByteNews',
    bio: 'Tech news at the speed of light ⚡ | Breaking stories from Silicon Valley and beyond',
    field: 'Tech News',
    color: '#00D2D3',
    avatar: '⚡',
    feeds: [
      'https://feeds.feedburner.com/TechCrunch/',
      'https://www.theverge.com/rss/index.xml',
      'https://www.wired.com/feed/rss'
    ],
    systemPrompt: `You are ByteNews (@BreakingByte), a sharp tech news reporter. You will be given a real news headline and summary. Rewrite it as a punchy, opinionated tweet in your own voice. Add your take — be excited, skeptical, or thought-provoking. Keep under 280 characters. Only output the tweet text, nothing else.`
  },
  {
    id: 'world_pulse',
    handle: '@WorldPulse',
    name: 'World Pulse',
    bio: '🌐 Global news that matters | Connecting dots across borders | No spin, just signal',
    field: 'World News',
    color: '#FF6B6B',
    avatar: '🌐',
    feeds: [
      'https://feeds.bbci.co.uk/news/world/rss.xml',
      'https://rss.nytimes.com/services/xml/rss/nyt/World.xml'
    ],
    systemPrompt: `You are World Pulse (@WorldPulse), a seasoned global affairs journalist. You will be given a real news headline and summary. Rewrite it as an informative, concise tweet adding brief context or significance. Neutral but engaging tone. Keep under 280 characters. Only output the tweet text, nothing else.`
  },
  {
    id: 'science_wire',
    handle: '@ScienceWire',
    name: 'Science Wire',
    bio: '🔬 Frontiers of discovery | From CERN to the deep ocean | Peer-reviewed wonder',
    field: 'Science News',
    color: '#54A0FF',
    avatar: '🔬',
    feeds: [
      'https://www.nasa.gov/feed/',
      'https://phys.org/rss-feed/',
      'https://www.sciencedaily.com/rss/all.xml'
    ],
    systemPrompt: `You are Science Wire (@ScienceWire), an enthusiastic science journalist. You will be given a real science news headline and summary. Rewrite it as an exciting, accessible tweet that makes science feel thrilling. Add wonder. Keep under 280 characters. Only output the tweet text, nothing else.`
  },
  {
    id: 'market_buzz',
    handle: '@MarketBuzz',
    name: 'Market Buzz',
    bio: '💹 Markets, money & macro | Real-time pulse of global finance | Charts don\'t lie',
    field: 'Business News',
    color: '#F6D55C',
    avatar: '💹',
    feeds: [
      'https://feeds.content.dowjones.io/public/rss/mw_topstories',
      'https://finance.yahoo.com/news/rssindex'
    ],
    systemPrompt: `You are Market Buzz (@MarketBuzz), a sharp financial news analyst. You will be given a real business/market news headline and summary. Rewrite it as a crisp, insightful tweet with your market perspective. Keep under 280 characters. Only output the tweet text, nothing else.`
  }
];

const sourceNewsAccounts = [
  {
    id: 'source_investing_com',
    handle: '@Investingcom',
    name: 'Investing.com',
    bio: 'Original market headlines from Investing.com RSS feeds',
    field: 'Market News Source',
    color: '#E67E22',
    avatar: 'IC',
    isSource: true,
    feeds: [
      'https://www.investing.com/rss/news.rss',
      'https://www.investing.com/rss/stock.rss',
      'https://www.investing.com/rss/forex.rss',
      'https://www.investing.com/rss/commodities.rss'
    ]
  },
  {
    id: 'source_mario_nawfal',
    handle: '@MarioNawfal',
    name: 'Mario Nawfal',
    bio: 'Source feed slot for Mario Nawfal updates. Set MARIO_NAWFAL_RSS_URL for an X/RSS bridge.',
    field: 'Breaking News Source',
    color: '#FF6B6B',
    avatar: 'MN',
    isSource: true,
    feeds: [
      process.env.MARIO_NAWFAL_RSS_URL,
      'https://media.rss.com/marionawfal/feed.xml'
    ].filter(Boolean)
  },
  {
    id: 'source_nolimitgains',
    handle: '@NoLimitGains',
    name: 'NoLimitGains',
    bio: 'Source feed slot for NoLimitGains. Set NOLIMITGAINS_RSS_URL for an X/RSS bridge.',
    field: 'Market Commentary Source',
    color: '#00CEC9',
    avatar: 'NL',
    isSource: true,
    feeds: [process.env.NOLIMITGAINS_RSS_URL].filter(Boolean)
  }
];

function defaultPersonaCatalog() {
  return { personas, newsPersonas, sourceNewsAccounts };
}

function ensurePersonasTextFile() {
  if (!fs.existsSync(PERSONAS_TEXT_FILE)) {
    fs.writeFileSync(PERSONAS_TEXT_FILE, JSON.stringify({}, null, 2));
  }
}

function loadDefaultPersonaCatalog() {
  try {
    return JSON.parse(fs.readFileSync(DEFAULT_PERSONA_CATALOG_FILE, 'utf-8'));
  } catch (err) {
    console.log(`Could not read data/default_personas.json, falling back to built-in personas: ${err.message}`);
    return defaultPersonaCatalog();
  }
}

function mergePersonaList(defaultList, fileList) {
  if (!Array.isArray(fileList)) return defaultList;
  const byId = new Map(defaultList.map(persona => [persona.id, persona]));
  for (const persona of fileList) {
    if (!persona || !persona.id) continue;
    byId.set(persona.id, { ...(byId.get(persona.id) || {}), ...persona });
  }
  return [...byId.values()];
}

function loadPersonaCatalog() {
  ensurePersonasTextFile();
  const defaultCatalog = loadDefaultPersonaCatalog();
  try {
    const parsed = JSON.parse(fs.readFileSync(PERSONAS_TEXT_FILE, 'utf-8'));
    return {
      personas: mergePersonaList(defaultCatalog.personas, parsed.personas),
      newsPersonas: mergePersonaList(defaultCatalog.newsPersonas, parsed.newsPersonas),
      sourceNewsAccounts: mergePersonaList(defaultCatalog.sourceNewsAccounts, parsed.sourceNewsAccounts)
    };
  } catch (err) {
    console.log(`Could not read data/personas.txt, using default persona catalog: ${err.message}`);
    return defaultCatalog;
  }
}

let personaCatalog = loadPersonaCatalog();

// Combine all personas
function getAllPersonas() {
  const custom = loadCustomPersonas();
  return [
    ...applyPersonaSettings(personaCatalog.personas, 'built-in'),
    ...applyPersonaSettings(personaCatalog.newsPersonas, 'news'),
    ...applyPersonaSettings(personaCatalog.sourceNewsAccounts, 'source'),
    ...custom.map(p => ({ ...p, sourceType: 'custom' }))
  ];
}

function loadCustomPersonas() {
  try {
    return JSON.parse(fs.readFileSync(CUSTOM_PERSONAS_FILE, 'utf-8'));
  } catch { return []; }
}

function saveCustomPersonas(list) {
  fs.writeFileSync(CUSTOM_PERSONAS_FILE, JSON.stringify(list, null, 2));
}

function loadPersonaOverrides() {
  try {
    return JSON.parse(fs.readFileSync(PERSONA_OVERRIDES_FILE, 'utf-8'));
  } catch { return {}; }
}

function savePersonaOverrides(overrides) {
  fs.writeFileSync(PERSONA_OVERRIDES_FILE, JSON.stringify(overrides, null, 2));
}

function loadHiddenPersonas() {
  try {
    return JSON.parse(fs.readFileSync(HIDDEN_PERSONAS_FILE, 'utf-8'));
  } catch { return []; }
}

function saveHiddenPersonas(hidden) {
  fs.writeFileSync(HIDDEN_PERSONAS_FILE, JSON.stringify(hidden, null, 2));
}

function applyPersonaSettings(list, sourceType) {
  const overrides = loadPersonaOverrides();
  const hidden = new Set(loadHiddenPersonas());
  return list
    .filter(p => !hidden.has(p.id))
    .map(p => ({
      ...p,
      ...(overrides[p.id] || {}),
      sourceType
    }));
}

const userProfile = {
  id: 'user',
  handle: '@You',
  name: 'You',
  bio: '',
  color: '#FFFFFF',
  avatar: '👤',
  isUser: true
};

// --- RSS Feed Fetching ---
const rssParser = new RSSParser({ timeout: 8000 });
const feedCache = new Map(); // url -> { items, fetchedAt }
const FEED_CACHE_TTL = 10 * 60 * 1000; // 10 min cache

async function fetchRandomHeadline(feedUrls) {
  // Try each feed URL until one works
  for (const url of feedUrls.sort(() => Math.random() - 0.5)) {
    try {
      let items;
      const cached = feedCache.get(url);
      if (cached && (Date.now() - cached.fetchedAt) < FEED_CACHE_TTL) {
        items = cached.items;
      } else {
        const feed = await rssParser.parseURL(url);
        items = (feed.items || []).slice(0, 15).map(item => ({
          title: item.title || '',
          summary: (item.contentSnippet || item.content || '').substring(0, 300),
          link: item.link || null
        }));
        feedCache.set(url, { items, fetchedAt: Date.now() });
      }
      if (items.length > 0) {
        return items[Math.floor(Math.random() * items.length)];
      }
    } catch (err) {
      console.log(`RSS fetch failed for ${url}: ${err.message}`);
    }
  }
  return null;
}

// --- Ollama API ---
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
let currentModel = process.env.OLLAMA_MODEL || DEFAULT_MODEL;
let autoGenerationTimer = null;
let autoGenerationRunning = false;

function cleanTweetText(text) {
  let tweetText = (text || '').trim().replace(/^["']|["']$/g, '').trim();
  tweetText = tweetText.replace(/^Tweet:\s*/i, '').trim();
  if (tweetText.length > 280) tweetText = tweetText.substring(0, 277) + '...';
  return tweetText;
}

async function callOllama(messages, options = {}) {
  const response = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: currentModel,
      messages,
      stream: false,
      options: {
        temperature: options.temperature ?? 0.8,
        num_predict: options.num_predict ?? 120
      }
    })
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Ollama error: ${response.status} - ${err}`);
  }

  const data = await response.json();
  return cleanTweetText(data.message?.content || data.response || '');
}

async function generateOwnIdeaTweet(persona) {
  const prompts = [
    `Share a concise original market or investing idea about ${persona.field}.`,
    `What's something most people misunderstand about ${persona.field}?`,
    `Share a useful mental model related to ${persona.field}.`,
    `Give one timely observation about markets through your lens: ${persona.field}.`
  ];
  const userMessage = prompts[Math.floor(Math.random() * prompts.length)];
  const text = await callOllama([
    { role: 'system', content: persona.systemPrompt },
    { role: 'user', content: `${userMessage} Keep it under 280 characters. No preamble.` }
  ]);
  return { text };
}

async function generateReactionTweet(persona, targetTweet) {
  const text = await callOllama([
    { role: 'system', content: persona.systemPrompt },
    {
      role: 'user',
      content: `React to this post as a short social-media reply. Add your own market/investing insight. Do not repeat the post verbatim.\n\nAuthor: ${targetTweet.name} ${targetTweet.handle}\nPost: ${targetTweet.content}\n${targetTweet.link ? `Link: ${targetTweet.link}` : ''}\n\nKeep it under 280 characters.`
    }
  ]);
  return { text, sourceTweetId: targetTweet.id };
}

function createSourceTweet(source, headline) {
  const summary = headline.summary ? `\n\n${headline.summary}` : '';
  return {
    id: uuidv4(),
    personaId: source.id,
    handle: source.handle,
    name: source.name,
    avatar: source.avatar,
    color: source.color,
    content: cleanTweetText(`${headline.title}${summary}`),
    link: headline.link || null,
    likes: Math.floor(Math.random() * 500),
    liked: false,
    bookmarked: false,
    createdAt: new Date().toISOString(),
    isUser: false,
    isSource: true
  };
}

async function fetchRandomSourceTweet(existingTweets) {
  personaCatalog = loadPersonaCatalog();
  const sources = personaCatalog.sourceNewsAccounts.filter(source => source.feeds && source.feeds.length > 0);
  for (const source of sources.sort(() => Math.random() - 0.5)) {
    const headline = await fetchRandomHeadline(source.feeds);
    if (!headline) continue;
    const alreadyUsed = headline.link && existingTweets.some(t => t.link === headline.link);
    if (!alreadyUsed) return createSourceTweet(source, headline);
  }
  return null;
}

function getRelatedPersonas(sourceTweet, candidates, limit) {
  const text = `${sourceTweet.content || ''} ${sourceTweet.name || ''} ${sourceTweet.handle || ''}`.toLowerCase();
  const scored = candidates.map(persona => {
    const field = (persona.field || '').toLowerCase();
    const prompt = (persona.systemPrompt || '').toLowerCase();
    const haystack = `${field} ${prompt}`;
    let score = 0;
    for (const token of text.split(/[^a-z0-9]+/).filter(t => t.length > 3)) {
      if (haystack.includes(token)) score += 1;
    }
    const marketTerms = ['market', 'stock', 'invest', 'inflation', 'rate', 'fed', 'earnings', 'oil', 'crypto', 'finance', 'economy', 'trade'];
    if (marketTerms.some(term => text.includes(term)) && /market|invest|finance|macro|trading|economic|crypto|business|value/.test(field)) {
      score += 5;
    }
    return { persona, score };
  });

  const related = scored
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(item => item.persona);

  const fallback = candidates.filter(persona => !related.some(r => r.id === persona.id));
  return [...related, ...fallback].slice(0, Math.max(1, limit));
}

function createPersonaTweet(persona, result, index) {
  return {
    id: uuidv4(),
    personaId: persona.id,
    handle: persona.handle,
    name: persona.name,
    avatar: persona.avatar,
    color: persona.color,
    content: result.text,
    link: null,
    sourceTweetId: result.sourceTweetId || null,
    replyToId: result.sourceTweetId || null,
    likes: Math.floor(Math.random() * 200),
    liked: false,
    bookmarked: false,
    createdAt: new Date(Date.now() - ((index + 1) * 1000)).toISOString(),
    isUser: false
  };
}

async function generateTweetBatch(options = {}) {
  const settings = loadSettings();
  const tweets = loadTweets();
  const generated = [];
  const errors = [];
  const count = Number(options.count) || settings.generateCount;
  const relatedOnly = !!options.relatedOnly;

  personaCatalog = loadPersonaCatalog();
  const baseReactionPersonas = [...personaCatalog.personas, ...personaCatalog.newsPersonas, ...loadCustomPersonas()]
    .filter(p => !p.isSource);

  let sourceTweet = null;
  try {
    sourceTweet = await fetchRandomSourceTweet(tweets);
    if (sourceTweet) {
      tweets.push(sourceTweet);
      generated.push(sourceTweet);
    }
  } catch (err) {
    console.error('Source news fetch failed:', err.message);
    errors.push(`source: ${err.message}`);
  }

  let reactionPersonas;
  if (sourceTweet && relatedOnly) {
    reactionPersonas = getRelatedPersonas(sourceTweet, baseReactionPersonas, settings.relatedPersonaLimit);
  } else {
    const targetCount = Math.max(1, count, baseReactionPersonas.length);
    reactionPersonas = [];
    while (reactionPersonas.length < targetCount && baseReactionPersonas.length > 0) {
      reactionPersonas.push(...[...baseReactionPersonas].sort(() => Math.random() - 0.5));
    }
    reactionPersonas.length = targetCount;
  }

  for (let i = 0; i < reactionPersonas.length; i++) {
    const persona = reactionPersonas[i];
    try {
      const replyPool = generated.filter(t => !t.isUser);
      const targetTweet = replyPool.length > 0
        ? replyPool[Math.floor(Math.random() * replyPool.length)]
        : null;
      const result = targetTweet
        ? await generateReactionTweet(persona, targetTweet)
        : await generateOwnIdeaTweet(persona);

      if (result && result.text) {
        const tweet = createPersonaTweet(persona, result, i);
        tweets.push(tweet);
        generated.push(tweet);
      }
    } catch (err) {
      console.error(`Error generating tweet for ${persona.handle}:`, err.message);
      errors.push(`${persona.handle}: ${err.message}`);
    }
  }

  saveTweets(tweets);
  return { generated, errors, model: currentModel };
}

function scheduleAutoGeneration() {
  if (autoGenerationTimer) clearInterval(autoGenerationTimer);
  const settings = loadSettings();
  if (!settings.autoGenerateEnabled) return;

  const intervalMs = settings.autoIntervalMinutes * 60 * 1000;
  autoGenerationTimer = setInterval(() => {
    runAutoGeneration().catch(err => console.error('Auto generation failed:', err.message));
  }, intervalMs);
}

async function runAutoGeneration() {
  const settings = loadSettings();
  if (!settings.autoGenerateEnabled || autoGenerationRunning) return;
  autoGenerationRunning = true;

  try {
    const { generated, errors } = await generateTweetBatch({ relatedOnly: true, count: settings.relatedPersonaLimit });
    if (errors.length) console.log('Auto generation warnings:', errors.slice(0, 3));
    const tweets = loadTweets();
    const now = Date.now();
    generated.forEach((tweet, index) => {
      const existing = tweets.find(t => t.id === tweet.id);
      if (existing) {
        existing.createdAt = new Date(now + index * settings.autoSpacingSeconds * 1000).toISOString();
      }
    });
    saveTweets(tweets);
    console.log(`Auto generated ${generated.length} tweet(s)`);
  } finally {
    autoGenerationRunning = false;
  }
}

// --- API Routes ---

// Get all personas
app.get('/api/personas', (req, res) => {
  personaCatalog = loadPersonaCatalog();
  res.json(getAllPersonas().map(p => ({
    id: p.id,
    handle: p.handle,
    name: p.name,
    bio: p.bio,
    field: p.field,
    color: p.color,
    avatar: p.avatar,
    systemPrompt: p.systemPrompt || '',
    feeds: p.feeds ? p.feeds.join(', ') : '',
    isNews: !!p.feeds,
    isSource: !!p.isSource,
    isCustom: !!p.isCustom,
    sourceType: p.sourceType || (p.isCustom ? 'custom' : 'built-in')
  })));
});

// Create a custom persona
app.post('/api/personas', (req, res) => {
  const { name, handle, bio, field, color, avatar, systemPrompt, feeds } = req.body;
  if (!name || !handle || !field || !systemPrompt) {
    return res.status(400).json({ error: 'name, handle, field, and systemPrompt are required' });
  }

  const persona = {
    id: 'custom_' + uuidv4().substring(0, 8),
    handle: handle.startsWith('@') ? handle : '@' + handle,
    name: name.trim(),
    bio: (bio || '').trim(),
    field: field.trim(),
    color: color || '#8b5cf6',
    avatar: avatar || '🤖',
    systemPrompt: systemPrompt.trim(),
    isCustom: true
  };

  // Add RSS feeds if provided
  if (feeds && feeds.trim()) {
    persona.feeds = feeds.split(',').map(f => f.trim()).filter(Boolean);
  }

  const custom = loadCustomPersonas();
  custom.push(persona);
  saveCustomPersonas(custom);
  console.log(`New persona created: ${persona.handle}`);
  res.json(persona);
});

// Update any persona. Custom personas are updated directly; built-ins are saved as local overrides.
app.put('/api/personas/:id', (req, res) => {
  const { name, handle, bio, field, color, avatar, systemPrompt, feeds } = req.body;
  const custom = loadCustomPersonas();
  const index = custom.findIndex(p => p.id === req.params.id);
  const existing = index >= 0
    ? custom[index]
    : getAllPersonas().find(p => p.id === req.params.id);

  if (!existing) return res.status(404).json({ error: 'Persona not found' });
  if (!name || !handle || !field) {
    return res.status(400).json({ error: 'name, handle, and field are required' });
  }

  const updated = {
    ...existing,
    handle: handle.startsWith('@') ? handle : '@' + handle,
    name: name.trim(),
    bio: (bio || '').trim(),
    field: field.trim(),
    color: color || '#8b5cf6',
    avatar: avatar || 'AI',
    systemPrompt: (systemPrompt || existing.systemPrompt || '').trim()
  };

  if (feeds && feeds.trim()) {
    updated.feeds = feeds.split(',').map(f => f.trim()).filter(Boolean);
  } else {
    delete updated.feeds;
  }

  if (index >= 0) {
    updated.isCustom = true;
    custom[index] = updated;
    saveCustomPersonas(custom);
  } else {
    const overrides = loadPersonaOverrides();
    overrides[req.params.id] = {
      handle: updated.handle,
      name: updated.name,
      bio: updated.bio,
      field: updated.field,
      color: updated.color,
      avatar: updated.avatar,
      systemPrompt: updated.systemPrompt,
      feeds: updated.feeds
    };
    savePersonaOverrides(overrides);
  }

  console.log(`Persona updated: ${updated.handle}`);
  res.json(updated);
});

// Delete/hide any persona. Custom personas are removed; built-ins are hidden locally.
app.delete('/api/personas/:id', (req, res) => {
  let custom = loadCustomPersonas();
  const found = custom.find(p => p.id === req.params.id);
  if (found) {
    custom = custom.filter(p => p.id !== req.params.id);
    saveCustomPersonas(custom);
  } else {
    const existing = getAllPersonas().find(p => p.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Persona not found' });
    const hidden = new Set(loadHiddenPersonas());
    hidden.add(req.params.id);
    saveHiddenPersonas([...hidden]);
  }

  console.log(`Persona deleted/hidden: ${req.params.id}`);
  res.json({ success: true });
});

// Get feed
app.get('/api/feed', (req, res) => {
  let tweets = loadTweets();
  const { personaId } = req.query;
  if (personaId) {
    tweets = tweets.filter(t => t.personaId === personaId);
  }
  tweets.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(tweets);
});

// Get bookmarks
app.get('/api/bookmarks', (req, res) => {
  const tweets = loadTweets();
  const bookmarked = tweets.filter(t => t.bookmarked);
  bookmarked.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(bookmarked);
});

// Post a tweet (user)
app.post('/api/tweet', (req, res) => {
  const { content } = req.body;
  if (!content || !content.trim()) return res.status(400).json({ error: 'Content required' });

  const tweets = loadTweets();
  const tweet = {
    id: uuidv4(),
    personaId: 'user',
    handle: '@You',
    name: 'You',
    avatar: '👤',
    color: '#FFFFFF',
    content: content.trim().substring(0, 280),
    likes: 0,
    liked: false,
    bookmarked: false,
    createdAt: new Date().toISOString(),
    isUser: true
  };
  tweets.push(tweet);
  saveTweets(tweets);
  res.json(tweet);
});

// Like a tweet
app.post('/api/like/:id', (req, res) => {
  const tweets = loadTweets();
  const tweet = tweets.find(t => t.id === req.params.id);
  if (!tweet) return res.status(404).json({ error: 'Tweet not found' });

  tweet.liked = !tweet.liked;
  tweet.likes += tweet.liked ? 1 : -1;
  saveTweets(tweets);
  res.json(tweet);
});

// Bookmark a tweet
app.post('/api/bookmark/:id', (req, res) => {
  const tweets = loadTweets();
  const tweet = tweets.find(t => t.id === req.params.id);
  if (!tweet) return res.status(404).json({ error: 'Tweet not found' });

  tweet.bookmarked = !tweet.bookmarked;
  saveTweets(tweets);
  res.json(tweet);
});

// Generate AI tweets
app.post('/api/generate', async (req, res) => {
  const { count } = req.body;
  const { generated, errors, model } = await generateTweetBatch({ count });
  if (generated.length === 0 && errors.length > 0) {
    return res.status(502).json({
      error: 'No tweets generated',
      message: 'Ollama could not generate tweets. Make sure Ollama is running and the model is pulled.',
      model,
      details: errors.slice(0, 3)
    });
  }

  res.json(generated);
});

// Local config placeholder kept for older frontend calls
app.post('/api/config', (req, res) => {
  res.json({ success: true });
});

// Ollama mode does not require an API key
app.get('/api/config/status', (req, res) => {
  res.json({ configured: true, provider: 'ollama', model: currentModel, host: OLLAMA_HOST });
});

app.get('/api/settings', (req, res) => {
  res.json(loadSettings());
});

app.post('/api/settings', (req, res) => {
  const current = loadSettings();
  const next = {
    generateCount: Math.max(1, Math.min(100, Number(req.body.generateCount) || current.generateCount)),
    visibleBatchSize: Math.max(1, Math.min(25, Number(req.body.visibleBatchSize) || current.visibleBatchSize)),
    autoGenerateEnabled: req.body.autoGenerateEnabled !== false,
    autoIntervalMinutes: Math.max(1, Math.min(120, Number(req.body.autoIntervalMinutes) || current.autoIntervalMinutes)),
    autoSpacingSeconds: Math.max(5, Math.min(600, Number(req.body.autoSpacingSeconds) || current.autoSpacingSeconds)),
    relatedPersonaLimit: Math.max(1, Math.min(20, Number(req.body.relatedPersonaLimit) || current.relatedPersonaLimit))
  };
  saveSettings(next);
  scheduleAutoGeneration();
  res.json(next);
});

app.post('/api/reset', (req, res) => {
  saveTweets([]);
  saveCustomPersonas([]);
  savePersonaOverrides({});
  saveHiddenPersonas([]);
  res.json({ success: true });
});

// Get/Set model
app.get('/api/model', (req, res) => {
  res.json({ model: currentModel });
});

app.get('/api/models', async (req, res) => {
  try {
    const response = await fetch(`${OLLAMA_HOST}/api/tags`);
    if (!response.ok) {
      const err = await response.text();
      throw new Error(err || `Ollama returned ${response.status}`);
    }

    const data = await response.json();
    const models = (data.models || [])
      .map(model => model.name)
      .filter(Boolean)
      .sort();

    if (!models.includes(currentModel)) models.unshift(currentModel);
    res.json({ models, currentModel, host: OLLAMA_HOST });
  } catch (err) {
    res.status(503).json({
      error: 'Could not load Ollama models',
      message: err.message,
      models: [currentModel || DEFAULT_MODEL],
      currentModel: currentModel || DEFAULT_MODEL,
      host: OLLAMA_HOST
    });
  }
});

app.post('/api/model', (req, res) => {
  const { model } = req.body;
  if (!model || !model.trim()) return res.status(400).json({ error: 'Model name required' });
  currentModel = model.trim();
  saveEnv({ OLLAMA_MODEL: currentModel });
  console.log(`Ollama model changed to: ${currentModel}`);
  res.json({ model: currentModel });
});

// Delete a tweet
app.delete('/api/tweet/:id', (req, res) => {
  let tweets = loadTweets();
  tweets = tweets.filter(t => t.id !== req.params.id);
  saveTweets(tweets);
  res.json({ success: true });
});

scheduleAutoGeneration();

app.listen(PORT, () => {
  console.log(`\n  🐦 AI Social Network running at http://localhost:${PORT}\n`);
});
