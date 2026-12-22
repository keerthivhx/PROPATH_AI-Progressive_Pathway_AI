import { useState, useRef, useEffect } from 'react';
import api from '../lib/api';
import useStore from '../store/useStore';
import toast from 'react-hot-toast';
import { Mic, MicOff, Send, Volume2, BookOpen, RotateCcw, Star, ArrowLeft } from 'lucide-react';

const LANGUAGES = [
  { id: 'English', label: 'English' },
  { id: 'Telugu',  label: 'తెలుగు (Telugu)' },
  { id: 'Kannada', label: 'ಕನ್ನಡ (Kannada)' },
  { id: 'Hindi',   label: 'हिन्दी (Hindi)' },
];

const LANG_CODES = {
  English: 'en-US',
  Telugu: 'te-IN',
  Kannada: 'kn-IN',
  Hindi: 'hi-IN',
};

const UI_TEXT = {
  English: {
    title: 'AI Interview',
    subtitle: 'Adaptive interview based on your domain and roadmap progress',
    langHeading: 'Interview Language',
    modeHeading: 'Interview Attendance Mode',
    voiceTextMode: 'Voice + Text Mode',
    readOnlyMode: 'Read Questions Only (Silent)',
    howItWorks: 'How it works:',
    steps: [
      { icon: '🤖', text: 'AI interviewer asks adaptive questions based on your domain & roadmap' },
      { icon: '🎤', text: 'Answer by typing or using voice (mic button), or attend silently in Read Mode' },
      { icon: '⚡', text: 'AI evaluates each answer instantly and adapts the next question' },
      { icon: '📊', text: 'Get detailed feedback with score, strengths, and improvement areas' },
    ],
    startBtn: 'Start AI Interview',
    starting: 'Starting...',
    completeFirst: '⚠️ Complete the domain assessment first',
    interviewerName: 'ProPath AI Interviewer',
    voiceBadge: 'Voice Mode',
    readBadge: 'Read Mode (Silent)',
    changeLangBtn: 'Back / Language',
    endBtn: 'End Interview',
    questionLabel: 'Question',
    scoreLabel: 'Score',
    listenBtn: 'Listen',
    feedbackPrefix: 'Feedback',
    placeholder: 'Type your answer or use the microphone...',
    listeningText: '🔴 Listening... speak clearly',
    doneTitle: 'Interview Complete!',
    doneSub: 'AI evaluation of your interview',
    strongAreas: '✅ Strong Areas',
    improveAreas: '📈 Improve',
    nextSteps: '🗺️ Next Steps',
    newInterview: 'Start New Interview',
    completedMsg: '✅ Interview completed! See your results below.',
  },
  Kannada: {
    title: 'AI ಸಂದರ್ಶನ (AI Interview)',
    subtitle: 'ನಿಮ್ಮ ಕರಿಯರ್ ಡೊಮೇನ್ ಮತ್ತು ರೋಡ್‌ಮ್ಯಾಪ್ ಆಧಾರಿತ ಸಂದರ್ಶನ',
    langHeading: 'ಸಂದರ್ಶನದ ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ',
    modeHeading: 'ಸಂದರ್ಶನ ವಿಧಾನ (Attendance Mode)',
    voiceTextMode: 'ಧ್ವನಿ + ಪಠ್ಯ ವಿಧಾನ (Voice + Text)',
    readOnlyMode: 'ಪ್ರಶ್ನೆ ಓದುವ ವಿಧಾನ (ಮೌನ / Read Only)',
    howItWorks: 'ಇದು ಹೇಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ:',
    steps: [
      { icon: '🤖', text: 'AI ಸಂದರ್ಶಕರು ನಿಮ್ಮ ಡೊಮೇನ್ ಆಧಾರಿತ ಪ್ರಶ್ನೆಗಳನ್ನು ಕನ್ನಡದಲ್ಲಿ ಕೇಳುತ್ತಾರೆ' },
      { icon: '🎤', text: 'ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಮೈಕ್ ಬಳಸಿ ಉತ್ತರಿಸಿ, ಅಥವಾ ಓದುವ ವಿಧಾನದಲ್ಲಿ ಮೌನವಾಗಿ ಹಾಜರಾಗಿ' },
      { icon: '⚡', text: 'AI ಪ್ರತಿ ಉತ್ತರವನ್ನು ತಕ್ಷಣ ಮೌಲ್ಯಮಾಪನ ಮಾಡಿ ಅಂಕ ನೀಡುತ್ತದೆ' },
      { icon: '📊', text: 'ಸಂಪೂರ್ಣ ಅಂಕ, ಬಲವಾದ ಅಂಶಗಳು ಮತ್ತು ಸುಧಾರಣಾ ಸಲಹೆಗಳನ್ನು ಪಡೆಯಿರಿ' },
    ],
    startBtn: 'ಕನ್ನಡದಲ್ಲಿ AI ಸಂದರ್ಶನ ಪ್ರಾರಂಭಿಸಿ',
    starting: 'ಪ್ರಾರಂಭಿಸಲಾಗುತ್ತಿದೆ...',
    completeFirst: '⚠️ ಮೊದಲು ಡೊಮೇನ್ ಮೌಲ್ಯಮಾಪನವನ್ನು ಪೂರ್ಣಗೊಳಿಸಿ',
    interviewerName: 'ProPath AI ಸಂದರ್ಶಕ',
    voiceBadge: 'ಧ್ವನಿ ವಿಧಾನ',
    readBadge: 'ಓದುವ ವಿಧಾನ (ಮೌನ)',
    changeLangBtn: 'ಹಿಂದೆ / ಭಾಷೆ ಬದಲಿಸಿ',
    endBtn: 'ಸಂದರ್ಶನ ಮುಗಿಸಿ',
    questionLabel: 'ಪ್ರಶ್ನೆ',
    scoreLabel: 'ಅಂಕ',
    listenBtn: 'ಕೇಳಿ',
    feedbackPrefix: 'ಪ್ರತಿಕ್ರಿಯೆ',
    placeholder: 'ನಿಮ್ಮ ಉತ್ತರವನ್ನು ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಮೈಕ್ ಬಳಸಿ...',
    listeningText: '🔴 ಆಲಿಸಲಾಗುತ್ತಿದೆ... ಸ್ಪಷ್ಟವಾಗಿ ಮಾತನಾಡಿ',
    doneTitle: 'ಸಂದರ್ಶನ ಪೂರ್ಣಗೊಂಡಿದೆ!',
    doneSub: 'ನಿಮ್ಮ ಸಂದರ್ಶನದ AI ಮೌಲ್ಯಮಾಪನ',
    strongAreas: '✅ ಬಲವಾದ ಅಂಶಗಳು',
    improveAreas: '📈 ಸುಧಾರಿಸಬೇಕಾದ ಅಂಶಗಳು',
    nextSteps: '🗺️ ಮುಂದಿನ ಹಂತಗಳು',
    newInterview: 'ಹೊಸ ಸಂದರ್ಶನ ಪ್ರಾರಂಭಿಸಿ',
    completedMsg: '✅ ಸಂದರ್ಶನ ಪೂರ್ಣಗೊಂಡಿದೆ! ಕೆಳಗೆ ನಿಮ್ಮ ಫಲಿತಾಂಶ ನೋಡಿ.',
  },
  Telugu: {
    title: 'AI ఇంటర్వ్యూ (AI Interview)',
    subtitle: 'మీ కెరీర్ డొమైన్ మరియు రోడ్‌మ్యాప్ ఆధారిత ఇంటర్వ్యూ',
    langHeading: 'ఇంటర్వ్యూ భాషను ఎంచుకోండి',
    modeHeading: 'ఇంటర్వ్యూ విధానం (Attendance Mode)',
    voiceTextMode: 'వాయిస్ + టెక్స్ట్ విధానం',
    readOnlyMode: 'ప్రశ్న చదివే విధానం (సైలెంట్ / Read Only)',
    howItWorks: 'ఇది ఎలా పనిచేస్తుంది:',
    steps: [
      { icon: '🤖', text: 'AI ఇంటర్వ్యూయర్ మీ డొమైన్ ఆధారంగా తెలుగులో ప్రశ్నలు అడుగుతారు' },
      { icon: '🎤', text: 'టైప్ చేసి లేదా మైక్‌తో సమాధానం ఇవ్వండి, లేదా చదివే మోడ్‌లో పాల్గొనండి' },
      { icon: '⚡', text: 'AI ప్రతి సమాధానాన్ని వెంటనే మూల్యాంకనం చేసి స్కోర్ ఇస్తుంది' },
      { icon: '📊', text: 'పూర్తి స్కోర్, బలాలు మరియు మెరుగుపరుచుకోవాల్సిన అంశాలను పొందండి' },
    ],
    startBtn: 'తెలుగులో AI ఇంటర్వ్యూ ప్రారంభించండి',
    starting: 'ప్రారంభమవుతోంది...',
    completeFirst: '⚠️ ముందుగా డొమైన్ అసెస్‌మెంట్ పూర్తి చేయండి',
    interviewerName: 'ProPath AI ఇంటర్వ్యూయర్',
    voiceBadge: 'వాయిస్ మోడ్',
    readBadge: 'చదివే మోడ్ (సైలెంట్)',
    changeLangBtn: 'వెనుకకు / భాష మార్చండి',
    endBtn: 'ఇంటర్వ్యూ ముగించు',
    questionLabel: 'ప్రశ్న',
    scoreLabel: 'స్కోర్',
    listenBtn: 'వినండి',
    feedbackPrefix: 'ఫీడ్‌బ్యాక్',
    placeholder: 'మీ సమాధానాన్ని టైప్ చేయండి లేదా మైక్ ఉపయోగించండి...',
    listeningText: '🔴 వింటోంది... స్పష్టంగా మాట్లాడండి',
    doneTitle: 'ఇంటర్వ్యూ పూర్తయింది!',
    doneSub: 'మీ ఇంటర్వ్యూ AI మూల్యాంకనం',
    strongAreas: '✅ బలమైన అంశాలు',
    improveAreas: '📈 మెరుగుపడాల్సినవి',
    nextSteps: '🗺️ తదుపరి దశలు',
    newInterview: 'కొత్త ఇంటర్వ్యూ ప్రారంభించండి',
    completedMsg: '✅ ఇంటర్వ్యూ పూర్తయింది! క్రింద మీ ఫలితాలను చూడండి.',
  },
  Hindi: {
    title: 'AI साक्षात्कार (AI Interview)',
    subtitle: 'आपके करियर डोमेन और रोडमैप पर आधारित इंटरव्यू',
    langHeading: 'इंटरव्यू की भाषा चुनें',
    modeHeading: 'इंटरव्यू मोड (Attendance Mode)',
    voiceTextMode: 'वॉइस + टेक्स्ट मोड',
    readOnlyMode: 'केवल प्रश्न पढ़ें (साइलेंट / Read Only)',
    howItWorks: 'यह कैसे काम करता है:',
    steps: [
      { icon: '🤖', text: 'AI इंटरव्यूअर आपके डोमेन के अनुसार हिन्दी में प्रश्न पूछता है' },
      { icon: '🎤', text: 'टाइप करके या माइक से उत्तर दें, या रीड मोड में शांति से प्रश्न पढ़कर उत्तर दें' },
      { icon: '⚡', text: 'AI हर उत्तर का तुरंत मूल्यांकन करता है और स्कोर देता है' },
      { icon: '📊', text: 'स्कोर, मजबूत पक्ष और सुधार के सुझाव प्राप्त करें' },
    ],
    startBtn: 'हिन्दी में AI इंटरव्यू शुरू करें',
    starting: 'शुरू हो रहा है...',
    completeFirst: '⚠️ पहले डोमेन असेसमेंट पूरा करें',
    interviewerName: 'ProPath AI इंटरव्यूअर',
    voiceBadge: 'वॉइस मोड',
    readBadge: 'रीड मोड (साइलेंट)',
    changeLangBtn: 'वापस / भाषा बदलें',
    endBtn: 'इंटरव्यू समाप्त करें',
    questionLabel: 'प्रश्न',
    scoreLabel: 'स्कोर',
    listenBtn: 'सुनें',
    feedbackPrefix: 'प्रतिक्रिया',
    placeholder: 'अपना उत्तर टाइप करें या माइक का उपयोग करें...',
    listeningText: '🔴 सुन रहा है... स्पष्ट बोलें',
    doneTitle: 'इंटरव्यू पूरा हुआ!',
    doneSub: 'आपके इंटरव्यू का AI मूल्यांकन',
    strongAreas: '✅ मजबूत क्षेत्र',
    improveAreas: '📈 सुधार के क्षेत्र',
    nextSteps: '🗺️ अगले कदम',
    newInterview: 'नया इंटरव्यू शुरू करें',
    completedMsg: '✅ इंटरव्यू पूरा हुआ! नीचे अपना परिणाम देखें।',
  }
};

export default function Interview() {
  const { user, refreshUser } = useStore();
  const [phase, setPhase] = useState('setup'); // setup | active | result
  const [language, setLanguage] = useState('English');
  const [readMode, setReadMode] = useState(false);
  const [messages, setMessages] = useState([]);
  const [currentAnswer, setCurrentAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [questionNum, setQuestionNum] = useState(1);
  const [finalResult, setFinalResult] = useState(null);
  const [lastEval, setLastEval] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const chatEndRef = useRef(null);
  const recognitionRef = useRef(null);

  const t = UI_TEXT[language] || UI_TEXT.English;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const startListening = () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      toast.error('Speech recognition not supported in this browser');
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SR();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = LANG_CODES[language] || 'en-US';
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onresult = (e) => {
      setCurrentAnswer(e.results[0][0].transcript);
    };
    recognition.onerror = () => setListening(false);
    recognitionRef.current = recognition;
    recognition.start();
  };

  const stopListening = () => {
    recognitionRef.current?.stop();
    setListening(false);
  };

  const toggleReadMode = () => {
    setReadMode(prev => {
      const next = !prev;
      if (next && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        setSpeaking(false);
      }
      return next;
    });
  };

  const speak = (text, targetLang = language, force = false) => {
    if ((!force && readMode) || !('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    const bcp47 = LANG_CODES[targetLang] || 'en-US';
    utt.lang = bcp47;
    const voices = window.speechSynthesis.getVoices();
    const prefix = bcp47.split('-')[0];
    const match =
      voices.find(v => v.lang.toLowerCase() === bcp47.toLowerCase()) ||
      voices.find(v => v.lang.toLowerCase().startsWith(prefix));
    if (match) utt.voice = match;
    setSpeaking(true);
    utt.onend = () => setSpeaking(false);
    utt.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utt);
  };

  const startInterview = async () => {
    setLoading(true);
    try {
      const res = await api.post('/interview/start', { language });
      setMessages([{ role: 'ai', content: res.data.question, questionNum: 1 }]);
      setQuestionNum(1);
      setPhase('active');
      speak(res.data.question);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to start interview');
    } finally {
      setLoading(false);
    }
  };

  const submitAnswer = async (finish = false) => {
    if (!currentAnswer.trim()) return toast.error('Please provide an answer');
    const answer = currentAnswer;
    setCurrentAnswer('');
    setLoading(true);

    setMessages(m => [...m, { role: 'user', content: answer }]);

    try {
      const res = await api.post('/interview/answer', { answer, finish });
      setLastEval(res.data.evaluation);

      if (res.data.completed) {
        setFinalResult(res.data.result);
        refreshUser();
        setMessages(m => [...m, { role: 'ai', content: t.completedMsg, isEnd: true }]);
        setPhase('result');
      } else {
        const evalText = res.data.evaluation?.feedback
          ? `${t.feedbackPrefix}: ${res.data.evaluation.feedback}`
          : 'OK';
        setMessages(m => [
          ...m,
          { role: 'ai', content: evalText, isEval: true, score: res.data.evaluation?.score },
          { role: 'ai', content: res.data.nextQuestion, questionNum: res.data.questionNumber }
        ]);
        setQuestionNum(res.data.questionNumber);
        speak(res.data.nextQuestion);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit');
    } finally {
      setLoading(false);
    }
  };

  const backToLanguageSetup = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    recognitionRef.current?.stop();
    setSpeaking(false);
    setListening(false);
    setMessages([]);
    setCurrentAnswer('');
    setLastEval(null);
    setPhase('setup');
  };

  // ── RESULT VIEW ──────────────────────────────────────────────────────────
  if (phase === 'result' && finalResult) {
    return (
      <div className="p-8 max-w-3xl mx-auto">
        <div className="text-center mb-8">
          <div className="text-5xl mb-3">🎤</div>
          <h1 className="text-2xl font-bold text-white">{t.doneTitle}</h1>
          <p className="text-gray-400">{user?.careerDomain} • {LANGUAGES.find(l => l.id === language)?.label}</p>
        </div>

        <div className="glass-card glow-indigo p-8 text-center mb-6">
          <div className="text-5xl font-bold gradient-text mb-1">{finalResult.overallScore}%</div>
          <div className="badge badge-indigo text-sm mb-3">{finalResult.level}</div>
          <p className="text-gray-300 text-sm leading-relaxed">{finalResult.overallFeedback}</p>
        </div>

        <div className="grid grid-cols-2 gap-4 mb-6">
          {finalResult.strongAreas?.length > 0 && (
            <div className="glass-card p-5">
              <h3 className="font-semibold text-green-400 mb-3">{t.strongAreas}</h3>
              {finalResult.strongAreas.map(a => <div key={a} className="text-sm text-gray-300 mb-1">• {a}</div>)}
            </div>
          )}
          {finalResult.improvementAreas?.length > 0 && (
            <div className="glass-card p-5">
              <h3 className="font-semibold text-amber-400 mb-3">{t.improveAreas}</h3>
              {finalResult.improvementAreas.map(a => <div key={a} className="text-sm text-gray-300 mb-1">• {a}</div>)}
            </div>
          )}
        </div>

        {finalResult.nextSteps?.length > 0 && (
          <div className="glass-card p-5 mb-6">
            <h3 className="font-semibold text-white mb-3">{t.nextSteps}</h3>
            {finalResult.nextSteps.map((s, i) => (
              <div key={i} className="flex items-start gap-2 mb-2">
                <span className="text-indigo-400 font-bold text-sm">{i + 1}.</span>
                <span className="text-sm text-gray-300">{s}</span>
              </div>
            ))}
          </div>
        )}

        <button onClick={() => { setPhase('setup'); setMessages([]); setFinalResult(null); }} className="btn-primary w-full py-3 flex items-center justify-center gap-2">
          <RotateCcw size={16} /> {t.newInterview}
        </button>
      </div>
    );
  }

  // ── ACTIVE INTERVIEW ─────────────────────────────────────────────────────
  if (phase === 'active') {
    const langLabel = LANGUAGES.find(l => l.id === language)?.label || language;
    return (
      <div className="flex flex-col h-screen p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className={`interview-avatar ${speaking ? 'speaking' : ''}`}>🤖</div>
            <div>
              <div className="font-semibold text-white">{t.interviewerName}</div>
              <div className="text-xs text-gray-400">{user?.careerDomain} • {langLabel}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={backToLanguageSetup}
              className="btn-secondary text-xs px-3 py-1.5 flex items-center gap-1"
              title="Go back to change interview language or mode"
            >
              <ArrowLeft size={14} /> {t.changeLangBtn}
            </button>
            <button
              onClick={toggleReadMode}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-all ${
                readMode
                  ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-indigo-600/20 text-indigo-300 border-indigo-500/30'
              }`}
              title="Switch between Reading questions silently or Voice Mode"
            >
              {readMode ? <><BookOpen size={14} /> {t.readBadge}</> : <><Volume2 size={14} /> {t.voiceBadge}</>}
            </button>
            <span className="badge badge-indigo">Q {questionNum}/10</span>
            <button onClick={() => submitAnswer(true)} className="btn-secondary text-sm">{t.endBtn}</button>
          </div>
        </div>

        {/* Chat messages */}
        <div className="flex-1 overflow-y-auto space-y-4 mb-4">
          {messages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {msg.role === 'ai' && (
                <div className="flex items-end gap-2">
                  <div className="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-sm flex-shrink-0">🤖</div>
                  <div>
                    {msg.questionNum && <div className="text-xs text-gray-500 mb-1 ml-1">{t.questionLabel} {msg.questionNum}</div>}
                    {msg.isEval && msg.score !== undefined && msg.score !== null && (
                      <div className="flex items-center gap-1 mb-1 ml-1">
                        <Star size={12} className="text-amber-400" />
                        <span className="text-xs text-amber-400">{t.scoreLabel}: {msg.score}/10</span>
                      </div>
                    )}
                    <div className={`chat-bubble-ai text-sm ${msg.isEval ? 'border-amber-500/30' : ''}`}>
                      {msg.content}
                    </div>
                    {msg.questionNum && (
                      <button onClick={() => speak(msg.content, language, true)} className="text-xs text-gray-600 hover:text-indigo-400 mt-1 ml-1 flex items-center gap-1">
                        <Volume2 size={12} /> {t.listenBtn}
                      </button>
                    )}
                  </div>
                </div>
              )}
              {msg.role === 'user' && (
                <div className="chat-bubble-user text-sm">{msg.content}</div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex items-end gap-2">
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-sm">🤖</div>
              <div className="chat-bubble-ai">
                <div className="flex gap-1"><div className="typing-dot" /><div className="typing-dot" /><div className="typing-dot" /></div>
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Input area */}
        <div className="glass-card p-4">
          <div className="flex gap-3 items-end">
            <textarea
              className="input-field flex-1 resize-none"
              rows={2}
              placeholder={t.placeholder}
              value={currentAnswer}
              onChange={e => setCurrentAnswer(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), submitAnswer())}
              disabled={loading}
            />
            <div className="flex flex-col gap-2">
              <button
                className={`mic-button ${listening ? 'listening' : ''}`}
                onClick={listening ? stopListening : startListening}
                title={listening ? 'Stop recording' : 'Start recording'}
              >
                {listening ? <MicOff size={24} className="text-white" /> : <Mic size={24} className="text-white" />}
              </button>
              <button onClick={() => submitAnswer()} disabled={loading || !currentAnswer.trim()} className="btn-primary px-4 py-2.5">
                <Send size={18} />
              </button>
            </div>
          </div>
          {listening && <div className="text-xs text-red-400 mt-2 animate-pulse">{t.listeningText}</div>}
        </div>
      </div>
    );
  }

  // ── SETUP VIEW ───────────────────────────────────────────────────────────
  return (
    <div className="p-8 max-w-2xl mx-auto">
      <div className="text-center mb-8">
        <div className="interview-avatar mx-auto mb-4" style={{ width: 80, height: 80, fontSize: 32 }}>🤖</div>
        <h1 className="text-3xl font-bold text-white mb-2">{t.title}</h1>
        <p className="text-gray-400">{t.subtitle}</p>
      </div>

      <div className="glass-card p-6 mb-6">
        <h3 className="font-semibold text-white mb-4">{t.langHeading}</h3>
        <div className="flex flex-wrap gap-2">
          {LANGUAGES.map(lang => (
            <button key={lang.id}
              onClick={() => setLanguage(lang.id)}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-all ${language === lang.id ? 'bg-indigo-600 text-white' : 'bg-indigo-900/20 text-gray-300 hover:bg-indigo-900/40'}`}>
              {lang.label}
            </button>
          ))}
        </div>
      </div>

      <div className="glass-card p-6 mb-6">
        <h3 className="font-semibold text-white mb-3">{t.modeHeading}</h3>
        <div className="flex gap-3">
          <button
            onClick={() => setReadMode(false)}
            className={`flex-1 py-3 px-4 rounded-xl text-sm font-medium flex items-center justify-center gap-2 border transition-all ${!readMode ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-indigo-900/20 text-gray-300 border-transparent hover:bg-indigo-900/40'}`}
          >
            <Volume2 size={16} /> {t.voiceTextMode}
          </button>
          <button
            onClick={() => setReadMode(true)}
            className={`flex-1 py-3 px-4 rounded-xl text-sm font-medium flex items-center justify-center gap-2 border transition-all ${readMode ? 'bg-emerald-600 text-white border-emerald-500' : 'bg-indigo-900/20 text-gray-300 border-transparent hover:bg-indigo-900/40'}`}
          >
            <BookOpen size={16} /> {t.readOnlyMode}
          </button>
        </div>
      </div>

      <div className="glass-card p-6 mb-6">
        <h3 className="font-semibold text-white mb-4">{t.howItWorks}</h3>
        <div className="space-y-3">
          {t.steps.map(({ icon, text }) => (
            <div key={text} className="flex items-start gap-3">
              <span className="text-xl">{icon}</span>
              <p className="text-gray-300 text-sm">{text}</p>
            </div>
          ))}
        </div>
      </div>

      <button onClick={startInterview} disabled={loading || !user?.careerDomain} className="btn-primary w-full py-4 text-base flex items-center justify-center gap-2">
        {loading ? <><span className="spinner" /> {t.starting}</> : <><Mic size={20} /> {t.startBtn}</>}
      </button>
      {!user?.careerDomain && (
        <p className="text-center text-amber-400 text-sm mt-3">{t.completeFirst}</p>
      )}
    </div>
  );
}
