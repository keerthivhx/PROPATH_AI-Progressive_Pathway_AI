import { useState, useEffect } from 'react';
import api from '../lib/api';
import useStore from '../store/useStore';
import toast from 'react-hot-toast';
import { FileText, CheckCircle, AlertTriangle, XCircle, Search, Send, ExternalLink, ShieldAlert, Building2, Briefcase } from 'lucide-react';

export default function JDValidator() {
  const { user } = useStore();
  const [jd, setJd] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [coverNote, setCoverNote] = useState('');
  const [applying, setApplying] = useState(false);
  const [appliedNow, setAppliedNow] = useState(false);
  const [applications, setApplications] = useState([]);

  useEffect(() => {
    api.get('/jd/applications').then(r => setApplications(r.data || [])).catch(() => {});
  }, []);

  const validate = async () => {
    if (jd.trim().length < 30) return toast.error('Please paste a complete job description');
    setLoading(true);
    setResult(null);
    setAppliedNow(false);
    try {
      const res = await api.post('/jd/validate', { jobDescription: jd });
      setResult(res.data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Validation failed');
    } finally {
      setLoading(false);
    }
  };

  const applyInPortal = async () => {
    if (!result || !result.portalEligible) return;
    setApplying(true);
    try {
      const res = await api.post('/jd/apply', {
        jobTitle: result.jobTitle,
        companyName: result.companyName,
        applyUrl: result.applyUrl,
        validationScore: result.validationScore,
        overallValidity: result.overallValidity,
        coverNote
      });
      setApplications((res.data.applications || []).slice().reverse());
      setAppliedNow(true);
      setCoverNote('');
      toast.success('Application submitted in ProPath Portal! 🎉');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to apply');
    } finally {
      setApplying(false);
    }
  };

  const validityColor = (v) => {
    if (v === 'Valid') return 'text-green-400';
    if (v === 'Partially Valid') return 'text-amber-400';
    return 'text-red-400';
  };

  const validityIcon = (v) => {
    if (v === 'Valid') return <CheckCircle size={20} className="text-green-400" />;
    if (v === 'Partially Valid') return <AlertTriangle size={20} className="text-amber-400" />;
    return <XCircle size={20} className="text-red-400" />;
  };

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">JD Validator & Portal Apply</h1>
        <p className="text-gray-400 text-sm">Verify job legitimacy, detect scam or missing application forms, and apply directly in our portal if verified</p>
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Input */}
        <div>
          <div className="glass-card p-5 mb-4">
            <label className="block text-sm font-medium text-gray-300 mb-3 flex items-center gap-2">
              <FileText size={16} /> Paste Job Description
            </label>
            <textarea
              className="input-field resize-none"
              rows={16}
              placeholder="Paste the full job description here...

Example:
Job Title: Full Stack Developer
Company: Acme Tech Pvt Ltd
Experience: 0-2 years
Skills: React, Node.js, MongoDB
Responsibilities:
- Build REST APIs and React UI components
Apply at: https://careers.acmetech.com/apply"
              value={jd}
              onChange={e => setJd(e.target.value)}
            />
            <div className="text-xs text-gray-600 mt-2">{jd.length} characters</div>
          </div>
          <button onClick={validate} disabled={loading} className="btn-primary w-full py-3 flex items-center justify-center gap-2">
            {loading ? <><span className="spinner" /> Qwen is analyzing...</> : <><Search size={16} /> Validate JD</>}
          </button>
        </div>

        {/* Results */}
        <div className="space-y-4">
          {!result && !loading && (
            <div className="glass-card p-10 text-center">
              <FileText size={40} className="mx-auto mb-3 text-gray-600" />
              <p className="text-gray-400 text-sm">Paste a job description and click Validate to check authenticity, application form availability, and apply in-portal</p>
            </div>
          )}
          {loading && (
            <div className="glass-card p-10 text-center">
              <div className="spinner mx-auto mb-4" style={{ width: 36, height: 36, borderWidth: 3 }} />
              <p className="text-gray-400 text-sm">Qwen is verifying the job description...</p>
            </div>
          )}
          {result && (
            <>
              {/* Overall verdict */}
              <div className="glass-card p-5">
                <div className="flex items-center gap-3 mb-3">
                  {validityIcon(result.overallValidity)}
                  <div>
                    <div className="font-bold text-white">{result.jobTitle}</div>
                    <div className={`text-sm font-semibold ${validityColor(result.overallValidity)}`}>{result.overallValidity}</div>
                  </div>
                  <div className="ml-auto text-right">
                    <div className="text-2xl font-bold gradient-text">{result.validationScore}</div>
                    <div className="text-xs text-gray-500">Score</div>
                  </div>
                </div>
                <p className="text-sm text-gray-300">{result.feedback}</p>
              </div>

              {/* Company & Application Form Verification */}
              <div className="glass-card p-5">
                <h3 className="font-semibold text-white mb-3 flex items-center gap-2">
                  <Building2 size={16} className="text-indigo-400" /> Form & Channel Verification
                </h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-500">Company:</span>
                    <span className="text-gray-200 font-medium">{result.companyName || 'Not specified'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Job Vacancy Status:</span>
                    <span className={`font-medium ${result.vacancyExists ? 'text-green-400' : 'text-red-400'}`}>
                      {result.vacancyExists ? '✓ Real Job Opening Verified' : '✗ Fake JD / No Job Opening Exists'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Application Form / Channel:</span>
                    <span className={`font-medium ${result.applicationFormExists ? 'text-green-400' : 'text-amber-400'}`}>
                      {result.applicationFormExists ? '✓ Form / Apply Channel Found' : '✗ No Official Form / Link Found'}
                    </span>
                  </div>
                  {result.applyUrl && (
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-gray-500">Official Link:</span>
                      <a href={result.applyUrl} target="_blank" rel="noreferrer" className="text-cyan-400 hover:underline flex items-center gap-1 truncate max-w-[230px]">
                        <ExternalLink size={12} /> {result.applyUrl}
                      </a>
                    </div>
                  )}
                  {result.contactEmail && (
                    <div className="flex justify-between">
                      <span className="text-gray-500">Contact Email:</span>
                      <span className="text-gray-300">{result.contactEmail}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Apply via ProPath Portal OR Block */}
              {result.portalEligible ? (
                <div className="glass-card p-5 border border-green-500/30" style={{ background: 'rgba(16,185,129,0.05)' }}>
                  <h3 className="font-semibold text-green-300 mb-2 flex items-center gap-2">
                    <Briefcase size={16} /> Apply via ProPath Portal
                  </h3>
                  <p className="text-xs text-gray-400 mb-3">
                    This JD passed verification. Apply directly in our portal using your ProPath Portfolio ({user?.name} • {user?.careerDomain || 'General'}).
                  </p>
                  {appliedNow ? (
                    <div className="flex items-center gap-2 text-green-400 text-sm font-medium py-2">
                      <CheckCircle size={16} /> Application submitted in ProPath Portal!
                    </div>
                  ) : (
                    <>
                      <textarea
                        className="input-field resize-none text-sm mb-3"
                        rows={2}
                        placeholder="Optional message / cover note to attach with your ProPath portfolio..."
                        value={coverNote}
                        onChange={e => setCoverNote(e.target.value)}
                      />
                      <button onClick={applyInPortal} disabled={applying} className="btn-primary w-full py-2.5 text-sm flex items-center justify-center gap-2">
                        {applying ? <><span className="spinner" /> Submitting...</> : <><Send size={15} /> Apply in ProPath Portal</>}
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div className="glass-card p-5 border border-red-500/30" style={{ background: 'rgba(239,68,68,0.05)' }}>
                  <div className="flex items-center gap-2 text-red-400 font-semibold text-sm mb-1">
                    <ShieldAlert size={16} /> Portal Application Blocked
                  </div>
                  <p className="text-xs text-gray-400">
                    This posting failed verification or flagged suspicious/incomplete criteria. Portal apply is disabled for your safety.
                  </p>
                </div>
              )}

              {/* Extracted info */}
              <div className="glass-card p-5">
                <h3 className="font-semibold text-white mb-4">📋 Extracted Information</h3>
                <div className="space-y-3 text-sm">
                  {result.experienceRequired && (
                    <div className="flex gap-2"><span className="text-gray-500">Experience:</span><span className="text-gray-300">{result.experienceRequired}</span></div>
                  )}
                  {result.educationRequired && (
                    <div className="flex gap-2"><span className="text-gray-500">Education:</span><span className="text-gray-300">{result.educationRequired}</span></div>
                  )}
                  {result.salaryRange && (
                    <div className="flex gap-2"><span className="text-gray-500">Salary:</span><span className="text-gray-300">{result.salaryRange}</span></div>
                  )}
                  {result.requiredSkills?.length > 0 && (
                    <div>
                      <div className="text-gray-500 mb-2">Required Skills:</div>
                      <div className="flex flex-wrap gap-1.5">
                        {result.requiredSkills.map(s => <span key={s} className="badge badge-indigo">{s}</span>)}
                      </div>
                    </div>
                  )}
                  {result.technicalRequirements?.length > 0 && (
                    <div>
                      <div className="text-gray-500 mb-2">Technical:</div>
                      <div className="flex flex-wrap gap-1.5">
                        {result.technicalRequirements.map(s => <span key={s} className="badge badge-cyan">{s}</span>)}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Issues & Suspicious */}
              {(result.issues?.length > 0 || result.suspicious?.length > 0) && (
                <div className="glass-card p-5">
                  <h3 className="font-semibold text-white mb-4">⚠️ Issues Found</h3>
                  {result.issues?.map(i => <div key={i} className="text-sm text-amber-300 mb-1">• {i}</div>)}
                  {result.suspicious?.map(s => <div key={s} className="text-sm text-red-400 mb-1">🚩 {s}</div>)}
                </div>
              )}

              {/* Recommendations */}
              {result.recommendations?.length > 0 && (
                <div className="glass-card p-5">
                  <h3 className="font-semibold text-white mb-4">💡 Recommendations</h3>
                  {result.recommendations.map(r => <div key={r} className="text-sm text-gray-300 mb-1">• {r}</div>)}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Portal Applications History */}
      {applications.length > 0 && (
        <div className="glass-card p-6 mt-8">
          <h2 className="text-base font-semibold text-white mb-4 flex items-center gap-2">
            <Briefcase size={18} className="text-indigo-400" /> Jobs Applied via ProPath Portal ({applications.length})
          </h2>
          <div className="space-y-3">
            {applications.map((app, i) => (
              <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
                <div>
                  <div className="text-sm font-semibold text-white">{app.jobTitle}</div>
                  <div className="text-xs text-gray-400">
                    {app.companyName} • JD Score: {app.validationScore}/100 • {new Date(app.appliedAt).toLocaleDateString()}
                  </div>
                </div>
                <span className="badge badge-green">{app.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
