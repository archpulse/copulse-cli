import * as path from "node:path";
import { execSync } from "node:child_process";
import chalk from "chalk";
import ora from "ora";
import { analyze } from "../analyzer";
import { computeHealthScore, serializeGraphNode } from "../reporter/health";
import { SYMBOLS } from "../utils/terminal";
import type { AnalysisResult, Issue, GraphNode } from "../types/analysis";

const sym = {
	bullet: SYMBOLS.bullet,
	check: SYMBOLS.check,
	cross: SYMBOLS.cross,
	line: SYMBOLS.line,
	thinLine: SYMBOLS.thinLine,
	arrow: SYMBOLS.line === "=" ? "->" : "→",
};

// ─── Box-drawing helpers ───────────────────────────────────────────────

const BOX = {
	topLeft: "╭",
	topRight: "╮",
	bottomLeft: "╰",
	bottomRight: "╯",
	horizontal: "─",
	vertical: "│",
};

function boxTop(title: string, width: number): string {
	const inner = ` ${title} `;
	const pad = width - inner.length - 2;
	return chalk.gray(
		`${BOX.topLeft}${BOX.horizontal}${inner}${BOX.horizontal.repeat(Math.max(0, pad))}${BOX.topRight}`,
	);
}

function boxRow(content: string, width: number): string {
	const stripped = stripAnsi(content);
	const pad = width - stripped.length - 4;
	return chalk.gray(BOX.vertical) + `  ${content}${" ".repeat(Math.max(0, pad))} ` + chalk.gray(BOX.vertical);
}

function boxBottom(width: number): string {
	return chalk.gray(
		`${BOX.bottomLeft}${BOX.horizontal.repeat(width - 2)}${BOX.bottomRight}`,
	);
}

function boxSeparator(width: number): string {
	return chalk.gray(`├${"─".repeat(width - 2)}┤`);
}

function stripAnsi(str: string): string {
	return str.replace(/\u001b\[[0-9;]*m/g, "");
}

// ─── Git helpers ───────────────────────────────────────────────────────

function git(cmd: string, cwd: string): string {
	return execSync(`git ${cmd}`, { cwd, stdio: "pipe" }).toString().trim();
}

function hasUncommittedChanges(cwd: string): boolean {
	try {
		const status = git("status --porcelain", cwd);
		return status.length > 0;
	} catch {
		return false;
	}
}

// ─── Delta formatting ──────────────────────────────────────────────────

function formatDelta(value: number, invertColor = false): string {
	if (value === 0) return chalk.gray("±0");
	const isPositive = value > 0;
	const arrow = isPositive ? "▲" : "▼";
	const abs = Math.abs(value);
	// By default positive = green, negative = red.
	// invertColor flips that (e.g., for issues where more = worse).
	const color = invertColor
		? isPositive
			? chalk.red
			: chalk.green
		: isPositive
			? chalk.green
			: chalk.red;
	return color(`${arrow}${abs}`);
}

// ─── Score color helper ────────────────────────────────────────────────

function scoreColor(score: number): (s: string) => string {
	if (score > 90) return chalk.green;
	if (score > 70) return chalk.yellow;
	return chalk.red;
}

// ─── Comparison logic ──────────────────────────────────────────────────

interface DiffReport {
	currentBranch: string;
	targetBranch: string;
	currentScore: number;
	targetScore: number;
	scoreDelta: number;
	newGodFiles: string[];
	resolvedGodFiles: string[];
	newCircularDeps: string[][];
	resolvedCircularDeps: string[][];
	newErrors: Issue[];
	newWarnings: Issue[];
	resolvedErrors: Issue[];
	resolvedWarnings: Issue[];
	newCriticalNodes: GraphNode[];
	resolvedCriticalNodes: GraphNode[];
	currentResult: AnalysisResult;
	targetResult: AnalysisResult;
}

function circularDepKey(cycle: string[]): string {
	return [...cycle].sort().join(" → ");
}

function buildDiffReport(
	currentBranch: string,
	targetBranch: string,
	currentResult: AnalysisResult,
	targetResult: AnalysisResult,
): DiffReport {
	const currentScore = computeHealthScore(currentResult);
	const targetScore = computeHealthScore(targetResult);

	// God Files
	const currentGodPaths = new Set(currentResult.godFiles.map((f) => f.relativePath));
	const targetGodPaths = new Set(targetResult.godFiles.map((f) => f.relativePath));
	const newGodFiles = [...currentGodPaths].filter((p) => !targetGodPaths.has(p));
	const resolvedGodFiles = [...targetGodPaths].filter((p) => !currentGodPaths.has(p));

	// Circular Dependencies
	const currentCycleKeys = new Set(currentResult.circularDependencies.map(circularDepKey));
	const targetCycleKeys = new Set(targetResult.circularDependencies.map(circularDepKey));
	const newCircularDeps = currentResult.circularDependencies.filter(
		(c) => !targetCycleKeys.has(circularDepKey(c)),
	);
	const resolvedCircularDeps = targetResult.circularDependencies.filter(
		(c) => !currentCycleKeys.has(circularDepKey(c)),
	);

	// Issues
	const issueKey = (i: Issue) => `${i.type}|${i.file}|${i.line || ""}|${i.message}`;
	const currentIssueKeys = new Set(currentResult.issues.map(issueKey));
	const targetIssueKeys = new Set(targetResult.issues.map(issueKey));

	const newIssues = currentResult.issues.filter((i) => !targetIssueKeys.has(issueKey(i)));
	const resolvedIssues = targetResult.issues.filter((i) => !currentIssueKeys.has(issueKey(i)));

	const newErrors = newIssues.filter((i) => i.severity === "error");
	const newWarnings = newIssues.filter((i) => i.severity === "warning");
	const resolvedErrors = resolvedIssues.filter((i) => i.severity === "error");
	const resolvedWarnings = resolvedIssues.filter((i) => i.severity === "warning");

	// Critical Nodes
	const currentCritical = new Map<string, GraphNode>();
	const targetCritical = new Map<string, GraphNode>();
	for (const [id, node] of currentResult.graph) {
		if (node.isCritical) currentCritical.set(id, node);
	}
	for (const [id, node] of targetResult.graph) {
		if (node.isCritical) targetCritical.set(id, node);
	}
	const newCriticalNodes = [...currentCritical.entries()]
		.filter(([id]) => !targetCritical.has(id))
		.map(([, node]) => node);
	const resolvedCriticalNodes = [...targetCritical.entries()]
		.filter(([id]) => !currentCritical.has(id))
		.map(([, node]) => node);

	return {
		currentBranch,
		targetBranch,
		currentScore,
		targetScore,
		scoreDelta: currentScore - targetScore,
		newGodFiles,
		resolvedGodFiles,
		newCircularDeps,
		resolvedCircularDeps,
		newErrors,
		newWarnings,
		resolvedErrors,
		resolvedWarnings,
		newCriticalNodes,
		resolvedCriticalNodes,
		currentResult,
		targetResult,
	};
}

// ─── Pretty-printing (decomposed sections) ────────────────────────────

function printScoreSection(report: DiffReport, W: number): void {
	console.log(boxRow(
		`${chalk.bold("Health Score:")}  ${scoreColor(report.targetScore)(String(report.targetScore))} ${sym.arrow} ${scoreColor(report.currentScore)(String(report.currentScore))}  (${formatDelta(report.scoreDelta)})`,
		W,
	));
	console.log(boxSeparator(W));
}

function printGodFileSection(report: DiffReport, W: number): void {
	const hasChanges = report.newGodFiles.length > 0 || report.resolvedGodFiles.length > 0;
	if (!hasChanges) return;

	console.log(boxRow(chalk.bold("God Files"), W));
	for (const f of report.newGodFiles) {
		console.log(boxRow(`  ${chalk.red("+ NEW")}  ${chalk.white(f)}`, W));
	}
	for (const f of report.resolvedGodFiles) {
		console.log(boxRow(`  ${chalk.green("− FIX")}  ${chalk.gray(f)}`, W));
	}
	console.log(boxSeparator(W));
}

function printCircularDepsSection(report: DiffReport, W: number): void {
	const hasChanges = report.newCircularDeps.length > 0 || report.resolvedCircularDeps.length > 0;
	if (!hasChanges) return;

	console.log(boxRow(chalk.bold("Circular Dependencies"), W));
	for (const cycle of report.newCircularDeps) {
		console.log(boxRow(
			`  ${chalk.red("+ NEW")}  ${chalk.white(cycle.join(` ${sym.arrow} `))}`,
			W,
		));
	}
	for (const cycle of report.resolvedCircularDeps) {
		console.log(boxRow(
			`  ${chalk.green("− FIX")}  ${chalk.gray(cycle.join(` ${sym.arrow} `))}`,
			W,
		));
	}
	console.log(boxSeparator(W));
}

function printIssuesDeltaSection(report: DiffReport, W: number): void {
	console.log(boxRow(chalk.bold("Issues Delta"), W));

	const deltas: Array<{ count: number; label: string; color: (s: string) => string; prefix: string }> = [
		{ count: report.newErrors.length, label: "error", color: chalk.red, prefix: "+" },
		{ count: report.newWarnings.length, label: "warning", color: chalk.yellow, prefix: "+" },
		{ count: report.resolvedErrors.length, label: "error", color: chalk.green, prefix: "−" },
		{ count: report.resolvedWarnings.length, label: "warning", color: chalk.green, prefix: "−" },
	];

	let printed = false;
	for (const d of deltas) {
		if (d.count > 0) {
			const noun = d.count !== 1 ? `${d.label}s` : d.label;
			const verb = d.prefix === "+" ? "new" : "resolved";
			console.log(boxRow(`  ${d.color(`${d.prefix} ${d.count} ${verb} ${noun}`)}`, W));
			printed = true;
		}
	}
	if (!printed) {
		console.log(boxRow(`  ${chalk.gray("No change in issues")}`, W));
	}
	console.log(boxSeparator(W));
}

function printCriticalNodesSection(report: DiffReport, W: number): void {
	const hasChanges = report.newCriticalNodes.length > 0 || report.resolvedCriticalNodes.length > 0;
	if (!hasChanges) return;

	console.log(boxRow(chalk.bold("Critical Nodes"), W));
	for (const node of report.newCriticalNodes) {
		console.log(boxRow(
			`  ${chalk.red("+ NEW")}  ${chalk.white(node.id)} ${chalk.gray(`(centrality: ${node.centrality})`)}`,
			W,
		));
	}
	for (const node of report.resolvedCriticalNodes) {
		console.log(boxRow(
			`  ${chalk.green("− FIX")}  ${chalk.gray(node.id)} ${chalk.gray(`(centrality: ${node.centrality})`)}`,
			W,
		));
	}
	console.log(boxSeparator(W));
}

function printSummaryLine(report: DiffReport, W: number): void {
	const totalNew = report.newGodFiles.length + report.newCircularDeps.length + report.newErrors.length + report.newWarnings.length + report.newCriticalNodes.length;
	const totalResolved = report.resolvedGodFiles.length + report.resolvedCircularDeps.length + report.resolvedErrors.length + report.resolvedWarnings.length + report.resolvedCriticalNodes.length;

	const summaryParts: string[] = [];
	if (totalNew > 0) summaryParts.push(chalk.red(`${totalNew} new issue${totalNew !== 1 ? "s" : ""}`));
	if (totalResolved > 0) summaryParts.push(chalk.green(`${totalResolved} resolved`));
	if (totalNew === 0 && totalResolved === 0) summaryParts.push(chalk.green("No architectural changes"));

	console.log(boxRow(summaryParts.join(chalk.gray("  │  ")), W));
}

function printDiffReport(report: DiffReport): void {
	const W = 60;

	console.log("");
	console.log(boxTop("CodePulse Diff Report", W));
	console.log(boxRow(
		`${chalk.gray("Current:")} ${chalk.cyan(report.currentBranch)}  ${sym.arrow}  ${chalk.gray("Target:")} ${chalk.cyan(report.targetBranch)}`,
		W,
	));
	console.log(boxSeparator(W));

	printScoreSection(report, W);
	printGodFileSection(report, W);
	printCircularDepsSection(report, W);
	printIssuesDeltaSection(report, W);
	printCriticalNodesSection(report, W);
	printSummaryLine(report, W);

	console.log(boxBottom(W));
	console.log("");
}

// ─── JSON output ───────────────────────────────────────────────────────

function buildJsonOutput(report: DiffReport): object {
	return {
		currentBranch: report.currentBranch,
		targetBranch: report.targetBranch,
		currentScore: report.currentScore,
		targetScore: report.targetScore,
		scoreDelta: report.scoreDelta,
		newGodFiles: report.newGodFiles,
		resolvedGodFiles: report.resolvedGodFiles,
		newCircularDependencies: report.newCircularDeps,
		resolvedCircularDependencies: report.resolvedCircularDeps,
		issues: {
			newErrors: report.newErrors.length,
			newWarnings: report.newWarnings.length,
			resolvedErrors: report.resolvedErrors.length,
			resolvedWarnings: report.resolvedWarnings.length,
		},
		newCriticalNodes: report.newCriticalNodes.map(serializeGraphNode),
		resolvedCriticalNodes: report.resolvedCriticalNodes.map(serializeGraphNode),
	};
}

// ─── Main entry point ──────────────────────────────────────────────────

export async function runDiff(branch: string, opts: any = {}) {
	const absDir = path.resolve(".");
	let currentBranch = "";
	let didStash = false;

	const spinner = ora({ text: "Preparing diff analysis...", color: "cyan" }).start();

	try {
		// 1. Save current branch name
		currentBranch = git("rev-parse --abbrev-ref HEAD", absDir);
		spinner.text = `Current branch: ${currentBranch}`;

		// 2. Analyze current branch
		spinner.text = `Analyzing current branch (${currentBranch})...`;
		const currentResult = await analyze(absDir);

		// 3. Stash uncommitted changes if needed
		didStash = hasUncommittedChanges(absDir);
		if (didStash) {
			spinner.text = "Stashing uncommitted changes...";
			git("stash", absDir);
		}

		// 4. Checkout target branch and analyze
		spinner.text = `Switching to ${branch}...`;
		git(`checkout ${branch}`, absDir);

		spinner.text = `Analyzing target branch (${branch})...`;
		let targetResult: AnalysisResult;
		try {
			targetResult = await analyze(absDir);
		} finally {
			// 5. Always restore original branch
			spinner.text = `Restoring branch (${currentBranch})...`;
			git(`checkout ${currentBranch}`, absDir);
			if (didStash) {
				git("stash pop", absDir);
				didStash = false; // already popped
			}
		}

		spinner.succeed(chalk.green("Diff analysis complete!"));

		// 6. Build and print report
		const report = buildDiffReport(currentBranch, branch, currentResult, targetResult);

		if (opts.json) {
			console.log(JSON.stringify(buildJsonOutput(report), null, 2));
		} else {
			printDiffReport(report);
		}

		// 7. Threshold check
		if (opts.threshold != null) {
			const threshold = Number(opts.threshold);
			if (report.scoreDelta < 0 && Math.abs(report.scoreDelta) > threshold) {
				console.log(
					chalk.red(
						`  ${sym.cross} Health score dropped by ${Math.abs(report.scoreDelta)} points (threshold: ${threshold}). Failing.`,
					),
				);
				process.exit(1);
			}
		}
	} catch (err) {
		spinner.fail(chalk.red("Diff analysis failed"));

		// Emergency branch restoration
		try {
			if (currentBranch) {
				execSync(`git checkout ${currentBranch}`, { cwd: absDir, stdio: "pipe" });
			}
			if (didStash) {
				execSync("git stash pop", { cwd: absDir, stdio: "pipe" });
			}
		} catch {
			console.error(
				chalk.yellow("  ⚠ Could not fully restore branch state. Check `git stash list`."),
			);
		}

		console.error(err);
		process.exit(1);
	}
}
