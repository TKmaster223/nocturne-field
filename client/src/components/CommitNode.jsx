import { memo } from 'react';
import { Handle, Position } from 'reactflow';

const CommitNode = ({ data }) => {
  const { hash, time, subject, author } = data;
  
  // Create initials for the avatar
  const initials = author ? author.substring(0, 2).toUpperCase() : '??';
  
  return (
    <div className="commit-node">
      <Handle type="target" position={Position.Top} className="handle-target" />
      <div className="commit-header">
        <span className="commit-hash">{hash.substring(0, 7)}</span>
        <span className="commit-time">{time}</span>
      </div>
      <div className="commit-message">{subject}</div>
      <div className="commit-author">
        <div className="author-avatar">{initials}</div>
        <span>{author}</span>
      </div>
      <Handle type="source" position={Position.Bottom} className="handle-source" />
    </div>
  );
};

export default memo(CommitNode);
