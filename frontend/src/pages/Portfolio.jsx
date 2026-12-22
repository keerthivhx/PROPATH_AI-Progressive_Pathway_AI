import { useEffect, useState } from 'react';
import api from '../lib/api';
import toast from 'react-hot-toast';
import { Star, CheckCircle, Briefcase, Mic, Award, ExternalLink, Download, Printer, Code, TrendingUp } from 'lucide-react';

function buildPortfolioHtml(p) {
  const esc = (s) => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  const skillsHtml = (p.skills || []).map(s => `<span class="tag">${esc(s)}</span>`).join('');
  const projectsHtml = (p.projects || []).map(pr => `
    <div class="item">
      <div class="item-head">
        <strong>${esc(pr.title)}</strong>
        <span>${esc(pr.language)} ${pr.validationScore ? `• Score: ${pr.validationScore}/100` : ''}</span>
      </div>
      ${pr.description ? `<p>${esc(pr.description)}</p>` : ''}
      ${pr.repoUrl ? `<p class="link">Repo: <a href="${esc(pr.repoUrl)}">${esc(pr.repoUrl)}</a></p>` : ''}
    </div>
  `).join('') || '<p class="muted">No validated projects added yet.</p>';

  const interviewsHtml = (p.interviewResults || []).map(iv => `
    <div class="item">
      <div class="item-head">
        <strong>${esc(iv.domain)} Technical Interview</strong>
        <span>${iv.score}% • ${esc(iv.level)}</span>
      </div>
      ${iv.feedback ? `<p>${esc(iv.feedback)}</p>` : ''}
    </div>
  `).join('') || '<p class="muted">No mock interviews completed yet.</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${esc(p.name)} - Career Portfolio</title>
<style>
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #111827; max-width: 820px; margin: 32px auto; padding: 0 24px; line-height: 1.5; }
  .header { border-bottom: 2px solid #4f46e5; padding-bottom: 16px; margin-bottom: 20px; }
  h1 { margin: 0; font-size: 28px; color: #1e1b4b; }
  .sub { color: #4f46e5; font-weight: 600; margin-top: 4px; }
  .links { margin-top: 8px; font-size: 13px; color: #374151; }
  .links a { color: #4f46e5; text-decoration: none; margin-right: 14px; }
  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 22px; }
  .stat { background: #f3f4f6; border-radius: 8px; padding: 10px; text-align: center; }
  .stat b { font-size: 18px; display: block; color: #1e1b4b; }
  .stat span { font-size: 11px; color: #6b7280; }
  h2 { font-size: 15px; text-transform: uppercase; letter-spacing: 0.05em; color: #4f46e5; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; margin: 20px 0 10px; }
  .tag { display: inline-block; background: #eef2ff; color: #3730a3; padding: 3px 10px; border-radius: 999px; font-size: 12px; margin: 0 6px 6px 0; }
  .item { margin-bottom: 12px; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 8px; }
  .item-head { display: flex; justify-content: space-between; font-size: 14px; }
  .item-head span { color: #4f46e5; font-weight: 600; font-size: 12px; }
  .item p { margin: 5px 0 0; font-size: 13px; color: #374151; }
  .muted { color: #6b7280; font-size: 13px; }
  .footer { margin-top: 28px; font-size: 11px; color: #9ca3af; text-align: center; border-top: 1px solid #e5e7eb; padding-top: 10px; }
  @media print { body { margin: 0; } }
</style>
</head>
<body>
  <div class="header">
    <h1>${esc(p.name)}</h1>
    <div class="sub">${esc(p.careerDomain || 'Software Engineering')}</div>
    <div class="links">
      <span>Email: ${esc(p.email)}</span>
      ${p.linkedin ? ` • <a href="${esc(p.linkedin)}">LinkedIn</a>` : ''}
      ${p.github ? ` • <a href="${esc(p.github)}">GitHub</a>` : ''}
    </div>
  </div>

  <div class="stats">
    <div class="stat"><b>${p.roadmapStats?.percentage || 0}%</b><span>Roadmap (${p.roadmapStats?.completed || 0}/${p.roadmapStats?.total || 0})</span></div>
    <div class="stat"><b>${p.completedTasksCount || 0}/8</b><span>Coding Tasks (${p.taskPoints || 0} pts)</span></div>
    <div class="stat"><b>${p.validatedProjects || 0}</b><span>Validated Projects</span></div>
    <div class="stat"><b>${p.bestInterviewScore !== null && p.bestInterviewScore !== undefined ? `${p.bestInterviewScore}%` : 'N/A'}</b><span>Best Interview Score</span></div>
  </div>

  <h2>Verified Skills</h2>
  <div>${skillsHtml || '<p class="muted">No skills recorded yet.</p>'}</div>

  <h2>Validated Projects</h2>
  ${projectsHtml}

  <h2>AI Mock Interview Evaluations</h2>
  ${interviewsHtml}

  <div class="footer">Generated via ProPath AI Career Intelligence • Verified Local Portfolio</div>
</body>
</html>`;
}

export default function Portfolio() {
  const [portfolio, setPortfolio] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/profile/portfolio').then(r => setPortfolio(r.data)).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const downloadPortfolio = () => {
    if (!portfolio) return;
    const html = buildPortfolioHtml(portfolio);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = (portfolio.name || 'ProPath_User').replace(/[^a-z0-9]+/gi, '_');
    a.href = url;
    a.download = `${safeName}_Portfolio.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success('Portfolio downloaded! Ready to send or print to PDF.');
  };

  const printPortfolioPdf = () => {
    if (!portfolio) return;
    const html = buildPortfolioHtml(portfolio);
    const win = window.open('', '_blank', 'width=900,height=700');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 300);
    } else {
      window.print();
    }
  };

  if (loading) return (
    <div className="p-8 flex items-center justify-center min-h-[60vh]">
      <div className="spinner" style={{ width: 40, height: 40, borderWidth: 3 }} />
    </div>
  );

  return (
    <div className="p-8 max-w-4xl mx-auto">
      {/* Hero */}
      <div className="glass-card glow-indigo p-8 mb-6 text-center">
        <div className="w-24 h-24 mx-auto mb-4 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-4xl font-bold text-white">
          {portfolio?.name?.charAt(0).toUpperCase()}
        </div>
        <h1 className="text-3xl font-bold text-white mb-1">{portfolio?.name}</h1>
        <p className="text-gray-400 mb-3">{portfolio?.email}</p>
        {portfolio?.careerDomain && (
          <div className="badge badge-indigo text-sm mb-4">{portfolio.careerDomain}</div>
        )}
        <div className="flex justify-center gap-3 flex-wrap mb-5">
          {portfolio?.linkedin && (
            <a href={portfolio.linkedin} target="_blank" rel="noreferrer"
              className="flex items-center gap-2 text-sm text-blue-400 hover:text-blue-300 bg-blue-500/10 px-4 py-2 rounded-xl border border-blue-500/20">
              <ExternalLink size={16} /> LinkedIn
            </a>
          )}
          {portfolio?.github && (
            <a href={portfolio.github} target="_blank" rel="noreferrer"
              className="flex items-center gap-2 text-sm text-gray-300 hover:text-white bg-gray-800 px-4 py-2 rounded-xl border border-gray-700">
              <ExternalLink size={16} /> GitHub
            </a>
          )}
        </div>

        {/* Recruiter Export Actions */}
        <div className="flex justify-center gap-3 flex-wrap">
          <button onClick={downloadPortfolio} className="btn-primary flex items-center gap-2 text-sm">
            <Download size={16} /> Download Portfolio
          </button>
          <button onClick={printPortfolioPdf} className="btn-secondary flex items-center gap-2 text-sm">
            <Printer size={16} /> Save as PDF
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-5 gap-4 mb-6">
        {[
          { label: 'Roadmap', value: `${portfolio?.roadmapStats?.percentage || 0}%`, icon: TrendingUp, color: '#38bdf8' },
          { label: 'Tasks', value: `${portfolio?.completedTasksCount || 0}/8`, icon: Code, color: '#22d3ee' },
          { label: 'Validated', value: portfolio?.validatedProjects || 0, icon: CheckCircle, color: '#10b981' },
          { label: 'Interviews', value: portfolio?.interviewResults?.length || 0, icon: Mic, color: '#6366f1' },
          { label: 'Best Score', value: portfolio?.bestInterviewScore !== null && portfolio?.bestInterviewScore !== undefined ? `${portfolio.bestInterviewScore}%` : 'N/A', icon: Star, color: '#8b5cf6' },
        ].map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="glass-card p-4 text-center">
            <Icon size={20} style={{ color }} className="mx-auto mb-2" />
            <div className="text-xl font-bold text-white">{value}</div>
            <div className="text-xs text-gray-500">{label}</div>
          </div>
        ))}
      </div>

      {/* Skills */}
      {portfolio?.skills?.length > 0 && (
        <div className="glass-card p-6 mb-6">
          <h2 className="font-semibold text-white mb-4 flex items-center gap-2"><Award size={18} /> Skills</h2>
          <div className="flex flex-wrap gap-2">
            {portfolio.skills.map(s => <span key={s} className="badge badge-indigo text-sm">{s}</span>)}
          </div>
        </div>
      )}

      {/* Projects */}
      {portfolio?.projects?.length > 0 && (
        <div className="glass-card p-6 mb-6">
          <h2 className="font-semibold text-white mb-4 flex items-center gap-2"><Briefcase size={18} /> Validated Projects</h2>
          <div className="space-y-4">
            {portfolio.projects.map((p, i) => (
              <div key={i} className="portfolio-card">
                <div className="flex items-start justify-between mb-2">
                  <span className="font-semibold text-white">{p.title}</span>
                  <div className="flex gap-2 items-center">
                    <span className="badge badge-cyan">{p.language}</span>
                    {p.validationScore > 0 && <span className="text-xs text-amber-400 flex items-center gap-1"><Star size={12} />{p.validationScore}</span>}
                  </div>
                </div>
                {p.description && <p className="text-sm text-gray-400 mb-2">{p.description}</p>}
                {p.repoUrl && <a href={p.repoUrl} target="_blank" rel="noreferrer" className="text-xs text-indigo-400 hover:underline">View Repository →</a>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interview Results */}
      {portfolio?.interviewResults?.length > 0 && (
        <div className="glass-card p-6">
          <h2 className="font-semibold text-white mb-4 flex items-center gap-2"><Mic size={18} /> Interview Results</h2>
          <div className="space-y-3">
            {portfolio.interviewResults.map((r, i) => (
              <div key={i} className="portfolio-card flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-lg font-bold text-white flex-shrink-0">
                  {r.score}%
                </div>
                <div className="flex-1">
                  <div className="font-medium text-white">{r.domain} Interview</div>
                  <div className="text-xs text-gray-400">{r.level} • {new Date(r.completedAt).toLocaleDateString()}</div>
                  {r.strongAreas?.length > 0 && (
                    <div className="flex gap-1 mt-2 flex-wrap">
                      {r.strongAreas.slice(0, 3).map(a => <span key={a} className="badge badge-green text-xs">{a}</span>)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
