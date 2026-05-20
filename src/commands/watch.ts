import * as path from "node:path";
import { execSync } from "node:child_process";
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

// ── Layout Constants ──────────────────────────────────────────────────
const GRID_ROWS = 14;
const GRID_COLS = 12;

// Row spans for each section
const HEALTH_ROW_START = 0;
const HEALTH_ROW_HEIGHT = 2;
const TOP_ROW_START = HEALTH_ROW_START + HEALTH_ROW_HEIGHT; // 2
const TOP_ROW_HEIGHT = 3;
const MID_ROW_START = TOP_ROW_START + TOP_ROW_HEIGHT; // 5
const MID_ROW_HEIGHT = 3;
const BOTTOM_ROW_START = MID_ROW_START + MID_ROW_HEIGHT; // 8
const BOTTOM_ROW_HEIGHT = 4;
const CLOCK_ROW_START = BOTTOM_ROW_START + BOTTOM_ROW_HEIGHT; // 12
const CLOCK_ROW_HEIGHT = GRID_ROWS - CLOCK_ROW_START; // 2

// Column spans
const HALF_COLS = GRID_COLS / 2; // 6
const THIRD_COLS = GRID_COLS / 3; // 4

// ── Display Constants ─────────────────────────────────────────────────
const HOTSPOT_FILE_MAX_LEN = 40;
const HOTSPOT_FILE_TAIL_LEN = 37;
const MAX_VISIBLE_HOTSPOTS = 5;
const MAX_VISIBLE_ISSUES = 40;
const MAX_COMPLEXITY_HISTORY = 10;
const MAX_GIT_COMMITS = 3;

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
	".java",
	".cpp",
	".c",
	".cs",
	".lua",
	".css",
	".scss",
	".html",
];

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

// ── Time Formatting ───────────────────────────────────────────────────
const TIME_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = {
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
};

// ── Spaceship ASCII Art ───────────────────────────────────────────────
const SPACESHIP_ART = `
       /\\
      /  \\
     / /\\ \\     *
    / /__\\ \\
   /________\\
`;

function getBcp47Locale(): string {
	return LOCALE_TO_BCP47[getLocale()] || "en-US";
}

function formatTime(): string {
	return new Date().toLocaleTimeString(getBcp47Locale(), TIME_FORMAT_OPTIONS);
}

// ── Dashboard panel references ────────────────────────────────────────

interface DashboardPanels {
	reactorGauge: any;
	spaceshipPanel: any;
	telemetryPanel: any;
	complexityChart: any;
	hotspotsTable: any;
	hazardTable: any;
	warpLog: any;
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
	const timestampStr = formatTime();
	history.push(Number(result.avgComplexity.toFixed(2)));
	labels.push(timestampStr);

	if (history.length > MAX_COMPLEXITY_HISTORY) {
		history.shift();
		labels.shift();
	}

	panels.complexityChart.setData([
		{
			title: "Avg Complexity",
			x: labels,
			y: history,
			style: { line: "yellow" },
		},
	]);
}

function updateHotspots(panels: DashboardPanels, result: AnalysisResult): void {
	const hotspotsData = result.hotspots.slice(0, MAX_VISIBLE_HOTSPOTS).map((h) => [
		h.file.length > HOTSPOT_FILE_MAX_LEN ? `...${h.file.slice(-HOTSPOT_FILE_TAIL_LEN)}` : h.file,
		`${h.score} pts`,
	]);
	panels.hotspotsTable.setData({
		headers: [t("watch.header_file"), t("watch.header_score")],
		data: hotspotsData,
	});
}

function updateHazardLog(panels: DashboardPanels, result: AnalysisResult): void {
	const hazardData = result.issues.slice(0, MAX_VISIBLE_ISSUES).map((i) => {
		const severity = i.severity.toUpperCase();
		const severityColored = severity === "ERROR"
			? `{red-fg}${severity}{/red-fg}`
			: severity === "WARNING"
				? `{yellow-fg}${severity}{/yellow-fg}`
				: `{blue-fg}${severity}{/blue-fg}`;

		const loc = i.file === "unknown" ? "global" : path.basename(i.file);
		const lineSuffix = i.line && i.file !== "unknown" ? `:${i.line}` : "";
		const msgCleaned = i.message.replace(/[\r\n]+/g, " ");

		return [severityColored, `${loc}${lineSuffix}`, msgCleaned];
	});
	panels.hazardTable.setData({
		headers: [t("watch.header_severity"), t("watch.header_location"), t("watch.header_description")],
		data: hazardData,
	});
}

async function logGitCommits(panels: DashboardPanels, absDir: string): Promise<void> {
	try {
		const gitCommits = execSync(`git log -n ${MAX_GIT_COMMITS} --format="%h %an: %s"`, {
			cwd: absDir,
			encoding: "utf-8",
		})
			.split("\n")
			.filter(Boolean);

		panels.warpLog.log(`--- ${t("watch.git_header")} ---`);
		for (const commit of gitCommits) {
			panels.warpLog.log(`  🛸 ${commit}`);
		}
	} catch {
		panels.warpLog.log(`  🛸 ${t("watch.git_unavailable")}`);
	}
}

async function triggerWebhookAlerts(
	panels: DashboardPanels,
	absDir: string,
	result: AnalysisResult,
	score: number,
): Promise<void> {
	if (!result.config?.alerts) return;

	panels.warpLog.log(`🔔 ${t("watch.webhook_check")}`);
	const alertLogs = await sendWebhookAlerts(absDir, result, score, result.config);
	for (const log of alertLogs) {
		panels.warpLog.log(`  🔔 ${log}`);
	}
}

// ── Dashboard creation ────────────────────────────────────────────────

function createDashboard(screen: any): DashboardPanels {
	const grid = new contrib.grid({ rows: GRID_ROWS, cols: GRID_COLS, screen: screen });

	const reactorGauge = grid.set(HEALTH_ROW_START, 0, HEALTH_ROW_HEIGHT, GRID_COLS, contrib.gauge, {
		label: `🔋 ${t("watch.health_title")}`,
		stroke: "green",
		fill: "white",
	});

	const spaceshipPanel = grid.set(TOP_ROW_START, 0, TOP_ROW_HEIGHT, THIRD_COLS, blessed.box, {
		label: `🚀 ${t("watch.cockpit_title")}`,
		content: SPACESHIP_ART,
		tags: true,
		style: {
			border: { fg: "cyan" },
			fg: "cyan",
		},
	});

	const telemetryPanel = grid.set(TOP_ROW_START, THIRD_COLS, TOP_ROW_HEIGHT, THIRD_COLS * 2, blessed.box, {
		label: `🛰️ ${t("watch.telemetry_title")}`,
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
		label: `📈 ${t("watch.complexity_title")}`,
	});

	const hotspotsTable = grid.set(MID_ROW_START, HALF_COLS, MID_ROW_HEIGHT, HALF_COLS, contrib.table, {
		keys: false,
		fg: "white",
		interactive: false,
		label: `🔥 ${t("watch.hotspots_title")}`,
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
		label: `⚠️ ${t("watch.hazard_title")}`,
		width: "100%",
		height: "100%",
		border: { type: "line", fg: "red" },
		columnSpacing: HAZARD_COL_SPACING,
		columnWidth: HAZARD_COL_WIDTHS,
	});

	const warpLog = grid.set(BOTTOM_ROW_START, HALF_COLS, BOTTOM_ROW_HEIGHT, HALF_COLS, contrib.log, {
		label: `📋 ${t("watch.warp_title")}`,
		border: { fg: "green" },
	});

	const clockBar = grid.set(CLOCK_ROW_START, 0, CLOCK_ROW_HEIGHT, GRID_COLS, blessed.box, {
		tags: true,
		align: "center",
		valign: "middle",
		style: {
			border: { fg: "magenta" },
			fg: "white",
			bold: true,
		},
		label: `🕐 ${t("watch.clock_title")}`,
	});

	return { reactorGauge, spaceshipPanel, telemetryPanel, complexityChart, hotspotsTable, hazardTable, warpLog, clockBar, screen };
}

// ── Main entry ────────────────────────────────────────────────────────

export async function runWatch(dir: string, opts: any = {}) {
	const absDir = path.resolve(dir);

	let isAnalyzing = false;
	let lastResult: AnalysisResult | null = null;
	let debounceTimer: NodeJS.Timeout | null = null;

	const cache: AnalysisCache = {
		fileNodes: new Map(),
	};

	// 1. Initialize Blessed Screen
	const screen = blessed.screen({
		smartCSR: true,
		title: `🚀 ${t("watch.title")}`,
		cursor: {
			artificial: true,
			shape: "line",
			blink: true,
			color: "cyan",
		},
	});

	// 2. Create Dashboard
	const panels = createDashboard(screen);

	// ── Charts data state ─────────────────────────────────────────────
	const complexityHistory: number[] = [];
	const complexityLabels: string[] = [];

	// ── Blink state and real-time clock ───────────────────────────────
	let blinkState = false;
	const blinkInterval = setInterval(() => {
		blinkState = !blinkState;
		const timeStr = formatTime();
		const bcp47 = getBcp47Locale();

		screen.title = `🚀 CodePulse | ${timeStr}`;

		if (panels.spaceshipPanel) {
			const scanningText = t("watch.scanning_active");
			const blinkIndicator = blinkState
				? `{green-fg}● ${scanningText}{/green-fg}`
				: `{black-fg}○{/black-fg} {cyan-fg}${scanningText}{/cyan-fg}`;

			panels.spaceshipPanel.setContent(
				`${SPACESHIP_ART}\n  ${blinkIndicator}\n  {gray-fg}${t("watch.exit_hint")}{/gray-fg}`,
			);
		}

		const dateStr = new Date().toLocaleDateString(bcp47, {
			weekday: "short",
			year: "numeric",
			month: "short",
			day: "numeric",
		});
		panels.clockBar.setContent(
			`{bold}{magenta-fg}⏱  ${timeStr}{/magenta-fg}{/bold}  {gray-fg}│{/gray-fg}  {cyan-fg}${dateStr}{/cyan-fg}`,
		);

		screen.render();
	}, BLINK_INTERVAL_MS);

	// Keypress handling
	screen.key(["escape", "q", "C-c"], () => {
		cleanup();
	});

	const cleanup = () => {
		clearInterval(blinkInterval);
		watcher.close();
		screen.destroy();
		process.exit(0);
	};

	const performAnalysis = async (triggeredByFile?: string) => {
		if (isAnalyzing) return;
		isAnalyzing = true;

		if (triggeredByFile) {
			panels.warpLog.log(`🔄 ${t("watch.file_changed", { file: path.basename(triggeredByFile) })}`);
		} else {
			panels.warpLog.log(`🚀 ${t("watch.booting")}`);
		}

		try {
			const result = await analyze(absDir, {
				silent: true,
				cache,
				strict: opts.strict,
			});
			lastResult = result;

			const score = computeHealthScore(result);

			panels.reactorGauge.setData(score);
			updateTelemetry(panels, result, score);
			updateComplexityChart(panels, result, complexityHistory, complexityLabels);
			updateHotspots(panels, result);
			updateHazardLog(panels, result);
			await logGitCommits(panels, absDir);

			panels.warpLog.log(`✨ ${t("watch.diagnostics_complete", { score: String(score) })}`);

			await triggerWebhookAlerts(panels, absDir, result, score);

			screen.render();
		} catch (err) {
			panels.warpLog.log(`💥 ${t("watch.error", { error: err instanceof Error ? err.message : String(err) })}`);
		} finally {
			isAnalyzing = false;
		}
	};

	const debouncedAnalysis = (filePath: string) => {
		if (debounceTimer) clearTimeout(debounceTimer);
		debounceTimer = setTimeout(() => performAnalysis(filePath), DEBOUNCE_DELAY_MS);
	};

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
