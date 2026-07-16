// Radius Sync — Figma Plugin Core Logic
figma.showUI(__html__, { width: 360, height: 360 });

const CONTAINER_TYPES = new Set(['FRAME', 'COMPONENT', 'INSTANCE']);

function supportsCornerRadius(node) {
  return 'topLeftRadius' in node || 'cornerRadius' in node;
}

function getRadii(node) {
  if (!supportsCornerRadius(node)) {
    return { topLeft: 0, topRight: 0, bottomLeft: 0, bottomRight: 0 };
  }
  if (node.cornerRadius !== undefined && node.cornerRadius !== figma.mixed) {
    const r = node.cornerRadius;
    return { topLeft: r, topRight: r, bottomLeft: r, bottomRight: r };
  }
  return {
    topLeft: node.topLeftRadius || 0,
    topRight: node.topRightRadius || 0,
    bottomLeft: node.bottomLeftRadius || 0,
    bottomRight: node.bottomRightRadius || 0
  };
}

function findPairs(selection) {
  const pairs = [];
  const seen = new Set();

  function addPair(parent, child) {
    if (seen.has(child.id)) return;
    seen.add(child.id);
    pairs.push({
      parent: { id: parent.id, name: parent.name, width: parent.width, height: parent.height, radii: getRadii(parent) },
      child: { id: child.id, name: child.name, x: child.x, y: child.y, width: child.width, height: child.height, radii: getRadii(child) }
    });
  }

  for (const node of selection) {
    // If user selected a child whose parent is a container
    if (supportsCornerRadius(node) && node.parent && CONTAINER_TYPES.has(node.parent.type)) {
      addPair(node.parent, node);
    }
    // If user selected a container, scan its direct children
    if (CONTAINER_TYPES.has(node.type)) {
      for (const child of node.children) {
        if (supportsCornerRadius(child)) {
          addPair(node, child);
        }
      }
    }
  }

  return pairs;
}

function sendSelection() {
  const selection = figma.currentPage.selection;
  figma.ui.postMessage({
    type: 'selection-changed',
    pairs: findPairs(selection),
    hasSelection: selection.length > 0
  });
}

sendSelection();

figma.on("selectionchange", sendSelection);

// Real-time property change tracking
figma.loadAllPagesAsync().then(() => {
  figma.on("documentchange", (event) => {
    const selection = figma.currentPage.selection;
    if (selection.length === 0) return;

    const relevantIds = new Set();
    for (const node of selection) {
      relevantIds.add(node.id);
      if (node.parent) relevantIds.add(node.parent.id);
      if ('children' in node) {
        for (const child of node.children) relevantIds.add(child.id);
      }
    }

    for (const change of event.documentChanges) {
      if (relevantIds.has(change.id)) {
        sendSelection();
        return;
      }
    }
  });
});

// Handle UI messages
figma.ui.onmessage = async (msg) => {
  if (msg.type === 'apply-radii') {
    let success = 0, fail = 0;

    for (const update of msg.updates) {
      const node = await figma.getNodeByIdAsync(update.id);
      if (!node) continue;
      try {
        if ('topLeftRadius' in node) {
          node.topLeftRadius = update.radii.topLeft;
          node.topRightRadius = update.radii.topRight;
          node.bottomLeftRadius = update.radii.bottomLeft;
          node.bottomRightRadius = update.radii.bottomRight;
          success++;
        } else if ('cornerRadius' in node) {
          node.cornerRadius = update.radii.topLeft;
          success++;
        }
      } catch (e) {
        fail++;
      }
    }

    figma.notify(fail > 0
      ? `Updated ${success} node(s). Failed: ${fail} (check locked/instance children).`
      : `Updated ${success} node(s)!`
    );
    sendSelection();
  } else if (msg.type === 'resize') {
    figma.ui.resize(msg.width, msg.height);
  } else if (msg.type === 'cancel') {
    figma.closePlugin();
  }
};