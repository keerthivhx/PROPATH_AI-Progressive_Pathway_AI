const axios = require('axios');
const vm = require('vm');
const { execFileSync } = require('child_process');

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const OLLAMA_MODEL    = process.env.OLLAMA_MODEL    || 'qwen3:4b';

// Strip <think>...</think> tags that qwen3 emits in thinking mode
function stripThinking(text) {
  return (text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function clamp(val, min, max) {
  const num = Number(val);
  if (Number.isNaN(num)) return min;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function extractJson(raw) {
  const cleaned = (raw || '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  if (start === -1) throw new Error('No JSON object in AI response');

  let candidate = cleaned.slice(start);
  // If a closing brace exists at the end, slice up to the last closing brace first
  const lastBrace = candidate.lastIndexOf('}');
  // Only slice to lastBrace if braces appear balanced; otherwise repair unclosed braces
  let depthCurly = 0;
  let depthSquare = 0;
  let inString = false;
  let escaped = false;
  const stack = [];
  let balancedEnd = -1;

  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{') {
      depthCurly++;
      stack.push('}');
    } else if (ch === '}') {
      depthCurly--;
      if (stack[stack.length - 1] === '}') stack.pop();
      if (depthCurly === 0 && depthSquare === 0) {
        balancedEnd = i;
        break;
      }
    } else if (ch === '[') {
      depthSquare++;
      stack.push(']');
    } else if (ch === ']') {
      depthSquare--;
      if (stack[stack.length - 1] === ']') stack.pop();
    }
  }

  if (balancedEnd !== -1) {
    candidate = candidate.slice(0, balancedEnd + 1);
  } else {
    // Repair missing closing quotes/brackets/braces emitted by small local LLMs
    if (inString) candidate += '"';
    candidate = candidate.replace(/,\s*$/, '');
    while (stack.length > 0) {
      candidate += stack.pop();
    }
  }

  // Remove trailing commas before } or ]
  candidate = candidate.replace(/,\s*([}\]])/g, '$1');
  if (lastBrace !== -1 && balancedEnd === -1) {
    // Try candidate as repaired first; fallback to substring if needed
    try {
      return JSON.parse(candidate);
    } catch {
      return JSON.parse(cleaned.slice(start, lastBrace + 1).replace(/,\s*([}\]])/g, '$1'));
    }
  }
  return JSON.parse(candidate);
}

function filterMeaningful(arr) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map(item => String(item || '').trim())
    .filter(item =>
      item.length > 0 &&
      !/^(not specified|none|n\/a|na|nil|nothing|no issues?( found)?|no red flags?|no suspicious.*|none found|-)$/i.test(item)
    );
}

async function ollamaChat(messages, options = {}) {
  try {
    const response = await axios.post(
      `${OLLAMA_BASE_URL}/api/chat`,
      {
        model: OLLAMA_MODEL,
        messages,
        stream: false,
        options: {
          temperature: options.temperature ?? 0.5,
          top_p:       options.top_p       ?? 0.9,
          num_ctx:     options.num_ctx     ?? 2048,
          num_predict: options.num_predict ?? 512,
        },
      },
      { timeout: options.timeout ?? 60000 }
    );
    return stripThinking(response.data.message.content);
  } catch (err) {
    if (err.code === 'ECONNREFUSED' || (err.message && err.message.includes('ECONNREFUSED'))) {
      throw new Error(`connect ECONNREFUSED 127.0.0.1:11434; connect ECONNREFUSED ::1:11434`);
    }
    throw err;
  }
}

// ─── ADAPTIVE ASSESSMENT ─────────────────────────────────────────────────────
async function generateNextAssessmentQuestion(history, studentProfile) {
  const historyText = history
    .map((h, i) => `Q${i + 1}: ${h.question}\nAnswer: ${h.answer}`)
    .join('\n\n');

  const prompt = `You are an expert career counselor AI helping identify a student's ideal career domain through adaptive questioning.

Student Name: ${studentProfile.name}
Questions answered so far: ${history.length}/10

Previous Q&A History:
${historyText || 'No questions answered yet.'}

TASK: Generate ONE concise, thoughtful question to better understand this student's interests, strengths, and career preferences.

Rules:
- The question must naturally evolve from previous answers
- Do NOT repeat topics already covered
- Keep it short and clear — answerable with Yes/No or a few words
- Cover: problem-solving style, creativity vs logic, teamwork vs solo, tech interests, passions

Respond with ONLY the question text. No preamble, no numbering, no explanation.`;

  return ollamaChat([{ role: 'user', content: prompt }], { temperature: 0.8, num_predict: 200 });
}

async function analyzeAssessmentAndIdentifyDomain(history, studentProfile) {
  const historyText = history
    .map((h, i) => `Q${i + 1}: ${h.question}\nAnswer: ${h.answer}`)
    .join('\n\n');

  const prompt = `You are an expert career counselor AI. Analyze this student's complete assessment and identify their ideal career domain.

Student Name: ${studentProfile.name}
Complete Assessment (${history.length} questions):
${historyText}

Based on ALL answers, identify the most suitable career domain and assign a realistic confidence percentage (lower if answers are vague or mixed, higher only if answers strongly align).

Respond ONLY with valid JSON (no markdown fences, no extra text):
{
  "domain": "<Primary career domain name>",
  "confidence": <integer 0-100>,
  "reasoning": "<Brief explanation based on their answers>",
  "alternativeDomains": ["<Second domain>", "<Third domain>"],
  "keyStrengths": ["<strength1>", "<strength2>", "<strength3>"],
  "suggestedSkills": ["<skill1>", "<skill2>", "<skill3>", "<skill4>", "<skill5>"]
}`;

  const raw = await ollamaChat([{ role: 'user', content: prompt }], { temperature: 0.35, num_predict: 600 });
  try {
    const parsed = extractJson(raw);
    return {
      domain: parsed.domain || 'Software Development',
      confidence: clamp(parsed.confidence ?? 65, 20, 98),
      reasoning: parsed.reasoning || '',
      alternativeDomains: Array.isArray(parsed.alternativeDomains) ? parsed.alternativeDomains : [],
      keyStrengths: Array.isArray(parsed.keyStrengths) ? parsed.keyStrengths : [],
      suggestedSkills: Array.isArray(parsed.suggestedSkills) ? parsed.suggestedSkills : []
    };
  } catch {
    return {
      domain: 'Software Development',
      confidence: 60,
      reasoning: raw,
      alternativeDomains: [],
      keyStrengths: [],
      suggestedSkills: []
    };
  }
}

// ─── ROADMAP ──────────────────────────────────────────────────────────────────
const YEAR_THEMES = [
  {
    year: 1,
    title: 'Foundation & Core Fundamentals',
    description: 'Build core programming, problem-solving, and computer science fundamentals.',
    quarterTitles: ['Programming Basics & Logic', 'Data Structures & Problem Solving', 'Databases, Git & Core Tools', 'Mini Capstone & Review'],
    topics: [
      ['Core Language Syntax & Control Flow', 'Functions, Loops & Clean Code'],
      ['Arrays, Strings & Recursion', 'Linked Lists, Stacks & Queues'],
      ['Relational Databases & SQL Basics', 'Git Version Control & CLI Workflow'],
      ['REST API Fundamentals', 'Testing & Debugging Techniques']
    ]
  },
  {
    year: 2,
    title: 'Core Domain Skills & Applied Projects',
    description: 'Master core frameworks, architecture, databases, and build practical projects.',
    quarterTitles: ['Core Domain Stack', 'APIs, Auth & Persistence', 'Real-World Project Build', 'Code Quality & Optimization'],
    topics: [
      ['Object-Oriented Design Patterns', 'Modular Application Structure'],
      ['Authentication (JWT & Hashing)', 'Schema Modeling & Validation'],
      ['End-to-End Feature Implementation', 'Error Handling & Logging'],
      ['Performance Tuning & Profiling', 'Unit & Integration Testing']
    ]
  },
  {
    year: 3,
    title: 'Advanced Specialization & Industry Readiness',
    description: 'Tackle scalable architecture, cloud deployment, internships, and production workflows.',
    quarterTitles: ['System Design & Scalability', 'Cloud, Docker & CI/CD', 'Security & Observability', 'Internship / Industry Project'],
    topics: [
      ['Caching, Indexing & Queues', 'Microservices vs Monoliths'],
      ['Docker Containers & Cloud Hosting', 'Automated CI/CD Pipelines'],
      ['OWASP Security Best Practices', 'Monitoring & Telemetry'],
      ['Production Code Reviews', 'Cross-Team Technical Collaboration']
    ]
  },
  {
    year: 4,
    title: 'Capstone, Mastery & Career Launch',
    description: 'Build a flagship capstone portfolio, contribute to open source, and ace technical interviews.',
    quarterTitles: ['Flagship Capstone Planning', 'Capstone Engineering & Deployment', 'Open Source & Portfolio Polish', 'Interview Mastery & Placement'],
    topics: [
      ['Architecture Spec & Trade-offs', 'Domain Specialization Deep-Dive'],
      ['Full Production Deployment', 'Load Testing & Reliability'],
      ['Open Source Contributions', 'Technical Documentation & Demos'],
      ['Mock Technical Interviews', 'System Design & Behavioral Prep']
    ]
  }
];

function buildFallbackYear(domain, yearNum) {
  const meta = YEAR_THEMES[yearNum - 1] || YEAR_THEMES[0];
  return {
    year: yearNum,
    title: meta.title,
    description: `${meta.description} Tailored for ${domain}.`,
    quarters: [1, 2, 3, 4].map((q, qi) => ({
      quarter: q,
      title: meta.quarterTitles[qi],
      topics: [...meta.topics[qi], `${domain}: Year ${yearNum} Q${q} Applied Practice`],
      projects: [`${domain} — ${meta.quarterTitles[qi]} Project`],
      resources: [`Official ${domain} Documentation & Hands-on Labs`],
      milestones: [`Complete ${meta.quarterTitles[qi]} deliverables`]
    })),
    skills: [`${domain} Core (Year ${yearNum})`, meta.quarterTitles[0], meta.quarterTitles[1]],
    certifications: [`${domain} Track Level ${yearNum}`]
  };
}

function normalizeYearObj(domain, yearNum, rawYr) {
  const fallback = buildFallbackYear(domain, yearNum);
  if (!rawYr || typeof rawYr !== 'object') return fallback;

  const rawQuarters = Array.isArray(rawYr.quarters) ? rawYr.quarters : [];
  const quarters = [1, 2, 3, 4].map((qNum, qi) => {
    const found = rawQuarters.find(q => Number(q.quarter) === qNum) || rawQuarters[qi];
    const fbQ = fallback.quarters[qi];
    return {
      quarter: qNum,
      title: found?.title || fbQ.title,
      topics: Array.isArray(found?.topics) && found.topics.length > 0 ? found.topics : fbQ.topics,
      projects: Array.isArray(found?.projects) && found.projects.length > 0 ? found.projects : fbQ.projects,
      resources: Array.isArray(found?.resources) && found.resources.length > 0 ? found.resources : fbQ.resources,
      milestones: Array.isArray(found?.milestones) && found.milestones.length > 0 ? found.milestones : fbQ.milestones
    };
  });

  return {
    year: yearNum,
    title: rawYr.title || fallback.title,
    description: rawYr.description || fallback.description,
    quarters,
    skills: Array.isArray(rawYr.skills) && rawYr.skills.length > 0 ? rawYr.skills : fallback.skills,
    certifications: Array.isArray(rawYr.certifications) && rawYr.certifications.length > 0 ? rawYr.certifications : fallback.certifications
  };
}

async function generatePersonalizedRoadmap(domain, studentProfile) {
  const skillsText = (studentProfile.skills || []).join(', ') || 'Not yet assessed';

  // Fast single-call generation for all 4 years (keeps latency well under proxy timeouts)
  const prompt = `Create a concise 4-year learning roadmap for "${domain}" (Known skills: ${skillsText}).
Include ALL 4 years (year: 1, 2, 3, 4), each with 4 quarters (quarter: 1..4), 2 topics, 1 project, 1 resource, 1 milestone per quarter.
Return ONLY valid JSON:
{
  "domain": "${domain}",
  "overview": "<1-sentence roadmap overview>",
  "years": [
    {
      "year": 1,
      "title": "Foundation",
      "description": "<focus>",
      "quarters": [
        { "quarter": 1, "title": "<title>", "topics": ["<t1>", "<t2>"], "projects": ["<p1>"], "resources": ["<r1>"], "milestones": ["<m1>"] },
        { "quarter": 2, "title": "<title>", "topics": ["<t1>", "<t2>"], "projects": ["<p1>"], "resources": ["<r1>"], "milestones": ["<m1>"] },
        { "quarter": 3, "title": "<title>", "topics": ["<t1>", "<t2>"], "projects": ["<p1>"], "resources": ["<r1>"], "milestones": ["<m1>"] },
        { "quarter": 4, "title": "<title>", "topics": ["<t1>", "<t2>"], "projects": ["<p1>"], "resources": ["<r1>"], "milestones": ["<m1>"] }
      ],
      "skills": ["<s1>", "<s2>"],
      "certifications": ["<c1>"]
    }
  ]
}`;

  try {
    const raw = await ollamaChat(
      [{ role: 'user', content: prompt }],
      { temperature: 0.45, num_predict: 1400, num_ctx: 2048, timeout: 45000 }
    );
    const parsed = extractJson(raw);
    const rawYears = Array.isArray(parsed.years) ? parsed.years : [];
    const years = [1, 2, 3, 4].map((yNum, yi) => {
      const found = rawYears.find(y => Number(y.year) === yNum) || rawYears[yi];
      return normalizeYearObj(domain, yNum, found);
    });
    return {
      domain: parsed.domain || domain,
      overview: parsed.overview || `Structured 4-year learning roadmap tailored for ${domain}.`,
      years
    };
  } catch (err) {
    // Only propagate if Ollama itself is completely offline; otherwise gracefully return structured 4-year roadmap on timeout/parse error
    if (err.message && err.message.includes('ECONNREFUSED')) {
      throw err;
    }
    return {
      domain,
      overview: `Structured 4-year learning roadmap tailored for ${domain}.`,
      years: [1, 2, 3, 4].map(yNum => buildFallbackYear(domain, yNum))
    };
  }
}

// ─── INTERVIEW ────────────────────────────────────────────────────────────────
function isNonAnswer(text) {
  const cleaned = (text || '').trim().toLowerCase();
  if (cleaned.length < 3) return true;
  const nonAnswers = [
    /^i\s*(don'?t|do not|didn'?t|did not)\s*(know|understand)\.?$/i,
    /^(i\s*am\s*)?(not\s*understand(ing)?|not\s*understaing|not\s*sure|no\s*idea|idk|na|n\/a|none|nothing|skip|pass|no|confused|repeat|pardon)\.?$/i,
    /^[a-z]{1,2}$/i,
    /^(asdf+|qwerty+|test+|xyz+|abc+|123+|\.+|\?+)$/i
  ];
  if (nonAnswers.some(rx => rx.test(cleaned))) return true;
  if (/\b(not understand|not understaing|don'?t understand|didn'?t understand|no idea|don'?t know)\b/i.test(cleaned) && cleaned.split(/\s+/).length <= 8) {
    return true;
  }
  // Detect random repeated character spam like "aaaaaa" or "hahahaha"
  if (/^(.)\1{3,}$/.test(cleaned.replace(/\s+/g, ''))) return true;
  return false;
}

const INTERVIEW_LANG_HINT = {
  English: 'English',
  Telugu: 'Telugu (తెలుగు)',
  Kannada: 'Kannada (ಕನ್ನಡ)',
  Hindi: 'Hindi (हिन्दी)'
};

const SCRIPT_REGEX = {
  Kannada: /[\u0C80-\u0CFF]/g,
  Telugu: /[\u0C00-\u0C7F]/g,
  Hindi: /[\u0900-\u097F]/g,
};

function hasTargetScript(text, language, minChars = 10) {
  if (!language || language === 'English') return true;
  const rx = SCRIPT_REGEX[language];
  if (!rx) return true;
  const matches = String(text || '').match(rx);
  return (matches ? matches.length : 0) >= minChars;
}

// Curated adaptive technical interview questions per language (100% grammatical native script; 1.5B local models cannot write fluent Kannada/Telugu)
const NATIVE_QUESTIONS = {
  Kannada: [
    // Foundation (easy -> core)
    'ನೀವು ಕಲಿತ ಅತ್ಯಂತ ಪ್ರಮುಖ ಪ್ರೋಗ್ರಾಮಿಂಗ್ ಭಾಷೆ ಯಾವುದು ಮತ್ತು ನೀವು ಅದರಲ್ಲಿ ಮಾಡಿದ ಒಂದು ಪ್ರಾಜೆಕ್ಟ್ ಬಗ್ಗೆ ವಿವರಿಸಿ.',
    'ಒಂದು ತಾಂತ್ರಿಕ ಸಮಸ್ಯೆಯನ್ನು ಸಣ್ಣ ಭಾಗಗಳಾಗಿ ವಿಭಜಿಸಿ ನೀವು ಹೇಗೆ ಪರಿಹರಿಸುತ್ತೀರಿ? ಉದಾಹರಣೆಯೊಂದಿಗೆ ತಿಳಿಸಿ.',
    'ಡೇಟಾ ಸ್ಟ್ರಕ್ಚರ್‌ಗಳಲ್ಲಿ Array ಮತ್ತು Linked List ನಡುವಿನ ಪ್ರಮುಖ ವ್ಯತ್ಯಾಸಗಳೇನು? ಯಾವಾಗ ಯಾವುದನ್ನು ಬಳಸುತ್ತೀರಿ?',
    'Object-Oriented Programming (OOP) ನ ನಾಲ್ಕು ಪ್ರಮುಖ ತತ್ವಗಳನ್ನು ಸರಳ ಉದಾಹರಣೆಗಳೊಂದಿಗೆ ವಿವರಿಸಿ.',
    'ನಿಮ್ಮ ಕೋಡ್‌ನಲ್ಲಿ ದೋಷ (Bug) ಕಂಡುಬಂದರೆ, ಅದನ್ನು ಹೇಗೆ ಪತ್ತೆಹಚ್ಚಿ ಸರಿಪಡಿಸುತ್ತೀರಿ? ನಿಮ್ಮ ಡಿಬಗ್ಗಿಂಗ್ ವಿಧಾನವನ್ನು ವಿವರಿಸಿ.',
    // Intermediate / Applied
    'Time Complexity ಮತ್ತು Space Complexity ಎಂದರೇನು? Big-O notation ಬಳಸಿ ಒಂದು ಉದಾಹರಣೆ ನೀಡಿ.',
    'REST API ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ? GET ಮತ್ತು POST ವಿನಂತಿಗಳ ನಡುವಿನ ವ್ಯತ್ಯಾಸವೇನು?',
    'ಡೇಟಾಬೇಸ್‌ಗಳಲ್ಲಿ SQL ಮತ್ತು NoSQL ನಡುವಿನ ವ್ಯತ್ಯಾಸವೇನು? ನಿಮ್ಮ ಪ್ರಾಜೆಕ್ಟ್‌ಗೆ ಯಾವುದನ್ನು ಆಯ್ಕೆ ಮಾಡುತ್ತೀರಿ?',
    'ಸಾಫ್ಟ್‌ವೇರ್ ಅಭಿವೃದ್ಧಿಯಲ್ಲಿ Authentication ಮತ್ತು Authorization ನಡುವಿನ ವ್ಯತ್ಯಾಸವೇನು? JWT ಹೇಗೆ ಸಹಾಯ ಮಾಡುತ್ತದೆ?',
    'Git ಮತ್ತು Version Control ಬಳಸುವುದರಿಂದ ತಂಡದ ಕೆಲಸದಲ್ಲಿ ಏನು ಪ್ರಯೋಜನಗಳಿವೆ? Branch ಮತ್ತು Merge ಬಗ್ಗೆ ವಿವರಿಸಿ.',
    // Advanced / Architecture
    'ಒಂದು ವೆಬ್ ಅಪ್ಲಿಕೇಶನ್ ನಿಧಾನವಾಗಿದ್ದರೆ, ಅದರ ವೇಗವನ್ನು ಹೆಚ್ಚಿಸಲು ನೀವು ಯಾವ ಕ್ರಮಗಳನ್ನು ತೆಗೆದುಕೊಳ್ಳುತ್ತೀರಿ?',
    'ಒಂದೇ ಸಮಯದಲ್ಲಿ ಸಾವಿರಾರು ಬಳಕೆದಾರರು ನಿಮ್ಮ ಅಪ್ಲಿಕೇಶನ್ ಬಳಸಿದರೆ, ಸರ್ವರ್ ಕ್ರ್ಯಾಶ್ ಆಗದಂತೆ ಹೇಗೆ ವಿನ್ಯಾಸ ಮಾಡುತ್ತೀರಿ?',
    'ಕ್ಯಾಶಿಂಗ್ (Caching) ಎಂದರೇನು ಮತ್ತು ಅದು ಡೇಟಾಬೇಸ್ ಮೇಲಿನ ಒತ್ತಡವನ್ನು ಹೇಗೆ ಕಡಿಮೆ ಮಾಡುತ್ತದೆ?',
    'ಸಾಫ್ಟ್‌ವೇರ್ ಪರೀಕ್ಷೆಯಲ್ಲಿ (Testing) Unit Testing ಮತ್ತು Integration Testing ನಡುವಿನ ವ್ಯತ್ಯಾಸವೇನು?'
  ],
  Telugu: [
    'మీరు నేర్చుకున్న ముఖ్యమైన ప్రోగ్రామింగ్ భాష ఏమిటి? అందులో మీరు చేసిన ఒక ప్రాజెక్ట్ గురించి వివరించండి.',
    'ఒక క్లిష్టమైన సాంకేతిక సమస్యను చిన్న భాగాలుగా విభజించి ఎలా పరిష్కరిస్తారో ఉదాహరణతో చెప్పండి.',
    'డేటా స్ట్రక్చర్స్‌లో Array మరియు Linked List మధ్య ప్రధాన తేడాలు ఏమిటి? ఎప్పుడు దేనిని ఉపయోగిస్తారు?',
    'Object-Oriented Programming (OOP) లోని నాలుగు ప్రధాన సూత్రాలను ఉదాహరణలతో వివరించండి.',
    'మీ కోడ్‌లో బగ్ (Bug) వచ్చినప్పుడు, దాన్ని ఎలా గుర్తించి పరిష్కరిస్తారు? మీ డీబగ్గింగ్ విధానాన్ని చెప్పండి.',
    'Time Complexity మరియు Space Complexity అంటే ఏమిటి? Big-O notation ఉపయోగించి ఒక ఉదాహరణ ఇవ్వండి.',
    'REST API ఎలా పనిచేస్తుంది? GET మరియు POST అభ్యర్థనల మధ్య తేడా ఏమిటి?',
    'డేటాబేస్‌లలో SQL మరియు NoSQL మధ్య తేడా ఏమిటి? మీ ప్రాజెక్ట్‌కు దేనిని ఎంచుకుంటారు?',
    'Authentication మరియు Authorization మధ్య తేడా ఏమిటి? JWT టోకెన్ భద్రతలో ఎలా ఉపయోగపడుతుంది?',
    'Git మరియు Version Control ఉపయోగించడం వల్ల ప్రాజెక్ట్ అభివృద్ధిలో కలిగే ప్రయోజనాలు ఏమిటి?',
    'ఒక వెబ్ అప్లికేషన్ నెమ్మదిగా ఉంటే, దాని పనితీరును వేగవంతం చేయడానికి మీరు ఏ చర్యలు తీసుకుంటారు?',
    'ఒకేసారి వేలాది మంది యూజర్లు ఉపయోగిస్తే సర్వర్ క్రాష్ కాకుండా మీరు సిస్టమ్‌ను ఎలా డిజైన్ చేస్తారు?',
    'క్యాషింగ్ (Caching) అంటే ఏమిటి? ఇది డేటాబేస్ పనితీరును ఎలా మెరుగుపరుస్తుంది?',
    'సాఫ్ట్‌వేర్ టెస్టింగ్‌లో Unit Testing మరియు Integration Testing మధ్య తేడా ఏమిటి?'
  ],
  Hindi: [
    'आपकी सबसे मजबूत प्रोग्रामिंग भाषा कौन-सी है और आपने उसमें कौन-सा प्रोजेक्ट बनाया है? विस्तार से बताएं।',
    'किसी बड़ी तकनीकी समस्या को छोटे हिस्सों में बाँटकर आप कैसे हल करते हैं? एक उदाहरण देकर समझाएं।',
    'डेटा स्ट्रक्चर में Array और Linked List के बीच मुख्य अंतर क्या हैं? आप कब किसका उपयोग करेंगे?',
    'Object-Oriented Programming (OOP) के चार मुख्य सिद्धांतों को सरल उदाहरणों के साथ समझाएं।',
    'जब आपके कोड में कोई बग (Bug) आता है, तो आप उसे कैसे ढूंढते और ठीक करते हैं?',
    'Time Complexity और Space Complexity क्या होती हैं? Big-O notation के साथ एक उदाहरण दें।',
    'REST API कैसे काम करती है? GET और POST अनुरोधों में क्या अंतर है?',
    'डेटाबेस में SQL और NoSQL के बीच क्या अंतर है? आप अपने प्रोजेक्ट के लिए किसे चुनेंगे और क्यों?',
    'Authentication और Authorization में क्या अंतर है? JWT टोकन सुरक्षा में कैसे मदद करता है?',
    'Git और Version Control टीम के साथ कोडिंग करने में कैसे मदद करते हैं? Branch और Merge समझाएं।',
    'यदि कोई वेब एप्लिकेशन धीमी चल रही है, तो उसकी परफॉर्मेंस बढ़ाने के लिए आप क्या कदम उठाएंगे?',
    'यदि एक साथ हजारों यूज़र ऐप का उपयोग करें, तो सर्वर को स्थिर रखने के लिए आप सिस्टम कैसे डिज़ाइन करेंगे?',
    'Caching क्या होती है और यह डेटाबेस का लोड कम करने में कैसे मदद करती है?',
    'सॉफ्टवेयर टेस्टिंग में Unit Testing और Integration Testing में क्या अंतर है?'
  ]
};

const NATIVE_FEEDBACK = {
  Kannada: {
    empty: 'ಯಾವುದೇ ಸರಿಯಾದ ಉತ್ತರ ನೀಡಲಾಗಿಲ್ಲ. ಪ್ರಶ್ನೆಯನ್ನು ಓದಿ ನಿಮ್ಮ ತಾಂತ್ರಿಕ ವಿವರಣೆಯನ್ನು ನೀಡಿ.',
    high: 'ಅತ್ಯುತ್ತಮ ಮತ್ತು ಸ್ಪಷ್ಟ ತಾಂತ್ರಿಕ ಉತ್ತರ! ಪ್ರಮುಖ ಪರಿಕಲ್ಪನೆಗಳನ್ನು ಸರಿಯಾಗಿ ವಿವರಿಸಿದ್ದೀರಿ.',
    mid: 'ಭಾಗಶಃ ಸರಿಯಾದ ಉತ್ತರ. ಮೂಲಭೂತ ಅಂಶಗಳಿವೆ, ಆದರೆ ಇನ್ನಷ್ಟು ತಾಂತ್ರಿಕ ಆಳ ಮತ್ತು ಉದಾಹರಣೆ ಬೇಕು.',
    low: 'ಉತ್ತರವು ಅಪೂರ್ಣವಾಗಿದೆ ಅಥವಾ ವಿಷಯಕ್ಕೆ ತಕ್ಕಂತಿಲ್ಲ. ಪ್ರಮುಖ ತಾಂತ್ರಿಕ ಅಂಶಗಳನ್ನು ಸ್ಪಷ್ಟವಾಗಿ ವಿವರಿಸಿ.',
    improveHigh: 'ಪ್ರದರ್ಶನ ಮತ್ತು ಸ್ಕೇಲೆಬಿಲಿಟಿ ಬಗ್ಗೆ ಇನ್ನಷ್ಟು ಉದಾಹರಣೆಗಳನ್ನು ಸೇರಿಸಬಹುದು.',
    improveMid: 'ನೈಜ ಉದಾಹರಣೆಗಳು ಮತ್ತು ತಾಂತ್ರಿಕ ಪದಗಳನ್ನು ಬಳಸಿ ಉತ್ತರವನ್ನು ಬಲಪಡಿಸಿ.',
    improveLow: 'ಮೂಲಭೂತ ತತ್ವಗಳನ್ನು ಪುನರಾವರ್ತನೆ ಮಾಡಿ ಮತ್ತು ಹಂತ-ಹಂತವಾಗಿ ವಿವರಿಸಲು ಅಭ್ಯಾಸ ಮಾಡಿ.',
    levelMap: { Beginner: 'ಆರಂಭಿಕ (Beginner)', Intermediate: 'ಮಧ್ಯಮ (Intermediate)', Advanced: 'ಮುಂದುವರಿದ (Advanced)' },
    strongDefault: ['ತಾಂತ್ರಿಕ ಆಲೋಚನೆ', 'ಸಮಸ್ಯೆ ಪರಿಹಾರ'],
    improveDefault: ['ತಾಂತ್ರಿಕ ನಿಖರತೆ', 'ಆಳವಾದ ಉದಾಹರಣೆಗಳು'],
    nextSteps: ['ರೋಡ್‌ಮ್ಯಾಪ್‌ನ ಪ್ರಮುಖ ವಿಷಯಗಳನ್ನು ಅಭ್ಯಾಸ ಮಾಡಿ', 'ಪ್ರತಿ ಉತ್ತರಕ್ಕೂ ಒಂದು ನೈಜ ಉದಾಹರಣೆ ನೀಡಿ', 'ಲರ್ನಿಂಗ್ ಟಾಸ್ಕ್‌ಗಳಲ್ಲಿ ಕೋಡಿಂಗ್ ಅಭ್ಯಾಸ ಮಾಡಿ']
  },
  Telugu: {
    empty: 'సరైన సమాధానం ఇవ్వబడలేదు. ప్రశ్నను చదివి స్పష్టమైన సాంకేతిక వివరణ ఇవ్వండి.',
    high: 'చాలా మంచి మరియు స్పష్టమైన సాంకేతిక సమాధానం! ముఖ్య అంశాలను సరిగ్గా వివరించారు.',
    mid: 'పాక్షికంగా సరైన సమాధానం. ప్రాథమిక అవగాహన ఉంది, కానీ మరిన్ని సాంకేతిక వివరాలు అవసరం.',
    low: 'సమాధానం అసంపూర్ణంగా ఉంది లేదా సరైనది కాదు. ముఖ్య సాంకేతిక అంశాలను స్పష్టంగా వివరించండి.',
    improveHigh: 'పనితీరు మరియు స్కేలబిలిటీపై మరిన్ని ఉదాహరణలు జత చేయవచ్చు.',
    improveMid: 'నిజ జీవిత ఉదాహరణలతో మీ సమాధానాన్ని మరింత స్పష్టంగా చెప్పండి.',
    improveLow: 'ప్రాథమిక కాన్సెప్టులను మళ్లీ చదివి దశలవారీగా వివరించడం ప్రాక్టీస్ చేయండి.',
    levelMap: { Beginner: 'ప్రాథమిక (Beginner)', Intermediate: 'మధ్యస్థ (Intermediate)', Advanced: 'అధునాతన (Advanced)' },
    strongDefault: ['సాంకేతిక ఆలోచన', 'సమస్య పరిష్కారం'],
    improveDefault: ['సాంకేతిక లోతు', 'సరైన ఉదాహరణలు'],
    nextSteps: ['రోడ్‌మ్యాప్‌లోని ముఖ్య అంశాలను పునశ్చరణ చేయండి', 'ప్రతి సమాధానంలో ఒక ఉదాహరణ ఇవ్వండి', 'లెర్నింగ్ టాస్క్‌లలో కోడింగ్ ప్రాక్టీస్ చేయండి']
  },
  Hindi: {
    empty: 'कोई मान्य उत्तर नहीं दिया गया। कृपया प्रश्न पढ़कर स्पष्ट तकनीकी व्याख्या दें।',
    high: 'बहुत अच्छा और स्पष्ट तकनीकी उत्तर! आपने मुख्य अवधारणाओं को सही समझाया है।',
    mid: 'आंशिक रूप से सही उत्तर। मूल विचार ठीक है, पर और तकनीकी गहराई तथा उदाहरण चाहिए।',
    low: 'उत्तर अधूरा या विषय से अलग है। मुख्य तकनीकी बिंदुओं को स्पष्ट रूप से समझाएं।',
    improveHigh: 'प्रदर्शन और स्केलेबिलिटी के बारे में और विवरण जोड़े जा सकते हैं।',
    improveMid: 'वास्तविक उदाहरणों और सटीक तकनीकी शब्दों के साथ उत्तर को मजबूत बनाएं।',
    improveLow: 'बुनियादी अवधारणाओं को दोहराएं और चरण-दर-चरण समझाने का अभ्यास करें।',
    levelMap: { Beginner: 'शुरुआती (Beginner)', Intermediate: 'मध्यम (Intermediate)', Advanced: 'उन्नत (Advanced)' },
    strongDefault: ['तकनीकी समझ', 'समस्या समाधान'],
    improveDefault: ['तकनीकी गहराई', 'उदाहरणों का उपयोग'],
    nextSteps: ['रोडमैप के मुख्य विषयों का अभ्यास करें', 'हर उत्तर में एक उदाहरण शामिल करें', 'लर्निंग टास्क में कोडिंग अभ्यास करें']
  }
};

function pickNativeQuestion(domain, history, language) {
  const bank = NATIVE_QUESTIONS[language] || NATIVE_QUESTIONS.Kannada;
  const asked = new Set((history || []).map(h => (h.question || '').trim()));
  const unasked = bank.filter(q => !asked.has(q));
  if (unasked.length === 0) return bank[(history || []).length % bank.length];

  // Adaptive difficulty: if candidate did well on previous question (>= 7), jump to deeper question; else next foundational/intermediate one
  const lastEntry = (history || [])[history.length - 1];
  if (lastEntry && Number(lastEntry.score) >= 7 && unasked.length > 2) {
    return unasked[Math.floor(unasked.length / 2)];
  }
  return unasked[0];
}

async function generateInterviewQuestion(domain, history, completedTopics, language = 'English') {
  // For Indic languages (Kannada, Telugu, Hindi), use our verified 100% grammatical adaptive bank directly
  // because small 1.5B local models generate corrupted/looping Indic text.
  if (language && language !== 'English' && NATIVE_QUESTIONS[language]) {
    return pickNativeQuestion(domain, history, language);
  }

  const historyText = history
    .map((h, i) => `Q${i + 1}: ${h.question}\nA${i + 1}: ${h.answer}\nScore: ${h.score || 0}/10`)
    .join('\n');

  const topicsText = completedTopics?.length > 0
    ? `Topics: ${completedTopics.join(', ')}`
    : '';

  const systemMsg = {
    role: 'system',
    content: `You are a technical interviewer for ${domain}. Ask clear, concise questions in English.`
  };
  const prompt = `${topicsText}
Previous Q&A:
${historyText || 'None yet.'}

Ask ONE short adaptive ${domain} interview question. Output ONLY the question text.`;

  return ollamaChat([systemMsg, { role: 'user', content: prompt }], { temperature: 0.5, num_predict: 120 });
}

async function evaluateInterviewAnswer(question, answer, domain, language = 'English') {
  const nat = NATIVE_FEEDBACK[language];

  if (isNonAnswer(answer)) {
    return {
      score: 0,
      feedback: nat ? nat.empty : 'No valid answer was provided. Give a concrete explanation or technical reasoning to earn credit.',
      correct: false,
      keyPoints: [],
      improvement: nat ? nat.improveLow : 'Explain the core concept clearly and include an example where possible.'
    };
  }

  // Always run strict technical evaluation in English internally so small 1.5B LLM evaluates accurately without looping Indic tokens
  const prompt = `Strictly grade this ${domain} technical interview answer (0-10):
Question: ${question}
Candidate Answer (may be in ${language} or English): ${answer}

Rubric:
- 0 to 2: Wrong, completely off-topic, nonsensical, or refuses to answer.
- 3 to 4: Vague or mostly incorrect.
- 5 to 6: Partially correct; basic idea is right but lacks depth.
- 7 to 8: Accurate, clear, solid answer.
- 9 to 10: Complete, accurate, insightful answer with examples.

Return ONLY valid JSON:
{
  "score": <integer 0-10>,
  "feedback": "<Honest English evaluation>",
  "correct": <true if score >= 6 else false>,
  "keyPoints": ["<point>"],
  "improvement": "<What is missing>"
}`;

  const raw = await ollamaChat([{ role: 'user', content: prompt }], { temperature: 0.2, num_predict: 200 });
  try {
    const parsed = extractJson(raw);
    const score = clamp(parsed.score ?? 0, 0, 10);

    if (nat) {
      return {
        score,
        feedback: score >= 7 ? nat.high : score >= 5 ? nat.mid : nat.low,
        correct: score >= 6,
        keyPoints: [],
        improvement: score >= 7 ? nat.improveHigh : score >= 5 ? nat.improveMid : nat.improveLow
      };
    }

    return {
      score,
      feedback: parsed.feedback || 'Evaluated.',
      correct: score >= 6,
      keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
      improvement: parsed.improvement || ''
    };
  } catch {
    return {
      score: 3,
      feedback: nat ? nat.low : (raw || 'Could not parse detailed evaluation.'),
      correct: false,
      keyPoints: [],
      improvement: nat ? nat.improveLow : 'Provide a clearer, structured explanation.'
    };
  }
}

async function generateInterviewResult(domain, history, language = 'English') {
  // Always compute overallScore mathematically from actual per-question scores (0-10)
  const answered = (history || []).filter(h => h.answer && h.answer.trim().length > 0);
  const scoredItems = answered.length > 0 ? answered : (history || []);
  const totalEarned = scoredItems.reduce((sum, h) => sum + clamp(h.score ?? 0, 0, 10), 0);
  const maxPossible = Math.max(1, scoredItems.length) * 10;
  const computedScore = Math.round((totalEarned / maxPossible) * 100);
  const computedLevel = computedScore >= 75 ? 'Advanced' : computedScore >= 45 ? 'Intermediate' : 'Beginner';
  const nat = NATIVE_FEEDBACK[language];

  if (nat) {
    const levelLabel = nat.levelMap[computedLevel] || computedLevel;
    const summaryPrefix = {
      Kannada: `${scoredItems.length} ಪ್ರಶ್ನೆಗಳಲ್ಲಿ ನಿಮ್ಮ ಒಟ್ಟು ಅಂಕ: ${computedScore}% (${levelLabel}).`,
      Telugu: `${scoredItems.length} ప్రశ్నలలో మీ మొత్తం స్కోరు: ${computedScore}% (${levelLabel}).`,
      Hindi: `${scoredItems.length} प्रश्नों में आपका कुल स्कोर: ${computedScore}% (${levelLabel})।`
    };
    const tone = computedScore >= 70 ? nat.high : computedScore >= 45 ? nat.mid : nat.low;
    return {
      overallScore: computedScore,
      level: levelLabel,
      strongAreas: computedScore >= 40 ? nat.strongDefault : [],
      improvementAreas: nat.improveDefault,
      overallFeedback: `${summaryPrefix[language]} ${tone}`,
      recommendation: '',
      nextSteps: nat.nextSteps
    };
  }

  const historyText = scoredItems
    .map((h, i) => `Q${i + 1}: ${h.question}\nA: ${h.answer}\nScore: ${clamp(h.score ?? 0, 0, 10)}/10`)
    .join('\n');

  const prompt = `Summarize this ${domain} interview. Overall Score: ${computedScore}% (${computedLevel}).
${historyText}

Return ONLY valid JSON:
{
  "overallScore": ${computedScore},
  "level": "${computedLevel}",
  "strongAreas": ["<area1>"],
  "improvementAreas": ["<area1>", "<area2>"],
  "overallFeedback": "<Honest summary matching ${computedScore}%>",
  "recommendation": "<Recommendation>",
  "nextSteps": ["<step1>", "<step2>"]
}`;

  try {
    const raw = await ollamaChat([{ role: 'user', content: prompt }], { temperature: 0.25, num_predict: 320 });
    const parsed = extractJson(raw);

    return {
      overallScore: computedScore,
      level: computedLevel,
      strongAreas: computedScore >= 40 && Array.isArray(parsed.strongAreas) ? parsed.strongAreas : [],
      improvementAreas: Array.isArray(parsed.improvementAreas) ? parsed.improvementAreas : [],
      overallFeedback: parsed.overallFeedback || `Scored ${computedScore}% across ${scoredItems.length} question(s).`,
      recommendation: parsed.recommendation || (computedScore >= 70 ? 'Ready for technical interviews.' : 'Practice core concepts before real interviews.'),
      nextSteps: Array.isArray(parsed.nextSteps) ? parsed.nextSteps : []
    };
  } catch {
    return {
      overallScore: computedScore,
      level: computedLevel,
      strongAreas: [],
      improvementAreas: ['Core conceptual accuracy and technical depth'],
      overallFeedback: `Scored ${computedScore}% across ${scoredItems.length} question(s).`,
      recommendation: computedScore >= 70 ? 'Ready for interviews' : 'Needs further practice',
      nextSteps: ['Review weak topics from the roadmap', 'Practice explaining concepts clearly']
    };
  }
}

// ─── CODE & TASK VALIDATION HELPERS ───────────────────────────────────────────
const PLACEHOLDER_PATTERNS = [
  /\/\/\s*your code( here)?/i,
  /#\s*your code( here)?/i,
  /\/\*\s*(your code|code|add to balance|filter out|mark as completed|return |check |handle |build and print)[\s\S]*?\*\//i,
  /^\s*pass\s*(#.*)?$/m
];

function checkCodeHeuristics(code, language) {
  const trimmed = (code || '').trim();
  const issues = [];

  if (trimmed.length < 15) {
    issues.push('Submitted code is too short or empty.');
  }

  // Strip comments to check whether meaningful code actually exists
  const withoutComments = trimmed
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/#.*$/gm, '')
    .trim();

  if (withoutComments.length < 12) {
    issues.push('Submission only contains comments or no executable code.');
  }

  const hasPlaceholders = PLACEHOLDER_PATTERNS.some(rx => rx.test(trimmed));
  if (hasPlaceholders) {
    issues.push('Starter template placeholder comments or `pass` stubs are still unimplemented.');
  }

  // Real syntax + safe execution check for JS and Python
  const lang = (language || '').toLowerCase();
  let jsCheck = null;
  let pyCheck = null;
  if (lang === 'javascript') {
    jsCheck = runJsSafely(trimmed);
    if (!jsCheck.syntaxOk) {
      issues.push(`JavaScript SyntaxError: ${jsCheck.error}`);
    }
  } else if (lang === 'python') {
    pyCheck = runPythonSafely(trimmed);
    if (!pyCheck.syntaxOk) {
      issues.push(`Python Error: ${pyCheck.error}`);
    }
  }

  const execCheck = jsCheck || pyCheck;
  return { trimmed, withoutComments, hasPlaceholders, issues, jsCheck, pyCheck, execCheck };
}

function runPythonSafely(code) {
  // Block OS, filesystem, network, and dynamic exec calls in student sandbox
  const forbidden = /\b(import\s+(os|sys|subprocess|shutil|socket|urllib|requests|http|pathlib)|from\s+(os|sys|subprocess|shutil|socket|urllib|requests|http|pathlib)\b|__import__|open\s*\(|exec\s*\(|eval\s*\()/i;
  if (forbidden.test(code)) {
    return {
      syntaxOk: true,
      runtimeError: 'Restricted module or file/system call is not allowed in the learning sandbox.',
      logs: []
    };
  }
  try {
    const out = execFileSync('python', ['-I', '-c', code], {
      encoding: 'utf8',
      timeout: 2000,
      maxBuffer: 64 * 1024
    });
    const logs = out ? out.replace(/\r\n/g, '\n').trimEnd().split('\n') : [];
    return { syntaxOk: true, runtimeError: null, logs };
  } catch (err) {
    const stderr = (err.stderr ? err.stderr.toString() : err.message || '').trim();
    const isSyntax = /(SyntaxError|IndentationError|TabError)/i.test(stderr);
    const out = err.stdout ? err.stdout.toString().replace(/\r\n/g, '\n').trimEnd() : '';
    const logs = out ? out.split('\n') : [];
    return {
      syntaxOk: !isSyntax,
      error: stderr.split('\n').slice(-2).join(' '),
      runtimeError: stderr.split('\n').slice(-2).join(' '),
      logs
    };
  }
}

function verifyTaskDeterministically(task, code, language, execCheck) {
  if (!execCheck || !execCheck.syntaxOk) return null;
  const stdout = (execCheck.logs || []).join('\n').trim();
  const lines = (execCheck.logs || []).map(l => l.trim()).filter(Boolean);
  const t = (task || '').toLowerCase();

  // Task 1: Hello World & Variables
  if (t.includes('hello, propath')) {
    if (execCheck.runtimeError) {
      return {
        correct: false, passed: false, score: 25,
        feedback: `Runtime error: ${execCheck.runtimeError}`,
        explanation: 'Fix the runtime error and print "Hello, ProPath!" with your name variable.',
        improvements: [execCheck.runtimeError]
      };
    }
    const hasGreeting = /hello,\s*propath!/i.test(stdout);
    const hasVar = /\b(const|let|var)\s+[a-z_$][\w$]*\s*=|^[a-z_]\w*\s*=/im.test(code);
    const hasExtraAfterGreeting = stdout.replace(/hello,\s*propath!/i, '').trim().length > 0;
    if (hasGreeting && hasVar && hasExtraAfterGreeting) {
      return {
        correct: true, passed: true, score: 100,
        feedback: `Verified! Output: "${stdout}"`,
        explanation: 'Correctly stored your name in a variable and printed the greeting.',
        improvements: []
      };
    }
    return {
      correct: false, passed: false, score: 35,
      feedback: !hasVar
        ? 'Store your name in a variable first, then print it with "Hello, ProPath!".'
        : `Output was "${stdout || '(empty)'}". Expected "Hello, ProPath!" followed by your name.`,
      explanation: 'Define a name variable and print both "Hello, ProPath!" and the variable.',
      improvements: ['Make sure your print output includes both "Hello, ProPath!" and your name variable.']
    };
  }

  // Task 2: FizzBuzz Challenge (1-30)
  if (t.includes('fizzbuzz')) {
    if (execCheck.runtimeError) return null;
    const tokens = stdout.split(/\s+/).filter(Boolean);
    if (tokens.length >= 30) {
      let ok = true;
      for (let i = 1; i <= 30; i++) {
        const expected = i % 15 === 0 ? 'fizzbuzz' : i % 3 === 0 ? 'fizz' : i % 5 === 0 ? 'buzz' : String(i);
        if ((tokens[i - 1] || '').toLowerCase() !== expected) {
          ok = false;
          break;
        }
      }
      if (ok) {
        return {
          correct: true, passed: true, score: 100,
          feedback: 'Verified all 30 FizzBuzz outputs (1-30, Fizz, Buzz, FizzBuzz)!',
          explanation: 'Loop and divisibility checks (% 15, % 3, % 5) work accurately.',
          improvements: []
        };
      }
      return {
        correct: false, passed: false, score: 40,
        feedback: `FizzBuzz output mismatch. First few tokens: ${tokens.slice(0, 15).join(', ')}`,
        explanation: 'Check multiples of both 3 and 5 ("FizzBuzz") before checking 3 ("Fizz") or 5 ("Buzz").',
        improvements: ['Ensure numbers 1-30 are printed with Fizz (x3), Buzz (x5), and FizzBuzz (x15).']
      };
    }
  }

  // Task 3: Array Operations ([3, 7, 1, 9, 4, 6, 2, 8, 5] -> sum=45, avg=5, max=9, min=1)
  if (t.includes('sum, average, max, and min')) {
    if (execCheck.runtimeError) return null;
    const hasSum = /\b45\b/.test(stdout);
    const hasAvg = /\b5(\.0+)?\b/.test(stdout);
    const hasMax = /\b9\b/.test(stdout);
    const hasMin = /\b1\b/.test(stdout);
    if (hasSum && hasAvg && hasMax && hasMin) {
      return {
        correct: true, passed: true, score: 100,
        feedback: `Verified array results in output (sum=45, average=5, max=9, min=1): ${stdout}`,
        explanation: 'All four metrics (sum, average, max, min) match the expected values.',
        improvements: []
      };
    }
  }

  // Task 4: Palindrome Checker ("racecar", "hello", "madam")
  if (t.includes('palindrome')) {
    if (execCheck.runtimeError) return null;
    const hasTrue = /\btrue\b/i.test(stdout);
    const hasFalse = /\bfalse\b/i.test(stdout);
    if (hasTrue && hasFalse && /is_?palindrome/i.test(code)) {
      return {
        correct: true, passed: true, score: 100,
        feedback: `Verified palindrome results in output:\n${stdout}`,
        explanation: 'Palindrome check correctly returned true for palindromes and false for non-palindromes.',
        improvements: []
      };
    }
  }

  // Task 7: Number Pattern Generator
  if (t.includes('pyramid pattern')) {
    if (execCheck.runtimeError) return null;
    const expected = ['1', '1 2', '1 2 3', '1 2 3 4', '1 2 3 4 5'];
    const normalizedLines = lines.map(l => l.replace(/\s+/g, ' ').trim());
    if (expected.every((exp, idx) => normalizedLines[idx] === exp)) {
      return {
        correct: true, passed: true, score: 100,
        feedback: 'Verified exact 5-row number pyramid pattern!',
        explanation: 'Nested loops generated rows 1 through 5 accurately.',
        improvements: []
      };
    }
  }

  return null;
}

function runJsSafely(code) {
  try {
    const script = new vm.Script(code);
    const logs = [];
    const sandbox = {
      console: {
        log: (...args) => logs.push(args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')),
        error: (...args) => logs.push('ERR: ' + args.join(' ')),
        warn: (...args) => logs.push(args.join(' '))
      },
      Math, Date, Array, Object, String, Number, Boolean, JSON, Error, RegExp, Map, Set
    };
    try {
      script.runInNewContext(sandbox, { timeout: 500 });
      return { syntaxOk: true, runtimeError: null, logs };
    } catch (rtErr) {
      return { syntaxOk: true, runtimeError: rtErr.message, logs };
    }
  } catch (synErr) {
    return { syntaxOk: false, error: synErr.message, runtimeError: synErr.message, logs: [] };
  }
}

// ─── PROJECT VALIDATION ───────────────────────────────────────────────────────
async function validateProject(projectData) {
  const heuristics = checkCodeHeuristics(projectData.code, projectData.language);
  if (heuristics.issues.length > 0 && (!heuristics.jsCheck || !heuristics.jsCheck.syntaxOk || heuristics.withoutComments.length < 15)) {
    return {
      score: 15,
      status: 'rejected',
      codeQuality: 'Poor',
      strengths: [],
      issues: heuristics.issues,
      suggestions: ['Provide complete, working code without syntax errors or unimplemented placeholders.'],
      feedback: `Project validation failed: ${heuristics.issues.join(' ')}`,
      completeness: 10,
      bestPractices: 15
    };
  }

  const execInfo = heuristics.jsCheck
    ? `\nExecution Check: syntaxOk=${heuristics.jsCheck.syntaxOk}, runtimeError=${heuristics.jsCheck.runtimeError || 'None'}, stdout=${JSON.stringify(heuristics.jsCheck.logs.slice(0, 10))}`
    : '';

  const prompt = `You are a strict expert code reviewer. Analyze this project submission honestly.

Title: ${projectData.title}
Description: ${projectData.description}
Language: ${projectData.language}
Domain: ${projectData.domain || 'General'}
${execInfo}

Code:
\`\`\`${projectData.language}
${projectData.code.substring(0, 3000)}
\`\`\`

GRADING RUBRIC (do NOT inflate scores):
- 0-39 ("rejected"): Broken syntax, unrelated text, trivial snippet, or fails to implement the project.
- 40-64 ("needs_improvement"): Incomplete, missing key features/error handling, or buggy logic.
- 65-100 ("validated"): Clean, working implementation meeting the description.

Respond ONLY with valid JSON (no markdown fences):
{
  "score": <integer 0-100>,
  "status": "<validated | needs_improvement | rejected>",
  "codeQuality": "<Poor | Fair | Good | Excellent>",
  "strengths": ["<strength1>"],
  "issues": ["<issue1>"],
  "suggestions": ["<suggestion1>"],
  "feedback": "<Honest detailed feedback>",
  "completeness": <integer 0-100>,
  "bestPractices": <integer 0-100>
}`;

  const raw = await ollamaChat([{ role: 'user', content: prompt }], { temperature: 0.25, num_predict: 800 });
  try {
    const parsed = extractJson(raw);
    let score = clamp(parsed.score ?? 0, 0, 100);
    if (heuristics.hasPlaceholders) score = Math.min(score, 35);
    if (heuristics.jsCheck && !heuristics.jsCheck.syntaxOk) score = Math.min(score, 25);

    const status = score >= 65 ? 'validated' : score >= 40 ? 'needs_improvement' : 'rejected';
    return {
      score,
      status,
      codeQuality: parsed.codeQuality || (score >= 65 ? 'Good' : score >= 40 ? 'Fair' : 'Poor'),
      strengths: score >= 40 && Array.isArray(parsed.strengths) ? parsed.strengths : [],
      issues: [...heuristics.issues, ...(Array.isArray(parsed.issues) ? parsed.issues : [])],
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
      feedback: parsed.feedback || 'Code reviewed.',
      completeness: clamp(parsed.completeness ?? score, 0, 100),
      bestPractices: clamp(parsed.bestPractices ?? score, 0, 100)
    };
  } catch {
    return { score: 35, status: 'needs_improvement', feedback: raw, strengths: [], issues: ['Unable to fully parse review output.'] };
  }
}

// ─── TASK VALIDATION ─────────────────────────────────────────────────────────
async function validateTaskAnswer(task, studentAnswer, language) {
  const heuristics = checkCodeHeuristics(studentAnswer, language);

  // Immediately reject empty, placeholder-filled, or syntactically invalid JS code
  if (heuristics.withoutComments.length < 12) {
    return {
      correct: false,
      passed: false,
      score: 0,
      feedback: 'Your submission does not contain working code yet.',
      explanation: 'Implement the full logic required by the task.',
      improvements: heuristics.issues
    };
  }

  if (heuristics.execCheck && !heuristics.execCheck.syntaxOk) {
    return {
      correct: false,
      passed: false,
      score: 15,
      feedback: `Syntax error in your ${language} code: ${heuristics.execCheck.error}`,
      explanation: `Fix the ${language} syntax error before resubmitting.`,
      improvements: heuristics.issues
    };
  }

  if (heuristics.hasPlaceholders) {
    return {
      correct: false,
      passed: false,
      score: 20,
      feedback: 'Your code still contains unimplemented starter placeholders (such as "// your code here", "/* your code */", or "pass").',
      explanation: 'Complete every required function/loop before submitting.',
      improvements: ['Replace all placeholder comments / pass statements with actual working logic.']
    };
  }

  // Run deterministic output/test verification for core programming tasks
  const deterministic = verifyTaskDeterministically(task, studentAnswer, language, heuristics.execCheck);
  if (deterministic) {
    return deterministic;
  }

  const execSummary = heuristics.execCheck
    ? `\nSandbox Execution (${language}):\n- Syntax Valid: ${heuristics.execCheck.syntaxOk}\n- Runtime Error: ${heuristics.execCheck.runtimeError || 'None'}\n- Program Output:\n${(heuristics.execCheck.logs || []).slice(0, 20).join('\n') || '(no output)'}`
    : '';

  const prompt = `You are a fair, accurate programming evaluator. Check whether the student's code solves the given task.

Task Requirement:
${task}

Student's Code (${language || 'text'}):
${studentAnswer.substring(0, 2000)}
${execSummary}

GRADING RULES:
- If the code is complete, runs without unexpected errors, and satisfies the task requirement, score 80-100 and set passed=true, correct=true.
- If it partially works or misses a required method/edge-case, score 40-59.
- Only score 0-39 if the logic is wrong, incomplete, unrelated, or fails syntax/runtime.
- Set "passed" and "correct" to true if score >= 60.

Respond ONLY with valid JSON (no markdown fences):
{
  "correct": <true or false>,
  "score": <integer 0-100>,
  "feedback": "<Specific evaluation referencing the code and output>",
  "explanation": "<What is required for a complete solution>",
  "improvements": ["<improvement1>"],
  "passed": <true or false>
}`;

  const raw = await ollamaChat([{ role: 'user', content: prompt }], { temperature: 0.2, num_predict: 450 });
  try {
    const parsed = extractJson(raw);
    let score = clamp(parsed.score ?? 0, 0, 100);
    // Penalize unexpected runtime errors unless task specifically asks to throw (e.g., Calculator divide by zero demo)
    if (heuristics.execCheck?.runtimeError && !/divide.*zero|zero/i.test(task)) {
      score = Math.min(score, 40);
    }
    const passed = score >= 60;
    return {
      correct: passed,
      passed,
      score,
      feedback: parsed.feedback || (passed ? 'Solution meets requirements.' : 'Solution does not meet all task requirements.'),
      explanation: parsed.explanation || '',
      improvements: Array.isArray(parsed.improvements) ? parsed.improvements : []
    };
  } catch {
    return { correct: false, passed: false, score: 25, feedback: raw || 'Validation failed.', improvements: ['Review the task requirements and test your code carefully.'] };
  }
}

// ─── JD VALIDATION ───────────────────────────────────────────────────────────
// Only genuine HR/hiring/job-posting words count as JD context (NOT standalone tech/command words like "node")
const HR_JD_KEYWORDS = [
  'responsibilities', 'responsibility', 'requirements', 'requirement',
  'qualifications', 'qualification', 'skills', 'experience', 'role',
  'position', 'job', 'title', 'company', 'organization', 'employer',
  'candidate', 'hiring', 'opening', 'openings', 'vacancy', 'vacancies',
  'apply', 'application', 'careers', 'salary', 'compensation', 'ctc', 'lpa',
  'stipend', 'benefits', 'full-time', 'part-time', 'internship', 'remote',
  'hybrid', 'onsite', 'location', 'education', 'degree', 'bachelor', 'master',
  'proficient', 'duties', 'job description', 'we are looking', 'seeking a'
];

const COMMAND_OR_CODE_PATTERNS = [
  /\b(stop-process|get-process|taskkill|npm\s+(run|install|init)|node\s+[\w./-]+\.js|nodemon|npx|cd\s+[\\/\w]|git\s+(status|clone|commit|push)|pip\s+install|python\s+[\w./-]+\.py|ollama\s+(serve|run|pull))\b/i,
  /(const|let|var|function|import|export|require)\s+[\w({]/,
  /(console\.log\(|process\.exit|SELECT\s+\*\s+FROM|#!\/bin\/)/i
];

const SCAM_PATTERNS = [
  { rx: /(registration|processing|security|training|onboarding)\s*(fee|deposit|charge|amount)/i, msg: 'Requests upfront fee or security deposit (major job scam red flag)' },
  { rx: /(pay|send|transfer)\s*(money|rs\.?|inr|\$|usd|amount)\s*(first|upfront|to apply|to join)/i, msg: 'Asks candidate to pay money to apply or join' },
  { rx: /(whatsapp|telegram)\s*(only|number|me|us|for interview)/i, msg: 'Directs applicants to WhatsApp/Telegram instead of official hiring channels' },
  { rx: /earn\s*(\$|rs\.?|₹)?\s*\d{4,}\s*(per|a|\/)\s*(day|week)/i, msg: 'Makes unrealistic daily/weekly earning claims' },
  { rx: /(no experience|anyone can|easy money|guaranteed job|100% job guarantee)/i, msg: 'Uses unrealistic "no experience / guaranteed" promotional claims' },
  { rx: /(aadhaar|pan card|bank account|atm pin|cvv|otp|ssn)\s*(required|needed|send|share|details)/i, msg: 'Asks for sensitive personal/financial documents upfront' }
];

const TEMPLATE_PLACEHOLDER_PATTERNS = [
  /here'?s\s+a\s+(sample|template|example)\s+(job\s*description|jd)/i,
  /\b(sample\s+job\s+description|jd\s+template|example\s+jd|dummy\s+job)\b/i,
  /\[(company\s*name|city\s*name|country|your\s*company|organization|insert[^\]]*|enter[^\]]*|email|link|url|salary|location)[^\]]*\]/i,
  /<(company\s*name|city|email|url|insert[^>]*)>/i
];

const FAKE_COMPANY_NAMES = /^(not specified|none|unknown|company\s*name|your\s*company|sample\s*company|example\s*company|abc(\s+company|\s+software.*)?|xyz(\s+company)?|test(\s+company)?)$/i;

function analyzeJdHeuristics(jdText) {
  const text = (jdText || '').trim();
  const cleanText = text.replace(/[*_`#]/g, '');
  const lower = cleanText.toLowerCase();
  const words = cleanText.match(/[a-zA-Z]{2,}/g) || [];
  const uniqueWords = new Set(words.map(w => w.toLowerCase()));
  const matchedKeywords = HR_JD_KEYWORDS.filter(kw => new RegExp(`\\b${kw}\\b`, 'i').test(lower));

  const issues = [];
  const suspicious = [];

  // Extract application URL / form link & recruiter email
  const urlMatch = cleanText.match(/https?:\/\/[^\s<>"')]+/i);
  const emailMatch = cleanText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const applyUrl = urlMatch ? urlMatch[0].replace(/[.,;]+$/, '') : '';
  const contactEmail = emailMatch ? emailMatch[0] : '';

  const companyMatch = cleanText.match(/(?:company|organization|employer)\s*[:\-]\s*([^\n|]+)/i);
  const rawCompany = companyMatch ? companyMatch[1].trim() : '';
  const hasPlaceholderCompany = /\[[^\]]+\]|<[^>]+>/.test(rawCompany) || FAKE_COMPANY_NAMES.test(rawCompany);
  const extractedCompany = (!hasPlaceholderCompany && rawCompany) ? rawCompany : '';

  const isTemplateOrSample = TEMPLATE_PLACEHOLDER_PATTERNS.some(rx => rx.test(cleanText)) || hasPlaceholderCompany;

  const hasVacancySignal = /\b(hiring|looking for|seeking|opening|openings|vacancy|vacancies|apply|careers|position|role|job\s*title|responsibilities|requirements|qualifications)\b/i.test(cleanText);
  // Real application form/channel requires an actual URL or email (not just generic text "How to Apply: Submit your resume")
  const applicationFormExists = Boolean(applyUrl || contactEmail);

  const looksLikeCommandOrCode = COMMAND_OR_CODE_PATTERNS.some(rx => rx.test(text));

  if (isTemplateOrSample) {
    suspicious.push('Sample / Template JD detected (contains placeholders like [Company Name] or [City Name]) — no real job opening exists.');
  }

  if (contactEmail && /@(gmail|yahoo|hotmail|outlook|rediffmail)\.com$/i.test(contactEmail) && !applyUrl) {
    issues.push(`Recruiter contact uses a free personal email (${contactEmail}) instead of an official company domain.`);
  }

  if (!applicationFormExists) {
    issues.push('No official application form URL (https://...) or recruiter email address found to verify an active opening.');
  }

  // Non-JD / code / gibberish check
  const isNotAJd =
    looksLikeCommandOrCode ||
    words.length < 10 ||
    uniqueWords.size < 7 ||
    matchedKeywords.length < 2 ||
    /(.)\1{5,}/.test(cleanText);

  if (looksLikeCommandOrCode) {
    issues.push('Input looks like terminal commands or source code, NOT a job description.');
  }
  if (words.length < 10 || uniqueWords.size < 7) {
    issues.push('Text is too short to be a genuine job description with a real opening.');
  }
  if (matchedKeywords.length < 2) {
    issues.push('Missing job posting structure (role, company, responsibilities, skills, or vacancy details).');
  }
  if (!hasVacancySignal) {
    issues.push('No active job opening or hiring vacancy statement detected.');
  }
  if (!extractedCompany && !applyUrl && !contactEmail) {
    issues.push('No real company name, official career link, or contact email found — cannot verify any real job vacancy.');
  }

  for (const { rx, msg } of SCAM_PATTERNS) {
    if (rx.test(cleanText)) suspicious.push(msg);
  }

  // Contradory experience check: intern/fresher requiring 5+ years
  if (/\b(intern|internship|fresher|entry[\s-]level)\b/i.test(cleanText) && /\b([5-9]|\d{2,})\+?\s*years?\b/i.test(cleanText)) {
    issues.push('Contradictory requirement: entry-level/intern role asking for 5+ years of experience.');
  }

  return {
    isNotAJd,
    isTemplateOrSample,
    looksLikeCommandOrCode,
    matchedKeywords,
    hasVacancySignal,
    issues,
    suspicious,
    applyUrl,
    contactEmail,
    extractedCompany,
    applicationFormExists
  };
}

async function validateJobDescription(jdText) {
  const heuristics = analyzeJdHeuristics(jdText);

  // Immediately reject code, terminal commands, gibberish, sample/template JDs, or obvious scam red-flag JDs
  if (heuristics.isNotAJd || heuristics.isTemplateOrSample || heuristics.suspicious.length > 0) {
    const title = heuristics.isTemplateOrSample
      ? 'Sample / Template JD (No Real Opening)'
      : heuristics.suspicious.length > 0
        ? 'Fake / Scam Job Posting'
        : 'Fake / Non-Existing Job Posting';

    const feedback = heuristics.isTemplateOrSample
      ? 'This is a sample/template job description with placeholders (e.g., [Company Name], [City Name]) — NO real job opening or company exists for this posting.'
      : heuristics.suspicious.length > 0
        ? 'Fake / Scam JD detected! This posting contains major fraud red flags and no legitimate job vacancy exists.'
        : 'This is NOT a valid job description and NO active job opening exists for this input.';

    return {
      jobTitle: title,
      companyName: heuristics.extractedCompany || 'Not verified / None',
      applyUrl: '',
      contactEmail: '',
      applicationFormExists: false,
      vacancyExists: false,
      portalEligible: false,
      requiredSkills: [],
      experienceRequired: 'Not specified',
      educationRequired: 'Not specified',
      responsibilities: [],
      technicalRequirements: [],
      otherRequirements: [],
      salaryRange: 'Not specified',
      validationScore: heuristics.looksLikeCommandOrCode ? 0 : (heuristics.isTemplateOrSample ? 15 : 10),
      issues: heuristics.issues,
      suspicious: heuristics.suspicious.length > 0
        ? heuristics.suspicious
        : [
            heuristics.looksLikeCommandOrCode
              ? 'Fake JD / Invalid Input: Terminal command or code snippet pasted — no job opening exists.'
              : 'Fake / Non-Existing JD: No genuine job opening, vacancy, or application details exist in this text.'
          ],
      overallValidity: 'Invalid/Suspicious',
      feedback,
      recommendations: ['Only paste an actual live job posting with a real company name and an official application URL or company email.']
    };
  }

  const prompt = `You are a strict HR fraud & vacancy analyst. Analyze ONLY the text provided below — NEVER invent or hallucinate company names, salaries, skills, or URLs that are NOT explicitly written in the text.

Text:
${jdText.substring(0, 2500)}

Rules:
- Extract ONLY facts directly present in the text (if salary/company/experience is not written, write "Not specified").
- Verify whether a real job vacancy/opening exists. If scam indicators or fake/unrealistic claims exist, list them in "suspicious", set "overallValidity": "Invalid/Suspicious", score 0-35.
- Only mark "Valid" (score 70-100) if a real role, company/hiring intent, responsibilities, and skills are clearly present.

Return ONLY valid JSON:
{
  "jobTitle": "<exact role from text or Unknown>",
  "companyName": "<exact company from text or Not specified>",
  "requiredSkills": ["<skills explicitly in text>"],
  "experienceRequired": "<from text or Not specified>",
  "educationRequired": "<from text or Not specified>",
  "responsibilities": ["<from text>"],
  "technicalRequirements": ["<from text>"],
  "otherRequirements": [],
  "salaryRange": "<from text or Not specified>",
  "validationScore": <0-100>,
  "issues": [],
  "suspicious": [],
  "overallValidity": "<Valid | Partially Valid | Invalid/Suspicious>",
  "feedback": "<Honest assessment based ONLY on the input text>",
  "recommendations": ["<recommendation>"]
}`;

  const raw = await ollamaChat([{ role: 'user', content: prompt }], { temperature: 0.15, num_predict: 550 });
  try {
    const parsed = extractJson(raw);
    const lowerInput = jdText.toLowerCase();

    // Anti-hallucination guard: discard invented company or salary not grounded in jdText
    let companyName = (parsed.companyName && parsed.companyName !== 'Not specified')
      ? String(parsed.companyName).trim()
      : (heuristics.extractedCompany || 'Not specified');
    if (companyName !== 'Not specified' && !lowerInput.includes(companyName.toLowerCase().slice(0, Math.min(companyName.length, 6)))) {
      companyName = heuristics.extractedCompany || 'Not specified';
    }

    let salaryRange = parsed.salaryRange || 'Not specified';
    if (salaryRange !== 'Not specified' && !/(\$|₹|rs\.?|inr|usd|lpa|ctc|salary|compensation|per\s*(year|month|annum)|\d{2,}k)/i.test(jdText)) {
      salaryRange = 'Not specified';
    }

    const issues = Array.from(new Set([...heuristics.issues, ...filterMeaningful(parsed.issues)]));
    const suspicious = Array.from(new Set([...heuristics.suspicious, ...filterMeaningful(parsed.suspicious)]));
    const requiredSkills = Array.isArray(parsed.requiredSkills) ? parsed.requiredSkills : [];
    const technicalRequirements = Array.isArray(parsed.technicalRequirements) ? parsed.technicalRequirements : [];
    const responsibilities = Array.isArray(parsed.responsibilities) ? parsed.responsibilities : [];

    // Require BOTH a real non-generic company AND an official application link/email for confirmed active vacancy
    const companyIsFake = FAKE_COMPANY_NAMES.test(companyName) || /\[[^\]]+\]|<[^>]+>/.test(companyName);
    if (companyIsFake) companyName = 'Not specified';

    const hasRealCompany = companyName !== 'Not specified';
    const vacancyExists =
      heuristics.hasVacancySignal &&
      hasRealCompany &&
      heuristics.applicationFormExists &&
      suspicious.length === 0 &&
      (requiredSkills.length > 0 || technicalRequirements.length > 0 || responsibilities.length > 0);

    if (!vacancyExists) {
      suspicious.push('Cannot verify an existing job vacancy: missing a confirmed real company name or official application link/email.');
    }

    let score = clamp(parsed.validationScore ?? 50, 0, 100);

    // Deterministic calibration
    if (heuristics.isNotAJd) score = Math.min(score, 15);
    if (heuristics.suspicious.length > 0) score = Math.min(score, 25);
    else if (suspicious.length > 0) score = Math.min(score, 35);
    if (!vacancyExists) score = Math.min(score, 35);
    if (issues.length >= 2) score = Math.min(score, 55);
    if (requiredSkills.length === 0 && technicalRequirements.length === 0) score = Math.min(score, 55);
    if (responsibilities.length === 0) score = Math.min(score, 65);

    const overallValidity =
      !vacancyExists || suspicious.length > 0 || score < 40
        ? 'Invalid/Suspicious'
        : score < 70
          ? 'Partially Valid'
          : 'Valid';

    const portalEligible = vacancyExists && overallValidity !== 'Invalid/Suspicious' && score >= 45;

    return {
      jobTitle: parsed.jobTitle || 'Unknown',
      companyName,
      applyUrl: heuristics.applyUrl,
      contactEmail: heuristics.contactEmail,
      applicationFormExists: heuristics.applicationFormExists,
      vacancyExists,
      portalEligible,
      requiredSkills,
      experienceRequired: parsed.experienceRequired || 'Not specified',
      educationRequired: parsed.educationRequired || 'Not specified',
      responsibilities,
      technicalRequirements,
      otherRequirements: Array.isArray(parsed.otherRequirements) ? parsed.otherRequirements : [],
      salaryRange,
      validationScore: score,
      issues,
      suspicious,
      overallValidity,
      feedback: vacancyExists
        ? (parsed.feedback || 'Valid job vacancy verified.')
        : 'Fake / Non-Existing Job Posting: No verified active vacancy, company, or official application details were found in this text.',
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : []
    };
  } catch {
    return {
      jobTitle: 'Fake / Non-Existing Job Posting',
      companyName: heuristics.extractedCompany || 'Not specified',
      applyUrl: heuristics.applyUrl,
      contactEmail: heuristics.contactEmail,
      applicationFormExists: heuristics.applicationFormExists,
      vacancyExists: false,
      portalEligible: false,
      validationScore: 20,
      feedback: 'Could not verify a genuine job opening from this text. Treated as fake or invalid.',
      overallValidity: 'Invalid/Suspicious',
      requiredSkills: [],
      issues: heuristics.issues,
      suspicious: [...heuristics.suspicious, 'No verified job vacancy could be confirmed.'],
      recommendations: ['Ensure the job description is complete with company name, role, skills, and official apply channel.']
    };
  }
}

// ─── CHATBOT ─────────────────────────────────────────────────────────────────
async function chatWithAI(messages, studentProfile) {
  const systemMsg = {
    role: 'system',
    content: `You are ProPath AI, an expert career mentor and software engineering assistant.
Student: ${studentProfile.name}
Career Domain: ${studentProfile.careerDomain || 'Not yet determined'}

RULES:
- Answer the user's question directly and thoroughly using all details, errors, code, or JSON they pasted.
- NEVER reply with generic filler such as "Let's get started", "Please let me know if you have any questions", or "Please provide more context" when the user already asked a question or pasted output.
- If the user pastes an error, broken JSON, or bug, explain the exact root cause and give the concrete solution immediately.
- Give practical, accurate, step-by-step advice.`
  };

  const recent = (messages || []).slice(-10);
  return ollamaChat([systemMsg, ...recent], { temperature: 0.45, num_predict: 1000 });
}

module.exports = {
  generateNextAssessmentQuestion,
  analyzeAssessmentAndIdentifyDomain,
  generatePersonalizedRoadmap,
  generateInterviewQuestion,
  evaluateInterviewAnswer,
  generateInterviewResult,
  validateProject,
  validateTaskAnswer,
  validateJobDescription,
  chatWithAI,
  ollamaChat,
};
