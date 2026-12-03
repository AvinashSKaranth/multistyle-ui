// GraphEditor: MS.graphEditor(el, opts) + [data-ms-graph-editor] + MS.graph engine
import {
  graphNodeTypes, createGraph, createGraphNode, connectGraphNodes,
  edgeStyles, orientFlowGraph, parseGraph, pruneGraphEdges, runGraph,
} from './graph/index.js';
import { getDefinition, getPorts } from './graph/node-types.js';
import { arrowPath, flowPortPoint, flowShape, nodeSize, portPoint, wirePath } from './graph/geometry.js';
import { flowDraft, flowObstacles, routeFlowWire } from './graph/flow-routing.js';

const doc = document;
const SVG_NS = 'http://www.w3.org/2000/svg';
const el = (tag, cls, text) => {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const svgEl = (tag, attrs = {}) => {
  const n = doc.createElementNS(SVG_NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
};

export function graphEditor(root, opts = {}) {
  if (root._msGraphEditor) return root._msGraphEditor;
  root.classList.add('ms-graph-editor');

  const cfgAttr = root.dataset.msConfig ? JSON.parse(root.dataset.msConfig) : {};
  let graph = opts.graph || cfgAttr.graph || createGraph(opts.title || 'Untitled graph');
  const nodeTypes = { ...graphNodeTypes, ...(opts.nodeTypes || {}) };
  const mode = opts.mode || cfgAttr.mode || 'all'; // blueprint | flowchart | all
  const diagram = mode === 'flowchart';
  const defaultEdgeStyle = opts.edgeStyle || cfgAttr.edgeStyle || (diagram ? 'orthogonal' : 'curve');

  let activePath = [];
  let selection = null; // { kind: 'node'|'edge', id }
  let pending = null;   // { nodeId, portId, side, x, y }
  let draftPoint = null;
  let view = { x: 0, y: 0, zoom: 1 };
  let query = '';
  let statusMsg = '';
  const past = [];
  const future = [];

  const toolbar = el('div', 'ms-ge-toolbar');
  const palette = el('aside', 'ms-ge-palette');
  const surface = el('div', 'ms-ge-surface');
  const viewport = el('div', 'ms-ge-viewport');
  const edgesSvg = svgEl('svg', { class: 'ms-ge-edges' });
  const nodesLayer = el('div');
  const statusEl = el('div', 'ms-ge-status');
  const inspector = el('aside', 'ms-ge-inspector');

  viewport.append(edgesSvg, nodesLayer);
  surface.append(viewport, statusEl);
  root.replaceChildren(toolbar, palette, surface, inspector);

  const getLevels = () => {
    const trail = [{ title: graph.title, graph }];
    for (const id of activePath) {
      const n = trail.at(-1).graph.nodes.find((x) => x.id === id);
      if (!n?.graph) break;
      trail.push({ title: n.title, graph: n.graph });
    }
    return trail;
  };
  const currentGraph = () => getLevels().at(-1).graph;

  const updateCurrentGraph = (next, pushHistory = true) => {
    if (pushHistory) { past.push(structuredClone(graph)); future.length = 0; }
    const setAt = (g, pathIdx) => {
      if (pathIdx >= activePath.length) return next;
      const targetId = activePath[pathIdx];
      return { ...g, nodes: g.nodes.map((n) => n.id === targetId ? { ...n, graph: setAt(n.graph, pathIdx + 1) } : n) };
    };
    graph = setAt(graph, 0);
    root.dispatchEvent(new CustomEvent('ms:graph-change', { detail: { graph }, bubbles: true }));
    render();
  };

  const toCanvas = (clientX, clientY) => {
    const r = surface.getBoundingClientRect();
    return { x: (clientX - r.left - view.x) / view.zoom, y: (clientY - r.top - view.y) / view.zoom };
  };

  const getPortXY = (node, ports, portId, side, direction) => {
    const list = side === 'input' ? ports.inputs : ports.outputs;
    const idx = list.findIndex((p) => p.id === portId);
    if (idx < 0) return { x: node.x, y: node.y };
    return diagram ? flowPortPoint(node, ports, idx, side, direction) : portPoint(node, idx, side);
  };

  function renderToolbar() {
    toolbar.replaceChildren();
    const left = el('div', 'ms-ge-toolbar-group');
    const crumbs = el('div', 'ms-ge-breadcrumbs');
    getLevels().forEach((lvl, i) => {
      if (i > 0) crumbs.append(el('span', '', '/'));
      const b = el('button', 'sm ghost', lvl.title);
      b.type = 'button';
      b.addEventListener('click', () => { activePath = activePath.slice(0, i); selection = null; render(); });
      crumbs.append(b);
    });
    left.append(crumbs);

    const right = el('div', 'ms-ge-toolbar-group');
    const undoBtn = el('button', 'sm outline', 'Undo');
    undoBtn.type = 'button';
    undoBtn.disabled = !past.length;
    undoBtn.addEventListener('click', () => {
      if (!past.length) return;
      future.push(structuredClone(graph));
      graph = past.pop();
      selection = null;
      render();
    });

    const redoBtn = el('button', 'sm outline', 'Redo');
    redoBtn.type = 'button';
    redoBtn.disabled = !future.length;
    redoBtn.addEventListener('click', () => {
      if (!future.length) return;
      past.push(structuredClone(graph));
      graph = future.pop();
      selection = null;
      render();
    });

    const zoomOut = el('button', 'sm outline', '−');
    zoomOut.type = 'button';
    zoomOut.addEventListener('click', () => { view.zoom = Math.max(0.35, +(view.zoom - 0.15).toFixed(2)); renderCanvas(); });

    const zoomReset = el('button', 'sm outline', `${Math.round(view.zoom * 100)}%`);
    zoomReset.type = 'button';
    zoomReset.addEventListener('click', () => { view = { x: 0, y: 0, zoom: 1 }; renderCanvas(); });

    const zoomIn = el('button', 'sm outline', '+');
    zoomIn.type = 'button';
    zoomIn.addEventListener('click', () => { view.zoom = Math.min(2, +(view.zoom + 0.15).toFixed(2)); renderCanvas(); });

    right.append(undoBtn, redoBtn, zoomOut, zoomReset, zoomIn);

    if (!diagram) {
      const runBtn = el('button', 'sm', 'Run');
      runBtn.type = 'button';
      runBtn.addEventListener('click', () => {
        try {
          const res = runGraph(currentGraph(), { nodeTypes });
          const summary = [...res.values.entries()].map(([id, vals]) => {
            const n = currentGraph().nodes.find((x) => x.id === id);
            return `${n?.title || id}: ${JSON.stringify(vals)}`;
          }).join(' | ');
          statusMsg = summary || 'Graph ran successfully';
        } catch (err) {
          statusMsg = 'Error: ' + err.message;
        }
        renderStatus();
      });
      right.append(runBtn);
    } else {
      const dirBtn = el('button', 'sm outline', (currentGraph().direction ?? 'horizontal') === 'horizontal' ? 'Vertical' : 'Horizontal');
      dirBtn.type = 'button';
      dirBtn.addEventListener('click', () => {
        const nextDir = (currentGraph().direction ?? 'horizontal') === 'horizontal' ? 'vertical' : 'horizontal';
        updateCurrentGraph(orientFlowGraph(currentGraph(), nextDir));
      });
      right.append(dirBtn);
    }

    toolbar.append(left, right);
  }

  function renderPalette() {
    palette.replaceChildren();
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Filter nodes...';
    search.value = query;
    search.addEventListener('input', () => { query = search.value; renderPalette(); });
    palette.append(search);

    const groups = new Map();
    Object.entries(nodeTypes).forEach(([type, def]) => {
      const cat = def.category ?? 'Custom';
      const visible = mode === 'all' || cat === 'Graphs' || (mode === 'flowchart' ? cat === 'Flowchart' : cat !== 'Flowchart');
      if (!visible || !`${def.title} ${cat}`.toLowerCase().includes(query.trim().toLowerCase())) return;
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push([type, def]);
    });

    groups.forEach((entries, cat) => {
      palette.append(el('div', 'ms-ge-cat', cat));
      entries.forEach(([type, def]) => {
        const b = el('button', 'sm outline ms-ge-palette-btn', `+ ${def.title}`);
        b.type = 'button';
        b.addEventListener('click', () => {
          const r = surface.getBoundingClientRect();
          const cx = (r.width / 2 - view.x) / view.zoom - 80 + (Math.random() * 40 - 20);
          const cy = (r.height / 2 - view.y) / view.zoom - 40 + (Math.random() * 40 - 20);
          const node = createGraphNode(type, { x: Math.round(cx), y: Math.round(cy) }, nodeTypes);
          const g = currentGraph();
          updateCurrentGraph({ ...g, nodes: [...g.nodes, node] });
          selection = { kind: 'node', id: node.id };
          render();
        });
        palette.append(b);
      });
    });
  }

  function renderStatus() {
    const g = currentGraph();
    statusEl.textContent = statusMsg || `${g.nodes.length} nodes · ${g.edges.length} edges`;
  }

  function renderCanvas() {
    viewport.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
    edgesSvg.replaceChildren();
    nodesLayer.replaceChildren();

    const g = currentGraph();
    const direction = diagram ? g.direction ?? 'horizontal' : 'horizontal';
    const items = g.nodes.map((node) => ({ node, ports: getPorts(node, nodeTypes) }));
    const byId = new Map(items.map((it) => [it.node.id, it]));
    const obstacles = (defaultEdgeStyle === 'orthogonal' || g.edges.some((e) => e.style === 'orthogonal'))
      ? flowObstacles(items, direction, diagram) : [];
    const obsById = new Map(obstacles.map((r) => [r.id, r]));

    g.edges.forEach((edge) => {
      const src = byId.get(edge.source), tgt = byId.get(edge.target);
      if (!src || !tgt) return;
      const from = getPortXY(src.node, src.ports, edge.sourcePort, 'output', direction);
      const to = getPortXY(tgt.node, tgt.ports, edge.targetPort, 'input', direction);
      const style = edge.style || defaultEdgeStyle;
      let d = '';
      if (style === 'straight') d = `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
      else if (style === 'orthogonal') {
        const sObs = obsById.get(edge.source), tObs = obsById.get(edge.target);
        d = sObs && tObs ? routeFlowWire(from, to, sObs, tObs, obstacles, direction).path : flowDraft(from, to, direction);
      } else {
        d = wirePath(from, to, direction);
      }
      const grp = svgEl('g', { class: `ms-ge-edge${selection?.kind === 'edge' && selection.id === edge.id ? ' selected' : ''}` });
      const hit = svgEl('path', { class: 'ms-ge-edge-hit', d });
      hit.addEventListener('click', (e) => { e.stopPropagation(); selection = { kind: 'edge', id: edge.id }; render(); });
      const path = svgEl('path', { class: 'ms-ge-edge-path', d });
      grp.append(hit, path);
      const arrow = arrowPath(to, direction, style === 'straight' ? from : undefined);
      if (arrow) grp.append(svgEl('path', { class: 'ms-ge-edge-arrow', d: arrow }));
      edgesSvg.append(grp);
    });

    if (pending && draftPoint) {
      const d = defaultEdgeStyle === 'orthogonal'
        ? flowDraft(pending, draftPoint, direction)
        : wirePath(pending, draftPoint, direction);
      edgesSvg.append(svgEl('path', { class: 'ms-ge-draft', d }));
    }

    items.forEach(({ node, ports }) => {
      const isSelected = selection?.kind === 'node' && selection.id === node.id;
      const { width, height } = nodeSize(node, ports, diagram);

      const startDrag = (e) => {
        if (e.target.closest('.ms-ge-port-dot, .ms-ge-flow-port')) return;
        e.stopPropagation();
        selection = { kind: 'node', id: node.id };
        const start = toCanvas(e.clientX, e.clientY);
        const origX = node.x, origY = node.y;
        const onMove = (ev) => {
          const cur = toCanvas(ev.clientX, ev.clientY);
          node.x = Math.round(origX + cur.x - start.x);
          node.y = Math.round(origY + cur.y - start.y);
          nodeEl.style.left = node.x + 'px';
          nodeEl.style.top = node.y + 'px';
          renderEdgesOnly();
        };
        const onUp = () => {
          doc.removeEventListener('pointermove', onMove);
          doc.removeEventListener('pointerup', onUp);
          updateCurrentGraph({ ...g }, true);
        };
        doc.addEventListener('pointermove', onMove);
        doc.addEventListener('pointerup', onUp);
        renderInspector();
        renderToolbar();
      };

      const wirePort = (dot, portId, side) => {
        dot.addEventListener('click', (e) => {
          e.stopPropagation();
          const pt = getPortXY(node, ports, portId, side, direction);
          if (!pending) {
            pending = { nodeId: node.id, portId, side, ...pt };
            draftPoint = pt;
            renderCanvas();
            return;
          }
          if (pending.nodeId === node.id && pending.portId === portId && pending.side === side) {
            pending = null; draftPoint = null; renderCanvas(); return;
          }
          const conn = pending.side === 'output'
            ? { source: pending.nodeId, sourcePort: pending.portId, target: node.id, targetPort: portId, style: defaultEdgeStyle }
            : { source: node.id, sourcePort: portId, target: pending.nodeId, targetPort: pending.portId, style: defaultEdgeStyle };
          pending = null; draftPoint = null;
          try {
            updateCurrentGraph(connectGraphNodes(g, conn, nodeTypes));
            statusMsg = '';
          } catch (err) {
            statusMsg = err.message;
            renderCanvas();
            renderStatus();
          }
        });
      };

      let nodeEl;
      if (diagram) {
        nodeEl = el('div', `ms-ge-flow-node${isSelected ? ' selected' : ''}`);
        nodeEl.style.cssText = `left:${node.x}px;top:${node.y}px;width:${width}px;height:${height}px`;
        const shape = flowShape(node.type);
        const svg = svgEl('svg', { class: 'ms-ge-flow-svg', viewBox: `0 0 ${width} ${height}` });
        let shapeEl;
        if (shape === 'decision') {
          shapeEl = svgEl('polygon', { class: 'ms-ge-flow-shape', points: `${width / 2},2 ${width - 2},${height / 2} ${width / 2},${height - 2} 2,${height / 2}` });
        } else if (shape === 'terminator') {
          shapeEl = svgEl('rect', { class: 'ms-ge-flow-shape', x: 2, y: 2, width: width - 4, height: height - 4, rx: (height - 4) / 2 });
        } else if (shape === 'io') {
          shapeEl = svgEl('polygon', { class: 'ms-ge-flow-shape', points: `18,2 ${width - 2},2 ${width - 18},${height - 2} 2,${height - 2}` });
        } else {
          shapeEl = svgEl('rect', { class: 'ms-ge-flow-shape', x: 2, y: 2, width: width - 4, height: height - 4, rx: 8 });
        }
        svg.append(shapeEl);
        nodeEl.append(svg, el('span', 'ms-ge-flow-label', node.title));
        ports.inputs.forEach((p, idx) => {
          const pt = flowPortPoint(node, ports, idx, 'input', direction);
          const dot = el('span', `ms-ge-flow-port${pending?.nodeId === node.id && pending.portId === p.id ? ' pending' : ''}`);
          dot.title = p.label;
          dot.style.left = (pt.x - node.x) + 'px';
          dot.style.top = (pt.y - node.y) + 'px';
          wirePort(dot, p.id, 'input');
          nodeEl.append(dot);
        });
        ports.outputs.forEach((p, idx) => {
          const pt = flowPortPoint(node, ports, idx, 'output', direction);
          const dot = el('span', `ms-ge-flow-port${pending?.nodeId === node.id && pending.portId === p.id ? ' pending' : ''}`);
          dot.title = p.label;
          dot.style.left = (pt.x - node.x) + 'px';
          dot.style.top = (pt.y - node.y) + 'px';
          wirePort(dot, p.id, 'output');
          nodeEl.append(dot);
        });
      } else {
        nodeEl = el('div', `ms-ge-node${isSelected ? ' selected' : ''}`);
        nodeEl.style.cssText = `left:${node.x}px;top:${node.y}px;width:${width}px`;
        const head = el('div', 'ms-ge-node-head');
        head.append(el('span', '', node.title));
        if (node.type === 'subgraph') {
          const openBtn = el('button', 'sm ghost', 'Open');
          openBtn.type = 'button';
          openBtn.addEventListener('click', (e) => { e.stopPropagation(); activePath.push(node.id); selection = null; render(); });
          head.append(openBtn);
        }
        const body = el('div', 'ms-ge-node-ports');
        const inCol = el('div', 'ms-ge-port-col');
        ports.inputs.forEach((p) => {
          const row = el('div', 'ms-ge-port in');
          const dot = el('span', `ms-ge-port-dot${pending?.nodeId === node.id && pending.portId === p.id ? ' pending' : ''}`);
          wirePort(dot, p.id, 'input');
          row.append(dot, el('span', '', p.label));
          inCol.append(row);
        });
        const outCol = el('div', 'ms-ge-port-col');
        ports.outputs.forEach((p) => {
          const row = el('div', 'ms-ge-port out');
          const dot = el('span', `ms-ge-port-dot${pending?.nodeId === node.id && pending.portId === p.id ? ' pending' : ''}`);
          wirePort(dot, p.id, 'output');
          row.append(el('span', '', p.label), dot);
          outCol.append(row);
        });
        body.append(inCol, outCol);
        nodeEl.append(head, body);
      }

      nodeEl.addEventListener('pointerdown', startDrag);
      nodesLayer.append(nodeEl);
    });

    function renderEdgesOnly() {
      // Lightweight re-render of edges during drag
      const gNow = currentGraph();
      edgesSvg.replaceChildren();
      gNow.edges.forEach((edge) => {
        const src = byId.get(edge.source), tgt = byId.get(edge.target);
        if (!src || !tgt) return;
        const from = getPortXY(src.node, src.ports, edge.sourcePort, 'output', direction);
        const to = getPortXY(tgt.node, tgt.ports, edge.targetPort, 'input', direction);
        const style = edge.style || defaultEdgeStyle;
        const d = style === 'straight' ? `M ${from.x} ${from.y} L ${to.x} ${to.y}`
          : style === 'orthogonal' ? flowDraft(from, to, direction) : wirePath(from, to, direction);
        edgesSvg.append(svgEl('path', { class: 'ms-ge-edge-path', d }));
      });
    }
    renderStatus();
  }

  function renderInspector() {
    inspector.replaceChildren();
    const g = currentGraph();
    if (selection?.kind === 'node') {
      const node = g.nodes.find((n) => n.id === selection.id);
      if (node) {
        inspector.append(el('strong', '', 'Node'));
        const tLbl = el('label', '', 'Title');
        const tInp = el('input');
        tInp.type = 'text';
        tInp.value = node.title;
        tInp.addEventListener('change', () => {
          updateCurrentGraph({ ...g, nodes: g.nodes.map((n) => n.id === node.id ? { ...n, title: tInp.value } : n) });
        });
        tLbl.append(tInp);
        inspector.append(tLbl);

        const def = getDefinition(node.type, nodeTypes);
        (def?.fields || []).forEach((f) => {
          const lbl = el('label', '', f.label);
          const inp = el('input');
          if (f.type === 'boolean') {
            inp.type = 'checkbox';
            inp.checked = Boolean(node.data[f.key]);
            inp.addEventListener('change', () => {
              updateCurrentGraph({ ...g, nodes: g.nodes.map((n) => n.id === node.id ? { ...n, data: { ...n.data, [f.key]: inp.checked } } : n) });
            });
          } else {
            inp.type = f.type === 'number' ? 'number' : 'text';
            inp.value = node.data[f.key] ?? '';
            inp.addEventListener('change', () => {
              const v = f.type === 'number' ? Number(inp.value) : inp.value;
              updateCurrentGraph({ ...g, nodes: g.nodes.map((n) => n.id === node.id ? { ...n, data: { ...n.data, [f.key]: v } } : n) });
            });
          }
          lbl.append(inp);
          inspector.append(lbl);
        });

        const delBtn = el('button', 'sm error', 'Delete node');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          const next = pruneGraphEdges({ ...g, nodes: g.nodes.filter((n) => n.id !== node.id) }, nodeTypes);
          selection = null;
          updateCurrentGraph(next);
        });
        inspector.append(delBtn);
        return;
      }
    }
    if (selection?.kind === 'edge') {
      const edge = g.edges.find((e) => e.id === selection.id);
      if (edge) {
        inspector.append(el('strong', '', 'Connection'));
        const sLbl = el('label', '', 'Style');
        const sel = el('select');
        Object.entries(edgeStyles).forEach(([k, v]) => sel.add(new Option(v, k, false, (edge.style || defaultEdgeStyle) === k)));
        sel.addEventListener('change', () => {
          updateCurrentGraph({ ...g, edges: g.edges.map((e) => e.id === edge.id ? { ...e, style: sel.value } : e) });
        });
        sLbl.append(sel);
        const delBtn = el('button', 'sm error', 'Delete connection');
        delBtn.type = 'button';
        delBtn.addEventListener('click', () => {
          selection = null;
          updateCurrentGraph({ ...g, edges: g.edges.filter((e) => e.id !== edge.id) });
        });
        inspector.append(sLbl, delBtn);
        return;
      }
    }
    inspector.append(el('strong', '', 'Graph'));
    const gTitle = el('label', '', 'Title');
    const gInp = el('input');
    gInp.type = 'text';
    gInp.value = g.title;
    gInp.addEventListener('change', () => updateCurrentGraph({ ...g, title: gInp.value }));
    gTitle.append(gInp);
    inspector.append(gTitle, el('small', '', 'Click a node or wire to edit. Click output dot then input dot to connect.'));
  }

  surface.addEventListener('pointerdown', (e) => {
    if (e.target !== surface && e.target !== viewport && e.target !== edgesSvg) return;
    if (pending) { pending = null; draftPoint = null; renderCanvas(); return; }
    selection = null;
    surface.classList.add('panning');
    const sx = e.clientX - view.x, sy = e.clientY - view.y;
    const onMove = (ev) => { view.x = ev.clientX - sx; view.y = ev.clientY - sy; viewport.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`; };
    const onUp = () => { surface.classList.remove('panning'); doc.removeEventListener('pointermove', onMove); doc.removeEventListener('pointerup', onUp); };
    doc.addEventListener('pointermove', onMove);
    doc.addEventListener('pointerup', onUp);
    renderInspector();
    renderCanvas();
  });

  surface.addEventListener('pointermove', (e) => {
    if (!pending) return;
    draftPoint = toCanvas(e.clientX, e.clientY);
    renderCanvas();
  });

  surface.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    view.zoom = Math.max(0.35, Math.min(2, +(view.zoom * factor).toFixed(2)));
    renderToolbar();
    renderCanvas();
  }, { passive: false });

  function render() {
    renderToolbar();
    renderPalette();
    renderCanvas();
    renderInspector();
  }

  render();

  return (root._msGraphEditor = {
    getGraph: () => graph,
    setGraph: (next) => { graph = next; activePath = []; selection = null; render(); },
    run: () => runGraph(currentGraph(), { nodeTypes }),
    render,
  });
}

export function init(MS) {
  MS.graph = { graphNodeTypes, createGraph, createGraphNode, connectGraphNodes, edgeStyles, orientFlowGraph, parseGraph, pruneGraphEdges, runGraph };
  MS.graphEditor = (s, opts) => {
    const e = typeof s === 'string' ? doc.querySelector(s) : s;
    return e && graphEditor(e, opts);
  };
  const scan = (n) => {
    if (n.nodeType !== 1) return;
    n.matches('[data-ms-graph-editor]') && graphEditor(n);
    n.querySelectorAll('[data-ms-graph-editor]').forEach((el) => graphEditor(el));
  };
  scan(doc.body);
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(scan))).observe(doc.body, { childList: true, subtree: true });
}
