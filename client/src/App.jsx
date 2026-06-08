import { useState } from 'react';
import { GitBranch, RefreshCw, FolderSearch } from 'lucide-react';
import GitGraph from './components/GitGraph';
import './index.css';

function App() {
  const [repoPath, setRepoPath] = useState('');
  const [commits, setCommits] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchGitLog = async () => {
    if (!repoPath) return;
    
    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch('http://localhost:3001/api/git/log', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ repoPath }),
      });
      
      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || 'Failed to fetch git log');
      }
      
      setCommits(data.commits);
    } catch (err) {
      setError(err.message);
      setCommits([]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      fetchGitLog();
    }
  };

  return (
    <div className="app-container">
      <header className="header">
        <GitBranch size={28} color="#60a5fa" />
        <h1>GitStory</h1>
        
        <div className="repo-input-container">
          <input
            type="text"
            className="repo-input"
            placeholder="Enter absolute path to Git repository..."
            value={repoPath}
            onChange={(e) => setRepoPath(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button 
            className="load-btn" 
            onClick={fetchGitLog}
            disabled={loading || !repoPath}
            title="Load Repository"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {loading ? <RefreshCw size={20} className="spinner" style={{ width: '20px', height: '20px', borderWidth: '2px', marginBottom: 0 }} /> : <FolderSearch size={20} />}
          </button>
        </div>
      </header>
      
      <main className="graph-container">
        {loading && (
          <div className="loading-overlay">
            <div className="spinner"></div>
            <p>Parsing git history...</p>
          </div>
        )}
        
        {error && (
          <div className="error-message">
            <p><strong>Error:</strong> {error}</p>
          </div>
        )}
        
        {!loading && !error && commits.length === 0 && (
          <div className="loading-overlay" style={{ background: 'transparent' }}>
            <GitBranch size={64} color="rgba(255,255,255,0.1)" />
            <p style={{ color: 'var(--text-secondary)', marginTop: '1rem' }}>
              Enter a repository path to visualize its commit history
            </p>
          </div>
        )}
        
        {commits.length > 0 && <GitGraph commits={commits} />}
      </main>
    </div>
  );
}

export default App;
