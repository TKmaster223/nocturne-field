const { exec } = require('child_process');

function getGitLog(repoPath) {
  return new Promise((resolve, reject) => {
    // Format: %H (hash)|%P (parents)|%an (author)|%ar (relative time)|%s (subject)
    const command = `git log --all --format="%H|%P|%an|%ar|%s"`;
    
    exec(command, { cwd: repoPath, maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
      if (error) {
        return reject(error);
      }
      
      const commits = [];
      const lines = stdout.trim().split('\n');
      
      for (const line of lines) {
        if (!line) continue;
        
        const [hash, parentsRaw, author, time, ...subjectParts] = line.split('|');
        const subject = subjectParts.join('|'); // In case the commit message contains '|'
        const parents = parentsRaw ? parentsRaw.split(' ') : [];
        
        commits.push({
          hash,
          parents,
          author,
          time,
          subject
        });
      }
      
      resolve(commits);
    });
  });
}

module.exports = { getGitLog };
