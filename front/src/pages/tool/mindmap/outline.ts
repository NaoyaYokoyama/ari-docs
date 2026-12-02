// マインドマップ（FN1002）の中身。Note・Wiki の本文の Markdown の箇条書き（入れ子）を木にし、書き換えたら箇条書きに戻す。
// 一番上（根）は Note・Wiki のタイトルで、本文の一番上の箇条書きがその子になる

export type MapNode = {
  id: string;
  text: string;
  children: MapNode[];
};

export type Outline = {
  nodes: MapNode[];
  // 本文が箇条書き（と空の行）だけか。見出し・文章・表などがあれば、マップでは読むだけにする（書き換えると消えるため）
  editable: boolean;
};

let nextId = 0;

export function newNode(text = ""): MapNode {
  nextId += 1;
  return { id: `n${nextId}`, text, children: [] };
}

// 箇条書きの行（- * + か 1. 1)）。「---」（横線）は当たらない
const LIST_ITEM = /^(\s*)(?:[-*+]|\d+[.)])(?:\s+(.*))?$/;
const HEADING = /^(#{1,6})\s+(.*)$/;
const FENCE = /^\s*(```|~~~)/;

function indentWidth(spaces: string) {
  return spaces.replace(/\t/g, "    ").length;
}

// 本文を木にする。見出しは見出しの深さで、箇条書きは字下げで入れ子にする（読むだけのときも形が分かるように）
export function parseOutline(source: string): Outline {
  const nodes: MapNode[] = [];
  let editable = true;
  // 見出しの入れ子（深さと節）
  const headings: { level: number; node: MapNode }[] = [];
  // 箇条書きの入れ子（字下げと項目）。見出しが変わったらやり直す
  let items: { indent: number; node: MapNode }[] = [];
  let inFence = false;

  const headingChildren = () => (headings.length > 0 ? headings[headings.length - 1].node.children : nodes);

  for (const line of source.split(/\r?\n/)) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      editable = false;
      continue;
    }
    if (inFence) {
      continue;
    }
    if (!line.trim()) {
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      editable = false;
      const level = heading[1].length;
      while (headings.length > 0 && headings[headings.length - 1].level >= level) {
        headings.pop();
      }
      const node = newNode(heading[2].trim());
      headingChildren().push(node);
      headings.push({ level, node });
      items = [];
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      const indent = indentWidth(item[1]);
      while (items.length > 0 && items[items.length - 1].indent >= indent) {
        items.pop();
      }
      const node = newNode((item[2] ?? "").trim());
      (items.length > 0 ? items[items.length - 1].node.children : headingChildren()).push(node);
      items.push({ indent, node });
      continue;
    }
    // 箇条書きでも見出しでもない行（文章・表・続きの行など）
    editable = false;
  }
  return { nodes, editable };
}

// 木を箇条書きにする（字下げは空白 2 つ）。項目の中の改行は空白にする
export function serializeOutline(nodes: MapNode[]): string {
  const lines: string[] = [];
  const walk = (list: MapNode[], depth: number) => {
    for (const node of list) {
      const text = node.text.replace(/\s*\r?\n\s*/g, " ").trim();
      lines.push(`${"  ".repeat(depth)}- ${text}`.trimEnd());
      walk(node.children, depth + 1);
    }
  };
  walk(nodes, 0);
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

// ---- 木の操作（どれも新しい木を返す。元の木は変えない。元に戻すため） ----

export type Found = { node: MapNode; parent: MapNode | null; siblings: MapNode[]; index: number };

// id の項目と、その親（一番上なら null）・兄弟の並び・並びの中の位置
export function findNode(nodes: MapNode[], id: string, parent: MapNode | null = null): Found | null {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node.id === id) {
      return { node, parent, siblings: nodes, index };
    }
    const found = findNode(node.children, id, node);
    if (found) {
      return found;
    }
  }
  return null;
}

export function cloneTree(nodes: MapNode[]): MapNode[] {
  return nodes.map((node) => ({ ...node, children: cloneTree(node.children) }));
}

// id の項目（とその中）に target が入っているか（自分の中へは移せない）
export function contains(node: MapNode, targetId: string): boolean {
  return node.id === targetId || node.children.some((child) => contains(child, targetId));
}

// 子を足す（parentId が null なら一番上＝根の子）。足した項目を返す
export function addChild(nodes: MapNode[], parentId: string | null, text = ""): [MapNode[], MapNode] {
  const tree = cloneTree(nodes);
  const node = newNode(text);
  const parent = parentId ? findNode(tree, parentId)?.node : null;
  (parent ? parent.children : tree).push(node);
  return [tree, node];
}

// 兄弟を足す（id のすぐ後ろ）
export function addSibling(nodes: MapNode[], id: string, text = ""): [MapNode[], MapNode] {
  const tree = cloneTree(nodes);
  const node = newNode(text);
  const found = findNode(tree, id);
  if (!found) {
    tree.push(node);
  } else {
    found.siblings.splice(found.index + 1, 0, node);
  }
  return [tree, node];
}

export function setText(nodes: MapNode[], id: string, text: string): MapNode[] {
  const tree = cloneTree(nodes);
  const found = findNode(tree, id);
  if (found) {
    found.node.text = text;
  }
  return tree;
}

// 消す（中のものも）。消したあとに選ぶ項目（前の兄弟・次の兄弟・親。無ければ null＝根）を返す
export function removeNode(nodes: MapNode[], id: string): [MapNode[], string | null] {
  const tree = cloneTree(nodes);
  const found = findNode(tree, id);
  if (!found) {
    return [tree, null];
  }
  found.siblings.splice(found.index, 1);
  const next = found.siblings[found.index - 1] ?? found.siblings[found.index] ?? found.parent;
  return [tree, next?.id ?? null];
}

// 兄弟の中で上下に動かす
export function moveAmongSiblings(nodes: MapNode[], id: string, step: -1 | 1): MapNode[] {
  const tree = cloneTree(nodes);
  const found = findNode(tree, id);
  if (!found) {
    return tree;
  }
  const to = found.index + step;
  if (to < 0 || to >= found.siblings.length) {
    return tree;
  }
  const [node] = found.siblings.splice(found.index, 1);
  found.siblings.splice(to, 0, node);
  return tree;
}

// 1 つ上の深さへ（親のすぐ後ろの兄弟にする）。一番上の項目はそのまま
export function outdent(nodes: MapNode[], id: string): MapNode[] {
  const tree = cloneTree(nodes);
  const found = findNode(tree, id);
  if (!found?.parent) {
    return tree;
  }
  const parentFound = findNode(tree, found.parent.id);
  if (!parentFound) {
    return tree;
  }
  const [node] = found.siblings.splice(found.index, 1);
  parentFound.siblings.splice(parentFound.index + 1, 0, node);
  return tree;
}

// 1 つ下の深さへ（前の兄弟の最後の子にする）。前の兄弟が無ければそのまま
export function indent(nodes: MapNode[], id: string): MapNode[] {
  const tree = cloneTree(nodes);
  const found = findNode(tree, id);
  if (!found || found.index === 0) {
    return tree;
  }
  const previous = found.siblings[found.index - 1];
  const [node] = found.siblings.splice(found.index, 1);
  previous.children.push(node);
  return tree;
}

// 別の項目の子（最後）にする。targetId が null なら一番上（根の子）。自分の中へは移さない
export function reparent(nodes: MapNode[], id: string, targetId: string | null): MapNode[] {
  const tree = cloneTree(nodes);
  const found = findNode(tree, id);
  if (!found || id === targetId || (targetId && contains(found.node, targetId))) {
    return tree;
  }
  found.siblings.splice(found.index, 1);
  const target = targetId ? findNode(tree, targetId)?.node : null;
  (target ? target.children : tree).push(found.node);
  return tree;
}
