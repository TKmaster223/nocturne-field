import React, { useEffect } from 'react';
import ReactFlow, {
  Background,
  Controls,
  useNodesState,
  useEdgesState,
  MarkerType
} from 'reactflow';
import 'reactflow/dist/style.css';
import dagre from 'dagre';
import CommitNode from './CommitNode';

const nodeTypes = {
  commit: CommitNode,
};

const getLayoutedElements = (nodes, edges, direction = 'TB') => {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  
  const isHorizontal = direction === 'LR';
  dagreGraph.setGraph({ rankdir: direction, nodesep: 100, ranksep: 100 });

  nodes.forEach((node) => {
    dagreGraph.setNode(node.id, { width: 250, height: 120 });
  });

  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);
  });

  dagre.layout(dagreGraph);

  nodes.forEach((node) => {
    const nodeWithPosition = dagreGraph.node(node.id);
    node.targetPosition = isHorizontal ? 'left' : 'top';
    node.sourcePosition = isHorizontal ? 'right' : 'bottom';
    
    // Shift dagre coordinates so node's anchor is center
    node.position = {
      x: nodeWithPosition.x - 125,
      y: nodeWithPosition.y - 60,
    };
    return node;
  });

  return { nodes, edges };
};

export default function GitGraph({ commits }) {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  useEffect(() => {
    if (!commits || commits.length === 0) {
      setNodes([]);
      setEdges([]);
      return;
    }

    const initialNodes = commits.map((commit) => ({
      id: commit.hash,
      type: 'commit',
      data: commit,
      position: { x: 0, y: 0 },
    }));

    const initialEdges = [];
    commits.forEach((commit) => {
      commit.parents.forEach((parentId) => {
        if (!parentId) return;
        initialEdges.push({
          id: `e${parentId}-${commit.hash}`,
          source: parentId, // The parent is the source
          target: commit.hash, // The commit is the target
          type: 'smoothstep',
          animated: true,
          style: { stroke: '#3b82f6', strokeWidth: 2 },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: '#3b82f6',
          },
        });
      });
    });

    const { nodes: layoutedNodes, edges: layoutedEdges } = getLayoutedElements(
      initialNodes,
      initialEdges,
      'TB' // top to bottom
    );

    setNodes([...layoutedNodes]);
    setEdges([...layoutedEdges]);
  }, [commits, setNodes, setEdges]);

  return (
    <div className="graph-container">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        fitView
        minZoom={0.1}
      >
        <Background color="#1e293b" gap={16} />
        <Controls />
      </ReactFlow>
    </div>
  );
}
