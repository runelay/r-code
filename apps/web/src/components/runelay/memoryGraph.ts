import { observeResize } from "~/lib/observeResize";
import type { RunelayGraph } from "@t3tools/contracts/runelay";
import type ForceGraph from "force-graph";
import type { LinkObject, NodeObject } from "force-graph";

import { maskName, useHiddenNamesStore } from "./hiddenNamesStore";

const TAU = Math.PI * 2;
const CLUSTER_ROUNDS = 12;
const CLUSTER_MIN_SIZE = 8;
const CLUSTER_COLORS = ["#fd9d4a", "#5aa5fb", "#5fd38a", "#b48af5", "#f27fab"] as const;
const FOLDER_COLORS: Readonly<Record<string, string>> = {
  yellow: "#f2c94c",
  blue: "#5aa5fb",
  green: "#5fd38a",
  pink: "#f27fab",
  purple: "#b48af5",
  orange: "#fd9d4a",
  teal: "#35bfd3",
  red: "#fb6262",
  gray: "#8a8c93",
};

const LABEL_SIZE = 11;
const LABEL_ZOOM_START = 1.9;
const LABEL_ZOOM_RANGE = 0.8;
const DIMMED = 0.18;
const FADE_STEP = 0.22;
const FIT_MS = 500;
const FOCUS_MS = 600;
const FOCUS_ZOOM = 1.8;
const READER_SHIFT_PX = 270;
const HUB_LABELS = 12;
const HUB_LABEL_LENGTH = 30;

interface GraphNode extends NodeObject {
  readonly slug: string;
  readonly name: string;
  readonly pinned: boolean;
  readonly degree: number;
  readonly radius: number;
  readonly color: string | undefined;
}

type GraphLink = LinkObject<GraphNode>;

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
const endSlug = (end: GraphLink["source"]) => (typeof end === "object" ? end.slug : String(end));

function neighborsOf({ nodes, edges }: RunelayGraph) {
  const neighbors = new Map(nodes.map((node) => [node.id, new Set<string>()]));
  for (const { source, target } of edges) {
    neighbors.get(source)?.add(target);
    neighbors.get(target)?.add(source);
  }
  return neighbors;
}

function clusterColors(neighbors: ReadonlyMap<string, ReadonlySet<string>>) {
  const order = [...neighbors.keys()].sort();
  const labels = new Map(order.map((slug) => [slug, slug]));
  for (let round = 0; round < CLUSTER_ROUNDS; round += 1) {
    let changed = false;
    for (const slug of order) {
      const counts = new Map<string, number>();
      for (const neighbor of neighbors.get(slug) ?? []) {
        const label = labels.get(neighbor) ?? neighbor;
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      const current = labels.get(slug) ?? slug;
      let best = current;
      let bestCount = counts.get(current) ?? 0;
      for (const [label, count] of counts) {
        if (count > bestCount || (count === bestCount && label < best)) {
          best = label;
          bestCount = count;
        }
      }
      if (best !== current) {
        labels.set(slug, best);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const sizes = new Map<string, number>();
  for (const label of labels.values()) sizes.set(label, (sizes.get(label) ?? 0) + 1);
  const colors = new Map(
    [...sizes]
      .filter(([, size]) => size >= CLUSTER_MIN_SIZE)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, CLUSTER_COLORS.length)
      .map(([label], index) => [label, CLUSTER_COLORS[index]]),
  );
  return (slug: string) => colors.get(labels.get(slug) ?? slug);
}

function gravity(strength: number) {
  let pulled: GraphNode[] = [];
  const force = (alpha: number) => {
    for (const node of pulled) {
      node.vx = (node.vx ?? 0) - (node.x ?? 0) * strength * alpha;
      node.vy = (node.vy ?? 0) - (node.y ?? 0) * strength * alpha;
    }
  };
  force.initialize = (nodes: GraphNode[]) => {
    pulled = nodes;
  };
  return force;
}

export interface MemoryGraphController {
  readonly attach: (container: HTMLElement | null) => (() => void) | undefined;
  readonly select: (id: string | null) => void;
  readonly fit: () => void;
  readonly zoomBy: (factor: number) => void;
}

export function createMemoryGraph(
  data: RunelayGraph,
  onOpen: (node: { readonly id: string; readonly name: string }) => void,
  onClear: () => void,
): MemoryGraphController {
  const neighbors = neighborsOf(data);
  const clusterColor = clusterColors(neighbors);
  const folderColors = new Map(
    data.folders.map((folder) => [folder.id, FOLDER_COLORS[folder.color]]),
  );
  const nodes = data.nodes.map((node): GraphNode => ({
    slug: node.id,
    name: node.name,
    pinned: node.pinned,
    degree: node.degree,
    radius: Math.min(2.5 + Math.sqrt(node.degree), 9),
    color:
      (node.folderId === null ? undefined : folderColors.get(node.folderId)) ??
      clusterColor(node.id),
  }));
  const byDegree = nodes.toSorted((a, b) => b.degree - a.degree);
  const hubs = new Set(byDegree.slice(0, HUB_LABELS).map((node) => node.slug));
  let graph: ForceGraph<GraphNode, GraphLink> | null = null;
  let hovered: string | null = null;
  let focused: string | null = null;
  let lit: string | null = null;
  let fade = 0;
  let following = true;

  const isLit = (slug: string) =>
    lit !== null && (slug === lit || neighbors.get(lit)?.has(slug) === true);
  const dimmed = () => 1 - fade * (1 - DIMMED);

  const fit = (duration = FIT_MS) => {
    if (graph === null) return;
    graph.zoomToFit(duration, Math.min(graph.width(), graph.height()) * 0.04);
  };

  const select = (id: string | null) => {
    if (focused === id) return;
    focused = id;
    following = following && id === null;
    if (graph === null) return;
    const node = id === null ? undefined : nodes.find((candidate) => candidate.slug === id);
    if (node) {
      const zoom = Math.max(graph.zoom(), FOCUS_ZOOM);
      graph.centerAt((node.x ?? 0) + READER_SHIFT_PX / zoom, node.y, FOCUS_MS);
      graph.zoom(zoom, FOCUS_MS);
    } else {
      fit();
    }
    redraw();
  };

  let colors = { node: "", strong: "", surface: "", accent: "", font: "" };
  const readColors = (container: HTMLElement) => {
    const style = getComputedStyle(container);
    const token = (name: string) => style.getPropertyValue(name).trim();
    colors = {
      node: token("--muted-foreground"),
      strong: token("--foreground"),
      surface: token("--background"),
      accent: token("--primary"),
      font: style.fontFamily,
    };
  };

  const drawNode = (node: GraphNode, context: CanvasRenderingContext2D) => {
    const glowing = isLit(node.slug);
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    context.globalAlpha =
      (glowing ? 1 : node.degree === 0 ? 0.35 : 0.9) * (lit !== null && !glowing ? dimmed() : 1);
    context.fillStyle = node.color ?? colors.node;
    context.beginPath();
    context.arc(x, y, node.radius, 0, TAU);
    context.fill();
    if (node.pinned) {
      context.strokeStyle = colors.accent;
      context.lineWidth = 1.2;
      context.beginPath();
      context.arc(x, y, node.radius + 1.6, 0, TAU);
      context.stroke();
    }
    context.globalAlpha = 1;
  };

  function redraw() {
    graph?.nodeCanvasObject(drawNode);
  }

  const stepFade = () => {
    const active = hovered ?? focused;
    if (active !== null) lit = active;
    const target = active === null ? 0 : 1;
    fade += (target - fade) * FADE_STEP;
    if (Math.abs(target - fade) < 0.01) fade = target;
    else redraw();
    if (fade === 0) lit = null;
  };

  const drawLabels = (context: CanvasRenderingContext2D, scale: number) => {
    if (graph === null) return;
    const zoomAlpha = clamp((scale - LABEL_ZOOM_START) / LABEL_ZOOM_RANGE);
    const candidates = byDegree
      .filter((node) => zoomAlpha > 0 || hubs.has(node.slug) || isLit(node.slug))
      .toSorted((a, b) => Number(b.slug === lit) - Number(a.slug === lit));
    const start = graph.screen2GraphCoords(0, 0);
    const end = graph.screen2GraphCoords(graph.width(), graph.height());
    const height = LABEL_SIZE / scale;
    const gap = 2 / scale;
    const placed: Array<readonly [number, number, number, number]> = [];
    context.font = `500 ${height}px ${colors.font}`;
    context.textAlign = "center";
    context.textBaseline = "top";
    context.fillStyle = colors.strong;
    context.strokeStyle = colors.surface;
    context.lineWidth = 3 / scale;
    context.lineJoin = "round";
    for (const node of candidates) {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      if (x < start.x || x > end.x || y < start.y || y > end.y) continue;
      const resting = hubs.has(node.slug) ? 1 : zoomAlpha;
      const alpha =
        lit === null ? resting : isLit(node.slug) ? Math.max(resting, fade) : resting * dimmed();
      if (alpha < 0.02) continue;
      const label = useHiddenNamesStore.getState().hidden
        ? maskName(node.name)
        : zoomAlpha === 0 && node.name.length > HUB_LABEL_LENGTH
          ? `${node.name.slice(0, HUB_LABEL_LENGTH - 1).trimEnd()}…`
          : node.name;
      const half = context.measureText(label).width / 2 + gap;
      const top = y + node.radius + 2 / scale;
      const box = [x - half, top - gap, x + half, top + height + gap] as const;
      if (
        placed.some(
          ([left, up, right, down]) =>
            box[0] < right && box[2] > left && box[1] < down && box[3] > up,
        )
      ) {
        continue;
      }
      placed.push(box);
      context.globalAlpha = alpha * 0.9;
      context.strokeText(label, x, top);
      context.fillText(label, x, top);
    }
    context.globalAlpha = 1;
  };

  const start = (Graph: typeof ForceGraph, container: HTMLElement) => {
    const instance = new Graph<GraphNode, GraphLink>(container);
    graph = instance;
    readColors(container);
    const hold = () => {
      following = false;
    };
    container.addEventListener("pointerdown", hold, { once: true });
    container.addEventListener("wheel", hold, { once: true, passive: true });
    const touches = (link: GraphLink) =>
      lit !== null && (endSlug(link.source) === lit || endSlug(link.target) === lit);
    instance
      .width(container.clientWidth)
      .height(container.clientHeight)
      .nodeId("slug")
      .nodeLabel(() => "")
      .nodeCanvasObject(drawNode)
      .nodePointerAreaPaint((node, color, context) => {
        context.fillStyle = color;
        context.beginPath();
        context.arc(node.x ?? 0, node.y ?? 0, node.radius + 3, 0, TAU);
        context.fill();
      })
      .linkColor((link) => {
        const share = touches(link) ? 15 + 45 * fade : 15 * (lit === null ? 1 : dimmed());
        return `color-mix(in srgb, ${colors.strong} ${share}%, transparent)`;
      })
      .linkWidth((link) => (touches(link) ? 1 : 0.5))
      .minZoom(0.1)
      .maxZoom(8)
      .warmupTicks(80)
      .cooldownTime(4000)
      .d3AlphaDecay(0.03)
      .d3VelocityDecay(0.35)
      .onRenderFramePre(stepFade)
      .onRenderFramePost(drawLabels)
      .onNodeHover((node) => {
        hovered = node?.slug ?? null;
        redraw();
      })
      .onNodeClick((node) => onOpen({ id: node.slug, name: node.name }))
      .onBackgroundClick(() => onClear())
      .onEngineTick(() => {
        if (following && focused === null) fit(0);
      })
      .onEngineStop(() => {
        following = false;
      });
    instance.d3Force("charge")?.strength(-48).distanceMax(280);
    instance.d3Force("link")?.distance(34);
    instance.d3Force("gravity", gravity(0.09));
    instance.graphData({ nodes, links: data.edges.map((edge) => ({ ...edge })) });
  };

  return {
    select,
    fit: () => fit(),
    zoomBy: (factor) => {
      if (graph !== null) graph.zoom(graph.zoom() * factor, 250);
    },
    attach: (container) => {
      if (container === null) return undefined;
      let disposed = false;
      void import("force-graph").then(({ default: Graph }) => {
        if (!disposed) start(Graph, container);
      });
      const stopResize = observeResize(container, ([entry]) => {
        if (entry) graph?.width(entry.contentRect.width).height(entry.contentRect.height);
      });
      const theme = new MutationObserver(() => {
        readColors(container);
        redraw();
      });
      const unsubscribeNames = useHiddenNamesStore.subscribe(redraw);
      theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      return () => {
        disposed = true;
        stopResize();
        theme.disconnect();
        unsubscribeNames();
        graph?._destructor();
        graph = null;
        container.replaceChildren();
      };
    },
  };
}
