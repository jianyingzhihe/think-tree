const state = {
  document: null,
  currentPageId: null,
  selectedNodeId: null,
  sourcePath: "",
  collapsedNodeIds: new Set(),
};

const AUTOSAVE_DELAY_MS = 700;
const DEFAULT_NODE_COLOR = "";
const DEFAULT_COLOR_INPUT = "#b85c38";
const NODE_COLOR_PRESETS = [
  { value: "", label: "默认" },
  { value: "#4caf50", label: "已完成" },
  { value: "#ff9800", label: "进行中" },
  { value: "#f44336", label: "阻塞" },
  { value: "#2196f3", label: "待开始" },
  { value: "#9c27b0", label: "想法" },
];
const TREE_LAYOUT = {
  leftPadding: 36,
  topPadding: 64,
  bottomPadding: 40,
  nodeWidth: 280,
  columnGap: 164,
  siblingGap: 26,
  rootGap: 34,
  minNodeHeight: 112,
  previewCharsPerLine: 24,
  previewLineHeight: 18,
};

const autosaveState = {
  timerId: null,
  inFlight: false,
  pending: false,
};

const viewportState = {
  offsetX: 24,
  offsetY: 24,
  contentWidth: 0,
  contentHeight: 0,
  pageId: null,
};

const dragState = {
  active: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  startOffsetX: 0,
  startOffsetY: 0,
};

const pageList = document.getElementById("pageList");
const treeCanvas = document.getElementById("treeCanvas");
const canvasTitle = document.getElementById("canvasTitle");
const selectedPath = document.getElementById("selectedPath");
const statusMessage = document.getElementById("statusMessage");
const nodeTitleInput = document.getElementById("nodeTitleInput");
const nodeContentInput = document.getElementById("nodeContentInput");
const nodeColorPresetSelect = document.getElementById("nodeColorPresetSelect");
const nodeColorInput = document.getElementById("nodeColorInput");
const moveTargetSelect = document.getElementById("moveTargetSelect");
const moveNodeButton = document.getElementById("moveNodeButton");
const moveHint = document.getElementById("moveHint");
const filePathInput = document.getElementById("filePathInput");
const markdownDrawer = document.getElementById("markdownDrawer");
const markdownEditor = document.getElementById("markdownEditor");
const nodeContentPreview = document.getElementById("nodeContentPreview");

document.getElementById("loadFileButton").addEventListener("click", loadDocumentFromPath);
document.getElementById("saveFileButton").addEventListener("click", saveDocumentToPath);
document.getElementById("showMarkdownButton").addEventListener("click", openMarkdownDrawer);
document.getElementById("closeMarkdownButton").addEventListener("click", () => markdownDrawer.classList.add("hidden"));
document.getElementById("refreshMarkdownButton").addEventListener("click", refreshMarkdownEditor);
document.getElementById("applyMarkdownButton").addEventListener("click", applyMarkdownToTree);
document.getElementById("addPageButton").addEventListener("click", addPage);
document.getElementById("addRootChildButton").addEventListener("click", addRootChild);
document.getElementById("addChildButton").addEventListener("click", addChildToSelectedNode);
document.getElementById("deleteNodeButton").addEventListener("click", deleteSelectedNode);
moveNodeButton.addEventListener("click", moveSelectedNode);
document.getElementById("suggestChildrenButton").addEventListener("click", suggestChildren);
document.getElementById("collapseAllButton").addEventListener("click", collapseAll);
document.getElementById("expandAllButton").addEventListener("click", expandAll);
nodeTitleInput.addEventListener("input", updateSelectedNode);
nodeContentInput.addEventListener("input", updateSelectedNode);
nodeColorPresetSelect?.addEventListener("change", updateSelectedNodeColorFromPreset);
nodeColorInput?.addEventListener("input", previewSelectedNodeColorFromInput);
nodeColorInput?.addEventListener("change", commitSelectedNodeColorFromInput);
treeCanvas.addEventListener("pointerdown", beginCanvasDrag);
treeCanvas.addEventListener("pointermove", handleCanvasDrag);
treeCanvas.addEventListener("pointerup", endCanvasDrag);
treeCanvas.addEventListener("pointercancel", endCanvasDrag);
window.addEventListener("resize", handleViewportResize);
window.addEventListener("beforeunload", flushPendingAutosaveOnExit);

bootstrap();

async function bootstrap() {
  const params = new URLSearchParams(window.location.search);
  const path = params.get("path");
  if (path) {
    filePathInput.value = path;
    await loadDocumentFromPath();
    return;
  }
  const defaultPath = await loadDefaultProgressDocument();
  if (defaultPath) {
    return;
  }
  await loadSampleDocument();
}

async function loadDefaultProgressDocument() {
  try {
    const payload = await requestJson("/api/default-path");
    filePathInput.value = payload.path;
    if (!payload.exists) {
      setStatus(`默认文件不存在，已回退到示例数据：${payload.path}`);
      return false;
    }
    await loadDocumentFromPath();
    return true;
  } catch (error) {
    setStatus(formatError(error));
    return Boolean(filePathInput.value.trim());
  }
}

async function loadSampleDocument() {
  try {
    resetAutosaveState();
    const payload = await requestJson("/api/sample");
    state.document = payload.document;
    state.currentPageId = payload.document.pages[0]?.id || null;
    state.selectedNodeId = state.currentPageId;
    refreshMarkdownEditor(payload.markdown);
    render();
    setStatus("已加载示例结构，可以直接开始编辑。");
  } catch (error) {
    setStatus(formatError(error));
  }
}

async function loadDocumentFromPath() {
  const path = filePathInput.value.trim();
  if (!path) {
    setStatus("先输入要读取的 Markdown 路径。");
    return;
  }
  try {
    resetAutosaveState();
    const payload = await requestJson(`/api/document?path=${encodeURIComponent(path)}`);
    state.document = payload.document;
    state.sourcePath = payload.path;
    filePathInput.value = payload.path;
    state.currentPageId = payload.document.pages[0]?.id || null;
    state.selectedNodeId = state.currentPageId;
    state.collapsedNodeIds.clear();
    refreshMarkdownEditor(payload.markdown);
    render();
    setStatus(`已读取 ${payload.path}`);
  } catch (error) {
    setStatus(formatError(error));
  }
}

async function saveDocumentToPath() {
  const path = filePathInput.value.trim();
  if (!path) {
    setStatus("先输入保存路径。");
    return;
  }
  try {
    const payload = await requestJson("/api/save", {
      method: "POST",
      body: JSON.stringify({ path, document: state.document }),
    });
    state.sourcePath = payload.path;
    filePathInput.value = payload.path;
    refreshMarkdownEditor(payload.markdown);
    setStatus(`已保存到 ${payload.path}`);
  } catch (error) {
    setStatus(formatError(error));
  }
}

function addPage() {
  const page = createNode("新页面", "把这一页当成一个大的项目目录。");
  state.document.pages.push(page);
  state.currentPageId = page.id;
  state.selectedNodeId = page.id;
  render();
  queueAutosave({ immediate: true });
  setStatus("已新增 page。");
}

function addRootChild() {
  const page = getCurrentPage();
  if (!page) {
    setStatus("当前没有 page。");
    return;
  }
  const child = createNode("新一级节点", "继续在这里补充细节。");
  page.children.push(child);
  state.selectedNodeId = child.id;
  render();
  queueAutosave({ immediate: true });
  setStatus("已新增一级节点。");
}

function addChildToSelectedNode() {
  const node = getSelectedNode();
  if (!node) {
    setStatus("先选择一个节点。");
    return;
  }
  const child = createNode("新子节点", "后续在这里补充内容。");
  node.children.push(child);
  state.collapsedNodeIds.delete(node.id);
  state.selectedNodeId = child.id;
  render();
  queueAutosave({ immediate: true });
  setStatus("已新增子节点。");
}

async function suggestChildren() {
  const node = getSelectedNode();
  if (!node) {
    setStatus("先选择一个节点，再生成建议子节点。");
    return;
  }
  try {
    const payload = await requestJson("/api/suggest", {
      method: "POST",
      body: JSON.stringify({
        title: node.title,
        content: node.content,
        existing_titles: node.children.map((child) => child.title),
        max_items: 5,
      }),
    });
    if (!payload.items.length) {
      setStatus("这个节点目前没有足够的信息生成建议子节点。");
      return;
    }
    node.children.push(...payload.items);
    state.collapsedNodeIds.delete(node.id);
    state.selectedNodeId = payload.items[0].id;
    render();
    queueAutosave({ immediate: true });
    setStatus(`已生成 ${payload.items.length} 个建议子节点。`);
  } catch (error) {
    setStatus(formatError(error));
  }
}

function deleteSelectedNode() {
  if (!state.selectedNodeId) {
    setStatus("先选择一个节点。");
    return;
  }
  const removed = removeNodeById(state.selectedNodeId);
  if (!removed) {
    setStatus("当前节点不能删除。");
    return;
  }
  state.selectedNodeId = state.currentPageId;
  render();
  queueAutosave({ immediate: true });
  setStatus("已删除节点。");
}

function collapseAll() {
  for (const page of state.document.pages) {
    walkNodes(page, (node) => {
      if (node.children.length) {
        state.collapsedNodeIds.add(node.id);
      }
    });
  }
  render();
}

function expandAll() {
  state.collapsedNodeIds.clear();
  render();
}

function updateSelectedNode() {
  const node = getSelectedNode();
  if (!node) {
    return;
  }
  node.title = nodeTitleInput.value.trim() || "未命名节点";
  node.content = nodeContentInput.value;
  selectedPath.textContent = buildNodePath(node.id).join(" / ");
  renderNodeContentPreview(node);
  render(false);
  renderMoveTargets(node);
  queueAutosave();
}

function render(updateDetails = true) {
  renderPageList();
  renderTree();
  if (updateDetails) {
    renderDetail();
    renderMoveTargets(getSelectedNode());
  }
}

function renderPageList() {
  pageList.innerHTML = "";
  for (const page of state.document.pages) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "page-item";
    if (page.id === state.currentPageId) {
      button.classList.add("active");
    }
    button.innerHTML = `<strong>${escapeHtml(page.title)}</strong><span>${page.children.length} 个一级节点</span>`;
    button.addEventListener("click", () => {
      state.currentPageId = page.id;
      state.selectedNodeId = page.id;
      render();
    });
    pageList.appendChild(button);
  }
}

function renderTree() {
  treeCanvas.innerHTML = "";
  const page = getCurrentPage();
  if (!page) {
    canvasTitle.textContent = "任务树";
    treeCanvas.innerHTML = `<div class="empty-state">还没有 page，先新增一个。</div>`;
    return;
  }
  canvasTitle.textContent = `${page.title} · 任务树`;
  if (!page.children.length) {
    treeCanvas.innerHTML = `<div class="empty-state">这一页还没有子节点，点击“新增一级节点”开始拆分。</div>`;
    return;
  }

  const treeScene = document.createElement("div");
  treeScene.className = "tree-scene";

  const columnsShell = document.createElement("div");
  columnsShell.className = "tree-columns";

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("tree-connections");

  const levels = collectLevels(page.children);
  for (const [depthKey, nodes] of levels.entries()) {
    const column = document.createElement("section");
    column.className = "tree-column";

    const header = document.createElement("div");
    header.className = "tree-column-header";
    header.textContent = depthKey === 0 ? "一级任务" : `第 ${depthKey + 1} 级`;
    column.appendChild(header);

    const stack = document.createElement("div");
    stack.className = "tree-column-stack";

    for (const node of nodes) {
      stack.appendChild(renderNodeCard(node));
    }

    column.appendChild(stack);
    columnsShell.appendChild(column);
  }

  treeScene.appendChild(svg);
  treeScene.appendChild(columnsShell);
  treeCanvas.appendChild(treeScene);

  requestAnimationFrame(() => drawConnections());
}

function beginCanvasDrag(event) {
  if (event.button !== 0) {
    return;
  }
  if (event.target.closest("button, input, textarea, label")) {
    return;
  }
  if (!canPanCanvas()) {
    return;
  }

  dragState.active = true;
  dragState.pointerId = event.pointerId;
  dragState.startX = event.clientX;
  dragState.startY = event.clientY;
  dragState.startOffsetX = viewportState.offsetX;
  dragState.startOffsetY = viewportState.offsetY;

  treeCanvas.classList.add("is-panning");
  if (typeof treeCanvas.setPointerCapture === "function") {
    treeCanvas.setPointerCapture(event.pointerId);
  }
  event.preventDefault();
}

function handleCanvasDrag(event) {
  if (!dragState.active || dragState.pointerId !== event.pointerId) {
    return;
  }

  const deltaX = event.clientX - dragState.startX;
  const deltaY = event.clientY - dragState.startY;
  viewportState.offsetX = dragState.startOffsetX + deltaX;
  viewportState.offsetY = dragState.startOffsetY + deltaY;
  clampCanvasOffset();
  applyCanvasTransform();
}

function endCanvasDrag(event) {
  if (!dragState.active || dragState.pointerId !== event.pointerId) {
    return;
  }

  if (typeof treeCanvas.releasePointerCapture === "function" && treeCanvas.hasPointerCapture(event.pointerId)) {
    treeCanvas.releasePointerCapture(event.pointerId);
  }
  dragState.active = false;
  dragState.pointerId = null;
  treeCanvas.classList.remove("is-panning");
}

function renderNodeCard(node) {
  const item = document.createElement("article");
  item.className = "tree-item";

  const card = document.createElement("div");
  card.className = "node-card";
  card.dataset.nodeId = node.id;
  applyNodeColorTheme(card, node.color);

  if (node.id === state.selectedNodeId) {
    card.classList.add("selected");
  }

  const head = document.createElement("div");
  head.className = "node-head";

  const nodeButton = document.createElement("button");
  nodeButton.type = "button";
  nodeButton.className = "node-button";
  nodeButton.innerHTML = `
    <span class="node-title">${escapeHtml(node.title)}</span>
    <span class="node-meta">${node.children.length} 个子节点</span>
  `;
  nodeButton.addEventListener("click", () => {
    state.selectedNodeId = node.id;
    render();
  });

  head.appendChild(nodeButton);

  if (node.children.length) {
    const toggleButton = document.createElement("button");
    toggleButton.type = "button";
    toggleButton.className = "toggle-button";
    toggleButton.textContent = state.collapsedNodeIds.has(node.id) ? "+" : "−";
    toggleButton.title = state.collapsedNodeIds.has(node.id) ? "展开子节点" : "折叠子节点";
    toggleButton.addEventListener("click", () => {
      if (state.collapsedNodeIds.has(node.id)) {
        state.collapsedNodeIds.delete(node.id);
      } else {
        state.collapsedNodeIds.add(node.id);
      }
      render();
    });
    head.appendChild(toggleButton);
  }

  card.appendChild(head);

  if (node.content) {
    const preview = document.createElement("p");
    preview.className = "node-preview";
    preview.textContent = buildPreview(node.content);
    card.appendChild(preview);
  }

  const footer = document.createElement("div");
  footer.className = "node-footer";
  footer.innerHTML = `<span>${buildNodePath(node.id).length - 1} 层深度</span>`;
  card.appendChild(footer);

  item.appendChild(card);
  return item;
}

function collectLevels(roots) {
  const levels = new Map();
  const queue = roots.map((node) => ({ node, depth: 0 }));

  while (queue.length) {
    const current = queue.shift();
    if (!levels.has(current.depth)) {
      levels.set(current.depth, []);
    }
    levels.get(current.depth).push(current.node);

    if (state.collapsedNodeIds.has(current.node.id)) {
      continue;
    }

    for (const child of current.node.children) {
      queue.push({ node: child, depth: current.depth + 1 });
    }
  }

  return levels;
}

function renderTree() {
  treeCanvas.innerHTML = "";
  const page = getCurrentPage();
  if (!page) {
    canvasTitle.textContent = "任务树";
    treeCanvas.innerHTML = `<div class="empty-state">还没有 page，先新增一个。</div>`;
    return;
  }
  canvasTitle.textContent = `${page.title} · 任务树`;
  if (!page.children.length) {
    treeCanvas.innerHTML = `<div class="empty-state">这一页还没有子节点，点击“新增一级节点”开始拆分。</div>`;
    return;
  }

  const treeScene = document.createElement("div");
  treeScene.className = "tree-scene";

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("tree-connections");

  const layout = buildTreeLayout(page.children);
  const resetView = viewportState.pageId !== page.id;
  viewportState.pageId = page.id;
  syncViewportToLayout(layout, { resetView });
  treeScene.style.width = `${layout.width}px`;
  treeScene.style.height = `${layout.height}px`;

  treeScene.appendChild(svg);

  for (let depth = 0; depth <= layout.maxDepth; depth += 1) {
    const header = document.createElement("div");
    header.className = "tree-depth-label";
    header.textContent = depth === 0 ? "一级任务" : `第 ${depth + 1} 级`;
    header.style.left = `${TREE_LAYOUT.leftPadding + depth * (TREE_LAYOUT.nodeWidth + TREE_LAYOUT.columnGap)}px`;
    treeScene.appendChild(header);
  }

  for (const positionedNode of layout.nodes) {
    const item = renderNodeCard(positionedNode.node);
    item.style.left = `${positionedNode.x}px`;
    item.style.top = `${positionedNode.y}px`;
    item.style.width = `${TREE_LAYOUT.nodeWidth}px`;
    treeScene.appendChild(item);
  }

  treeCanvas.appendChild(treeScene);
  applyCanvasTransform();
  requestAnimationFrame(() => drawConnections());
}

function buildTreeLayout(roots) {
  const measuredRoots = roots.map((node) => measureSubtree(node, 0));
  const nodes = [];
  let cursorY = TREE_LAYOUT.topPadding;
  let maxDepth = 0;

  for (const measuredRoot of measuredRoots) {
    placeSubtree(measuredRoot, 0, cursorY, nodes);
    cursorY += measuredRoot.subtreeHeight + TREE_LAYOUT.rootGap;
    maxDepth = Math.max(maxDepth, measuredRoot.maxDepth);
  }

  const width =
    TREE_LAYOUT.leftPadding * 2 +
    (maxDepth + 1) * TREE_LAYOUT.nodeWidth +
    maxDepth * TREE_LAYOUT.columnGap;
  const contentHeight =
    measuredRoots.reduce((sum, item) => sum + item.subtreeHeight, 0) +
    Math.max(0, measuredRoots.length - 1) * TREE_LAYOUT.rootGap;
  const height = Math.max(
    420,
    TREE_LAYOUT.topPadding + TREE_LAYOUT.bottomPadding + contentHeight,
  );

  return { nodes, width, height, maxDepth };
}

function measureSubtree(node, depth) {
  const nodeHeight = estimateNodeHeight(node);
  const visibleChildren = state.collapsedNodeIds.has(node.id) ? [] : node.children;
  if (!visibleChildren.length) {
    return {
      node,
      depth,
      maxDepth: depth,
      nodeHeight,
      subtreeHeight: nodeHeight,
      children: [],
    };
  }

  const children = visibleChildren.map((child) => measureSubtree(child, depth + 1));
  const childrenHeight =
    children.reduce((sum, child) => sum + child.subtreeHeight, 0) +
    Math.max(0, children.length - 1) * TREE_LAYOUT.siblingGap;
  const subtreeHeight = Math.max(nodeHeight, childrenHeight);
  const leadingSpace = (subtreeHeight - childrenHeight) / 2;
  let offsetY = leadingSpace;

  const positionedChildren = children.map((child) => {
    const topOffset = offsetY;
    offsetY += child.subtreeHeight + TREE_LAYOUT.siblingGap;
    return { ...child, topOffset };
  });

  return {
    node,
    depth,
    maxDepth: Math.max(depth, ...positionedChildren.map((child) => child.maxDepth)),
    nodeHeight,
    subtreeHeight,
    children: positionedChildren,
  };
}

function placeSubtree(layoutNode, depth, topOffset, nodes) {
  const x = TREE_LAYOUT.leftPadding + depth * (TREE_LAYOUT.nodeWidth + TREE_LAYOUT.columnGap);
  const y = topOffset + (layoutNode.subtreeHeight - layoutNode.nodeHeight) / 2;
  nodes.push({
    node: layoutNode.node,
    depth,
    x,
    y,
    height: layoutNode.nodeHeight,
  });

  for (const child of layoutNode.children) {
    placeSubtree(child, depth + 1, topOffset + child.topOffset, nodes);
  }
}

function estimateNodeHeight(node) {
  let height = TREE_LAYOUT.minNodeHeight;
  const preview = buildPreview(node.content || "");
  if (preview && node.content) {
    const lineCount = Math.max(1, Math.ceil(preview.length / TREE_LAYOUT.previewCharsPerLine));
    height += lineCount * TREE_LAYOUT.previewLineHeight;
  }
  if (node.children.length) {
    height += 8;
  }
  return height;
}

function handleViewportResize() {
  clampCanvasOffset();
  applyCanvasTransform();
  drawConnections();
}

function canPanCanvas() {
  const bounds = getViewportBounds();
  return (
    viewportState.contentWidth > bounds.width - 48 ||
    viewportState.contentHeight > bounds.height - 48
  );
}

function syncViewportToLayout(layout, { resetView = false } = {}) {
  viewportState.contentWidth = layout.width;
  viewportState.contentHeight = layout.height;
  if (resetView) {
    setInitialViewportOffset(layout);
    return;
  }
  clampCanvasOffset();
}

function setInitialViewportOffset(layout) {
  const bounds = getViewportBounds();
  if (layout.width <= bounds.width - 48) {
    viewportState.offsetX = Math.max(24, (bounds.width - layout.width) / 2);
  } else {
    viewportState.offsetX = 24;
  }
  if (layout.height <= bounds.height - 48) {
    viewportState.offsetY = Math.max(24, (bounds.height - layout.height) / 2);
  } else {
    viewportState.offsetY = 24;
  }
  clampCanvasOffset();
}

function getViewportBounds() {
  return {
    width: Math.max(treeCanvas.clientWidth, 320),
    height: Math.max(treeCanvas.clientHeight, 320),
  };
}

function clampCanvasOffset() {
  const bounds = getViewportBounds();
  const margin = 24;

  if (viewportState.contentWidth <= bounds.width - margin * 2) {
    viewportState.offsetX = Math.max(margin, (bounds.width - viewportState.contentWidth) / 2);
  } else {
    const minX = bounds.width - viewportState.contentWidth - margin;
    viewportState.offsetX = Math.min(margin, Math.max(minX, viewportState.offsetX));
  }

  if (viewportState.contentHeight <= bounds.height - margin * 2) {
    viewportState.offsetY = Math.max(margin, (bounds.height - viewportState.contentHeight) / 2);
  } else {
    const minY = bounds.height - viewportState.contentHeight - margin;
    viewportState.offsetY = Math.min(margin, Math.max(minY, viewportState.offsetY));
  }
}

function applyCanvasTransform() {
  const scene = treeCanvas.querySelector(".tree-scene");
  if (!scene) {
    return;
  }
  scene.style.transform = `translate(${viewportState.offsetX}px, ${viewportState.offsetY}px)`;
}

function drawConnections() {
  const scene = treeCanvas.querySelector(".tree-scene");
  const svg = treeCanvas.querySelector(".tree-connections");
  if (!scene || !svg) {
    return;
  }

  const sceneRect = scene.getBoundingClientRect();
  const cards = new Map(
    [...scene.querySelectorAll(".node-card[data-node-id]")].map((card) => [card.dataset.nodeId, card]),
  );

  const width = Math.ceil(scene.scrollWidth);
  const height = Math.ceil(scene.scrollHeight);
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.innerHTML = "";

  const page = getCurrentPage();
  if (!page) {
    return;
  }

  walkNodes(page, (node) => {
    if (state.collapsedNodeIds.has(node.id)) {
      return;
    }
    const parentCard = cards.get(node.id);
    if (!parentCard) {
      return;
    }
    const parentRect = parentCard.getBoundingClientRect();
    const startX = parentRect.right - sceneRect.left;
    const startY = parentRect.top - sceneRect.top + parentRect.height / 2;

    for (const child of node.children) {
      const childCard = cards.get(child.id);
      if (!childCard) {
        continue;
      }
      const childRect = childCard.getBoundingClientRect();
      const endX = childRect.left - sceneRect.left;
      const endY = childRect.top - sceneRect.top + childRect.height / 2;
      const midX1 = startX + 22;
      const midX2 = Math.max(endX - 22, midX1 + 20);
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute(
        "d",
        `M ${startX} ${startY} L ${midX1} ${startY} L ${midX2} ${endY} L ${endX} ${endY}`,
      );
      path.setAttribute("class", "tree-link");
      svg.appendChild(path);
    }
  });
}

function renderDetail() {
  const node = getSelectedNode();
  if (!node) {
    selectedPath.textContent = "未选择节点";
    nodeTitleInput.value = "";
    nodeContentInput.value = "";
    renderNodeContentPreview(null);
    syncNodeColorControls(null);
    return;
  }
  selectedPath.textContent = buildNodePath(node.id).join(" / ");
  nodeTitleInput.value = node.title;
  nodeContentInput.value = node.content || "";
  renderNodeContentPreview(node);
  syncNodeColorControls(node);
}

function syncNodeColorControls(node) {
  if (!nodeColorPresetSelect || !nodeColorInput) {
    return;
  }
  if (!node) {
    nodeColorPresetSelect.value = DEFAULT_NODE_COLOR;
    nodeColorInput.value = DEFAULT_COLOR_INPUT;
    nodeColorPresetSelect.disabled = true;
    nodeColorInput.disabled = true;
    return;
  }
  const color = normalizeNodeColor(node.color);
  nodeColorPresetSelect.disabled = false;
  nodeColorInput.disabled = false;
  nodeColorInput.value = color || DEFAULT_COLOR_INPUT;
  nodeColorPresetSelect.value = findMatchingColorPreset(color);
}

function updateSelectedNodeColorFromPreset() {
  const node = getSelectedNode();
  if (!node || !nodeColorPresetSelect || !nodeColorInput) {
    return;
  }
  node.color = normalizeNodeColor(nodeColorPresetSelect.value);
  nodeColorInput.value = node.color || DEFAULT_COLOR_INPUT;
  render(false);
  queueAutosave({ immediate: true });
}

function previewSelectedNodeColorFromInput() {
  const node = getSelectedNode();
  if (!node || !nodeColorInput || !nodeColorPresetSelect) {
    return;
  }
  node.color = normalizeNodeColor(nodeColorInput.value);
  nodeColorPresetSelect.value = findMatchingColorPreset(node.color);
  render(false);
}

function commitSelectedNodeColorFromInput() {
  const node = getSelectedNode();
  if (!node || !nodeColorInput || !nodeColorPresetSelect) {
    return;
  }
  node.color = normalizeNodeColor(nodeColorInput.value);
  nodeColorPresetSelect.value = findMatchingColorPreset(node.color);
  render(false);
  queueAutosave({ immediate: true });
}

function findMatchingColorPreset(color) {
  const normalized = normalizeNodeColor(color);
  return NODE_COLOR_PRESETS.some((preset) => preset.value === normalized) ? normalized : DEFAULT_NODE_COLOR;
}

function normalizeNodeColor(value) {
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(value || "").trim()) ? String(value).trim() : "";
}

function renderMoveTargets(node) {
  if (!moveTargetSelect || !moveNodeButton || !moveHint) {
    return;
  }
  if (!node) {
    moveTargetSelect.innerHTML = "";
    moveTargetSelect.disabled = true;
    moveNodeButton.disabled = true;
    moveHint.textContent = "先选中一个节点，再选择它要移动到哪里。";
    return;
  }
  if (isPageNode(node.id)) {
    moveTargetSelect.innerHTML = "";
    moveTargetSelect.disabled = true;
    moveNodeButton.disabled = true;
    moveHint.textContent = "当前选中的是 page，暂时只支持移动 page 下面的普通节点。";
    return;
  }

  const options = buildMoveTargetOptions(node.id);
  if (!options.length) {
    moveTargetSelect.innerHTML = "";
    moveTargetSelect.disabled = true;
    moveNodeButton.disabled = true;
    moveHint.textContent = "当前没有可移动的目标位置。";
    return;
  }

  const currentTarget = getCurrentContainerTarget(node.id);
  const previousValue = options.some((item) => item.value === moveTargetSelect.value) ? moveTargetSelect.value : "";
  const defaultValue = options.find((item) => item.value !== currentTarget)?.value || options[0].value;

  moveTargetSelect.innerHTML = "";
  for (const option of options) {
    const element = document.createElement("option");
    element.value = option.value;
    element.textContent = option.label + (option.value === currentTarget ? "（当前）" : "");
    moveTargetSelect.appendChild(element);
  }
  moveTargetSelect.value = previousValue || defaultValue;
  moveTargetSelect.disabled = false;
  moveNodeButton.disabled = false;
  moveHint.textContent = "移动时会把当前节点和它的全部子节点一起迁过去。";
}

function moveSelectedNode() {
  const node = getSelectedNode();
  if (!node) {
    setStatus("请先选中要移动的节点。");
    return;
  }
  if (isPageNode(node.id)) {
    setStatus("当前选中的是 page，暂时不支持直接移动 page。");
    return;
  }
  const targetValue = moveTargetSelect.value;
  if (!targetValue) {
    setStatus("先选一个目标位置，再移动节点。");
    return;
  }

  const currentTarget = getCurrentContainerTarget(node.id);
  if (currentTarget === targetValue) {
    setStatus("当前节点已经在这个位置了。");
    return;
  }

  const detached = detachNodeById(node.id);
  if (!detached) {
    setStatus("移动失败：没有找到当前节点。");
    return;
  }

  const targetLabel = moveTargetSelect.options[moveTargetSelect.selectedIndex]?.textContent || "目标位置";

  try {
    if (targetValue.startsWith("page:")) {
      const targetPageId = targetValue.slice(5);
      const targetPage = getPageById(targetPageId);
      if (!targetPage) {
        throw new Error("目标 page 不存在。");
      }
      targetPage.children.push(detached.node);
      state.currentPageId = targetPage.id;
    } else if (targetValue.startsWith("node:")) {
      const targetNodeId = targetValue.slice(5);
      const targetNode = getNodeById(targetNodeId);
      if (!targetNode) {
        throw new Error("目标节点不存在。");
      }
      targetNode.children.push(detached.node);
      state.collapsedNodeIds.delete(targetNode.id);
      const ownerPage = getOwnerPage(targetNode.id);
      state.currentPageId = ownerPage?.id || state.currentPageId;
    } else {
      throw new Error("不支持的移动目标。");
    }
  } catch (error) {
    restoreDetachedNode(detached);
    setStatus(formatError(error));
    return;
  }

  state.selectedNodeId = detached.node.id;
  render();
  queueAutosave({ immediate: true });
  setStatus(`已移动到 ${targetLabel}`);
}

function buildMoveTargetOptions(selectedNodeId) {
  const options = [];
  for (const page of state.document?.pages || []) {
    options.push({
      value: `page:${page.id}`,
      label: `Page / ${page.title} / 顶层`,
    });
    walkNodes(page, (candidate) => {
      if (candidate.id === page.id || candidate.id === selectedNodeId) {
        return;
      }
      if (isDescendantOfNode(selectedNodeId, candidate.id)) {
        return;
      }
      options.push({
        value: `node:${candidate.id}`,
        label: `节点 / ${buildNodePath(candidate.id).join(" / ")}`,
      });
    });
  }
  return options;
}

function isPageNode(nodeId) {
  return Boolean(state.document?.pages.some((page) => page.id === nodeId));
}

function isDescendantOfNode(ancestorId, targetId) {
  const ancestor = getNodeById(ancestorId);
  if (!ancestor) {
    return false;
  }
  return ancestor.children.some((child) => child.id === targetId || containsNode(child, targetId));
}

function containsNode(node, targetId) {
  if (node.id === targetId) {
    return true;
  }
  return node.children.some((child) => containsNode(child, targetId));
}

function getNodeById(nodeId) {
  for (const page of state.document?.pages || []) {
    const found = findNode(page, nodeId);
    if (found) {
      return found;
    }
  }
  return null;
}

function getPageById(pageId) {
  return state.document?.pages.find((page) => page.id === pageId) || null;
}

function getOwnerPage(nodeId) {
  for (const page of state.document?.pages || []) {
    if (findNode(page, nodeId)) {
      return page;
    }
  }
  return null;
}

function getCurrentContainerTarget(nodeId) {
  const parentLocation = findParentLocation(nodeId);
  if (!parentLocation) {
    return "";
  }
  return `${parentLocation.type}:${parentLocation.id}`;
}

function findParentLocation(nodeId) {
  for (const page of state.document?.pages || []) {
    const directIndex = page.children.findIndex((child) => child.id === nodeId);
    if (directIndex >= 0) {
      return { type: "page", id: page.id, index: directIndex };
    }
    const nested = findParentLocationInChildren(page, nodeId);
    if (nested) {
      return nested;
    }
  }
  return null;
}

function findParentLocationInChildren(parent, nodeId) {
  const directIndex = parent.children.findIndex((child) => child.id === nodeId);
  if (directIndex >= 0) {
    return { type: "node", id: parent.id, index: directIndex };
  }
  for (const child of parent.children) {
    const nested = findParentLocationInChildren(child, nodeId);
    if (nested) {
      return nested;
    }
  }
  return null;
}

function detachNodeById(nodeId) {
  const source = findParentLocation(nodeId);
  if (!source) {
    return null;
  }
  if (source.type === "page") {
    const page = getPageById(source.id);
    if (!page) {
      return null;
    }
    const [node] = page.children.splice(source.index, 1);
    return node ? { node, source } : null;
  }
  const parent = getNodeById(source.id);
  if (!parent) {
    return null;
  }
  const [node] = parent.children.splice(source.index, 1);
  return node ? { node, source } : null;
}

function restoreDetachedNode(detached) {
  if (!detached) {
    return;
  }
  if (detached.source.type === "page") {
    const page = getPageById(detached.source.id);
    if (page) {
      page.children.splice(detached.source.index, 0, detached.node);
    }
    return;
  }
  const parent = getNodeById(detached.source.id);
  if (parent) {
    parent.children.splice(detached.source.index, 0, detached.node);
  }
}

function openMarkdownDrawer() {
  markdownDrawer.classList.remove("hidden");
  refreshMarkdownEditor();
}

async function refreshMarkdownEditor(preloadedMarkdown = null) {
  if (preloadedMarkdown !== null) {
    markdownEditor.value = preloadedMarkdown;
    return;
  }
  try {
    const payload = await requestJson("/api/export", {
      method: "POST",
      body: JSON.stringify({ document: state.document }),
    });
    markdownEditor.value = payload.markdown;
  } catch (error) {
    setStatus(formatError(error));
  }
}

async function applyMarkdownToTree() {
  try {
    const payload = await requestJson("/api/parse", {
      method: "POST",
      body: JSON.stringify({
        markdown: markdownEditor.value,
        source_name: filePathInput.value.trim() || "Pasted.md",
      }),
    });
    state.document = payload.document;
    state.currentPageId = payload.document.pages[0]?.id || null;
    state.selectedNodeId = state.currentPageId;
    state.collapsedNodeIds.clear();
    render();
    queueAutosave({ immediate: true });
    setStatus("已用 Markdown 重新生成树结构。");
  } catch (error) {
    setStatus(formatError(error));
  }
}

function queueAutosave({ immediate = false } = {}) {
  if (!state.document || !getActiveDocumentPath()) {
    return;
  }
  if (autosaveState.inFlight) {
    autosaveState.pending = true;
    return;
  }
  clearPendingAutosave();
  if (immediate) {
    void runAutosave();
    return;
  }
  autosaveState.timerId = window.setTimeout(() => {
    autosaveState.timerId = null;
    void runAutosave();
  }, AUTOSAVE_DELAY_MS);
}

function clearPendingAutosave() {
  if (autosaveState.timerId !== null) {
    window.clearTimeout(autosaveState.timerId);
    autosaveState.timerId = null;
  }
}

function resetAutosaveState() {
  clearPendingAutosave();
  autosaveState.pending = false;
}

function getActiveDocumentPath() {
  return filePathInput.value.trim();
}

async function persistDocument(path, { refreshMarkdown = false, statusMessage = "" } = {}) {
  const payload = await requestJson("/api/save", {
    method: "POST",
    body: JSON.stringify({ path, document: state.document }),
  });
  state.sourcePath = payload.path;
  filePathInput.value = payload.path;
  if (refreshMarkdown) {
    refreshMarkdownEditor(payload.markdown);
  }
  if (statusMessage) {
    setStatus(`${statusMessage} ${payload.path}`);
  }
  return payload;
}

async function runAutosave() {
  const path = getActiveDocumentPath();
  if (!state.document || !path) {
    return;
  }
  if (autosaveState.inFlight) {
    autosaveState.pending = true;
    return;
  }

  autosaveState.inFlight = true;
  autosaveState.pending = false;
  try {
    await persistDocument(path, { statusMessage: "已自动保存到" });
  } catch (error) {
    setStatus(formatError(error));
  } finally {
    autosaveState.inFlight = false;
    if (autosaveState.pending) {
      autosaveState.pending = false;
      queueAutosave({ immediate: true });
    }
  }
}

function flushPendingAutosaveOnExit() {
  if (!state.document || autosaveState.timerId === null) {
    return;
  }
  const path = getActiveDocumentPath();
  clearPendingAutosave();
  if (!path) {
    return;
  }
  fetch("/api/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, document: state.document }),
    keepalive: true,
  }).catch(() => {});
}

function getCurrentPage() {
  return state.document?.pages.find((page) => page.id === state.currentPageId) || null;
}

function getSelectedNode() {
  if (!state.document || !state.selectedNodeId) {
    return null;
  }
  for (const page of state.document.pages) {
    const found = findNode(page, state.selectedNodeId);
    if (found) {
      return found;
    }
  }
  return null;
}

function buildNodePath(nodeId) {
  for (const page of state.document.pages) {
    const path = [];
    if (collectPath(page, nodeId, path)) {
      return path;
    }
  }
  return [];
}

function collectPath(node, nodeId, path) {
  path.push(node.title);
  if (node.id === nodeId) {
    return true;
  }
  for (const child of node.children) {
    if (collectPath(child, nodeId, path)) {
      return true;
    }
  }
  path.pop();
  return false;
}

function findNode(node, nodeId) {
  if (node.id === nodeId) {
    return node;
  }
  for (const child of node.children) {
    const found = findNode(child, nodeId);
    if (found) {
      return found;
    }
  }
  return null;
}

function removeNodeById(nodeId) {
  for (const page of state.document.pages) {
    if (page.id === nodeId) {
      if (state.document.pages.length === 1) {
        return false;
      }
      state.document.pages = state.document.pages.filter((item) => item.id !== nodeId);
      state.currentPageId = state.document.pages[0]?.id || null;
      return true;
    }
    const removed = removeNodeFromChildren(page, nodeId);
    if (removed) {
      return true;
    }
  }
  return false;
}

function removeNodeFromChildren(node, nodeId) {
  const index = node.children.findIndex((child) => child.id === nodeId);
  if (index >= 0) {
    node.children.splice(index, 1);
    return true;
  }
  for (const child of node.children) {
    if (removeNodeFromChildren(child, nodeId)) {
      return true;
    }
  }
  return false;
}

function walkNodes(node, visitor) {
  visitor(node);
  for (const child of node.children) {
    walkNodes(child, visitor);
  }
}

function applyNodeColorTheme(card, colorValue) {
  const color = normalizeNodeColor(colorValue);
  if (!color) {
    card.style.removeProperty("--node-accent");
    card.style.removeProperty("--node-border");
    card.style.removeProperty("--node-surface");
    card.style.removeProperty("--node-shadow");
    card.style.removeProperty("--node-selected-border");
    card.style.removeProperty("--node-selected-surface");
    card.style.removeProperty("--node-selected-shadow");
    return;
  }
  card.style.setProperty("--node-accent", color);
  card.style.setProperty("--node-border", hexToRgba(color, 0.36));
  card.style.setProperty("--node-surface", hexToRgba(color, 0.14));
  card.style.setProperty("--node-shadow", hexToRgba(color, 0.14));
  card.style.setProperty("--node-selected-border", hexToRgba(color, 0.72));
  card.style.setProperty("--node-selected-surface", hexToRgba(color, 0.2));
  card.style.setProperty("--node-selected-shadow", hexToRgba(color, 0.24));
}

function hexToRgba(hex, alpha) {
  const normalized = normalizeNodeColor(hex).replace("#", "");
  if (!normalized) {
    return `rgba(184, 92, 56, ${alpha})`;
  }
  const full = normalized.length === 3
    ? normalized.split("").map((item) => item + item).join("")
    : normalized;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function createNode(title, content = "") {
  const randomId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(16).slice(2, 14);
  return {
    id: randomId,
    title,
    content,
    children: [],
    heading_level: 2,
    color: "",
  };
}

function renderNodeContentPreview(node) {
  if (!nodeContentPreview) {
    return;
  }
  const content = String(node?.content || "");
  if (!content.trim()) {
    nodeContentPreview.classList.add("empty");
    nodeContentPreview.textContent = "当前节点的 Markdown 预览会显示在这里。";
    return;
  }
  nodeContentPreview.classList.remove("empty");
  nodeContentPreview.innerHTML = renderMarkdownFragment(content);
}

function renderMarkdownFragment(markdown) {
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let paragraphLines = [];
  let listType = "";
  let listItems = [];
  let blockquoteLines = [];

  const flushParagraph = () => {
    if (!paragraphLines.length) {
      return;
    }
    blocks.push(`<p>${paragraphLines.map((line) => renderInlineMarkdown(line)).join("<br>")}</p>`);
    paragraphLines = [];
  };

  const flushList = () => {
    if (!listItems.length || !listType) {
      listItems = [];
      listType = "";
      return;
    }
    const tag = listType === "ol" ? "ol" : "ul";
    blocks.push(`<${tag}>${listItems.map((item) => `<li>${item}</li>`).join("")}</${tag}>`);
    listItems = [];
    listType = "";
  };

  const flushBlockquote = () => {
    if (!blockquoteLines.length) {
      return;
    }
    const inner = blockquoteLines.map((line) => renderInlineMarkdown(line)).join("<br>");
    blocks.push(`<blockquote><p>${inner}</p></blockquote>`);
    blockquoteLines = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();

    if (/^```/.test(trimmed)) {
      flushParagraph();
      flushList();
      flushBlockquote();
      const codeLines = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index].trim())) {
        codeLines.push(lines[index]);
        index += 1;
      }
      blocks.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    if (!trimmed) {
      flushParagraph();
      flushList();
      flushBlockquote();
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushParagraph();
      flushList();
      flushBlockquote();
      blocks.push("<hr>");
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      flushParagraph();
      flushList();
      flushBlockquote();
      const level = headingMatch[1].length;
      blocks.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      continue;
    }

    const unorderedMatch = line.match(/^\s*[-*+]\s+(.*)$/);
    if (unorderedMatch) {
      flushParagraph();
      flushBlockquote();
      if (listType && listType !== "ul") {
        flushList();
      }
      listType = "ul";
      listItems.push(renderInlineMarkdown(unorderedMatch[1]));
      continue;
    }

    const orderedMatch = line.match(/^\s*\d+\.\s+(.*)$/);
    if (orderedMatch) {
      flushParagraph();
      flushBlockquote();
      if (listType && listType !== "ol") {
        flushList();
      }
      listType = "ol";
      listItems.push(renderInlineMarkdown(orderedMatch[1]));
      continue;
    }

    const blockquoteMatch = line.match(/^\s*>\s?(.*)$/);
    if (blockquoteMatch) {
      flushParagraph();
      flushList();
      blockquoteLines.push(blockquoteMatch[1]);
      continue;
    }

    flushBlockquote();
    flushList();
    paragraphLines.push(trimmed);
  }

  flushParagraph();
  flushList();
  flushBlockquote();

  return blocks.join("");
}

function renderInlineMarkdown(text) {
  const codeTokens = [];
  let html = String(text ?? "").replace(/`([^`]+)`/g, (_, code) => {
    const token = `@@CODE_TOKEN_${codeTokens.length}@@`;
    codeTokens.push(`<code>${escapeHtml(code)}</code>`);
    return token;
  });

  html = escapeHtml(html);
  html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, altText, rawUrl) => {
    const src = resolveMarkdownUrl(rawUrl);
    if (!src) {
      return altText || "";
    }
    return `<img src="${escapeHtml(src)}" alt="${altText || ""}" loading="lazy">`;
  });
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, rawUrl) => {
    const href = resolveMarkdownUrl(rawUrl);
    if (!href) {
      return label;
    }
    const external = /^(https?:|mailto:)/i.test(href);
    return `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noreferrer"' : ""}>${label}</a>`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  html = html.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  html = html.replace(/(^|[\s([{"'])\*([^*]+)\*(?=$|[\s)\]}.,!?:;'"])/g, "$1<em>$2</em>");
  html = html.replace(/(^|[\s([{"'])_([^_]+)_(?=$|[\s)\]}.,!?:;'"])/g, "$1<em>$2</em>");

  for (let index = 0; index < codeTokens.length; index += 1) {
    html = html.replace(`@@CODE_TOKEN_${index}@@`, codeTokens[index]);
  }

  return html;
}

function resolveMarkdownUrl(rawUrl) {
  const cleanUrl = String(rawUrl || "").trim().replace(/^<|>$/g, "");
  if (!cleanUrl) {
    return "";
  }
  if (/^(https?:|data:|blob:|mailto:|#)/i.test(cleanUrl)) {
    return cleanUrl;
  }
  if (/^[a-z]+:/i.test(cleanUrl)) {
    return "";
  }

  const activePath = getActiveDocumentPath();
  const resolvedPath = activePath ? resolvePathFromDocument(activePath, cleanUrl) : cleanUrl;
  return `/api/asset?path=${encodeURIComponent(resolvedPath)}`;
}

function resolvePathFromDocument(documentPath, targetPath) {
  const trimmedTarget = String(targetPath || "").trim().replace(/^["']|["']$/g, "");
  if (!trimmedTarget) {
    return "";
  }
  if (/^[a-zA-Z]:[\\/]/.test(trimmedTarget) || trimmedTarget.startsWith("\\\\")) {
    return trimmedTarget.replace(/\//g, "\\");
  }

  const normalizedBase = String(documentPath || "").replace(/\//g, "\\");
  const baseUrl = toFileUrl(normalizedBase);
  const targetUrl = new URL(trimmedTarget.replace(/\\/g, "/"), baseUrl);
  let pathname = decodeURIComponent(targetUrl.pathname || "");
  if (/^\/[a-zA-Z]:/.test(pathname)) {
    pathname = pathname.slice(1);
  }
  return pathname.replace(/\//g, "\\");
}

function toFileUrl(path) {
  const normalizedPath = String(path || "").replace(/\\/g, "/");
  if (/^[a-zA-Z]:\//.test(normalizedPath)) {
    return `file:///${normalizedPath}`;
  }
  if (normalizedPath.startsWith("//")) {
    return `file:${normalizedPath}`;
  }
  return `file://${normalizedPath}`;
}

function buildPreview(content) {
  const compact = content.replace(/\s+/g, " ").trim();
  if (!compact) {
    return "这个节点还没有详细内容。";
  }
  if (compact.length <= 72) {
    return compact;
  }
  return `${compact.slice(0, 72).trim()}…`;
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!response.ok) {
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const detail = await response.json();
      throw new Error(detail.detail || JSON.stringify(detail));
    }
    const detail = await response.text();
    throw new Error(detail || `HTTP ${response.status}`);
  }
  return response.json();
}

function setStatus(message) {
  statusMessage.textContent = message;
}

function formatError(error) {
  if (error instanceof Error) {
    return `操作失败：${error.message}`;
  }
  return "操作失败，请检查输入内容或服务日志。";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
