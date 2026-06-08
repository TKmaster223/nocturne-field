const express = require('express');
const cors = require('cors');
const { getGitLog } = require('./gitParser');

const app = express();
app.use(cors());
app.use(express.json());

app.post('/api/git/log', async (req, res) => {
  try {
    const { repoPath } = req.body;
    if (!repoPath) {
      return res.status(400).json({ error: 'repoPath is required' });
    }
    
    const commits = await getGitLog(repoPath);
    res.json({ commits });
  } catch (error) {
    console.error('Error fetching git log:', error);
    res.status(500).json({ error: 'Failed to fetch git log. Ensure the path is a valid git repository.' });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
