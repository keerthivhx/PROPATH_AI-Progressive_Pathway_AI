import { useState, useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../lib/api';
import useStore from '../store/useStore';
import { Send, X, Minimize2, Sparkles } from 'lucide-react';

export default function FloatingChatbot() {
  const { user } = useStore();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content: `Hi ${user?.name?.split(' ')[0] || 'there'}! 🤖 I'm your ProPath Robot Assistant. Ask me anything anytime!`
    }
  ]);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  // Avoid duplicate widget on the full-screen AI Chat page
  if (location.pathname === '/chat') return null;

  const send = async (text) => {
    const msg = (text || input).trim();
    if (!msg || loading) return;
    setInput('');
    const nextUser = { role: 'user', content: msg };
    const updated = [...messages, nextUser];
    setMessages(updated);
    setLoading(true);
    try {
      const apiMsgs = updated.map(m => ({ role: m.role, content: m.content }));
      const res = await api.post('/chat', { messages: apiMsgs });
      setMessages(m => [...m, { role: 'assistant', content: res.data.reply }]);
    } catch {
      setMessages(m => [...m, { role: 'assistant', content: '⚠️ Could not reach AI right now. Make sure backend & Ollama are running.' }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-6 right-6 z-50">
      {open && (
        <div
          className="mb-3 w-80 sm:w-96 rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-indigo-500/30"
          style={{ height: 440, background: 'rgba(13, 13, 24, 0.97)', backdropFilter: 'blur(20px)' }}
        >
          {/* Header */}
          <div className="px-4 py-3 flex items-center justify-between border-b border-indigo-500/20 bg-gradient-to-r from-indigo-600/30 to-violet-600/20">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-base shadow">
                🤖
              </div>
              <div>
                <div className="text-sm font-semibold text-white flex items-center gap-1">
                  ProPath AI Bot <Sparkles size={12} className="text-indigo-400" />
                </div>
                <div className="text-[11px] text-green-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block" /> Online • Qwen Local AI
                </div>
              </div>
            </div>
            <button onClick={() => setOpen(false)} className="text-gray-400 hover:text-white p-1 rounded-lg hover:bg-white/10" title="Minimize">
              <Minimize2 size={15} />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-indigo-600 text-white rounded-br-sm'
                    : 'bg-white/10 text-gray-200 rounded-bl-sm border border-white/10'
                }`}>
                  {m.content}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="bg-white/10 rounded-2xl px-3 py-2 text-xs text-gray-400 flex gap-1">
                  <div className="typing-dot" /><div className="typing-dot" /><div className="typing-dot" />
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Input */}
          <div className="p-2.5 border-t border-indigo-500/20 flex items-center gap-2">
            <input
              className="input-field flex-1 text-xs py-2"
              placeholder="Ask AI robot anything..."
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && send()}
              disabled={loading}
            />
            <button onClick={() => send()} disabled={loading || !input.trim()} className="btn-primary p-2 rounded-xl">
              <Send size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Floating Robot Button */}
      <button
        onClick={() => setOpen(o => !o)}
        className="w-14 h-14 rounded-full bg-gradient-to-br from-indigo-500 via-violet-600 to-purple-600 shadow-lg shadow-indigo-500/40 flex items-center justify-center text-2xl hover:scale-110 active:scale-95 transition-transform border border-white/20 ml-auto relative"
        title={open ? 'Close AI Robot' : 'Ask ProPath AI Robot'}
      >
        {open ? <X size={22} className="text-white" /> : <span className="animate-bounce" style={{ animationDuration: '2.5s' }}>🤖</span>}
        {!open && (
          <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-green-400 border-2 border-[#0a0a0f]" />
        )}
      </button>
    </div>
  );
}
