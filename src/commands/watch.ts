import * as path from "node:path";
import { execSync, spawn } from "node:child_process";
import * as chokidar from "chokidar";
// @ts-ignore
import blessed from "blessed";
// @ts-ignore
import contrib from "blessed-contrib";
import { analyze } from "../analyzer";
import { computeHealthScore } from "../reporter/health";
import { sendWebhookAlerts } from "../utils/webhooks";
import type { AnalysisCache, AnalysisResult } from "../types/analysis";
import { getLocale, t } from "../utils/i18n";
import { SYMBOLS } from "../utils/terminal";

// ── Monkey-patch pty.js for blessed ───────────────────────────────────
// blessed@0.1.81 hardcodes require('pty.js'). We redirect it to node-pty.
try {
	const nodePty = require("node-pty");
	const Module = require("module");
	const originalRequire = Module.prototype.require;
	Module.prototype.require = function(name: string) {
		if (name === "pty.js") {
			return {
				fork: (shell: string, args: string[], options: any) => {
					return nodePty.spawn(shell, args, options);
				},
			};
		}
		return originalRequire.apply(this, arguments);
	};
} catch (e) {
	// node-pty might not be available
}

// ── Layout Constants ──────────────────────────────────────────────────
const GRID_ROWS = 16;
const GRID_COLS = 12;

// Row spans for each section
const HEALTH_ROW_START = 0;
const HEALTH_ROW_HEIGHT = 2;
const TOP_ROW_START = HEALTH_ROW_START + HEALTH_ROW_HEIGHT; // 2
const TOP_ROW_HEIGHT = 5;
const MID_ROW_START = TOP_ROW_START + TOP_ROW_HEIGHT; // 7
const MID_ROW_HEIGHT = 3;
const BOTTOM_ROW_START = MID_ROW_START + MID_ROW_HEIGHT; // 10
const BOTTOM_ROW_HEIGHT = 5;
const CLOCK_ROW_START = BOTTOM_ROW_START + BOTTOM_ROW_HEIGHT; // 15
const CLOCK_ROW_HEIGHT = GRID_ROWS - CLOCK_ROW_START; // 1

// Column spans
const HALF_COLS = GRID_COLS / 2; // 6

// ── Viewport Constants ────────────────────────────────────────────────
// PANEL_ROW_MIN/MAX define the visible viewport in grid rows
const PANEL_ROW_MIN = 2;  // below health bar
const PANEL_ROW_MAX = 15; // above clock bar
const VIEWPORT_ROWS = PANEL_ROW_MAX - PANEL_ROW_MIN; // 13 rows visible

// ── Display Constants ─────────────────────────────────────────────────
const HOTSPOT_FILE_MAX_LEN = 40;
const HOTSPOT_FILE_TAIL_LEN = 37;
const MAX_VISIBLE_HOTSPOTS = 5;
const MAX_VISIBLE_ISSUES = 40;
const MAX_COMPLEXITY_HISTORY = 10;
const MAX_GIT_COMMITS = 3;
const MAX_COCPIT_LOG_LINES = 120;

// ── Timing Constants ──────────────────────────────────────────────────
const BLINK_INTERVAL_MS = 500;
const DEBOUNCE_DELAY_MS = 700;

// ── Watcher Constants ─────────────────────────────────────────────────
const WATCHER_POLL_INTERVAL_MS = 1000;
const WATCHER_BINARY_INTERVAL_MS = 3000;
const WATCHER_IGNORED_PATTERNS = [
	"**/node_modules/**",
	"**/.git/**",
	"**/dist/**",
	"**/build/**",
	"**/coverage/**",
	"**/.codepulse-report/**",
	"**/*.min.js",
];
const SUPPORTED_EXTENSIONS = [
	".ts",
	".tsx",
	".js",
	".jsx",
	".py",
	".rs",
	".java",
	".cpp",
	".c",
	".cs",
	".lua",
	".css",
	".scss",
	".html",
];

// ── Allowed codepulse commands in the cocpit terminal ─────────────────
const ALLOWED_COMMANDS = new Set([
	"scan",
	"audit",
	"coupling",
	"heatmap",
	"health-trend",
	"ghost",
	"dead",
	"graph",
	"badge",
	"review",
	"synth",
	"verify",
	"detect-reward-hacking",
	"diff",
	"pr-risk",
	"explain",
	"time-machine",
	"profile",
	"stats",
	"plugins",
	"list",
	"help",
]);

// ── Table Column Widths ───────────────────────────────────────────────
const HOTSPOT_COL_WIDTHS = [40, 10];
const HOTSPOT_COL_SPACING = 3;
const HAZARD_COL_WIDTHS = [10, 20, 40];
const HAZARD_COL_SPACING = 2;

// ── Locale → BCP-47 Mapping ──────────────────────────────────────────
const LOCALE_TO_BCP47: Record<string, string> = {
	en: "en-US",
	ru: "ru-RU",
	ua: "uk-UA",
	cs: "cs-CZ",
	ko: "ko-KR",
	de: "de-DE",
	fr: "fr-FR",
};

// ── Shared State Variables ───────────────────────────────────────────
let currentScore = 100;
let lastGitLogHash = "";

// ── Time Formatting ───────────────────────────────────────────────────
function getBcp47Locale(): string {
	return LOCALE_TO_BCP47[getLocale()] || "en-US";
}

function formatTime(): string {
	const now = new Date();
	const hours = now.getHours();
	const minutes = now.getMinutes();
	const seconds = now.getSeconds();
	const bcp = getBcp47Locale();

	const is12Hour = bcp === "en-US" || bcp === "ko-KR";
	if (is12Hour) {
		const ampm = hours >= 12 ? "PM" : "AM";
		const displayHours = hours % 12 || 12;
		const h = String(displayHours).padStart(2, "0");
		const m = String(minutes).padStart(2, "0");
		const s = String(seconds).padStart(2, "0");
		return `${h}:${m}:${s} ${ampm}`;
	} else {
		const h = String(hours).padStart(2, "0");
		const m = String(minutes).padStart(2, "0");
		const s = String(seconds).padStart(2, "0");
		return `${h}:${m}:${s}`;
	}
}

// ── Dashboard panel references ────────────────────────────────────────

interface DashboardPanels {
	reactorGauge: any;
	cocpitBox: any;
	cocpitLog: any;
	cocpitInput: any;
	telemetryPanel: any;
	complexityChart: any;
	hotspotsTable: any;
	hazardTable: any;
	warpLog: any;
	heatmapBox: any;
	couplingBox: any;
	mcpBox: any;
	clockBar: any;
	screen: any;
}

// ── Panel update functions ────────────────────────────────────────────

function updateTelemetry(panels: DashboardPanels, result: AnalysisResult, score: number): void {
	const errorsCount = result.issues.filter((i) => i.severity === "error").length;
	const warningsCount = result.issues.filter((i) => i.severity === "warning").length;

	panels.telemetryPanel.setContent(`
  {bold}Score:{/bold}   {green-fg}${score}/100{/green-fg}      {bold}Errors:{/bold}   {red-fg}${errorsCount}{/red-fg}
  {bold}Files:{/bold}   {cyan-fg}${result.totalFiles}{/cyan-fg}      {bold}Warnings:{/bold} {yellow-fg}${warningsCount}{/yellow-fg}
  {bold}Lines:{/bold}   {cyan-fg}${result.totalLines}{/cyan-fg}    {bold}AvgComp:{/bold}  {yellow-fg}${result.avgComplexity.toFixed(2)}{/yellow-fg}
		`);
}

function updateComplexityChart(
	panels: DashboardPanels,
	result: AnalysisResult,
	history: number[],
	labels: string[],
): void {
	if (result.avgComplexity > 0) {
		history.push(Number(result.avgComplexity.toFixed(2)));
		labels.push(" ");

		if (history.length > MAX_COMPLEXITY_HISTORY) {
			history.shift();
			labels.shift();
		}
	}

	const dataY = history.length > 0 ? history : [0];
	const dataX = labels.length > 0 ? labels : [" "];

	panels.complexityChart.setData([
		{
			title: "Avg Complexity",
			x: dataX,
			y: dataY,
			style: { line: "yellow" },
		},
	]);
}

function updateHotspots(panels: DashboardPanels, result: AnalysisResult): void {
	let hotspotsData = result.hotspots.slice(0, MAX_VISIBLE_HOTSPOTS).map((h) => [
		h.file.length > HOTSPOT_FILE_MAX_LEN ? `...${h.file.slice(-HOTSPOT_FILE_TAIL_LEN)}` : h.file,
		`${h.score} pts`,
	]);

	if (hotspotsData.length === 0) {
		hotspotsData = [["{green-fg}No hotspots detected ✅{/green-fg}", "-"]];
	}

	panels.hotspotsTable.setData({
		headers: [t("watch.header_file"), t("watch.header_score")],
		data: hotspotsData,
	});
}

function updateHazardLog(panels: DashboardPanels, result: AnalysisResult): void {
	let hazardData = result.issues.slice(0, MAX_VISIBLE_ISSUES).map((i) => {
		const severity = i.severity.toUpperCase();
		const severityColored = severity;

		const loc = i.file === "unknown" ? "global" : path.basename(i.file);
		const lineSuffix = i.line && i.file !== "unknown" ? `:${i.line}` : "";
		const msgCleaned = i.message.replace(/[\r\n]+/g, " ");

		return [severityColored, `${loc}${lineSuffix}`, msgCleaned];
	});

	if (hazardData.length === 0) {
		hazardData = [["{green-fg}OK{/green-fg}", "{green-fg}N/A{/green-fg}", "{green-fg}No issues detected ✅{/green-fg}"]];
	}

	panels.hazardTable.setData({
		headers: [t("watch.header_severity"), t("watch.header_location"), t("watch.header_description")],
		data: hazardData,
	});
}

async function logGitCommits(panels: DashboardPanels, absDir: string): Promise<void> {
	try {
		const latestHash = execSync("git rev-parse --short HEAD", {
			cwd: absDir,
			encoding: "utf-8",
		}).trim();

		if (latestHash === lastGitLogHash) {
			return;
		}
		lastGitLogHash = latestHash;

		const gitCommits = execSync(`git log -n ${MAX_GIT_COMMITS} --format="%h %an: %s"`, {
			cwd: absDir,
			encoding: "utf-8",
		})
			.split("\n")
			.filter(Boolean);

		panels.warpLog.log(`--- ${t("watch.git_header")} ---`);
		for (const commit of gitCommits) {
			panels.warpLog.log(`   ${commit}`);
		}
	} catch {
		panels.warpLog.log(`   ${t("watch.git_unavailable")}`);
	}
}

async function triggerWebhookAlerts(
	panels: DashboardPanels,
	absDir: string,
	result: AnalysisResult,
	score: number,
): Promise<void> {
	if (!result.config?.alerts) return;

	panels.warpLog.log(` ${t("watch.webhook_check")}`);
	const alertLogs = await sendWebhookAlerts(absDir, result, score, result.config);
	for (const log of alertLogs) {
		panels.warpLog.log(`   ${log}`);
	}
}

// ── Dashboard creation ────────────────────────────────────────────────

function createDashboard(screen: any): DashboardPanels {
	const grid = new contrib.grid({ rows: GRID_ROWS, cols: GRID_COLS, screen: screen });

	// ── Health gauge spans full width ─────────────────────────────────
	const reactorGauge = grid.set(HEALTH_ROW_START, 0, HEALTH_ROW_HEIGHT, GRID_COLS, contrib.gauge, {
		label: ` ${t("watch.health_title")}`,
		stroke: "green",
		fill: "white",
	});

	// Override setPercent to center the bar vertically
	reactorGauge.setPercent = function(percent: number) {
		if (!this.ctx) return;
		const c = this.ctx;
		c.strokeStyle = this.options.stroke;
		c.fillStyle = this.options.fill;
		c.clearRect(0, 0, this.canvasSize.width, this.canvasSize.height);
		if (percent < 1.001) {
			percent = percent * 100;
		}
		const width = (percent / 100) * (this.canvasSize.width - 3);

		const barHeight = this.canvasSize.height > 3 ? 2 : 1;
		const y = Math.max(1, Math.floor((this.canvasSize.height - barHeight) / 2));

		c.fillRect(1, y, width, barHeight);

		const textX = 7;
		if (width < textX) {
			c.strokeStyle = "normal";
		}
		if (this.options.showLabel) {
			c.fillText(Math.round(percent) + "%", textX, y + Math.floor(barHeight / 2) + (barHeight === 2 ? 0 : 1));
		}
	};

	// ── Cocpit Terminal: left half of top row ────────────────────────
	const cocpitBox = grid.set(TOP_ROW_START, 0, TOP_ROW_HEIGHT, HALF_COLS, blessed.box, {
		label: ` ${t("watch.cocpit_title")}`,
		tags: true,
		border: { type: "line" },
		style: {
			border: { fg: "cyan" },
		},
	});

	// Output log inside cocpit box
	const cocpitLog = blessed.log({
		parent: cocpitBox,
		top: 0,
		left: 0,
		right: 0,
		bottom: 3,
		tags: true,
		scrollable: true,
		alwaysScroll: true,
		mouse: true,
		keys: true,
		scrollbar: {
			ch: " ",
			style: { bg: "cyan" },
		},
		style: {
			fg: "green",
		},
	});

	// Prompt label + textbox for input
	const cocpitPrompt = blessed.text({
		parent: cocpitBox,
		bottom: 1,
		left: 0,
		width: 14,
		height: 1,
		content: " {cyan-fg}▶ codepulse{/cyan-fg}",
		tags: true,
		style: { fg: "cyan" },
	});
	void cocpitPrompt;

	const cocpitInput = blessed.textbox({
		parent: cocpitBox,
		bottom: 1,
		left: 14,
		right: 1,
		height: 1,
		inputOnFocus: true,
		style: {
			fg: "white",
			bg: "black",
			focus: { fg: "green", bg: "black" },
		},
	});

	blessed.text({
		parent: cocpitBox,
		bottom: 0,
		left: 0,
		right: 0,
		height: 1,
		tags: true,
		content: " {gray-fg}Enter command (e.g. scan, heatmap, coupling) — Tab to focus{/gray-fg}",
		style: { fg: "gray" },
	});

	// ── Telemetry: right half of top row ─────────────────────────────
	const telemetryPanel = grid.set(TOP_ROW_START, HALF_COLS, TOP_ROW_HEIGHT, HALF_COLS, blessed.box, {
		label: `️ ${t("watch.telemetry_title")}`,
		content: `\n  ${t("watch.loading")}`,
		tags: true,
		style: {
			border: { fg: "cyan" },
		},
	});

	const complexityChart = grid.set(MID_ROW_START, 0, MID_ROW_HEIGHT, HALF_COLS, contrib.line, {
		style: { line: "yellow", text: "green", baseline: "black" },
		xLabelPadding: 3,
		xPadding: 5,
		showLegend: false,
		label: ` ${t("watch.complexity_title")}`,
	});

	const hotspotsTable = grid.set(MID_ROW_START, HALF_COLS, MID_ROW_HEIGHT, HALF_COLS, contrib.table, {
		keys: false,
		fg: "white",
		interactive: false,
		label: ` ${t("watch.hotspots_title")}`,
		width: "100%",
		height: "100%",
		border: { type: "line", fg: "cyan" },
		columnSpacing: HOTSPOT_COL_SPACING,
		columnWidth: HOTSPOT_COL_WIDTHS,
	});

	const hazardTable = grid.set(BOTTOM_ROW_START, 0, BOTTOM_ROW_HEIGHT, HALF_COLS, contrib.table, {
		keys: true,
		fg: "white",
		selectedFg: "black",
		selectedBg: "cyan",
		interactive: true,
		label: `️ ${t("watch.hazard_title")}`,
		width: "100%",
		height: "100%",
		border: { type: "line", fg: "red" },
		columnSpacing: HAZARD_COL_SPACING,
		columnWidth: HAZARD_COL_WIDTHS,
	});

	const warpLog = grid.set(BOTTOM_ROW_START, HALF_COLS, BOTTOM_ROW_HEIGHT, HALF_COLS, blessed.log, {
		label: ` ${t("watch.warp_title")}`,
		border: { type: "line", fg: "green" },
		tags: true,
		scrollable: true,
		alwaysScroll: true,
		mouse: true,
		scrollbar: {
			ch: " ",
			style: { bg: "green" },
		},
		style: {
			fg: "white",
		},
	});

	// ── NEW PANELS: Heatmap & Coupling (Initially hidden/Row 15) ────────
	const heatmapBox = grid.set(15, 0, 5, HALF_COLS, blessed.box, {
		label: " Heatmap Analysis ",
		border: { type: "line", fg: "yellow" },
		tags: true,
		content: "\n  {yellow-fg}Heatmap data will appear here during deep scans...{/yellow-fg}",
	});

	const couplingBox = grid.set(15, HALF_COLS, 5, HALF_COLS, blessed.box, {
		label: " Temporal Coupling ",
		border: { type: "line", fg: "magenta" },
		tags: true,
		content: "\n  {magenta-fg}Hidden dependencies and coupling metrics...{/magenta-fg}",
	});

	const mcpBox = grid.set(20, 0, 5, GRID_COLS, blessed.box, {
		label: " Model Context Protocol (MCP) ",
		border: { type: "line", fg: "blue" },
		tags: true,
		content: "\n  {blue-fg}MCP Server Status: {green-fg}ACTIVE{/green-fg} - Listening for AI agent requests...{/blue-fg}",
	});

	const clockBar = grid.set(CLOCK_ROW_START, 0, CLOCK_ROW_HEIGHT, GRID_COLS, blessed.box, {
		tags: true,
		align: "center",
		valign: "middle",
		style: {
			fg: "white",
			bold: true,
		},
	});

	return {
		reactorGauge,
		cocpitBox,
		cocpitLog,
		cocpitInput,
		telemetryPanel,
		complexityChart,
		hotspotsTable,
		hazardTable,
		warpLog,
		heatmapBox,
		couplingBox,
		mcpBox,
		clockBar,
		screen,
	};
}

// ── Strip ANSI escape codes ───────────────────────────────────────────
// eslint-disable-next-line no-control-regex
const ANSI_STRIP_RE = /\x1B\[[0-9;]*[mGKHF]/g;
function stripAnsi(str: string): string {
	return str.replace(ANSI_STRIP_RE, "");
}

// ── Cocpit Terminal: run a codepulse sub-command ──────────────────────
function runCocpitCommand(
	panels: DashboardPanels,
	absDir: string,
	rawInput: string,
	screen: any,
): void {
	const trimmed = rawInput.trim();
	if (!trimmed) return;

	const parts = trimmed.split(/\s+/);
	const cmd = parts[0].toLowerCase();
	const args = parts.slice(1);

	let binaryArgs: string[];
	let binaryCmd: string;

	try {
		const localBin = path.resolve(__dirname, "../../dist/index.js");
		require.resolve(localBin);
		binaryCmd = process.execPath;
		binaryArgs = [localBin, cmd, ...args];
	} catch {
		binaryCmd = "codepulse";
		binaryArgs = [cmd, ...args];
	}

	if (!ALLOWED_COMMANDS.has(cmd)) {
		panels.cocpitLog.log(`{red-fg}✗ Unknown command: "${cmd}"{/red-fg}`);
		panels.cocpitLog.log(`{gray-fg}  Available: ${[...ALLOWED_COMMANDS].join(", ")}{/gray-fg}`);
		screen.render();
		return;
	}

	panels.cocpitLog.log(`{cyan-fg}▶ codepulse ${trimmed}{/cyan-fg}`);
	screen.render();

	const child = spawn(binaryCmd, binaryArgs, {
		cwd: absDir,
		env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
		stdio: ["ignore", "pipe", "pipe"],
	});

	const lines: string[] = [];

	const handleData = (data: Buffer) => {
		const raw = stripAnsi(data.toString());
		const newLines = raw.split("\n");
		for (const line of newLines) {
			const trimLine = line.trimEnd();
			if (!trimLine) continue;
			lines.push(trimLine);
			if (lines.length > MAX_COCPIT_LOG_LINES) lines.shift();
			panels.cocpitLog.log(`{white-fg}${trimLine}{/white-fg}`);
		}
		screen.render();
	};

	child.stdout.on("data", handleData);
	child.stderr.on("data", handleData);

	child.on("close", (code) => {
		if (code === 0) {
			panels.cocpitLog.log(`{green-fg}✓ Done (exit 0){/green-fg}`);
		} else {
			panels.cocpitLog.log(`{yellow-fg}⚠ Exited with code ${code}{/yellow-fg}`);
		}
		screen.render();
	});

	child.on("error", (err) => {
		panels.cocpitLog.log(`{red-fg}✗ Error: ${err.message}{/red-fg}`);
		screen.render();
	});
}

// ── PanelLayout type ──────────────────────────────────────────────────
interface PanelLayout {
	row: number;         // logical row in the infinite grid
	col: number;
	rowSpan: number;
	colSpan: number;
	isCollapsed: boolean;
	prevRowSpan: number;
	isClosed: boolean;
	isTerminal?: boolean; // true for bash terminal panels
}

// ── Main entry ────────────────────────────────────────────────────────

export async function runWatch(dir: string, opts: any = {}) {
	const absDir = path.resolve(dir);

	let isAnalyzing = false;
	let lastResult: AnalysisResult | null = null;
	let debounceTimer: NodeJS.Timeout | null = null;

	// ── Viewport state (infinite Niri-like scrolling) ────────────────
	// viewportRowOffset is the logical scroll position in grid rows.
	// Panel logical rows are in the range [2, ∞). The visible viewport
	// maps logical rows [2+offset, 2+offset+VIEWPORT_ROWS] → screen rows [2, 15].
	let viewportRowOffset = 0;

	// ── Terminal counter for unique IDs ──────────────────────────────
	let termCounter = 0;

	// ── Performance: last rendered time string ───────────────────────
	let lastTimeStr = "";

	const cache: AnalysisCache = {
		fileNodes: new Map(),
	};

	// 1. Initialize Blessed Screen
	const screen = blessed.screen({
		smartCSR: true,
		forceUnicode: true,
		fullUnicode: true,
		mouse: true,
		keys: true,
		title: ` ${t("watch.title")}`,
		cursor: {
			artificial: true,
			shape: "line",
			blink: true,
			color: "cyan",
		},
	});

	// 2. Create Dashboard
	const panels = createDashboard(screen);

	// ── Panel navigation and dynamic adjustment state ────────────────
	// panelKeys: ordered list of all known panel keys (max 9 for 1-9)
	const panelKeys: string[] = ["cocpit", "telemetry", "complexity", "hotspots", "hazard", "warp", "heatmap", "coupling", "mcp"];
	let activePanelIdx = 0;
	let activePanelKey = "cocpit";

	let addPending = false;
	let swapPending = false;

	const panelLayouts: Record<string, PanelLayout> = {
		cocpit:     { row: 2,  col: 0, rowSpan: 5, colSpan: 6, isCollapsed: false, prevRowSpan: 5, isClosed: false },
		telemetry:  { row: 2,  col: 6, rowSpan: 5, colSpan: 6, isCollapsed: false, prevRowSpan: 5, isClosed: false },
		complexity: { row: 7,  col: 0, rowSpan: 3, colSpan: 6, isCollapsed: false, prevRowSpan: 3, isClosed: false },
		hotspots:   { row: 7,  col: 6, rowSpan: 3, colSpan: 6, isCollapsed: false, prevRowSpan: 3, isClosed: false },
		hazard:     { row: 10, col: 0, rowSpan: 5, colSpan: 6, isCollapsed: false, prevRowSpan: 5, isClosed: false },
		warp:       { row: 10, col: 6, rowSpan: 5, colSpan: 6, isCollapsed: false, prevRowSpan: 5, isClosed: false },
		heatmap:    { row: 15, col: 0, rowSpan: 5, colSpan: 6, isCollapsed: false, prevRowSpan: 5, isClosed: true },
		coupling:   { row: 15, col: 6, rowSpan: 5, colSpan: 6, isCollapsed: false, prevRowSpan: 5, isClosed: true },
		mcp:        { row: 20, col: 0, rowSpan: 5, colSpan: 12, isCollapsed: false, prevRowSpan: 5, isClosed: true },
	};

	const defaultBorderColors: Record<string, string> = {
		cocpit: "cyan",
		telemetry: "cyan",
		complexity: "cyan",
		hotspots: "cyan",
		hazard: "red",
		warp: "green",
		heatmap: "yellow",
		coupling: "magenta",
		mcp: "blue",
	};

	const widgets: Record<string, any> = {
		cocpit: panels.cocpitBox,
		telemetry: panels.telemetryPanel,
		complexity: panels.complexityChart,
		hotspots: panels.hotspotsTable,
		hazard: panels.hazardTable,
		warp: panels.warpLog,
		heatmap: panels.heatmapBox,
		coupling: panels.couplingBox,
		mcp: panels.mcpBox,
	};

	// ── Helpers ──────────────────────────────────────────────────────

	/** Returns true if the currently focused widget is a terminal or the cocpit input. */
	const isInputFocused = (): boolean => {
		if (!screen.focused) return false;
		if (screen.focused === panels.cocpitInput) return true;
		for (const key of panelKeys) {
			const layout = panelLayouts[key];
			if (layout?.isTerminal && widgets[key] && screen.focused === widgets[key]) return true;
		}
		return false;
	};

	const updatePanelBorders = (activeKey: string) => {
		for (const [key, widget] of Object.entries(widgets)) {
			if (!widget) continue;
			if (!widget.style) widget.style = {};
			if (!widget.style.border) widget.style.border = {};

			if (key === activeKey) {
				widget.style.border.fg = "yellow";
			} else {
				widget.style.border.fg = defaultBorderColors[key] ?? "cyan";
			}
		}
	};

	const updateStatusBar = (activeKey: string) => {
		const timeStr = formatTime();
		const bcp47 = getBcp47Locale();
		const dateStr = new Date().toLocaleDateString(bcp47, {
			weekday: "short",
			month: "short",
			day: "numeric",
		});

		const panelLabel = (key: string): string => {
			if (panelLayouts[key]?.isTerminal) {
				return `Terminal ${key.replace("term_", "")}`;
			}
			const names: Record<string, string> = {
				cocpit: t("watch.cocpit_title"),
				telemetry: t("watch.telemetry_title"),
				complexity: t("watch.complexity_title"),
				hotspots: t("watch.hotspots_title"),
				hazard: t("watch.hazard_title"),
				warp: t("watch.warp_title"),
				heatmap: "Heatmap Analysis",
				coupling: "Temporal Coupling",
				mcp: "Model Context (MCP)",
			};
			return names[key] || key;
		};

		const currentName = activeKey ? panelLabel(activeKey) : "{gray-fg}None (Global Scroll Mode){/gray-fg}";
		const layout = activeKey ? panelLayouts[activeKey] : null;

		let leftSide = "";
		if (addPending) {
			const closed: string[] = [];
			for (let i = 0; i < panelKeys.length; i++) {
				const k = panelKeys[i];
				if (panelLayouts[k].isClosed) {
					closed.push(`${i + 1}: ${panelLabel(k)}`);
				}
			}
			leftSide = `{bold}{yellow-fg}[ADD MODE]{/yellow-fg} Press 1-9: Restore {white-fg}│{/white-fg} h: List {white-fg}│{/white-fg} t: Terminal {white-fg}│{/white-fg} Esc: Cancel{/bold}`;
		} else if (swapPending) {
			const visible: string[] = [];
			for (let i = 0; i < panelKeys.length; i++) {
				const k = panelKeys[i];
				if (!panelLayouts[k].isClosed && k !== activeKey) {
					visible.push(`${i + 1}: ${panelLabel(k)}`);
				}
			}
			leftSide = `{bold}{yellow-fg}[SWAP MODE]{/yellow-fg} Press 1-9 to swap with: ${visible.join(", ")} {white-fg}│{/white-fg} Esc: Cancel{/bold}`;
		} else {
			const statusText = layout?.isCollapsed
				? `{bold}{red-fg}Collapsed{/red-fg}{/bold}`
				: `{gray-fg}H:${layout?.rowSpan ?? "-"} W:${layout?.colSpan ?? "-"} Scroll:${viewportRowOffset}{/gray-fg}`;
			leftSide = `{bold}{yellow-fg}Active:{/yellow-fg} ${currentName}{/bold} [${statusText}] {gray-fg}│{/gray-fg} {white-fg}Tab: Cycle {gray-fg}│{/gray-fg} Esc: Deselect {gray-fg}│{/gray-fg} c: Collapse {gray-fg}│{/gray-fg} +/-: H {gray-fg}│{/gray-fg} [ / ]: W {gray-fg}│{/gray-fg} a: Add/Terminal {gray-fg}│{/gray-fg} Alt+↑↓: Scroll{/white-fg}`;
		}

		const rightSide = `{bold}{magenta-fg}${timeStr}{/magenta-fg}{/bold}  {gray-fg}│{/gray-fg}  {cyan-fg}${dateStr}{/cyan-fg}`;

		panels.clockBar.setContent(` ${leftSide}   {gray-fg}│{/gray-fg}   ${rightSide}`);
	};

	// ── applyLayouts: maps logical positions → screen positions ──────
	// Implements viewport clipping for the infinite Niri-like scroll.
	// Logical row: panel's position in the infinite grid (min=2).
	// Screen row: where it renders on screen (min=2, max=15).
	const applyLayouts = () => {
		for (const [key, layout] of Object.entries(panelLayouts)) {
			const widget = widgets[key];
			if (!widget) continue;

			if (layout.isClosed) {
				widget.hide();
				continue;
			}

			const logicalRow = layout.row;
			const logicalRowSpan = layout.isCollapsed ? 2 : layout.rowSpan;

			// Translate logical row to screen row using current viewport offset
			const screenRow = logicalRow - viewportRowOffset;
			const screenRowEnd = screenRow + logicalRowSpan;

			// Clip to [PANEL_ROW_MIN, PANEL_ROW_MAX]
			if (screenRowEnd <= PANEL_ROW_MIN || screenRow >= PANEL_ROW_MAX) {
				// Fully outside viewport — hide
				widget.hide();
				continue;
			}

			widget.show();

			const finalRow = Math.max(screenRow, PANEL_ROW_MIN);
			const finalEnd = Math.min(screenRowEnd, PANEL_ROW_MAX);
			const finalRowSpan = finalEnd - finalRow;

			if (finalRowSpan <= 0) {
				widget.hide();
				continue;
			}

			const topPct = Math.round((finalRow * 100) / GRID_ROWS) + "%";
			const leftPct = Math.round((layout.col * 100) / GRID_COLS) + "%";
			const widthPct = Math.round((layout.colSpan * 100) / GRID_COLS) + "%";
			const heightPct = Math.round((finalRowSpan * 100) / GRID_ROWS) + "%";

			widget.top = topPct;
			widget.position.top = topPct;
			widget.left = leftPct;
			widget.position.left = leftPct;
			widget.width = widthPct;
			widget.position.width = widthPct;
			widget.height = heightPct;
			widget.position.height = heightPct;

			if (key === "cocpit") {
				for (const child of widget.children || []) {
					if (child !== panels.cocpitLog) {
						child.hidden = layout.isCollapsed;
					}
				}
				if (layout.isCollapsed) {
					panels.cocpitLog.bottom = 0;
					panels.cocpitLog.position.bottom = 0;
				} else {
					panels.cocpitLog.bottom = 3;
					panels.cocpitLog.position.bottom = 3;
				}
			}
		}

		screen.render();
	};

	const setActivePanel = (key: string | null) => {
		if (key === null) {
			const prevKey = activePanelKey;
			activePanelKey = "";
			activePanelIdx = -1;
			updatePanelBorders("");
			updateStatusBar("");
			
			// Forcefully blur everything to return to Global Scroll Mode
			if (screen.focused) {
				const focused: any = screen.focused;
				if (typeof focused.blur === "function") focused.blur();
			}

			// Explicitly disable all terminals and pause their PTYs
			for (const k of panelKeys) {
				const w = widgets[k];
				if (w && panelLayouts[k]?.isTerminal) {
					try {
						w.interactive = false;
						if (typeof w.blur === "function") w.blur();
						// Pause the PTY to stop it from consuming input or emitting data
						if (w.pty && typeof w.pty.pause === "function") w.pty.pause();
						if (w.term && typeof w.term.pause === "function") w.term.pause();
					} catch (e) { /* ignore */ }
				}
			}

			// Clear screen focus state completely
			if (typeof (screen as any).unfocus === "function") (screen as any).unfocus();
			screen.focused = null;
			// @ts-ignore - internal blessed property
			screen._focused = null;

			if (prevKey) {
				panels.warpLog.log(` {gray-fg}Global Scroll Mode activated (Esc). PageUp/PageDown now scroll the v-port.{/gray-fg}`);
			}
			
			// Re-render and ensure keys are not swallowed by old focus
			screen.render();
			return;
		}

		const idx = panelKeys.indexOf(key);
		if (idx !== -1) {
			activePanelIdx = idx;
		}
		activePanelKey = key;
		updatePanelBorders(key);
		updateStatusBar(key);

		const layout = panelLayouts[key];

		if (layout?.isTerminal) {
			// Focus the terminal widget so it captures keyboard input
			const widget = widgets[key];
			if (widget && !layout.isCollapsed && !layout.isClosed) {
				widget.interactive = true;
				// Resume PTY when terminal gains focus
				if (widget.term && typeof widget.term.resume === "function") widget.term.resume();
				if (widget.pty && typeof widget.pty.resume === "function") widget.pty.resume();
				widget.focus();
			}
		} else if (key === "cocpit") {
			if (layout && !layout.isCollapsed && !layout.isClosed) {
				panels.cocpitInput.focus();
			}
		} else {
			if (screen.focused === panels.cocpitInput) {
				panels.cocpitInput.cancel();
			}
			const widget = widgets[key];
			if (widget) widget.focus();
		}

		screen.render();
	};

	const toggleCollapse = (key: string) => {
		const layout = panelLayouts[key];
		if (!layout) return;

		if (layout.isCollapsed) {
			layout.rowSpan = layout.prevRowSpan;
			layout.isCollapsed = false;
		} else {
			layout.prevRowSpan = layout.rowSpan;
			layout.isCollapsed = true;
		}
		applyLayouts();
		updateStatusBar(key);
	};

	const findNextVisiblePanel = (startIdx: number): string | null => {
		for (let i = 0; i < panelKeys.length; i++) {
			const idx = (startIdx + i) % panelKeys.length;
			const key = panelKeys[idx];
			if (!panelLayouts[key].isClosed) {
				return key;
			}
		}
		return null;
	};

	const navigateFocus = (dir: "up" | "down" | "left" | "right") => {
		const startKey = (screen.focused === panels.cocpitInput) ? "cocpit" : (activePanelKey || "cocpit");

		if (screen.focused === panels.cocpitInput) {
			if (typeof (panels.cocpitInput as any)._done === "function") {
				// Cancel input to return keys back to global
				panels.cocpitInput.cancel();
			}
		}

		const current = panelLayouts[startKey];
		if (!current) return;

		const currentCenterRow = current.row + current.rowSpan / 2;
		const currentCenterCol = current.col + current.colSpan / 2;

		let bestKey: string | null = null;
		let minDistance = Infinity;

		for (const key of panelKeys) {
			if (key === startKey) continue;
			const layout = panelLayouts[key];
			if (!layout || layout.isClosed) continue;

			const centerRow = layout.row + layout.rowSpan / 2;
			const centerCol = layout.col + layout.colSpan / 2;

			let isValid = false;
			if (dir === "right") {
				isValid = centerCol > currentCenterCol + 0.1;
			} else if (dir === "left") {
				isValid = centerCol < currentCenterCol - 0.1;
			} else if (dir === "down") {
				isValid = centerRow > currentCenterRow + 0.1;
			} else if (dir === "up") {
				isValid = centerRow < currentCenterRow - 0.1;
			}

			if (isValid) {
				const dRow = centerRow - currentCenterRow;
				const dCol = centerCol - currentCenterCol;
				const distance = dRow * dRow + dCol * dCol;
				if (distance < minDistance) {
					minDistance = distance;
					bestKey = key;
				}
			}
		}

		if (bestKey) {
			setActivePanel(bestKey);
		} else {
			if (startKey === "cocpit") {
				setActivePanel("cocpit");
			}
		}
	};

	const closePanel = (key: string) => {
		const layout = panelLayouts[key];
		if (!layout) return;

		// If it's a dynamically spawned terminal, destroy it
		if (layout.isTerminal) {
			const widget = widgets[key];
			if (widget) {
				try { widget.terminate?.(); } catch { /* ignore */ }
				widget.hide();
				widget.destroy?.();
			}
			delete widgets[key];
			delete panelLayouts[key];
			delete defaultBorderColors[key];
			const kIdx = panelKeys.indexOf(key);
			if (kIdx !== -1) panelKeys.splice(kIdx, 1);

			const nextKey = findNextVisiblePanel(activePanelIdx);
			if (nextKey) {
				setActivePanel(nextKey);
			}
			applyLayouts();
			return;
		}

		layout.isClosed = true;
		const widget = widgets[key];
		if (widget) {
			widget.hide();
		}

		const nextKey = findNextVisiblePanel(activePanelIdx + 1);
		if (nextKey) {
			setActivePanel(nextKey);
		} else {
			screen.render();
		}
		applyLayouts();
	};

	// ── Collision detection ──────────────────────────────────────────
	// Bottom boundary removed for infinite scroll support.
	const hasCollision = (
		activeKey: string,
		nextRow: number,
		nextCol: number,
		nextRowSpan: number,
		nextColSpan: number,
	): boolean => {
		// Fixed boundary checks
		if (nextRow < PANEL_ROW_MIN) return true;
		// No lower boundary — infinite scroll allowed
		if (nextCol < 0) return true;
		if (nextCol + nextColSpan > GRID_COLS) return true;

		const activeLayout = panelLayouts[activeKey];
		const isCollapsed = activeLayout?.isCollapsed || false;
		const thisRowSpan = isCollapsed ? 2 : nextRowSpan;

		for (const [otherKey, otherLayout] of Object.entries(panelLayouts)) {
			if (otherKey === activeKey) continue;
			if (otherLayout.isClosed) continue;

			const otherRow = otherLayout.row;
			const otherCol = otherLayout.col;
			const otherRowSpan = otherLayout.isCollapsed ? 2 : otherLayout.rowSpan;
			const otherColSpan = otherLayout.colSpan;

			const rowOverlap = Math.max(nextRow, otherRow) < Math.min(nextRow + thisRowSpan, otherRow + otherRowSpan);
			const colOverlap = Math.max(nextCol, otherCol) < Math.min(nextCol + nextColSpan, otherCol + otherColSpan);

			if (rowOverlap && colOverlap) {
				return true;
			}
		}

		return false;
	};

	// ── Find a free logical grid slot below current panels ───────────
	const findFreeSlot = (rowSpan: number, colSpan: number): { row: number; col: number } => {
		// Prefer starting search from the current viewport top
		const startRow = Math.max(PANEL_ROW_MIN, viewportRowOffset + PANEL_ROW_MIN);

		// Scan downwards, IGNORING closed panels to allow spawning in gaps (like where heatmap/mcp would be)
		for (let row = startRow; row < startRow + 100; row++) {
			for (let col = 0; col <= GRID_COLS - colSpan; col++) {
				let occupied = false;
				outer: for (const [, layout] of Object.entries(panelLayouts)) {
					if (layout.isClosed) continue; // FIX: Ignore closed panels for spawn scanning
					const otherRowSpan = layout.isCollapsed ? 2 : layout.rowSpan;
					const rOvlp = Math.max(row, layout.row) < Math.min(row + rowSpan, layout.row + otherRowSpan);
					const cOvlp = Math.max(col, layout.col) < Math.min(col + colSpan, layout.col + layout.colSpan);
					if (rOvlp && cOvlp) {
						occupied = true;
						break outer;
					}
				}
				if (!occupied) return { row, col };
			}
		}

		// Fallback: search from top
		for (let row = PANEL_ROW_MIN; row < startRow; row++) {
			for (let col = 0; col <= GRID_COLS - colSpan; col++) {
				let occupied = false;
				outer: for (const [, layout] of Object.entries(panelLayouts)) {
					if (layout.isClosed) continue;
					const otherRowSpan = layout.isCollapsed ? 2 : layout.rowSpan;
					const rOvlp = Math.max(row, layout.row) < Math.min(row + rowSpan, layout.row + otherRowSpan);
					const cOvlp = Math.max(col, layout.col) < Math.min(col + colSpan, layout.col + layout.colSpan);
					if (rOvlp && cOvlp) {
						occupied = true;
						break outer;
					}
				}
				if (!occupied) return { row, col };
			}
		}

		return { row: PANEL_ROW_MIN + 300, col: 0 };
	};

	// ── Spawn a new bash terminal panel ──────────────────────────────
	const spawnTerminal = () => {
		termCounter++;
		const termId = `term_${termCounter}`;

		// Find a free slot
		const { row, col } = findFreeSlot(5, 6);

		let termWidget: any;
		try {
			// Create the blessed terminal widget
			termWidget = blessed.terminal({
				parent: screen,
				label: ` Terminal ${termCounter} (bash) `,
				// Layout is controlled by applyLayouts(), but we provide defaults to avoid fullscreen flicker
				top: "0%",
				left: "0%",
				width: "50%",
				height: "50%",
				border: { type: "line" },
				style: {
					border: { fg: "magenta" },
					focus: { border: { fg: "yellow" } },
				},
				shell: "bash",
				args: [],
				env: process.env,
				cwd: absDir,
				screenKeys: false, // Don't let terminal swallow all screen keys
				mouse: true,
				scrollback: 500,
			});

			// Escape to exit terminal focus and enter Global Scroll Mode
			termWidget.key(["escape"], () => {
				setActivePanel(null);
			});
		} catch (err) {
			// Fallback if node-pty is missing or terminal fails to init
			termWidget = blessed.box({
				parent: screen,
				label: ` Terminal ${termCounter} (ERROR) `,
				top: "0%",
				left: "0%",
				width: "50%",
				height: "37%",
				border: { type: "line" },
				style: {
					border: { fg: "red" },
				},
				content: `{red-fg}Failed to start terminal:{/red-fg}\n${err instanceof Error ? err.message : String(err)}\n\n{yellow-fg}Ensure 'node-pty' is installed and your environment supports pty.{/yellow-fg}`,
				tags: true,
			});
		}

		panelLayouts[termId] = {
			row,
			col,
			rowSpan: 5,
			colSpan: 6,
			isCollapsed: false,
			prevRowSpan: 5,
			isClosed: false,
			isTerminal: true,
		};
		defaultBorderColors[termId] = "gray"; // Use gray for inactive terminals
		widgets[termId] = termWidget;
		panelKeys.push(termId);

		// Click to focus
		const handleTermClick = () => {
			if (panelLayouts[termId]?.isClosed) return;
			setActivePanel(termId);
		};
		termWidget.on("click", handleTermClick);
		termWidget.on("element click", handleTermClick);

		// When terminal exits, mark as closed
		termWidget.on("exit", () => {
			if (panelLayouts[termId]) panelLayouts[termId].isClosed = true;
			termWidget.hide();
			const nextKey = findNextVisiblePanel(panelKeys.indexOf(termId));
			if (nextKey) setActivePanel(nextKey);
			applyLayouts();
		});

		// Only scroll the viewport if the new terminal is completely off-screen
		const targetScreenRow = row - viewportRowOffset;
		const targetScreenEnd = targetScreenRow + 5; // rowSpan 5
		if (targetScreenEnd <= PANEL_ROW_MIN || targetScreenRow >= PANEL_ROW_MAX) {
			viewportRowOffset = Math.max(0, row - PANEL_ROW_MIN);
		}

		applyLayouts();
		addPending = false;
		setActivePanel(termId);
	};

	// ── Mouse Click / Element Click Handlers ──────────────────────────
	for (const [key, widget] of Object.entries(widgets)) {
		if (!widget) continue;

		widget.options.clickable = true;
		widget.clickable = true;

		const handleWidgetClick = () => {
			if (panelLayouts[key].isClosed) return;
			if (screen.focused === panels.cocpitInput) {
				if (typeof (panels.cocpitInput as any)._done === "function") {
					panels.cocpitInput.cancel();
				}
			}
			setActivePanel(key);
		};

		widget.on("click", handleWidgetClick);
		widget.on("element click", handleWidgetClick);

		if (widget.children) {
			for (const child of widget.children) {
				child.options.clickable = true;
				child.clickable = true;
				child.on("click", handleWidgetClick);
				child.on("element click", handleWidgetClick);
			}
		}
	}

	// ── Cocpit Terminal keyboard handling ──────────────────────────────
	panels.cocpitInput.on("focus", () => {
		panels.cocpitInput.readInput();
	});
	panels.cocpitInput.on("cancel", () => {
		setActivePanel(null);
	});

	panels.cocpitInput.on("submit", (value: string) => {
		panels.cocpitInput.clearValue();
		runCocpitCommand(panels, absDir, value, screen);
		setTimeout(() => {
			panels.cocpitInput.focus();
			screen.render();
		}, 50);
	});

	// ── Tab: cycle focus across panels ───────────────────────────────
	screen.key(["tab"], () => {
		if (screen.focused === panels.cocpitInput) {
			if (typeof (panels.cocpitInput as any)._done === "function") {
				panels.cocpitInput.cancel();
			}
			const nextKey = findNextVisiblePanel(panelKeys.indexOf("cocpit") + 1);
			if (nextKey) {
				setActivePanel(nextKey);
			}
			return;
		}
		// Unfocus any terminal
		for (const key of panelKeys) {
			if (panelLayouts[key]?.isTerminal && widgets[key] && screen.focused === widgets[key]) {
				widgets[key].blur?.();
				break;
			}
		}
		const nextKey = findNextVisiblePanel(activePanelIdx + 1);
		if (nextKey) {
			setActivePanel(nextKey);
		}
	});

	// ── Ctrl+T: universal "exit terminal focus" shortcut ─────────────
	screen.key(["C-t"], () => {
		for (const key of panelKeys) {
			if (panelLayouts[key]?.isTerminal && widgets[key] && screen.focused === widgets[key]) {
				widgets[key].blur?.();
				break;
			}
		}
		if (screen.focused === panels.cocpitInput) {
			if (typeof (panels.cocpitInput as any)._done === "function") {
				panels.cocpitInput.cancel();
			}
		}
		const nextKey = findNextVisiblePanel(activePanelIdx + 1);
		if (nextKey) setActivePanel(nextKey);
	});

	// Enter/i focuses the input box if on cocpit panel
	screen.key(["enter", "i"], () => {
		if (isInputFocused()) return;
		if (activePanelKey === "cocpit") {
			const layout = panelLayouts.cocpit;
			if (layout && !layout.isCollapsed && !layout.isClosed) {
				panels.cocpitInput.focus();
				screen.render();
			}
		}
	});

	// ── Escape: cancel modes or deselect current panel ─────────────
	screen.key(["escape"], (_ch: string, _key: any) => {
		if (isInputFocused()) return;

		if (addPending || swapPending) {
			addPending = false;
			swapPending = false;
			updateStatusBar(activePanelKey);
			screen.render();
		} else if (activePanelKey !== "") {
			// Deselect current panel, enter Global Scroll Mode
			setActivePanel(null);
		}
	});

	// ── Viewport scrolling: mouse wheel ──────────────────────────────
	screen.on("mouse", (data: any) => {
		if (data.action !== "wheeldown" && data.action !== "wheelup") return;

		// If focused on a terminal, check if mouse is actually over it.
		// If NOT over it, we scroll the global viewport even if focus is on terminal.
		const focused: any = screen.focused;
		if (focused && focused.term) { // terminal widgets have a .term property
			const { aleft, atop, awidth, aheight } = focused;
			const isOver = data.x >= aleft && data.x < aleft + awidth &&
			               data.y >= atop && data.y < atop + aheight;
			if (isOver) return; // Let terminal handle its own scroll
		}

		if (data.action === "wheeldown") {
			viewportRowOffset = Math.max(0, viewportRowOffset + 1);
			updateStatusBar(activePanelKey);
			applyLayouts();
		} else if (data.action === "wheelup") {
			viewportRowOffset = Math.max(0, viewportRowOffset - 1);
			updateStatusBar(activePanelKey);
			applyLayouts();
		}
	});

	// ── PageUp / PageDown: viewport scrolling ────────────────────────
	screen.key(["pageup", "M-pageup"], (_ch: string, key: any) => {
		// M-pageup (Alt+PageUp) always scrolls the viewport.
		// Plain PageUp only scrolls if NOT focused on a terminal.
		if (key.name === "pageup" && !key.meta) {
			if (activePanelKey === "cocpit" || screen.focused === panels.cocpitInput) {
				panels.cocpitLog.scroll(-5);
				screen.render();
				return;
			}
			for (const k of panelKeys) {
				if (panelLayouts[k]?.isTerminal && screen.focused === widgets[k]) return;
			}
		}
		viewportRowOffset = Math.max(0, viewportRowOffset - 3);
		updateStatusBar(activePanelKey);
		applyLayouts();
	});

	screen.key(["pagedown", "M-pagedown"], (_ch: string, key: any) => {
		if (key.name === "pagedown" && !key.meta) {
			if (activePanelKey === "cocpit" || screen.focused === panels.cocpitInput) {
				panels.cocpitLog.scroll(5);
				screen.render();
				return;
			}
			for (const k of panelKeys) {
				if (panelLayouts[k]?.isTerminal && screen.focused === widgets[k]) return;
			}
		}
		viewportRowOffset = Math.max(0, viewportRowOffset + 3);
		updateStatusBar(activePanelKey);
		applyLayouts();
	});

	// Universal Pane Navigation with Alt + Arrows (M-up, M-down, M-left, M-right)
	screen.key(["M-up", "M-down", "M-left", "M-right"], (_ch: string, key: any) => {
		if (key.name === "up") {
			navigateFocus("up");
		} else if (key.name === "down") {
			navigateFocus("down");
		} else if (key.name === "left") {
			navigateFocus("left");
		} else if (key.name === "right") {
			navigateFocus("right");
		}
	});

	// Up / Down arrow keys scroll cockpit terminal when active
	screen.key(["up"], () => {
		if (activePanelKey === "cocpit" || screen.focused === panels.cocpitInput) {
			panels.cocpitLog.scroll(-1);
			screen.render();
		}
	});

	screen.key(["down"], () => {
		if (activePanelKey === "cocpit" || screen.focused === panels.cocpitInput) {
			panels.cocpitLog.scroll(1);
			screen.render();
		}
	});

	screen.key(["S-pageup"], () => {
		if (isInputFocused()) return;
		panels.warpLog.scroll(-5);
		screen.render();
	});
	screen.key(["S-pagedown"], () => {
		if (isInputFocused()) return;
		panels.warpLog.scroll(5);
		screen.render();
	});

	// Panel collapse key shortcut
	screen.key(["c"], () => {
		if (isInputFocused()) return;
		if (activePanelKey) toggleCollapse(activePanelKey);
	});

	// Manual adjustment keys for height (+/-)
	screen.key(["+", "="], () => {
		if (isInputFocused()) return;
		if (!activePanelKey) return;
		const layout = panelLayouts[activePanelKey];
		if (!layout || layout.isCollapsed) return;

		const nextRowSpan = layout.rowSpan + 1;
		if (!hasCollision(activePanelKey, layout.row, layout.col, nextRowSpan, layout.colSpan)) {
			layout.rowSpan = nextRowSpan;
			applyLayouts();
			updateStatusBar(activePanelKey);
		}
	});

	screen.key(["-"], () => {
		if (isInputFocused()) return;
		if (!activePanelKey) return;
		const layout = panelLayouts[activePanelKey];
		if (!layout || layout.isCollapsed) return;

		const nextRowSpan = layout.rowSpan - 1;
		if (nextRowSpan >= 2 && !hasCollision(activePanelKey, layout.row, layout.col, nextRowSpan, layout.colSpan)) {
			layout.rowSpan = nextRowSpan;
			applyLayouts();
			updateStatusBar(activePanelKey);
		}
	});

	// Manual adjustment keys for width ([/])
	screen.key(["]"], () => {
		if (isInputFocused()) return;
		if (!activePanelKey) return;
		const layout = panelLayouts[activePanelKey];
		if (!layout || layout.isCollapsed) return;

		const nextColSpan = layout.colSpan + 1;
		if (nextColSpan <= GRID_COLS && !hasCollision(activePanelKey, layout.row, layout.col, layout.rowSpan, nextColSpan)) {
			layout.colSpan = nextColSpan;
			applyLayouts();
			updateStatusBar(activePanelKey);
		}
	});

	screen.key(["["], () => {
		if (isInputFocused()) return;
		if (!activePanelKey) return;
		const layout = panelLayouts[activePanelKey];
		if (!layout || layout.isCollapsed) return;

		const nextColSpan = layout.colSpan - 1;
		if (nextColSpan >= 2 && !hasCollision(activePanelKey, layout.row, layout.col, layout.rowSpan, nextColSpan)) {
			layout.colSpan = nextColSpan;
			applyLayouts();
			updateStatusBar(activePanelKey);
		}
	});

	// Shift+Arrow keys for moving panels
	screen.key(["S-up"], () => {
		if (isInputFocused()) return;
		if (!activePanelKey) return;
		const layout = panelLayouts[activePanelKey];
		if (!layout) return;

		const nextRow = layout.row - 1;
		if (!hasCollision(activePanelKey, nextRow, layout.col, layout.rowSpan, layout.colSpan)) {
			layout.row = nextRow;
			applyLayouts();
			updateStatusBar(activePanelKey);
		}
	});

	screen.key(["S-down"], () => {
		if (isInputFocused()) return;
		if (!activePanelKey) return;
		const layout = panelLayouts[activePanelKey];
		if (!layout) return;

		const nextRow = layout.row + 1;
		if (!hasCollision(activePanelKey, nextRow, layout.col, layout.rowSpan, layout.colSpan)) {
			layout.row = nextRow;
			applyLayouts();
			updateStatusBar(activePanelKey);
		}
	});

	screen.key(["S-left"], () => {
		if (isInputFocused()) return;
		if (!activePanelKey) return;
		const layout = panelLayouts[activePanelKey];
		if (!layout) return;

		const nextCol = layout.col - 1;
		if (!hasCollision(activePanelKey, layout.row, nextCol, layout.rowSpan, layout.colSpan)) {
			layout.col = nextCol;
			applyLayouts();
			updateStatusBar(activePanelKey);
		}
	});

	screen.key(["S-right"], () => {
		if (isInputFocused()) return;
		if (!activePanelKey) return;
		const layout = panelLayouts[activePanelKey];
		if (!layout) return;

		const nextCol = layout.col + 1;
		if (!hasCollision(activePanelKey, layout.row, nextCol, layout.rowSpan, layout.colSpan)) {
			layout.col = nextCol;
			applyLayouts();
			updateStatusBar(activePanelKey);
		}
	});

	// Close Panel key handlers
	screen.key(["C--", "C-minus", "x", "d"], () => {
		if (isInputFocused()) return;
		if (!activePanelKey) return;
		addPending = false;
		swapPending = false;
		closePanel(activePanelKey);
	});

	// Add Panel / Swap Panel key handlers
	// "a" now enters ADD MODE which also supports spawning new terminals (press t)
	screen.key(["C-=", "C-+", "C-plus", "a"], () => {
		if (isInputFocused()) return;
		// Always enter add mode (terminals can always be added, even if no closed panels)
		addPending = true;
		swapPending = false;
		updateStatusBar(activePanelKey);
		screen.render();
	});

	// "t" in ADD MODE spawns a new bash terminal
	screen.key(["t"], () => {
		if (isInputFocused()) return;
		if (addPending) {
			spawnTerminal();
			updateStatusBar(activePanelKey);
			screen.render();
		}
	});

	// "h" in ADD MODE opens a Modal with all available panels (Launcher)
	screen.key(["h"], () => {
		if (isInputFocused()) return;
		if (!addPending) return;

		const panelLabel = (key: string): string => {
			if (panelLayouts[key]?.isTerminal) {
				return `Terminal ${key.replace("term_", "")}`;
			}
			const names: Record<string, string> = {
				cocpit: t("watch.cocpit_title"),
				telemetry: t("watch.telemetry_title"),
				complexity: t("watch.complexity_title"),
				hotspots: t("watch.hotspots_title"),
				hazard: t("watch.hazard_title"),
				warp: t("watch.warp_title"),
				heatmap: "Heatmap Analysis",
				coupling: "Temporal Coupling",
				mcp: "Model Context (MCP)",
			};
			return names[key] || key;
		};

		// Define all possible application types
		const appTypes = [
			{ id: "cocpit",    label: t("watch.cocpit_title") },
			{ id: "telemetry",  label: t("watch.telemetry_title") },
			{ id: "complexity", label: t("watch.complexity_title") },
			{ id: "hotspots",   label: t("watch.hotspots_title") },
			{ id: "hazard",     label: t("watch.hazard_title") },
			{ id: "warp",       label: t("watch.warp_title") },
			{ id: "heatmap",    label: "Heatmap Analysis" },
			{ id: "coupling",   label: "Temporal Coupling" },
			{ id: "mcp",        label: "Model Context (MCP)" },
			{ id: "new_term",   label: "New Terminal (bash)" },
		];

		const items = appTypes.map(app => {
			const layout = panelLayouts[app.id];
			if (app.id === "new_term") return `[New] ${app.label}`;
			if (!layout) return `[Add] ${app.label}`; // Should not happen for base panels
			return layout.isClosed ? `[Restore] ${app.label}` : `[Focus] ${app.label}`;
		});

		const list = blessed.list({
			parent: screen,
			label: ` {bold}Applications / Panels{/bold} `,
			top: "center",
			left: "center",
			width: 50,
			height: Math.min(items.length + 2, 15),
			items: items,
			keys: true,
			vi: true,
			mouse: true,
			border: "line",
			style: {
				item: { fg: "cyan" },
				selected: { bg: "cyan", fg: "black", bold: true },
				border: { fg: "yellow" },
			},
			tags: true,
		});

		list.focus();
		screen.render();

		const closeList = () => {
			addPending = false;
			screen.remove(list);
			updateStatusBar(activePanelKey);
			screen.render();
		};

		list.key(["escape", "q"], closeList);

		list.on("select", (_item, index) => {
			const selectedApp = appTypes[index];
			
			if (selectedApp.id === "new_term") {
				spawnTerminal();
			} else {
				const targetKey = selectedApp.id;
				const targetLayout = panelLayouts[targetKey];
				
				if (targetLayout.isClosed) {
					if (!hasCollision(targetKey, targetLayout.row, targetLayout.col, targetLayout.rowSpan, targetLayout.colSpan)) {
						targetLayout.isClosed = false;
						if (widgets[targetKey]) widgets[targetKey].show();
						applyLayouts();
						setActivePanel(targetKey);
					} else {
						panels.warpLog.log(`{red-fg}⚠ Cannot restore ${targetKey}: Space occupied!{/red-fg}`);
					}
				} else {
					// Already open - just focus it
					setActivePanel(targetKey);
					// If it's outside viewport, scroll to it
					const targetScreenRow = targetLayout.row - viewportRowOffset;
					if (targetScreenRow >= PANEL_ROW_MAX || targetScreenRow < PANEL_ROW_MIN) {
						viewportRowOffset = Math.max(0, targetLayout.row - PANEL_ROW_MIN);
						applyLayouts();
					}
				}
			}
			closeList();
		});
	});

	screen.key(["s"], () => {
		if (isInputFocused()) return;
		const visibleCount = Object.values(panelLayouts).filter(l => !l.isClosed).length;
		if (visibleCount <= 1) {
			panels.warpLog.log(`{yellow-fg}⚠ Need at least 2 visible panels to swap!{/yellow-fg}`);
			screen.render();
			return;
		}
		swapPending = true;
		addPending = false;
		updateStatusBar(activePanelKey);
		screen.render();
	});

	// Number keys 1-9 for focus / restore / swap
	screen.key(["1", "2", "3", "4", "5", "6", "7", "8", "9"], (ch: string) => {
		if (isInputFocused()) return;

		const num = parseInt(ch, 10);
		const targetKey = panelKeys[num - 1];

		if (!targetKey || !panelLayouts[targetKey]) return;

		if (addPending) {
			const targetLayout = panelLayouts[targetKey];
			if (targetLayout && targetLayout.isClosed) {
				if (hasCollision(targetKey, targetLayout.row, targetLayout.col, targetLayout.rowSpan, targetLayout.colSpan)) {
					panels.warpLog.log(`{red-fg}⚠ Cannot restore ${targetKey}: Space occupied!{/red-fg}`);
				} else {
					targetLayout.isClosed = false;
					const widget = widgets[targetKey];
					if (widget) {
						widget.show();
					}
					applyLayouts();
					setActivePanel(targetKey);
				}
			}
			addPending = false;
			updateStatusBar(activePanelKey);
		} else if (swapPending) {
			if (!activePanelKey) return;
			const targetLayout = panelLayouts[targetKey];
			if (targetLayout && !targetLayout.isClosed && targetKey !== activePanelKey) {
				const activeLayout = panelLayouts[activePanelKey];

				const temp = { ...activeLayout };

				activeLayout.row = targetLayout.row;
				activeLayout.col = targetLayout.col;
				activeLayout.rowSpan = targetLayout.rowSpan;
				activeLayout.colSpan = targetLayout.colSpan;
				activeLayout.isCollapsed = targetLayout.isCollapsed;
				activeLayout.prevRowSpan = targetLayout.prevRowSpan;

				targetLayout.row = temp.row;
				targetLayout.col = temp.col;
				targetLayout.rowSpan = temp.rowSpan;
				targetLayout.colSpan = temp.colSpan;
				targetLayout.isCollapsed = temp.isCollapsed;
				targetLayout.prevRowSpan = temp.prevRowSpan;

				applyLayouts();
				setActivePanel(targetKey);
			}
			swapPending = false;
			updateStatusBar(activePanelKey);
		} else {
			const targetLayout = panelLayouts[targetKey];
			if (targetLayout && !targetLayout.isClosed) {
				setActivePanel(targetKey);
			}
		}
	});

	// Welcome message in cocpit log
	panels.cocpitLog.log("{cyan-fg}╔══════════════════════════════╗{/cyan-fg}");
	panels.cocpitLog.log("{cyan-fg}║   Cocpit Terminal  v1.0      ║{/cyan-fg}");
	panels.cocpitLog.log("{cyan-fg}╚══════════════════════════════╝{/cyan-fg}");
	panels.cocpitLog.log("{gray-fg}Press Tab to focus input, Enter to run.{/gray-fg}");
	panels.cocpitLog.log("{gray-fg}Commands: scan, heatmap, coupling, ghost,{/gray-fg}");
	panels.cocpitLog.log("{gray-fg}  health-trend, audit, dead, review, ...{/gray-fg}");
	panels.cocpitLog.log("");

	// Initialize visual border state and status bar
	setActivePanel("cocpit");
	screen.render();

	// ── Charts data state ─────────────────────────────────────────────
	const complexityHistory: number[] = [];
	const complexityLabels: string[] = [];

	// ── Performance-optimized clock timer ────────────────────────────
	// Only calls updateStatusBar + render when the second actually changes.
	const blinkInterval = setInterval(() => {
		const timeStr = formatTime();
		if (timeStr === lastTimeStr) return; // no change — skip render
		lastTimeStr = timeStr;

		screen.title = ` CodePulse (Health: ${currentScore}%) | ${timeStr}`;
		updateStatusBar(activePanelKey);
		screen.render();
	}, BLINK_INTERVAL_MS);

	// ── Global key handlers ───────────────────────────────────────────
	// NOTE: "escape" is intentionally NOT in the cleanup list.
	// Escape is only used locally (cancel input, cancel modes).
	screen.key(["C-c"], () => {
		cleanup();
	});
	screen.key(["q"], (_ch: string, key: any) => {
		// Only quit if not in any input mode
		if (isInputFocused()) return;
		if (addPending || swapPending) {
			addPending = false;
			swapPending = false;
			updateStatusBar(activePanelKey);
			screen.render();
			return;
		}
		void key;
		cleanup();
	});

	const cleanup = () => {
		clearInterval(blinkInterval);
		for (const key of panelKeys) {
			if (panelLayouts[key]?.isTerminal && widgets[key]) {
				try {
					widgets[key].terminate?.();
				} catch {
					/* ignore */
				}
			}
		}
		watcher.close();
		screen.destroy();
		process.exit(0);
	};

	const performAnalysis = async (triggeredByFile?: string) => {
		if (isAnalyzing) return;
		isAnalyzing = true;

		if (triggeredByFile) {
			panels.warpLog.log(` ${t("watch.file_changed", { file: path.basename(triggeredByFile) })}`);
		} else {
			panels.warpLog.log(` ${t("watch.booting")}`);
		}

		try {
			const result = await analyze(absDir, {
				silent: true,
				cache,
				strict: opts.strict,
			});
			lastResult = result;

			const score = computeHealthScore(result);
			currentScore = score;

			panels.reactorGauge.setData(score);
			panels.reactorGauge.setLabel(` ${t("watch.health_title")}: ${score}% `);
			updateTelemetry(panels, result, score);
			updateComplexityChart(panels, result, complexityHistory, complexityLabels);
			updateHotspots(panels, result);
			updateHazardLog(panels, result);
			await logGitCommits(panels, absDir);

			panels.warpLog.log(` ${t("watch.diagnostics_complete", { score: String(score) })}`);

			await triggerWebhookAlerts(panels, absDir, result, score);

			screen.render();
		} catch (err) {
			panels.warpLog.log(` ${t("watch.error", { error: err instanceof Error ? err.message : String(err) })}`);
		} finally {
			isAnalyzing = false;
		}
	};

	const debouncedAnalysis = (filePath: string) => {
		if (debounceTimer) clearTimeout(debounceTimer);
		debounceTimer = setTimeout(() => performAnalysis(filePath), DEBOUNCE_DELAY_MS);
	};

	// Suppress unused variable warning
	void lastResult;

	// Initialize dashboard
	await performAnalysis();

	// Watcher
	const watcher = chokidar.watch(absDir, {
		ignored: WATCHER_IGNORED_PATTERNS,
		persistent: true,
		ignoreInitial: true,
		usePolling: false,
		interval: WATCHER_POLL_INTERVAL_MS,
		binaryInterval: WATCHER_BINARY_INTERVAL_MS,
	});

	watcher.on("all", (_event, filePath) => {
		const ext = path.extname(filePath).toLowerCase();
		if (SUPPORTED_EXTENSIONS.includes(ext)) {
			debouncedAnalysis(filePath);
		}
	});

	process.on("SIGINT", () => {
		cleanup();
	});
	}
